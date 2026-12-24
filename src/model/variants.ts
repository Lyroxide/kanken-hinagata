import type { Problem } from './check.ts';
import { setMarkAnswer } from './edit.ts';
import { isProse, replaceKanji } from './kanji.ts';
import type { KanjiIssue } from './kanji.ts';
import { parseMarkup } from './markup.ts';
import type { Paper } from './paper.ts';

export type Variant = Problem & { kanji: KanjiIssue & { standard: string } };

export const isVariant = (problem: Problem): problem is Variant => !!problem.kanji?.standard && !problem.kanji.intended;

export const variantKey = ({ ref, kanji }: Variant) => `${ref} ${kanji.field} ${kanji.char}`;

export function convertVariant(paper: Paper, { ref, kanji: { field, char, standard } }: Variant) {
  const convert = (text: string) => replaceKanji(text, char, standard);
  const path = ref.split('.');
  const last = path.pop()!;
  const parent = path.reduce<any>((value, key) => value[key], paper);
  const entry = parent[last];
  if (typeof entry === 'string') parent[last] = convert(entry);
  else if (field.startsWith('answer.')) {
    const index = Number(field.slice('answer.'.length));
    const mark = parseMarkup(entry.body).filter((part) => part.kind === 'mark')[index];
    if (mark) entry.body = setMarkAnswer(entry.body, index, convert(mark.answer));
  } else entry[field] = isProse(field) ? convertShown(entry[field], convert) : convert(entry[field]);
}

function convertShown(source: string, convert: (text: string) => string): string {
  let out = '';
  let at = 0;
  for (const { kind, text, start } of parseMarkup(source)) {
    const from = kind === 'text' ? start : start + 1;
    out += source.slice(at, from) + convert(text);
    at = from + text.length;
  }
  return out + source.slice(at);
}
