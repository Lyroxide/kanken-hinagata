import { assert, describe, expect, it, test } from 'vitest';
import { referenceJun1Paper, referencePaper } from './reference.ts';
import { openFonts } from '../src/fonts/node.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { fullSizeBudget } from '../src/layout/passages.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Level, Paper, Passage } from '../src/model/paper.ts';

const fonts = await openFonts();
const FULL_SIZE = 10.544;
const COLUMN_CHARS = 54;
const FIRST_COLUMN_CHARS = COLUMN_CHARS - 3;
const COLUMN_LIMIT = 23;
const budget = (paper: Paper, passage: number) => fullSizeBudget(paper, fonts, passage);
const printsAtFullSize = (paper: Paper) => layoutPaper(paper, fonts).questions[1].passageSize! > FULL_SIZE - 1e-6;
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

function withPassages(level: Level, ...passages: Passage[]) {
  const paper = emptyPaper(level);
  paper.passages = passages;
  return paper;
}

function charsToSpare(paper: Paper, passage: number) {
  const found = budget(paper, passage);
  assert(found.fits);
  return found.charsToSpare;
}

function charsToCut(paper: Paper, passage: number) {
  const found = budget(paper, passage);
  assert(!found.fits);
  return found.charsToCut;
}

const append = (paper: Paper, passage: number, text: string) => {
  const longer = structuredClone(paper);
  longer.passages[passage].body += text;
  return longer;
};
const cut = (paper: Paper, passage: number, count: number) => {
  const shorter = structuredClone(paper);
  shorter.passages[passage].body = shorter.passages[passage].body.slice(0, -count);
  return shorter;
};

const source = '某「庭の記」';
const roomy: [string, Paper][] = [
  ['a blank 一級 paper', emptyPaper()],
  ['a blank 準一級 paper', emptyPaper('jun1')],
  ['the 一級 reference without its last passage', { ...referencePaper, passages: referencePaper.passages.slice(0, 1) }],
  ['the 準一級 reference', referenceJun1Paper],
  ['paragraphs of uneven length', withPassages('1',
    { body: '庭に花が咲く。\n' + '風が吹き、雨が降る。'.repeat(17), source }, { body: '雪。\n\n' + '山に登る。'.repeat(40), source: '' })],
  ['準一級 paragraphs', withPassages('jun1', { body: '風が吹き、雨が降る。'.repeat(31), source }, { body: '', source }, { body: '山。', source: '' })],
];

describe('the room left before the passages shrink', () => {
  it.each(roomy)('is what the layout takes at full size: %s', (_, paper) => {
    paper.passages.forEach((_, i) => {
      const { columnsTaken, columnLimit } = budget(paper, i);
      const room = charsToSpare(paper, i);
      expect(room).toBeGreaterThan(0);
      expect(sum(columnsTaken)).toBeLessThanOrEqual(columnLimit);
      expect(printsAtFullSize(append(paper, i, 'あ'.repeat(room)))).toBe(true);
      expect(printsAtFullSize(append(paper, i, 'あ'.repeat(room + 1)))).toBe(false);
    });
  });

  it('counts down with each character and then says how many to cut', () => {
    const paper = roomy[4][1];
    const room = charsToSpare(paper, 1);
    for (const n of [1, 2, 30, room]) expect(charsToSpare(append(paper, 1, 'あ'.repeat(n)), 1)).toBe(room - n);
    for (const n of [1, 12, 200]) {
      const over = append(paper, 1, 'あ'.repeat(room + n));
      expect(charsToCut(over, 1)).toBe(n);
      expect(printsAtFullSize(over)).toBe(false);
      expect(printsAtFullSize(cut(over, 1, n))).toBe(true);
    }
  });

  it('is shared: filling one passage uses up the columns of the other', () => {
    const paper = roomy[4][1];
    const before = budget(paper, 0);
    const filled = append(paper, 1, 'あ'.repeat(charsToSpare(paper, 1)));
    const after = budget(filled, 0);
    expect(sum(after.columnsTaken)).toBe(after.columnLimit);
    expect(after.columnsTaken[0]).toBe(before.columnsTaken[0]);
    const left = charsToSpare(filled, 0);
    expect(left).toBeLessThan(COLUMN_CHARS);
    expect(printsAtFullSize(append(filled, 0, 'あ'.repeat(left + 1)))).toBe(false);
  });

  it('makes room for the source, which takes a column of its own under a full one', () => {
    const body = 'あ'.repeat(FIRST_COLUMN_CHARS + COLUMN_CHARS * (COLUMN_LIMIT - 1));
    expect(budget(withPassages('1', { body, source: '' }), 0))
      .toEqual({ columnLimit: COLUMN_LIMIT, columnsTaken: [COLUMN_LIMIT], fits: true, charsToSpare: 0 });
    const sourced = withPassages('1', { body, source });
    const excess = charsToCut(sourced, 0);
    expect(budget(sourced, 0).columnsTaken).toEqual([COLUMN_LIMIT + 1]);
    expect(excess).toBeGreaterThan(source.length);
    expect(printsAtFullSize(cut(sourced, 0, excess))).toBe(true);
    expect(printsAtFullSize(cut(sourced, 0, excess - 1))).toBe(false);
  });

  it('drops the blank lines left at the end of a cut passage', () => {
    const body = 'あ'.repeat(FIRST_COLUMN_CHARS + COLUMN_CHARS * (COLUMN_LIMIT - 2)) + '\n\n\nい';
    const paper = withPassages('1', { body, source: '' });
    expect(charsToCut(paper, 0)).toBe(1);
    expect(printsAtFullSize(cut(paper, 0, 1))).toBe(true);
  });

  it('counts the empty column between 準一級 passages', () => {
    const { columnsTaken } = budget(withPassages('jun1', { body: '山。', source: '' }, { body: '川。', source: '' }, { body: '', source: '' }), 0);
    expect(columnsTaken).toEqual([1, 2, 1]);
  });
});

test('a short passage beside one that is too long says how much the whole has to lose', () => {
  const paper = withPassages('1', { body: '山に登る。', source: '' }, { body: 'あ'.repeat(1500), source: '' });
  const [short, long] = [0, 1].map((i) => charsToCut(paper, i));
  expect(long).toBe(1500 - FIRST_COLUMN_CHARS - (COLUMN_LIMIT - 2) * COLUMN_CHARS);
  expect(short).toBe(long + paper.passages[0].body.length);
});

test('text beyond the glyph limit of the layout still counts', () => {
  const passages = (length: number) => withPassages('1', { body: '漢'.repeat(length), source }, { body: '字'.repeat(300), source: '' });
  const at = (length: number) => charsToCut(passages(length), 0);
  const roundingToWholeColumn = COLUMN_CHARS;
  expect(Math.abs(at(8000) - at(6000) - 2000)).toBeLessThan(roundingToWholeColumn);
  expect(at(20_000) - at(8000)).toBe(12_000);
});
