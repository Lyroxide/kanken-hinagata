import { expect, test } from 'vitest';
import { samplePaper } from '../src/data/sample.ts';
import type { Paper } from '../src/model/paper.ts';
import { sameData, shareUnchanged } from '../src/model/sharing.ts';

const edited = (paper: Paper, edit: (paper: Paper) => void) => {
  const copy = structuredClone(paper);
  edit(copy);
  return shareUnchanged(paper, copy);
};

test('an edit keeps everything it left alone', () => {
  const original = JSON.stringify(samplePaper);
  const next = edited(samplePaper, (p) => { p.yomi[3].answer = 'べつ'; });
  expect(next.yomi[3].answer).toBe('べつ');
  expect(next.yomi).not.toBe(samplePaper.yomi);
  expect(next.yomi[2]).toBe(samplePaper.yomi[2]);
  expect(next.kaki).toBe(samplePaper.kaki);
  expect(next.passages).toBe(samplePaper.passages);
  expect(JSON.stringify(samplePaper)).toBe(original);
});

test('an edit that changes nothing gives the same paper', () => {
  expect(edited(samplePaper, () => {})).toBe(samplePaper);
  expect(edited(samplePaper, (p) => { p.yomi[0] = { ...p.yomi[0] }; })).toBe(samplePaper);
});

test('moved, added and removed parts are changes', () => {
  const swapped = edited(samplePaper, ({ kaki }) => { [kaki[0], kaki[1]] = [kaki[1], kaki[0]]; });
  expect(swapped.kaki.slice(0, 3)).toEqual([samplePaper.kaki[1], samplePaper.kaki[0], samplePaper.kaki[2]]);
  const more = edited(samplePaper, (p) => { p.tairui.dummies.push(''); });
  expect(more.tairui.dummies.length).toBe(samplePaper.tairui.dummies.length + 1);
  const ordered = edited(samplePaper, (p) => { p.goi.order = ['goi.items.0']; });
  const cleared = edited(ordered, (p) => { delete p.goi.order; });
  expect(ordered.goi.order).toEqual(['goi.items.0']);
  expect('order' in cleared.goi).toBe('order' in samplePaper.goi && samplePaper.goi.order === undefined);
});

test('compares by content', () => {
  expect(sameData(samplePaper, structuredClone(samplePaper))).toBe(true);
  for (const [a, b] of [[{ a: 1 }, { a: 1, b: 2 }], [{ a: 1 }, { b: 1 }], [[1], [1, 2]], [[], {}], [null, {}], [1, '1'], [{ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] }]]) {
    expect(sameData(a, b)).toBe(false);
    expect(sameData(b, a)).toBe(false);
  }
});
