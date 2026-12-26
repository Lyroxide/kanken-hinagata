import { splitInlineAnswer, splitInlineCorrection } from './edit.ts';
import { hasChoices } from './paper.ts';
import type { Paper, Question, YojiChoice } from './paper.ts';

export const headings = {
  yomi: ['問題文', '読み'],
  kaki: ['問題文', '答え'],
  goi: ['意味', '答え', '読み'],
  yojiKaki: ['四字熟語', '空欄の読み'],
  yojiImi: ['意味', '四字熟語', '傍線部の読み', '前半・後半'],
  jukujikun: ['熟語', '読み'],
  onkun: ['熟語', '音読み', '訓読みの語', '訓読み（送りがなを除く）'],
  tairui: ['問題の語', '答え', '読み'],
  koji: ['問題文', '答え'],
  hyogai: ['問題文', '表外の読み'],
  kyotsu: ['一つ目の文', '二つ目の文', '共通の漢字', '読み'],
  goji: ['問題文', '誤字', '正しい漢字'],
};

export type Table = keyof typeof headings;

const columns: Record<Table, string[]> = {
  yomi: ['text', 'answer'],
  kaki: ['text', 'answer'],
  goi: ['meaning', 'answer', 'reading'],
  yojiKaki: ['word', 'reading'],
  yojiImi: ['meaning', 'word', 'reading', 'half'],
  jukujikun: ['word', 'reading'],
  onkun: ['jukugo', 'on', 'kunWord', 'kun'],
  tairui: ['word', 'answer', 'reading'],
  koji: ['text', 'answer'],
  hyogai: ['text', 'answer'],
  kyotsu: ['first', 'second', 'answer', 'reading'],
  goji: ['text', 'wrong', 'right'],
};

export const tables = Object.keys(headings) as Table[];
export const columnOf = (name: Table, field: string) => columns[name].indexOf(field);
export const columnsOf = (name: Table, row: object) =>
  columns[name].map((field): [string, string] => [field, (row as Record<string, string>)[field]]);

export function rowsOf(paper: Paper, name: Table) {
  const group = paper[name] ?? [];
  return Array.isArray(group) ? group : group.items;
}

export function setCell(paper: Paper, name: Table, i: number, field: string, value: string) {
  const rows = rowsOf(paper, name) as object[];
  rows[i] = { ...rows[i], [field]: value };
  if (field !== 'text') return;
  if (name === 'goji') paper.goji![i] = splitInlineCorrection(paper.goji![i]);
  else rows[i] = splitInlineAnswer(rows[i] as Question);
}

export function dummiesOf(paper: Paper, name: Table): (string | YojiChoice)[] {
  return hasChoices(name) ? paper[name]?.dummies ?? [] : [];
}

export const rowRef = (name: Table, i: number) =>
  hasChoices(name) ? `${name}.items.${i}` : `${name}.${i}`;

export const questionRefs = (paper: Paper, names = tables) => [
  ...names.flatMap((name) => rowsOf(paper, name).map((_, i) => rowRef(name, i))),
  ...paper.passages.map((_, i) => `passages.${i}`),
];

export function cellsOf(paper: Paper, name: Table, from: number, to: number): string[][] {
  return rowsOf(paper, name).slice(from, to).map((row) => columnsOf(name, row)
    .map(([field, value]) => field === 'half' ? (value === 'first' ? '前半' : '後半') : value));
}

