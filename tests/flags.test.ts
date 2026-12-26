import { expect, test } from 'vitest';
import { changedRefs } from '../src/model/changes.ts';
import { checkPaper } from '../src/model/check.ts';
import { parseFile, serialize } from '../src/model/file.ts';
import { isFlagged, toggleFlag } from '../src/model/flags.ts';
import type { Paper } from '../src/model/paper.ts';
import { moveRows, remapNotes, swapAdjacentRuns } from '../src/model/rows.ts';
import { flaggedQuestions } from '../src/ui/review.tsx';
import { referencePaper } from './reference.ts';

const flaggedPaper = (...refs: string[]): Paper => ({ ...structuredClone(referencePaper), flagged: refs });

test('a flag goes on and off without a trace', () => {
  const paper = structuredClone(referencePaper);
  toggleFlag(paper, 'yomi.3');
  toggleFlag(paper, 'goi.items.1');
  expect(isFlagged(paper, 'yomi.3')).toBe(true);
  expect(isFlagged(paper, 'yomi.30')).toBe(false);
  toggleFlag(paper, 'yomi.3');
  expect(paper.flagged).toEqual(['goi.items.1']);
  toggleFlag(paper, 'goi.items.1');
  expect(paper).toEqual(referencePaper);
});

test('flags follow their questions and go with a deleted passage', () => {
  const paper = flaggedPaper('kaki.1', 'goi.items.0', 'passages.0', 'passages.1');
  moveRows(paper, 'kaki', swapAdjacentRuns({ start: 1, end: 1 }, { start: 2, end: 2 }));
  moveRows(paper, 'goi', swapAdjacentRuns({ start: 0, end: 0 }, { start: 1, end: 1 }));
  remapNotes(paper, 'passages', (i) => i - 1);
  expect(paper.flagged).toEqual(['kaki.2', 'goi.items.1', 'passages.0']);
  remapNotes(paper, 'passages', () => -1);
  remapNotes(paper, 'goi.items', () => -1);
  remapNotes(paper, 'kaki', () => -1);
  expect(paper).not.toHaveProperty('flagged');
});

test('a file keeps its flags in the order they were set, and only those of its questions', () => {
  const paper = flaggedPaper('passages.0', 'yomi.4', 'kaki.2');
  expect(parseFile(serialize(paper))).toEqual({ paper, notices: [] });
  const { paper: read, notices } = parseFile('{"meta":{},"flagged":["yomi.1","yomi.99","goji.0","yomi.1",3]}');
  expect(read.flagged).toEqual(['yomi.1']);
  expect(notices).toHaveLength(1);
});

test('flags are listed in the order of the paper, and are no problem of the paper', () => {
  const paper = flaggedPaper('passages.0', 'yojiImi.items.2', 'yomi.4');
  expect(flaggedQuestions(paper)).toMatchObject([
    { ref: 'yomi.4', section: 'yomi', level: 'flagged', message: '5番　神情機警、詞藻遒逸なり。' },
    { ref: 'yojiImi.items.2', section: 'yoji' }, { ref: 'passages.0', section: 'passages' },
  ]);
  paper.yomi[4] = { text: '', answer: '' };
  expect(flaggedQuestions(paper)[0].message).toBe('5番　（空欄）');
  expect(checkPaper(flaggedPaper('yomi.4'))).toEqual(checkPaper(referencePaper));
});

test('undoing a flag points at its question', () => {
  expect(changedRefs(referencePaper, flaggedPaper('koji.3'))).toEqual(['koji.3']);
  expect(changedRefs(flaggedPaper('koji.3', 'yomi.0'), flaggedPaper('yomi.0', 'koji.3'))).toEqual([]);
  const shorter = flaggedPaper();
  shorter.passages.pop();
  const refs = changedRefs(flaggedPaper(`passages.${referencePaper.passages.length - 1}`), shorter);
  expect(refs).toEqual([`passages.${shorter.passages.length - 1}`]);
});
