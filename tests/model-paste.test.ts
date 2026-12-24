import { expect, test } from 'vitest';
import { parseColumns, parseRows } from '../src/model/paste.ts';

test('a single value is pasted as usual', () => {
  for (const text of ['', ' \n', '春の宵', '1. 春の宵', '春の宵\r\n', '"春の宵"']) expect(parseRows(text)).toBeNull();
});

test('rows and cells, blank lines ignored', () => {
  expect(parseRows('春の宵\tよい\r\n\r\n夏の朝\t\n')).toEqual([['春の宵', 'よい'], ['夏の朝', '']]);
  expect(parseRows('春の宵\n　夏の朝　')).toEqual([['春の宵'], ['夏の朝']]);
  expect(parseRows('春の宵\tよい')).toEqual([['春の宵', 'よい']]);
});

test('a column keeps its blank cells, but not those at the end', () => {
  expect(parseColumns('あ\n\nう\n\n')).toEqual([['あ'], [''], ['う']]);
  expect(parseColumns('1\tあ\n2\t\n3\tう')).toEqual([['あ'], [''], ['う']]);
  expect(parseColumns('\n\n')).toBeNull();
});

test('quoted cells of a spreadsheet', () => {
  expect(parseRows('"春の\n宵"\t"彼は""春""と\t言う"\n"夏"は来ぬ\t"')).toEqual([['春の宵', '彼は"春"と\t言う'], ['"夏"は来ぬ', '"']]);
});

test('question numbers are dropped in whatever form', () => {
  const plain = [['春の宵'], ['夏の朝'], ['秋の暮']];
  for (const number of ['1.', '1．', '1)', '１）', '1、', '(1)', '（１）', '1 ', '１　', '1', '１', '①', '⑴ ', '⒈', '問1 ', '問１．']) {
    const digit = (n: number) =>
      number.replace(/[1１①⑴⒈]/, (c) => String.fromCodePoint(c.codePointAt(0)! + n));
    expect(parseRows(plain.map(([text], i) => digit(i) + text).join('\n')), number).toEqual(plain);
  }
  expect(parseRows('21. 春\n22. 夏\n\n23.\n24. 冬')).toEqual([['春'], ['夏'], [''], ['冬']]);
  expect(parseRows('1 春\n2 夏\n1 秋\n2 冬')).toEqual([['春'], ['夏'], ['秋'], ['冬']]);
});

test('a column of numbers is dropped', () => {
  expect(parseRows('1\t春の宵\tよい\n2\t夏の朝\tあさ')).toEqual([['春の宵', 'よい'], ['夏の朝', 'あさ']]);
  expect(parseRows('1\t春の宵\n\t夏の朝\n3\t')).toEqual([['春の宵'], ['夏の朝'], ['']]);
});

test('digits of the sentences stay', () => {
  for (const rows of [
    [['3人の客'], ['2人の客']],
    [['1.5倍になる'], ['2.5倍になる']],
    [['2024 年の春'], ['2025 年の夏']],
    [['1、2、3と数える'], ['春の宵']],
    [['①の図を見る'], ['春の宵'], ['夏の朝']],
    [['100 円の茶'], ['80 円の菓子']],
    [['1本の松'], ['2本の杉']],
  ]) expect(parseRows(rows.map((row) => row.join('\t')).join('\n'))).toEqual(rows);
});
