/**
 * Inline markup of question sentences and passages:
 *   【カタカナ｜正解】  書き取り, side line, set in gothic
 *   ［漢字｜よみ］      読み, side line (wavy in ㈨)
 *   〔漢字／よみ〕      furigana, not a question
 * The ｜answer part is optional: ㈠㈡㈧ keep the answer in its own field.
 * Brackets that do not form one of these are ordinary text.
 */
export type MarkStyle = 'kaki' | 'yomi';

interface Span {
  text: string;
  start: number;
  end: number;
}

export type Segment =
  | (Span & { kind: 'text' })
  | (Span & { kind: 'ruby'; ruby: string })
  | (Span & { kind: 'mark'; style: MarkStyle; answer: string });

const TOKEN = /【([^【】［］〔〕｜|\n]+)(?:[｜|]([^【】［］〔〕\n]*))?】|［([^【】［］〔〕｜|\n]+)(?:[｜|]([^【】［］〔〕\n]*))?］|〔([^【】［］〔〕／/\n]+)[／/]([^【】［］〔〕\n]+)〕/g;
const KATAKANA_RUN = /[ァ-ヺー]+/g;

export function parseMarkup(source: string): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  const plain = (end: number) => {
    if (end > at) out.push({ kind: 'text', text: source.slice(at, end), start: at, end });
  };
  for (const m of source.matchAll(TOKEN)) {
    const [whole, kaki, kakiAnswer, yomi, yomiAnswer, base, ruby] = m;
    plain(m.index);
    const span = { start: m.index, end: m.index + whole.length };
    if (base !== undefined) out.push({ kind: 'ruby', text: base, ruby, ...span });
    else if (kaki !== undefined) out.push({ kind: 'mark', style: 'kaki', text: kaki, answer: kakiAnswer ?? '', ...span });
    else out.push({ kind: 'mark', style: 'yomi', text: yomi, answer: yomiAnswer ?? '', ...span });
    at = span.end;
  }
  plain(source.length);
  return out;
}

/**
 * The segments of a ㈠㈡㈧ question, whose mark is of a known style whatever the bracket.
 * A 書き取り sentence without a mark but with a single run of katakana is marked there.
 */
export function parseQuestion(source: string, style: MarkStyle): Segment[] {
  const segments = parseMarkup(source).map((s) => (s.kind === 'mark' ? { ...s, style } : s));
  if (style === 'yomi' || segments.some((s) => s.kind === 'mark')) return segments;
  const runs = segments.flatMap((s) => (s.kind === 'text' ? [...s.text.matchAll(KATAKANA_RUN)].map((m) => s.start + m.index) : []));
  if (runs.length !== 1) return segments;
  return segments.flatMap((s): Segment[] => {
    if (s.kind !== 'text' || runs[0] < s.start || runs[0] >= s.end) return [s];
    const from = runs[0] - s.start;
    const word = s.text.slice(from).match(KATAKANA_RUN)![0];
    const to = from + word.length;
    const part = (a: number, b: number) => ({ text: s.text.slice(a, b), start: s.start + a, end: s.start + b });
    const parts: Segment[] = [
      { kind: 'text', ...part(0, from) },
      { kind: 'mark', style, answer: '', ...part(from, to) },
      { kind: 'text', ...part(to, s.text.length) },
    ];
    return parts.filter((p) => p.text);
  });
}

export type SentenceWithBlank = string;
export const BLANK = /[（(][\s0-9０-９]*[）)]/g;

export function alternatives(answer: string): string[] {
  return answer.split(/[／/]/).map((s) => s.trim()).filter(Boolean);
}
