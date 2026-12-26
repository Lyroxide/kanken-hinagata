import { kanaNumbers, passageMarks } from './answers.ts';
import { boxChoices, boxEntries, graphemes, splitYoji, yojiHalf } from './choices.ts';
import type { BoxChoice } from './choices.ts';
import { fieldNames, kanjiIn, levelOf, standardForm } from './kanji.ts';
import { alternatives, parseMarkup, parseQuestion } from './markup.ts';
import type { Segment } from './markup.ts';
import { choiceBoxesOf, defaultTitle, isJun1 } from './paper.ts';
import type { ChoiceBox, Paper } from './paper.ts';

interface Span {
  field: string;
  start: number;
  end: number;
}

export interface Place extends Span {
  ref: string;
  label: string;
  otherSpans?: Span[];
}

export interface SavedPlace extends Place {
  paper: Paper;
}

export type Overlap = {
  message: string;
  places: Place[];
  mentions: Place[];
} & ({ kind: 'question' | 'choice' | 'kanji' | 'clue' } | { kind: 'saved'; saved: SavedPlace[] });

type Role = 'answer' | 'target' | 'given' | 'text' | 'ruby';
type Locations = Map<string, Place>;
type Prompts = Map<string, { text: string; locations: Locations }>;
type Glyphs = Map<string, Record<Role, Locations>>;
interface Fragment {
  at: Place;
  text: string;
}
type Fragments = Map<string, Fragment[]>;
type PromptMark = Pick<Place, 'start' | 'end' | 'label'> & { answers: string[] };

export const fixedKanji = [
  '問題級氏名模試験検定日解答現代仮遣別紙案用書一次傍線部分読記音訓二漢字国三意味的確表語後選四熟入適切説',
  '問題級氏名解答欄間違設番号確認五次熟字訓当読記六語音義送注意例健勝七対類後中選漢一度使八故事成諺部分九文章傍線直波',
];

export const fixedKanjiJun1 = [
  '問題準級氏名模試験検定日解答現代仮遣別紙案用書一次傍線部分読記音訓二常漢字表外三熟語義送注意例健勝四各組文共通入後選五',
  '問題準級氏名解答欄間違設番号確認六次各文使同音訓漢字一上誤下正記七四熟語入適切後選二説意味傍線部分読八対義類中度九故事成諺十章直波',
];

const ASKS_JOUYOU = /^(?:hyogai|kyotsu)\./;

function location(ref: string, field: string, label: string, start = 0, end = start): Place {
  return { ref, field, label, start, end };
}

function promptKey(text: string) {
  return text.normalize('NFKC').replace(/[\s\p{P}\p{Variation_Selector}]/gu, '')
    .replace(/\p{Script=Han}/gu, standardForm);
}

export function wordKey(text: string) {
  return promptKey(text).replace(/[ァ-ヶ]/g, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60));
}

function keepFirstSpan(list: Locations, id: string, place: Place) {
  const found = list.get(id);
  if (!found) list.set(id, place);
  else if (found.field === place.field && place.start <= found.end && place.end >= found.start) {
    list.set(id, { ...found, start: Math.min(found.start, place.start), end: Math.max(found.end, place.end) });
  }
}

function collectSpans(list: Locations, id: string, place: Place) {
  const found = list.get(id);
  if (!found) {
    list.set(id, place);
    return;
  }
  const elsewhere = ({ field }: Span) => Number(field !== found.field);
  const spans: Span[] = [];
  for (const { field, start, end } of [found, ...found.otherSpans ?? [], place].sort((a, b) => elsewhere(a) - elsewhere(b) || a.start - b.start)) {
    const last = spans.at(-1);
    if (last?.field === field && start <= last.end) last.end = Math.max(last.end, end);
    else spans.push({ field, start, end });
  }
  const [first, ...otherSpans] = spans;
  list.set(id, { ...found, ...first, otherSpans: otherSpans.length ? otherSpans : undefined });
}

function comparePrompts(prompts: Prompts): Overlap[] {
  const results: Overlap[] = [];
  const seen = new Set<string>();
  for (const { text, locations } of prompts.values()) {
    if (locations.size < 2) continue;
    const group = [...locations.keys()].join(',');
    if (seen.has(group)) continue;
    seen.add(group);
    const words = graphemes(text.trim().slice(0, 80));
    const excerpt = words.length > 18 ? words.slice(0, 17).join('') + '…' : words.join('');
    results.push({ kind: 'question', message: `問題「${excerpt}」が重複しています`, places: [...locations.values()], mentions: [] });
  }
  return results;
}

