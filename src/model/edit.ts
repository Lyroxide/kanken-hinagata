import { alternatives, parseMarkup } from './markup.ts';
import type { MarkStyle, Segment } from './markup.ts';
import type { GojiItem, Question } from './paper.ts';

export interface Edit {
  text: string;
  start: number;
  end: number;
}

type Span = Pick<Segment, 'text' | 'start' | 'end'>;

const BRACKETS = { kaki: '【】', yomi: '［］' } as const;
const KATAKANA = /^[ァ-ヺー]+$/;
const MARKUP = /[【】［］〔〕｜|\n]/;
export const WORD = /[ァ-ヺー]+|(?:\p{Script=Han}\p{M}*)+/gu;

const marksOf = (text: string) => parseMarkup(text).filter((s) => s.kind === 'mark');

const overlaps = (s: Span, { start, end }: Edit) => s.start < end && start < s.end;
const holds = (s: Span, { start, end }: Edit) => (start === end ? s.start < start && end < s.end : s.start <= start && end <= s.end);

function unwrap({ text, start, end }: Edit, spans: Span[]): Edit {
  const cuts = spans.flatMap((s) => [[s.start, s.start + 1], [s.start + 1 + s.text.length, s.end]]);
  const moved = (at: number) => at - cuts.reduce((n, [from, to]) => n + Math.max(0, Math.min(to, at) - from), 0);
  let out = '';
  let at = 0;
  for (const [from, to] of cuts) {
    out += text.slice(at, from);
    at = to;
  }
  return { text: out + text.slice(at), start: moved(start), end: moved(end) };
}

function selectWord({ text, start, end }: Edit): Edit {
  if (start === end) {
    const word = [...text.matchAll(WORD)].find((m) => m.index <= start && start <= m.index + m[0].length);
    return word ? { text, start: word.index, end: word.index + word[0].length } : { text, start, end };
  }
  const selected = text.slice(start, end);
  const from = start + selected.length - selected.trimStart().length;
  return { text, start: from, end: Math.max(from, start + selected.trimEnd().length) };
}

export function toggleMark(text: string, start: number, end: number, style?: MarkStyle, { single = false } = {}): Edit {
  const edit = { text, start, end };
  const parts = parseMarkup(text);
  const current = parts.find((part) => holds(part, edit));
  if (current?.kind === 'mark') {
    const plain = unwrap({ text, start: current.start, end: current.end }, [current]);
    return style && style !== current.style ? wrap(plain, style) : plain;
  }
  const target = clearWord(edit, single);
  return target ? wrap(target, style) : edit;
}

function clearWord(edit: Edit, single: boolean): Edit | undefined {
  const selected = selectWord(edit);
  if (selected.start === selected.end) return;
  const inTheWay = parseMarkup(edit.text).filter((part) =>
    part.kind !== 'text' && ((single && part.kind === 'mark') || overlaps(part, selected)));
  const target = unwrap(selected, inTheWay);
  return MARKUP.test(target.text.slice(target.start, target.end)) ? undefined : target;
}

export function toKatakana(reading: string): string | undefined {
  const kana = reading.trim().normalize('NFKC').replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  return KATAKANA.test(kana) ? kana : undefined;
}

export function markWriting(text: string, start: number, end: number, reading: string, { single = false } = {}): Edit {
  const kana = toKatakana(reading);
  const target = clearWord({ text, start, end }, single);
  if (!kana || !target) return { text, start, end };
  const word = target.text.slice(target.start, target.end);
  const before = `${target.text.slice(0, target.start)}【`;
  return {
    text: `${before}${kana}｜${word}】${target.text.slice(target.end)}`,
    start: before.length,
    end: before.length + kana.length,
  };
}

function wrap({ text, start, end }: Edit, style?: MarkStyle): Edit {
  const selected = text.slice(start, end);
  const word = style === 'kaki' ? toKatakana(selected) ?? selected : selected;
  const [open, close] = BRACKETS[style ?? (KATAKANA.test(word) ? 'kaki' : 'yomi')];
  return { text: text.slice(0, start) + open + word + close + text.slice(end), start: start + 1, end: start + 1 + word.length };
}

export function setMarkAnswer(text: string, markIndex: number, answer: string): string {
  const mark = marksOf(text)[markIndex];
  if (!mark) return text;
  const clean = answer.replace(/[【】［］〔〕\n]/g, '');
  return text.slice(0, mark.start + 1 + mark.text.length) + (clean && `｜${clean}`) + text.slice(mark.end - 1);
}

export function splitInlineCorrection(item: GojiItem): GojiItem {
  const mark = marksOf(item.text).find((m) => m.answer.trim());
  if (!mark) return item;
  const { text } = unwrap({ text: item.text, start: mark.start, end: mark.end }, [mark]);
  return { text, wrong: mark.text.trim(), right: mark.answer.trim() };
}

export function splitInlineAnswer(question: Question): Question {
  const answers = marksOf(question.text).map((m) => m.answer.trim());
  const answer = answers.find(Boolean);
  if (!answer) return question;
  return {
    text: answers.reduce((text, _, i) => setMarkAnswer(text, i, ''), question.text),
    answer: alternatives(question.answer).includes(answer) ? question.answer : answer,
  };
}
