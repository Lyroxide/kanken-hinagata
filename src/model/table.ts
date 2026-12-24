import { splitInlineAnswer, splitInlineCorrection } from './edit.ts';
import { hasChoices } from './paper.ts';
import type { Paper } from './paper.ts';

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

export function rowsOf(paper: Paper, name: Table) {
  const group = paper[name] ?? [];
  return Array.isArray(group) ? group : group.items;
}

export const rowRef = (name: Table, i: number) =>
  hasChoices(name) ? `${name}.items.${i}` : `${name}.${i}`;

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

export function previewRows(paper: Paper, name: Table, offset: number, rows: string[][]): string[][] {
  const copy = structuredClone(paper);
  fillRows(copy, name, offset, rows);
  const end = offset + rows.length;
  switch (name) {
    case 'yomi': case 'kaki': case 'koji': case 'hyogai':
      return copy[name]!.slice(offset, end).map((q) => [q.text, q.answer]);
    case 'goi': return copy.goi.items.slice(offset, end).map((q) => [q.meaning, q.answer, q.reading]);
    case 'yojiKaki': return copy.yojiKaki.items.slice(offset, end).map((q) => [q.word, q.reading]);
    case 'yojiImi': return copy.yojiImi.items.slice(offset, end)
      .map((q) => [q.meaning, q.word, q.reading, q.half === 'first' ? '前半' : '後半']);
    case 'jukujikun': return copy.jukujikun.slice(offset, end).map((q) => [q.word, q.reading]);
    case 'onkun': return copy.onkun.slice(offset, end).map((q) => [q.jukugo, q.on, q.kunWord, q.kun]);
    case 'tairui': return copy.tairui.items.slice(offset, end).map((q) => [q.word, q.answer, q.reading]);
    case 'kyotsu': return copy.kyotsu!.items.slice(offset, end).map((q) => [q.first, q.second, q.answer, q.reading]);
    case 'goji': return copy.goji!.slice(offset, end).map((q) => [q.text, q.wrong, q.right]);
  }
}
