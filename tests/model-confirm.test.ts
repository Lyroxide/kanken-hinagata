import { expect, test } from 'vitest';
import { checkPaper, progress } from '../src/model/check.ts';
import type { Problem } from '../src/model/check.ts';
import { isConfirmed, remapConfirmed, setConfirmed, unconfirmed, unconfirmedPlaces } from '../src/model/confirm.ts';
import { parseFile, serialize } from '../src/model/file.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Paper } from '../src/model/paper.ts';
import { moveRows } from '../src/model/rows.ts';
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

const refsLeft = (paper: Paper, { overlap }: Problem) => unconfirmedPlaces(paper, overlap!).map((place) => place.ref);

test('a question confirmed among several duplicates follows its question, and the last two are one conflict', () => {
  const paper = structuredClone(referencePaper);
  paper.yomi[4] = { ...paper.yomi[3] };
  paper.yomi[5] = { ...paper.yomi[3] };
  const problem = find(paper, '重複');
  const [first] = problem.overlap!.places;
  setConfirmed(paper, problem, true, first);
  setConfirmed(paper, problem, true, first);
  expect(paper.confirmed).toHaveLength(1);
  expect(refsLeft(paper, problem)).toEqual(['yomi.4', 'yomi.5']);
  expect(unconfirmed(paper, [problem])).toEqual([problem]);

  const restored = parseFile(serialize(paper)).paper;
  moveRows(restored, 'yomi', swap(3, 12));
  const moved = find(restored, '重複');
  expect(moved.overlap!.places.map((place) => place.ref)).toEqual(['yomi.4', 'yomi.5', 'yomi.12']);
  expect(refsLeft(restored, moved)).toEqual(['yomi.4', 'yomi.5']);
  setConfirmed(restored, moved, false, moved.overlap!.places[2]);
  expect(restored.confirmed).toBeUndefined();
  setConfirmed(restored, moved, true, moved.overlap!.places[2]);
  setConfirmed(restored, moved, true, moved.overlap!.places[0]);
  expect(restored.confirmed).toEqual([moved.confirmKey]);
  expect(unconfirmed(restored, [moved])).toEqual([]);
  setConfirmed(restored, moved, false);
  expect(restored.confirmed).toBeUndefined();
});

test('marks in one passage are confirmed apart from each other', () => {
  const paper = emptyPaper();
  paper.passages[0].body = '【コウ｜鴻】と【コウ｜鴻】と【コウ｜鴻】。';
  const problem = find(paper, '「鴻」が重複');
  setConfirmed(paper, problem, true, problem.overlap!.places[1]);
  expect(unconfirmedPlaces(paper, problem.overlap!).map((place) => place.field)).toEqual(['answer.0', 'answer.2']);
  expect(isConfirmed(paper, problem)).toBe(false);
});

test('one of two duplicates has nothing left to clash with once the other is confirmed', () => {
  const paper = structuredClone(referencePaper);
  paper.yomi[4] = { ...paper.yomi[3] };
  const problem = find(paper, '重複');
  setConfirmed(paper, problem, true, problem.overlap!.places[1]);
  expect(paper.confirmed).toEqual([problem.confirmKey]);
});

test('confirming the question ends a conflict, however often its kanji appears elsewhere', () => {
  const paper = emptyPaper();
  paper.koji[4] = { text: '【ショウセツ】を規る者は栄名を成す能わず。', answer: '小節' };
  paper.kaki[19] = { text: '【キクイタダキ】は日本最小の鳥。', answer: '鶎' };
  paper.passages[1].body = '事大小と無く、悉く以て之に咨る。';
  const problem = find(paper, '答えの「小」');
  const { places: [question, ...others], mentions } = problem.overlap!;
  expect(question).toMatchObject({ ref: 'koji.4', field: 'answer' });
  expect(others).toEqual([]);
  expect(mentions.map(({ ref }) => ref)).toEqual(['kaki.19', 'passages.1']);
  expect(isConfirmed(paper, problem)).toBe(false);
  setConfirmed(paper, problem, true, question);
  expect(paper.confirmed).toEqual([problem.confirmKey]);
  expect(unconfirmed(paper, [problem])).toEqual([]);
});

test('a kanji that only the fixed text repeats stays until its question is confirmed', () => {
  const paper = emptyPaper();
  paper.kaki[0].answer = '健勝';
  const problem = find(paper, '固定文');
  expect(problem.overlap!.places).toHaveLength(1);
  paper.confirmed = ['something else'];
  expect(isConfirmed(paper, problem)).toBe(false);
  setConfirmed(paper, problem, true, problem.overlap!.places[0]);
  expect(isConfirmed(paper, problem)).toBe(true);
});

test('each reading question that ruby gives away is confirmed by itself', () => {
  const paper = emptyPaper();
  paper.yomi[1] = { text: '［薔薇］が咲く。', answer: 'ばら' };
  paper.yomi[2] = { text: '［薔薇］を摘む。', answer: 'そうび' };
  paper.goi.items[0].meaning = '〔薔薇／ばら〕の花。';
  const problem = find(paper, 'ふりがなが付いています');
  const [first, second] = problem.overlap!.places;
  setConfirmed(paper, problem, true, first);
  expect(isConfirmed(paper, problem)).toBe(false);
  expect(refsLeft(paper, problem)).toEqual(['yomi.2']);
  setConfirmed(paper, problem, true, second);
  expect(isConfirmed(paper, problem)).toBe(true);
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