export function fillRows(paper: Paper, name: Table, offset: number, rows: string[][]) {
  const limit = rowsOf(paper, name).length;
  if (offset < 0 || offset >= limit) return;
  rows.slice(0, limit - offset).forEach(([first, second, third, fourth], row) => {
    const i = offset + row;
    switch (name) {
      case 'yomi':
      case 'kaki':
      case 'koji':
      case 'hyogai': {
        const list = paper[name]!;
        const old = list[i];
        const q = splitInlineAnswer({ text: first, answer: '' });
        const unchanged = second === undefined && first === old.text;
        list[i] = { text: q.text, answer: second?.trim() || q.answer || (unchanged ? old.answer : '') };
        break;
      }
      case 'goi': {
        const q = paper.goi.items[i];
        const answer = second ?? (first === q.meaning ? q.answer : '');
        const reading = third ?? (first === q.meaning && answer === q.answer ? q.reading : '');
        paper.goi.items[i] = { meaning: first, answer, reading };
        break;
      }
      case 'yojiKaki':
      case 'jukujikun': {
        const list = name === 'yojiKaki' ? paper.yojiKaki.items : paper.jukujikun;
        list[i] = { word: first, reading: second ?? (list[i].word === first ? list[i].reading : '') };
        break;
      }
      case 'yojiImi': {
        const q = paper.yojiImi.items[i];
        const half = fourth ? (/^(後|last)/.test(fourth) ? 'last' : 'first') : q.half;
        const word = second ?? (first === q.meaning ? q.word : '');
        const same = first === q.meaning && word === q.word && half === q.half;
        paper.yojiImi.items[i] = { meaning: first, word, reading: third ?? (same ? q.reading : ''), half };
        break;
      }
      case 'onkun': {
        const q = paper.onkun[i];
        const on = second ?? (first === q.jukugo ? q.on : '');
        const kunWord = third ?? (first === q.jukugo ? q.kunWord : '');
        const kun = fourth ?? (first === q.jukugo && kunWord === q.kunWord ? q.kun : '');
        paper.onkun[i] = { jukugo: first, on, kunWord, kun };
        break;
      }
      case 'tairui': {
        const q = paper.tairui.items[i];
        const answer = second ?? (first === q.word ? q.answer : '');
        const reading = third ?? (first === q.word && answer === q.answer ? q.reading : '');
        paper.tairui.items[i] = { word: first, answer, reading };
        break;
      }
      case 'kyotsu': {
        const { items } = paper.kyotsu!;
        const q = items[i];
        const other = second ?? (first === q.first ? q.second : '');
        const same = first === q.first && other === q.second;
        const answer = third ?? (same ? q.answer : '');
        items[i] = { first, second: other, answer, reading: fourth ?? (same && answer === q.answer ? q.reading : '') };
        break;
      }
      case 'goji': {
        const q = paper.goji![i];
        const inline = splitInlineCorrection({ text: first, wrong: '', right: '' });
        const same = first === q.text;
        const wrong = second?.trim() || inline.wrong || (second === undefined && same ? q.wrong : '');
        const right = third?.trim() || inline.right || (third === undefined && same && wrong === q.wrong ? q.right : '');
        paper.goji![i] = { text: inline.text, wrong, right };
        break;
      }
    }
  });
}

export function fillColumns(paper: Paper, name: Table, offset: number, column: number, rows: string[][]) {
  cellsOf(paper, name, offset, offset + rows.length).forEach((existing, i) => {
    const pasted = rows[i];
    if (pasted.some(Boolean)) fillRows(paper, name, offset + i, [existing.toSpliced(column, pasted.length, ...pasted)]);
  });
}

export function previewRows(paper: Paper, name: Table, offset: number, rows: string[][]): string[][] {
  const copy = structuredClone(paper);
  fillRows(copy, name, offset, rows);
  return cellsOf(copy, name, offset, offset + rows.length);
}

export function previewColumns(paper: Paper, name: Table, offset: number, column: number, rows: string[][]): string[][] {
  const copy = structuredClone(paper);
  fillColumns(copy, name, offset, column, rows);
  return cellsOf(copy, name, offset, offset + rows.length);
}

export function overwrites(paper: Paper, name: Table, offset: number, preview: string[][]): boolean[] {
  const existing = cellsOf(paper, name, offset, offset + preview.length);
  return existing.map((cells, row) =>
    cells.some((cell, i) => cell.trim() && columns[name][i] !== 'half' && cell !== preview[row][i]));
}

export function tableText(paper: Paper, name: Table, from: number, to: number): string {
  const quoted = (cell: string) => /["\t\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  return cellsOf(paper, name, from, to).map((cells, i) => [String(from + i + 1), ...cells.map(quoted)].join('\t')).join('\n');
}
