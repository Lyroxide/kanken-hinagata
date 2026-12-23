import { expect, test } from 'vitest';
import { referencePaper } from './reference.ts';
import { fillRows, previewRows } from '../src/model/table.ts';
import type { Table } from '../src/model/table.ts';

test('pasted prompts never inherit stale answers or choices from the demo', () => {
  const changed = '新しい問い';
  const fixtures: [Table, string[]][] = [
    ['yomi', [changed, '']], ['kaki', [changed, '']], ['koji', [changed, '']],
    ['goi', [changed, '', '']], ['tairui', [changed, '', '']],
    ['yojiKaki', [changed, '']], ['yojiImi', [changed, '', '', '前半']],
    ['onkun', [changed, '', '', '']], ['jukujikun', [changed, '']],
  ];
  for (const [table, expected] of fixtures) {
    expect(previewRows(referencePaper, table, 0, [[changed]])).toEqual([expected]);
  }
  expect(referencePaper.goi.items[0].answer).toBe('待宵');
});

test('preview accounts for inline solutions and does not replace unchanged dependent values', () => {
  const paper = structuredClone(referencePaper);
  const entries = [['［日向｜ひなた］に出る。'], ['新しい［風］。', 'かぜ']];
  expect(previewRows(paper, 'yomi', 29, entries)).toEqual([['［日向］に出る。', 'ひなた']]);
  fillRows(paper, 'yomi', 29, entries);
  expect(paper.yomi).toHaveLength(30);
  expect(paper.yomi[29]).toEqual({ text: '［日向］に出る。', answer: 'ひなた' });
  expect(previewRows(paper, 'yomi', 29, [['［日向］に出る。']])[0][1]).toBe('ひなた');
  expect(previewRows(paper, 'yomi', 29, [['［日向］に出る。', '']])[0][1]).toBe('');
  expect(previewRows(paper, 'yomi', 0, [['［雪｜ゆき］', ''], ['［雲｜くも］', '']]))
    .toEqual([['［雪］', 'ゆき'], ['［雲］', 'くも']]);
  expect(previewRows(paper, 'yomi', 0, [['［空｜そら］', 'から']])).toEqual([['［空］', 'から']]);
  const { meaning, answer, reading } = paper.goi.items[0];
  expect(previewRows(paper, 'goi', 0, [[meaning]])).toEqual([[meaning, answer, reading]]);
  expect(previewRows(paper, 'goi', 0, [[meaning, '別語']])).toEqual([[meaning, '別語', '']]);
});

test('onkun and yoji accept all spreadsheet columns in the order shown', () => {
  const p = structuredClone(referencePaper);
  const onkun = ['健勝', 'けんしょう', '勝れる', 'すぐ'];
  const idiom = ['穏やかな様子', '春風駘蕩', 'たいとう', '後半'];
  expect(previewRows(p, 'onkun', 1, [onkun])).toEqual([onkun]);
  expect(previewRows(p, 'yojiImi', 2, [idiom])).toEqual([idiom]);
  fillRows(p, 'yojiImi', 2, [idiom]);
  expect(p.yojiImi.items[2].half).toBe('last');
});