const boxTitles: Record<ChoiceBox, string> = {
  goi: '語選択 ', yojiKaki: '四字 問1・', yojiImi: '四字 問2・', tairui: '対義語・類義語 ', kyotsu: '共通の漢字 ',
};

function choicePlace(paper: Paper, name: ChoiceBox, { ref, word }: BoxChoice): Place {
  const [, list, i] = ref.split('.');
  const entry = paper[name]![list as 'items' | 'dummies'][Number(i)];
  const text = typeof entry === 'string' ? entry : 'half' in entry ? entry.word : entry.reading;
  return location(ref, name === 'yojiImi' ? 'word' : 'reading', `${boxTitles[name]}${list === 'dummies' ? '追加' : ''}${Number(i) + 1}番`, text.indexOf(word));
}

function compareChoices(paper: Paper): Overlap[] {
  return choiceBoxesOf(paper).flatMap((name) => {
    const groups = new Map<string, { words: Set<string>; places: Locations }>();
    for (const choice of boxEntries(paper, name)) {
      const { ref, word } = choice;
      const key = wordKey(word);
      const group = groups.get(key) ?? { words: new Set(), places: new Map() };
      const place = choicePlace(paper, name, choice);
      group.words.add(word);
      if (!group.places.has(ref)) group.places.set(ref, { ...place, end: place.start + word.length });
      groups.set(key, group);
    }
    return [...groups.values()].filter(({ places }) => places.size > 1).map(({ words, places }): Overlap => ({
      kind: 'choice', message: `選択肢「${[...words].join('」「')}」が重複しています`, places: [...places.values()], mentions: [],
    }));
  });
}

function questionForms(shown: string, at: Place, marks: PromptMark[], add: (text: string, place: Place) => void) {
  const sentences = at.field === 'body' && marks.length ? shown.matchAll(/[^。！？\n]+[。！？]?/gu) : [{ 0: shown, index: 0 }];
  let next = 0;
  for (const { 0: text, index: start } of sentences) {
    const end = start + text.length;
    const first = next;
    while (next < marks.length && marks[next].start < end) next++;
    if (marks.length && next === first) continue;
    const place = { ...at, start, end, label: marks[first]?.label ?? at.label };
    if (!/^[ァ-ヺー]+$/.test(promptKey(text))) add(text, place);
    const writes = marks.slice(first, next).filter((m) => m.answers.length);
    if (!writes.length) continue;
    if (writes.length === 1) {
      const [mark] = writes;
      for (const answer of mark.answers) {
        add(shown.slice(start, mark.start) + answer + shown.slice(mark.end, end), place);
      }
    } else {
      let offset = start;
      let restored = '';
      for (const mark of writes) {
        restored += shown.slice(offset, mark.start) + mark.answers[0];
        offset = mark.end;
      }
      add(restored + shown.slice(offset, end), place);
    }
  }
}

function matchWord({ text, at }: Fragment, word: string[]): Place | undefined {
  const chars = graphemes(text);
  let offset = at.start;
  for (let i = 0; i <= chars.length - word.length; i++) {
    if (word.every((ch, j) => standardForm(chars[i + j]) === ch)) {
      return { ...at, start: offset, end: offset + chars.slice(i, i + word.length).join('').length };
    }
    offset += chars[i].length;
  }
}

function fullAnswer(id: string, links: Locations, fragments: Fragments) {
  const matches: Locations = new Map();
  let answer: Place | undefined;
  let complete: string | undefined;
  for (const { text, at } of fragments.get(id) ?? []) {
    for (const spelling of alternatives(text)) {
      const word = graphemes(spelling).map(standardForm);
      if (word.length < 2 || word.length > 32) continue;
      for (const key of links.keys()) {
        if (matches.has(key)) continue;
        for (const printed of fragments.get(key) ?? []) {
          const match = matchWord(printed, word);
          if (!match) continue;
          if (!complete) {
            const start = at.start + text.indexOf(spelling);
            complete = spelling;
            answer = { ...at, start, end: start + spelling.length };
          }
          matches.set(key, match);
          break;
        }
      }
    }
  }
  if (!answer) return;
  for (const [key, place] of links) if (!matches.has(key)) matches.set(key, place);
  return { complete, places: new Map([['answer', answer]]), mentions: matches };
}

