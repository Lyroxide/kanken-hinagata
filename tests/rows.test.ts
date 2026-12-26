import { expect, test } from 'vitest';
import { emptyPaper } from '../src/model/paper.ts';
import { insertionOutsideRuns, moveOne } from '../src/model/rows.ts';
import { setCell } from '../src/model/table.ts';

const moved = (row: number, destination: number) => {
  const newIndexOf = moveOne(row, destination);
  const order: string[] = [];
  [...'アイウエオ'].forEach((letter, i) => { order[newIndexOf(i)] = letter; });
  return order.join('');
};

test('moves one row and closes the gap it leaves', () => {
  expect(moved(1, 3)).toBe('アウエイオ');
  expect(moved(3, 0)).toBe('エアイウオ');
  expect(moved(2, 2)).toBe('アイウエオ');
});

test('a row from outside a run lands on its nearer side, its own members anywhere', () => {
  const runs = [{ start: 4, end: 7 }];
  expect([3, 4, 5, 6, 7, 8, 9].map((insertBefore) => insertionOutsideRuns(0, insertBefore, runs))).toEqual([3, 4, 4, 4, 8, 8, 9]);
  expect([4, 5, 6, 7, 8].map((insertBefore) => insertionOutsideRuns(5, insertBefore, runs))).toEqual([4, 5, 6, 7, 8]);
});

test('sets one field of a question in any table', () => {
  const paper = emptyPaper();
  setCell(paper, 'yomi', 2, 'answer', 'あさ');
  setCell(paper, 'yomi', 2, 'text', '［朝］が来る。');
  expect(paper.yomi[2]).toEqual({ text: '［朝］が来る。', answer: 'あさ' });
  setCell(paper, 'tairui', 1, 'reading', 'ゆうがた');
  expect(paper.tairui.items[1]).toEqual({ word: '', answer: '', reading: 'ゆうがた' });
});

test('an answer written inside a sentence moves to its own field', () => {
  const paper = emptyPaper('jun1');
  setCell(paper, 'kaki', 0, 'text', '【アサ｜朝】が来る。');
  expect(paper.kaki[0]).toEqual({ text: '【アサ】が来る。', answer: '朝' });
  setCell(paper, 'goji', 0, 'text', '【浅｜朝】が来る。');
  expect(paper.goji[0]).toEqual({ text: '浅が来る。', wrong: '浅', right: '朝' });
});
