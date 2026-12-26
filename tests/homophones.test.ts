import { expect, test } from 'vitest';
import { checkPaper } from '../src/model/check.ts';
import { setConfirmed, unconfirmed } from '../src/model/confirm.ts';
import { gatherHomophones, groupsBeforeOtherQuestions, homophones, moveGroupsToEnd, scatteredHomophones } from '../src/model/homophones.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Level, Paper } from '../src/model/paper.ts';
import { moveRows, swapAdjacentRuns } from '../src/model/rows.ts';
import { referencePaper } from './reference.ts';

const BLANK = '_';
const UNIQUE = '.';
const uniqueReadings = 'アイウエオカキクケコサシスセソタチツテト';
const sharedReadings: Record<string, string> = { A: 'コウカ', B: 'シンコウ', C: 'カンショウ' };

function paperFromPattern(pattern: string, level?: Level): Paper {
  const paper = emptyPaper(level);
  [...pattern].forEach((symbol, i) => {
    if (symbol === BLANK) return;
    const reading = symbol === UNIQUE ? uniqueReadings[i] : sharedReadings[symbol];
    paper.kaki[i] = { text: `庭の【${reading}】。`, answer: symbol + (i + 1) };
  });
  return paper;
}
const answers = (paper: Paper, count: number) => paper.kaki.slice(0, count).map(({ answer }) => answer).filter(Boolean).join(' ');
function gathered(readings: string, reading = 'コウカ') {
  const paper = paperFromPattern(readings);
  const { newIndexOf, destination } = gatherHomophones(paper, reading)!;
  moveRows(paper, 'kaki', newIndexOf);
  return { order: answers(paper, 20), destination };
}
const apart = (paper: Paper) => checkPaper(paper).filter((p) => p.misplaced?.kind === 'apart');

test('同音 runs', () => {
  const ask = (...marks: string[]) => homophones(marks.map((mark) => mark && `庭の【${mark}】。`));
  expect(ask('ハナ', 'ハナ', 'ハナ', 'カゼ', 'ウミ', 'ウミ')).toEqual([{ start: 0, end: 2 }, { start: 4, end: 5 }]);
  expect(ask('ハナ', 'カゼ', 'ハナ')).toEqual([]);
  expect(ask('', '', 'はな', 'はな')).toEqual([]);
});

test('questions read alike are only reported when something comes between them', () => {
  expect(scatteredHomophones(paperFromPattern('AABB.CC'))).toEqual([]);
  expect(scatteredHomophones(paperFromPattern('A.BAAB'))).toEqual([{ reading: 'コウカ', rows: [0, 3, 4] }, { reading: 'シンコウ', rows: [2, 5] }]);
  expect(scatteredHomophones(emptyPaper())).toEqual([]);
  expect(scatteredHomophones(referencePaper)).toEqual([]);
  const paper = paperFromPattern('A.A');
  paper.kaki[2].text = '庭の【ｺｳｶ】。';
  expect(scatteredHomophones(paper)).toHaveLength(1);
  paper.kaki[2].text = '【コウカ】と【カゼ】。';
  expect(scatteredHomophones(paper)).toEqual([]);
});

test('the 国字 of 一級 are printed apart, so they neither count nor move', () => {
  const readings = 'A' + '.'.repeat(17) + 'A.';
  expect(scatteredHomophones(paperFromPattern(readings))).toEqual([]);
  expect(scatteredHomophones(paperFromPattern(readings, 'jun1'))).toEqual([{ reading: 'コウカ', rows: [0, 18] }]);
  const { order } = gathered('A' + '.'.repeat(16) + 'AA.');
  expect(order.split(' ').slice(15)).toEqual(['.17', 'A1', 'A18', 'A19', '.20']);
});

test('they gather among the groups that close the section, and the rest keep their order', () => {
  expect(gathered('.A.A')).toEqual({ order: '.1 .3 A2 A4', destination: { start: 2, end: 3 } });
  expect(gathered('A.AABB')).toEqual({ order: '.2 A1 A3 A4 B5 B6', destination: { start: 1, end: 3 } });
  expect(gathered('A.BBAA')).toEqual({ order: '.2 B3 B4 A1 A5 A6', destination: { start: 3, end: 5 } });
  expect(gathered('A.AABBA')).toEqual({ order: '.2 A1 A3 A4 A7 B5 B6', destination: { start: 1, end: 4 } });
  expect(gathered('AA.AA')).toEqual({ order: '.3 A1 A2 A4 A5', destination: { start: 1, end: 4 } });
  const filled = '.'.repeat(12);
  expect(gathered(filled + 'A..A..').order.split(' ').slice(12)).toEqual(['.14', '.15', '.17', '.18', 'A13', 'A16']);
  expect(gathered(filled + 'AA.ABB').order.split(' ').slice(12)).toEqual(['.15', 'A13', 'A14', 'A16', 'B17', 'B18']);
  expect(gathered('ABAB', 'シンコウ')).toEqual({ order: 'A1 A3 B2 B4', destination: { start: 2, end: 3 } });
});

test('blank questions stay in front only when the group has to go to the end', () => {
  expect(gathered('A.A')).toEqual({ order: '.2 A1 A3', destination: { start: 1, end: 2 } });
  expect(gathered('A.A.')).toEqual({ order: '.2 .4 A1 A3', destination: { start: 16, end: 17 } });
  expect(gatherHomophones(paperFromPattern('AA..'), 'コウカ')).toBeUndefined();
  expect(gatherHomophones(paperFromPattern('A.A'), 'ナシ')).toBeUndefined();
});