function compareGlyphs(glyphs: Glyphs, fragments: Fragments, paper: Paper) {
  const { meta } = paper;
  const jun1 = isJun1(paper);
  const [first, second] = jun1 ? fixedKanjiJun1 : fixedKanji;
  const fixed = [first + (meta.date.trim() ? '' : '年月') + (meta.title.trim() ? '' : defaultTitle(paper)), second];
  interface Group {
    chars: string[];
    places: Locations;
    mentions: Locations;
    sheets: Set<number>;
    priority: number;
    complete?: string;
  }
  const groups = new Map<string, Group>();
  const group = (id: string, char: string, priority: number): Group => {
    const result: Group = groups.get(id) ?? { chars: [], places: new Map(), mentions: new Map(), sheets: new Set(), priority };
    result.chars.push(char);
    result.priority = Math.max(result.priority, priority, levelOf(char) === 'jouyou' ? 0 : 2);
    groups.set(id, result);
    return result;
  };
  const expectsRepeatsOf = (char: string) => jun1 && levelOf(char) === 'jouyou';
  for (const [char, { answer, target, given, text, ruby }] of glyphs) {
    const repeatsExpected = expectsRepeatsOf(char);
    for (const [type, all] of [['answer', answer], ['target', target]] as const) {
      const same = repeatsExpected ? new Map([...all].filter(([key]) => ASKS_JOUYOU.test(key))) : all;
      if (same.size < 2) continue;
      const repeated = group(`${type}:${[...same.keys()].join(',')}`, char, 2);
      for (const [key, place] of same) collectSpans(repeated.places, key, place);
    }
    const sheets = fixed.flatMap((chars, i) => chars.includes(char) ? [i + 1] : []);
    if (answer.size && (target.size || given.size || text.size || ruby.size || sheets.length)) {
      for (const [id, place] of answer) {
        const clue = group('clue:' + id, char, target.size ? 3 : 1);
        collectSpans(clue.places, 'answer', place);
        for (const printed of [target, given, ruby, text]) for (const [key, hit] of printed) collectSpans(clue.mentions, key, hit);
        for (const page of sheets) clue.sheets.add(page);
      }
    }
    if (repeatsExpected && ![...target.keys()].some((key) => ASKS_JOUYOU.test(key))) continue;
    if (target.size && ruby.size) {
      const note = group('ruby:' + [...target.keys()].join(','), char, 2);
      for (const [key, hit] of target) collectSpans(note.places, key, hit);
      for (const [key, hit] of ruby) collectSpans(note.mentions, key, hit);
    } else if (!repeatsExpected && target.size === 1 && !answer.size && (text.size || given.size)) {
      const [id, place] = target.entries().next().value!;
      const others = [...given, ...text].filter(([, hit]) => hit.ref !== place.ref || place.field === 'body');
      if (!others.length) continue;
      const note = group('repeat:' + id, char, 0);
      collectSpans(note.places, id, place);
      for (const [key, hit] of others) collectSpans(note.mentions, key, hit);
    }
  }
  for (const [id, group] of groups) {
    if (!id.startsWith('clue:')) continue;
    const full = fullAnswer(id, group.mentions, fragments);
    if (full) Object.assign(group, full, { priority: 4 });
    else if (group.chars.every(expectsRepeatsOf)) groups.delete(id);
  }
  const warnings: Overlap[] = [];
  for (const [id, group] of [...groups].sort((a, b) => b[1].priority - a[1].priority)) {
    const { chars, sheets, complete } = group;
    const letters = `「${chars.join('」「')}」`;
    const found = { places: [...group.places.values()], mentions: [...group.mentions.values()] };
    if (id.startsWith('clue:')) {
      const where = sheets.size ? `（${[...sheets].sort().join('・')}枚目の固定文を含む）` : '';
      const message = complete ? `答え「${complete}」が問題用紙に出ています` : `答えの${letters}が問題用紙にもあります${where}`;
      warnings.push({ kind: 'clue', message, ...found });
    } else if (id.startsWith('ruby:')) {
      const message = `出題漢字${letters}に別の箇所でふりがなが付いています`;
      warnings.push({ kind: 'clue', message, ...found });
    } else if (id.startsWith('repeat:')) {
      const message = `出題漢字${letters}が別の箇所にもあります`;
      warnings.push({ kind: 'kanji', message, ...found });
    } else {
      warnings.push({ kind: 'kanji', message: `出題漢字${letters}が重複しています`, ...found });
    }
  }
  return warnings;
}

