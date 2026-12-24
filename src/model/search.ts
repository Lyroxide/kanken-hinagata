import { inlineText } from './inline.ts';
import { isProse, standardForm } from './kanji.ts';
import { parseMarkup } from './markup.ts';
import type { Paper } from './paper.ts';
import { columnsOf, dummiesOf, rowRef, rowsOf, tables } from './table.ts';

export interface Hit {
  ref: string;
  field: string;
  text: string;
  start: number;
  end: number;
  ruby?: string;
}

interface Folded {
  chars: string[];
  spans: { start: number; end: number }[];
}

function fold(text: string): Folded {
  const folded: Folded = { chars: [], spans: [] };
  for (const { 0: grapheme, index } of text.matchAll(/.\p{M}*/gsu)) {
    if (!grapheme.trim()) continue;
    const plain = /\p{Script=Han}/u.test(grapheme) ? standardForm(grapheme) : grapheme.normalize('NFKC').toLowerCase()
      .replace(/[ァ-ヶ]/g, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60));
    for (const char of plain) {
      folded.chars.push(char);
      folded.spans.push({ start: index, end: index + grapheme.length });
    }
  }
  return folded;
}

function* matches({ chars, spans }: Folded, word: string[]) {
  for (let i = 0; i + word.length <= chars.length; i++) {
    if (!word.every((char, j) => chars[i + j] === char)) continue;
    yield { start: spans[i].start, end: spans[i + word.length - 1].end };
    i += word.length - 1;
  }
}

function* fieldsOf(paper: Paper): Generator<Pick<Hit, 'ref' | 'field' | 'text'>> {
  for (const [field, text] of Object.entries(paper.meta)) yield { ref: `meta.${field}`, field, text };
  for (const name of tables) {
    for (const [i, row] of rowsOf(paper, name).entries()) {
      for (const [field, text] of columnsOf(name, row)) if (field !== 'half') yield { ref: rowRef(name, i), field, text };
    }
    for (const [i, dummy] of dummiesOf(paper, name).entries()) {
      yield { ref: `${name}.dummies.${i}`, ...(typeof dummy === 'string' ? { field: 'reading', text: dummy } : { field: 'word', text: dummy.word }) };
    }
  }
  for (const [i, { source, body }] of paper.passages.entries()) {
    const ref = `passages.${i}`;
    yield { ref, field: 'source', text: source };
    yield { ref, field: 'body', text: body };
    const marks = parseMarkup(body).filter((part) => part.kind === 'mark');
    for (const [n, { answer }] of marks.entries()) yield { ref, field: `answer.${n}`, text: answer };
  }
}

export function searchPaper(paper: Paper, query: string): Hit[] {
  const word = fold(query).chars;
  if (!word.length) return [];
  const hits: Hit[] = [];
  for (const { ref, field, text: source } of fieldsOf(paper)) {
    const { text, annotations } = isProse(field) ? inlineText(source) : { text: source, annotations: [] };
    for (const range of matches(fold(text), word)) hits.push({ ref, field, text, ...range });
    for (const { part, start, end } of annotations) {
      if (part.kind === 'ruby' && !matches(fold(part.ruby), word).next().done) hits.push({ ref, field, text, start, end, ruby: part.ruby });
    }
  }
  return hits;
}
