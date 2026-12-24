import { expect, test } from 'vitest';
import { checkPaper, progress } from '../src/model/check.ts';
import type { Problem } from '../src/model/check.ts';
import { isConfirmed, remapConfirmed, setConfirmed, unconfirmed } from '../src/model/confirm.ts';
import type { Paper } from '../src/model/paper.ts';
import { referencePaper } from './reference.ts';

const swap = (i: number, j: number) => (n: number) => n === i ? j : n === j ? i : n;
const find = (paper: Paper, text: string) => checkPaper(paper).find((p) => p.message.includes(text))!;
const confirm = (paper: Paper, text: string): Problem => {
  const problem = find(paper, text);
  setConfirmed(paper, problem, true);
  expect(isConfirmed(paper, problem)).toBe(true);
  return problem;
};

test('only the confirmed warning goes, and it can be brought back', () => {
  const paper = structuredClone(referencePaper);
  paper.yomi[0].answer = 'カナ';
  paper.yomi[1].answer = 'カナ';
  const before = checkPaper(paper);
  const problem = confirm(paper, '1番の答え「カナ」');
  expect(checkPaper(paper)).toEqual(before);
  expect(unconfirmed(paper, before)).toEqual(before.filter((p) => p !== before.find((q) => q.confirmKey === problem.confirmKey)));
  setConfirmed(paper, problem, true);
  expect(paper.confirmed).toHaveLength(1);
  setConfirmed(paper, problem, false);
  expect(paper).not.toHaveProperty('confirmed');
});

test('blanks and unprintable fields cannot be confirmed', () => {
  const paper = structuredClone(referencePaper);
  paper.yomi[0].answer = '';
  paper.jukujikun[0].word = '［海豚｜いるか］';
  const problems = checkPaper(paper).filter((p) => p.blocksPrint || p.ref === 'yomi.0');
  expect(problems.map((p) => p.confirmKey)).toEqual([undefined, undefined]);
  for (const problem of problems) setConfirmed(paper, problem, true);
  expect(paper).not.toHaveProperty('confirmed');
});

test('a warning about something else is shown again', () => {
  const paper = structuredClone(referencePaper);
  paper.yomi[0].answer = 'カナ';
  confirm(paper, '「カナ」');
  paper.yomi[0].answer = 'カタ';
  expect(isConfirmed(paper, find(paper, '「カタ」'))).toBe(false);
  paper.yomi[0].answer = 'カナ';
  expect(isConfirmed(paper, find(paper, '「カナ」'))).toBe(true);
});

test('confirmed warnings follow their questions', () => {
  const paper = structuredClone(referencePaper);
  paper.yomi[0].answer = 'カナ';
  paper.yomi[4] = { ...paper.yomi[3] };
  confirm(paper, '「カナ」');
  const repeated = confirm(paper, '重複');
  expect(new Set(repeated.overlap!.places.map((place) => place.ref))).toEqual(new Set(['yomi.3', 'yomi.4']));
  for (const [i, j] of [[0, 1], [4, 5], [3, 12]]) {
    [paper.yomi[i], paper.yomi[j]] = [paper.yomi[j], paper.yomi[i]];
    remapConfirmed(paper, 'yomi', swap(i, j));
  }
  expect(isConfirmed(paper, find(paper, '2番の答え「カナ」'))).toBe(true);
  const moved = find(paper, '重複');
  expect(new Set(moved.overlap!.places.map((place) => place.ref))).toEqual(new Set(['yomi.12', 'yomi.5']));
  expect(isConfirmed(paper, moved)).toBe(true);
  remapConfirmed(paper, 'yomi', (n) => n === 5 ? -1 : n > 5 ? n - 1 : n);
  expect(paper.confirmed).toHaveLength(1);
});

test('passages meant to have fewer marks are complete, in whatever order', () => {
  const paper = structuredClone(referencePaper);
  const text = '【スミ｜隅】と［梅｜うめ］。';
  paper.passages = [{ body: text, source: '某' }, { body: text, source: '某' }];
  expect(progress(paper).passages).toEqual({ done: 4, total: 20 });
  confirm(paper, '書き取りが2問');
  expect(progress(paper).passages).toEqual({ done: 4, total: 12 });
  confirm(paper, '読みが2問');
  expect(progress(paper).passages).toEqual({ done: 4, total: 4 });
  paper.passages.reverse();
  remapConfirmed(paper, 'passages', swap(0, 1));
  expect(progress(paper).passages).toEqual({ done: 4, total: 4 });
});