test('gathering never loses a question, reorders the others or splits another group', () => {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 400; round++) {
    const paper = paperFromPattern(Array.from({ length: 20 }, () => 'AABBC....'[next(9)]).join(''));
    const before = paper.kaki.map(({ answer }) => answer);
    const [found] = scatteredHomophones(paper);
    if (!found) continue;
    const others = scatteredHomophones(paper).slice(1).map(({ reading }) => reading);
    moveRows(paper, 'kaki', gatherHomophones(paper, found.reading)!.newIndexOf);
    const after = paper.kaki.map(({ answer }) => answer);
    const members = new Set(found.rows.map((i) => before[i]));
    expect(after.filter((a) => members.has(a))).toEqual(before.filter((a) => members.has(a)));
    expect(after.filter((a) => !members.has(a))).toEqual(before.filter((a) => !members.has(a)));
    expect(groupsBeforeOtherQuestions(paper).some(({ start }) => members.has(after[start]))).toBe(false);
    expect(others).toEqual(expect.arrayContaining(scatteredHomophones(paper).map(({ reading }) => reading)));
  }
});

test('groups close the section: another question after one is reported, a blank one is not', () => {
  const early = (readings: string, level?: Level) => groupsBeforeOtherQuestions(paperFromPattern(readings, level)).map(({ start, end }) => `${start + 1}-${end + 1}`);
  expect(early('..AABB')).toEqual([]);
  expect(early('.AA.BB')).toEqual(['2-3']);
  expect(early('AABB.CC')).toEqual(['1-2', '3-4']);
  expect(early('AA.')).toEqual(['1-2']);
  expect(early('.AAB')).toEqual(['2-3']);
  expect(early('.AA' + '_'.repeat(17))).toEqual([]);
  expect(early('.AA__.')).toEqual(['2-3']);
  expect(early('....')).toEqual([]);
  const close = '.'.repeat(16) + 'AA';
  expect(early(close + '..')).toEqual([]);
  expect(early(close + '..', 'jun1')).toEqual(['17-18']);
});

test('the groups go to the end in one step, in the order they had', () => {
  const closed = (readings: string) => {
    const paper = paperFromPattern(readings);
    const { newIndexOf, destination } = moveGroupsToEnd(paper)!;
    moveRows(paper, 'kaki', newIndexOf);
    expect(groupsBeforeOtherQuestions(paper)).toEqual([]);
    return { order: answers(paper, readings.length), destination };
  };
  const rest = (from: number) => Array.from({ length: 19 - from }, (_, i) => '.' + (from + i)).join(' ');
  expect(closed('AA.BB' + '.'.repeat(13))).toEqual({ order: `.3 ${rest(6)} A1 A2 B4 B5`, destination: { start: 14, end: 17 } });
  expect(closed('AA' + '.'.repeat(14) + 'BB..').order.split(' ').slice(12)).toEqual(['.15', '.16', 'A1', 'A2', 'B17', 'B18', '.19', '.20']);
  expect(moveGroupsToEnd(paperFromPattern('.'.repeat(16) + 'AA'))).toBeUndefined();
});

test('one warning covers every group out of place', () => {
  const early = (paper: Paper) => checkPaper(paper).filter((p) => p.misplaced?.kind === 'early');
  const paper = paperFromPattern('AABB.CC');
  expect(early(paper)).toHaveLength(1);
  expect(early(paper)[0]).toMatchObject({ ref: 'kaki.0', level: 'warning', message: '書き取りの同音が末尾にありません' });
  expect(early(paper)[0].misplaced!.places).toMatchObject([{ ref: 'kaki.0', label: '1〜2番' }, { ref: 'kaki.2', label: '3〜4番' }]);
  setConfirmed(paper, early(paper)[0], true);
  expect(unconfirmed(paper, early(paper))).toEqual([]);
  expect(early(referencePaper)).toEqual([]);
});

test('a question or a group trades places with the group beside it', () => {
  const move = (readings: string, a: [number, number], b: [number, number]) => {
    const paper = paperFromPattern(readings);
    moveRows(paper, 'kaki', swapAdjacentRuns({ start: a[0], end: a[1] }, { start: b[0], end: b[1] }));
    return answers(paper, readings.length);
  };
  expect(move('.AAA.', [1, 3], [0, 0])).toBe('A2 A3 A4 .1 .5');
  expect(move('.AAA.', [1, 3], [4, 4])).toBe('.1 .5 A2 A3 A4');
  expect(move('.AAA.', [0, 0], [1, 3])).toBe('A2 A3 A4 .1 .5');
  expect(move('AABBB', [2, 4], [0, 1])).toBe('B3 B4 B5 A1 A2');
  expect(move('AAA', [2, 2], [1, 1])).toBe('A1 A3 A2');
});

test('the warning names every question, points at the reading, and stays confirmed as they move', () => {
  const paper = paperFromPattern('A..A.');
  paper.kaki[3].text = '〔辻／つじ〕の【コウカ】だ。';
  const [warning] = apart(paper);
  expect(warning).toMatchObject({ ref: 'kaki.0', section: 'kaki', level: 'warning', message: '同音「コウカ」の書き取りが離れています' });
  expect(warning.misplaced!.places).toMatchObject([
    { ref: 'kaki.0', label: '1番', start: 2, end: 5 }, { ref: 'kaki.3', label: '4番', start: 2, end: 5 },
  ]);
  setConfirmed(paper, warning, true);
  moveRows(paper, 'kaki', swapAdjacentRuns({ start: 3, end: 3 }, { start: 4, end: 4 }));
  expect(apart(paper)[0].misplaced!.places.map(({ ref }) => ref)).toEqual(['kaki.0', 'kaki.4']);
  expect(unconfirmed(paper, apart(paper))).toEqual([]);
  paper.kaki[2].text = '街の【コウカ】。';
  expect(unconfirmed(paper, apart(paper))).toHaveLength(1);
});