export function checkOverlaps(paper: Paper): Overlap[] {
  const prompts: Prompts = new Map();
  const glyphs: Glyphs = new Map();
  const fragments: Fragments = new Map();
  const prompt = (text: string, at: Place) => {
    const key = promptKey(text);
    if (!key) return;
    const list = prompts.get(key) ?? { text, locations: new Map() };
    const owner = at.field === 'body' ? `${at.ref}:${at.start}` : at.ref;
    if (!list.locations.has(owner)) list.locations.set(owner, { ...at, end: at.end || at.start + text.length });
    prompts.set(key, list);
  };
  const index = (role: Role, value: string, at: Place, owner = at.ref) => {
    if (!value) return;
    const id = role === 'answer' ? 'clue:' + owner : owner;
    if (at.end <= at.start) {
      const pieces = fragments.get(id) ?? [];
      pieces.push({ text: value, at });
      fragments.set(id, pieces);
    }
    for (const { 0: char, index } of kanjiIn(value)) {
      const key = standardForm(char);
      let entry = glyphs.get(key);
      if (!entry) {
        entry = { answer: new Map(), target: new Map(), given: new Map(), text: new Map(), ruby: new Map() };
        glyphs.set(key, entry);
      }
      const start = at.start + index;
      keepFirstSpan(entry[role], owner, at.end > at.start ? at : { ...at, start, end: start + char.length });
    }
  };
  const answer = (text: string, ref: string, label: string) =>
    index('answer', text, location(ref, 'answer', label + ' 答え'));

  const marks = passageMarks(paper.passages);
  const prose = (parts: Segment[], at: Place, solution = '', passage?: number) => {
    const local = passage === undefined ? [] : marks.filter((m) => m.passage === passage);
    const marked: PromptMark[] = [];
    let shown = '';
    for (const part of parts) {
      const pos = { ...at, start: shown.length, end: shown.length };
      shown += part.text;
      if (part.kind === 'mark' && (at.field === 'text' || at.field === 'body')) {
        const number = marked.length;
        const mark = local[number];
        const owner = mark ? `${at.ref}:${number}` : at.ref;
        if (mark) {
          const tag = mark.style === 'kaki' ? `書き取り${mark.number}` : `読み${kanaNumbers[mark.number - 1] ?? mark.number}`;
          pos.label = `${at.label} ${tag}`;
          if (mark.style === 'kaki') index('answer', mark.answer, location(at.ref, `answer.${number}`, pos.label + ' 答え'), owner);
        }
        index(part.style === 'yomi' ? 'target' : 'text', part.text, pos, owner);
        const answers = part.style === 'kaki' ? alternatives(mark ? mark.answer : solution) : [];
        marked.push({ start: pos.start, end: shown.length, label: pos.label, answers });
      } else {
        const ruby = part.kind === 'ruby' && !!part.ruby.trim();
        index(ruby ? 'ruby' : 'text', part.text, pos, `${at.ref}:${at.field}`);
        if (ruby) {
          index('text', part.ruby, { ...pos, end: shown.length, label: at.label + ' ふりがな' }, at.ref + ':' + at.field + ':ruby');
        }
      }
    }
    fragments.set(`${at.ref}:${at.field}`, [{ text: shown, at }]);
    if (at.field !== 'source') questionForms(shown, at, marked, prompt);
  };

  for (const [field, value] of Object.entries(paper.meta)) {
    const ref = 'meta.' + field;
    const printed = field === 'title' ? value.trimEnd().replace(/(?:試験問題|標準解答)$/, '') : value;
    index('text', printed, location(ref, field, fieldNames[field]));
  }
  for (const [group, title] of [['yomi', '読み'], ['hyogai', '表外の読み'], ['kaki', '書き取り'], ['koji', '故事']] as const) {
    const reading = group === 'yomi' || group === 'hyogai';
    paper[group]?.forEach((q, i) => {
      const ref = `${group}.${i}`;
      const label = `${title} ${i + 1}番`;
      prose(parseQuestion(q.text, reading ? 'yomi' : 'kaki'), location(ref, 'text', label), q.answer);
      if (!reading) answer(q.answer, ref, label);
    });
  }
  paper.goi.items.forEach((q, i) => {
    const ref = `goi.items.${i}`;
    const label = `語選択 ${i + 1}番`;
    prose(parseMarkup(q.meaning), location(ref, 'meaning', label + ' 意味'));
    answer(q.answer, ref, label);
  });
  paper.yojiKaki.items.forEach((q, i) => {
    const ref = `yojiKaki.items.${i}`;
    const label = `四字 問1・${i + 1}番`;
    for (const [n, word] of alternatives(q.word).entries()) {
      const [first, last] = splitYoji(word);
      const blank = yojiHalf(i) === 'first';
      const start = q.word.indexOf(word);
      prompt(word, location(ref, 'word', label, 0, q.word.length));
      index('answer', blank ? first : last, location(ref, 'word', label + ' 答え', start + (blank ? 0 : first.length)));
      if (!n) index('given', blank ? last : first, location(ref, 'word', label + ' 問題', start + (blank ? first.length : 0)));
    }
  });
  paper.yojiImi.items.forEach((q, i) =>
    prose(parseMarkup(q.meaning), location(`yojiImi.items.${i}`, 'meaning', `四字 問2・${i + 1}番 意味`)));
  for (const choice of boxChoices(paper, 'yojiImi')) {
    const { word, ref, half } = choice;
    const at = choicePlace(paper, 'yojiImi', choice);
    if (ref.includes('dummies')) index('given', word, at);
    else {
      const [first, last] = splitYoji(word);
      index(half === 'first' ? 'target' : 'given', first, at);
      index(half === 'last' ? 'target' : 'given', last, location(ref, 'word', at.label, at.start + first.length));
      fragments.set(ref, [{ text: word, at }]);
      prompt(word, at);
    }
  }
  for (const group of ['goi', 'yojiKaki', 'tairui', 'kyotsu'] as const) {
    if (!paper[group]) continue;
    for (const choice of boxChoices(paper, group)) {
      const place = choicePlace(paper, group, choice);
      index('text', choice.word, { ...place, label: place.label + ' 選択肢' });
    }
  }
  paper.jukujikun.forEach(({ word }, i) => {
    const at = location(`jukujikun.${i}`, 'word', `熟字訓 ${i + 1}番`);
    prompt(word, at);
    index('target', word, at);
  });
  paper.onkun.forEach((q, i) => {
    const ref = `onkun.${i}`;
    const label = `音訓 ${kanaNumbers[i]}`;
    for (const field of ['jukugo', 'kunWord'] as const) {
      const at = location(ref, field, label + (field === 'jukugo' ? ' 音' : ' 訓'));
      index('target', q[field], at);
      if (q[field]) prompt(q[field], at);
    }
  });
  paper.tairui.items.forEach((q, i) => {
    const ref = `tairui.items.${i}`;
    const label = `${i < 5 ? '対義語' : '類義語'} ${i + 1}番`;
    const at = location(ref, 'word', label);
    prompt(q.word, at);
    index('given', q.word, at);
    answer(q.answer, ref, label);
  });
  paper.kyotsu?.items.forEach((q, i) => {
    const ref = `kyotsu.items.${i}`;
    const label = `共通の漢字 ${i + 1}番`;
    for (const field of ['first', 'second'] as const) prose(parseMarkup(q[field]), location(ref, field, label));
    answer(q.answer, ref, label);
  });
  paper.goji?.forEach((q, i) => {
    const ref = `goji.${i}`;
    const label = `誤字訂正 ${i + 1}番`;
    prose(parseMarkup(q.text), location(ref, 'text', label));
    index('answer', q.right, location(ref, 'right', label + ' 答え'));
  });
  paper.passages.forEach((p, i) => {
    const ref = `passages.${i}`;
    const label = `文章${String.fromCharCode(65 + i)}`;
    prose(parseMarkup(p.body), location(ref, 'body', label), '', i);
    prose(parseMarkup(p.source), location(ref, 'source', label + ' 出典'));
  });

  return [...comparePrompts(prompts), ...compareChoices(paper), ...compareGlyphs(glyphs, fragments, paper)];
}
