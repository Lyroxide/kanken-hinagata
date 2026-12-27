import { graphemes } from '../model/choices.ts';
import { parseMarkup } from '../model/markup.ts';
import type { Segment } from '../model/markup.ts';
import { levelOf } from '../model/paper.ts';
import type { Level, Paper, Passage } from '../model/paper.ts';
import type { Fonts } from './display.ts';
import { reserveRuby } from './draw.ts';
import { gothic, kanaNumbers, mincho, Sheet } from './sheet.ts';
import type { Cell, Line } from './text.ts';
import { breakLines, drawLine, markupCells, setLine, spaceCell } from './text.ts';

interface PassageFrame {
  right: number;
  span: number;
  rubyScale: number;
  joinParagraphsWithEm: number | null;
}

interface Block {
  top: number;
  height: number;
  columnEm: number;
  minColumns: number;
  emptyColumnsBetween: number;
  letter: { top: number; height: number };
  normal: PassageFrame;
  compact: PassageFrame;
}

const SIZE = 10.544;
const BLOCKS: Record<Level, Block> = {
  1: {
    top: 89.55, height: SIZE * 54, columnEm: 1.71, minColumns: 20, emptyColumnsBetween: 0, letter: { top: 89.55, height: 2 },
    normal: { right: 455.27, span: 398.2, rubyScale: 0.5, joinParagraphsWithEm: null },
    compact: { right: 458.5, span: 410, rubyScale: 0.61, joinParagraphsWithEm: 2 },
  },
  jun1: {
    top: 468.9, height: SIZE * 20, columnEm: 1.48, minColumns: 40, emptyColumnsBetween: 1, letter: { top: 468.97, height: 2.006 },
    normal: { right: 814.79, span: 708.9, rubyScale: 0.5, joinParagraphsWithEm: null },
    compact: { right: 818, span: 722, rubyScale: 0.61, joinParagraphsWithEm: 2 },
  },
};
const MAX_GLYPHS = 6500;
const MIN_SIZE = 4;
const READABLE_SIZE = 7.5;

interface Article {
  paragraphs: Cell[][];
  credit?: Cell[];
  charsPastGlyphLimit: number;
}

interface Column {
  passage: number;
  first: boolean;
  text?: Line;
  source?: Line;
}

const columnsIn = ({ columnEm }: Block, size: number, span: number) => Math.floor(span / (columnEm * size)) + 1;

function binarySearchFirst(low: number, high: number, passes: (n: number) => boolean) {
  while (low < high) {
    const n = Math.floor((low + high) / 2);
    if (passes(n)) high = n;
    else low = n + 1;
  }
  return low;
}

export function passages(s: Sheet, entries: Passage[]) {
  const block = BLOCKS[s.level];
  const { top, height, letter } = block;
  const capacity = (size: number, span: number) => columnsIn(block, size, span);
  const compose = (articles: Article[], size: number, height: number) => composeColumns(articles, size, height, block.emptyColumnsBetween);
  let size = SIZE;
  let frame = block.normal;
  let articles = prepare(s, entries, SIZE, frame);
  let limit = capacity(SIZE, frame.span);
  let columns = compose(articles, SIZE, height);
  if (columns.length > limit) {
    if (compose(articles, SIZE, height * SIZE / READABLE_SIZE).length > capacity(READABLE_SIZE, frame.span)) {
      frame = block.compact;
      articles = prepare(s, entries, SIZE, frame);
    }
    const sizeFor = (count: number) => Math.min(SIZE, frame.span / (block.columnEm * (count - 1)));
    limit = binarySearchFirst(capacity(SIZE, frame.span), capacity(MIN_SIZE, frame.span),
      (n) => compose(articles, SIZE, height * SIZE / sizeFor(n)).length <= n);
    size = sizeFor(limit);
    columns = compose(prepare(s, entries, size, frame), size, height);
  }
  if (columns.length) s.page.passageSize = size;
  const step = frame.span / (Math.max(block.minColumns, Math.min(limit, columns.length)) - 1);
  columns.forEach((column, i) => {
    if (!column) return;
    const { passage, first, text, source } = column;
    const ref = `passages.${passage}`;
    if (i >= limit) return s.clip(ref);
    if (size < READABLE_SIZE) s.flag(ref);
    const x = frame.right - i * step;
    if (first) {
      s.box(x - 0.557 * size, letter.top, x + 0.557 * size, letter.top + letter.height * size, 0.38);
      s.horizontal(String.fromCharCode(65 + passage), { ...gothic(0.95 * size), sx: 1.24 }, x, letter.top + (letter.height / 2 + 0.36) * size);
    }
    for (const line of [text, source]) {
      if (!line) continue;
      if (line.sy < 0.7) s.flag(ref);
      const items = drawLine(line, x, top, { passage: true, columnPitch: step });
      if (items.some((t) => t.kind === 'text' && t.size * (t.sy ?? 1) < 3.3)) s.flag(ref);
      s.add(...items);
    }
    s.hit(ref, x - step / 2 + size * 0.24, top - 7, step, height + 14);
  });
}

export type FullSizeBudget = { columnLimit: number; columnsTaken: number[] } & (
  | { fits: true; charsToSpare: number }
  | { fits: false; charsToCut: number }
);

export function fullSizeBudget(paper: Paper, fonts: Fonts, passage: number): FullSizeBudget {
  const level = levelOf(paper);
  const block = BLOCKS[level];
  const articles = prepare(new Sheet(fonts, level), paper.passages, SIZE, block.normal);
  const columnLimit = columnsIn(block, SIZE, block.normal.span);
  const count = (list: Article[]) => composeColumns(list, SIZE, block.height, block.emptyColumnsBetween).length;
  const ends = articles.map((_, i) => count(articles.slice(0, i + 1)));
  const columnsTaken = ends.map((end, i) => end - (ends[i - 1] ?? 0));
  if (count(articles) <= columnLimit) {
    const tooMany = columnLimit * block.height / SIZE + 1;
    const firstToShrink = binarySearchFirst(1, tooMany, (n) => count(lengthen(articles, passage, n)) > columnLimit);
    return { columnLimit, columnsTaken, fits: true, charsToSpare: firstToShrink - 1 };
  }
  const total = articles.reduce((sum, { paragraphs }) => sum + paragraphs.flat().length, 0);
  const cut = binarySearchFirst(1, total, (n) => count(shortenStartingWith(passage, articles, n)) <= columnLimit);
  const charsToCut = articles.reduce((sum, { charsPastGlyphLimit }) => sum + charsPastGlyphLimit, cut);
  return { columnLimit, columnsTaken, fits: false, charsToCut };
}

function lengthen(articles: Article[], passage: number, by: number): Article[] {
  const added = Array<Cell>(by).fill(spaceCell(SIZE, mincho(SIZE)));
  return articles.map((article, i) => {
    if (i !== passage) return article;
    const last = article.paragraphs.at(-1) ?? [];
    return { ...article, paragraphs: [...article.paragraphs.slice(0, -1), [...last, ...added]] };
  });
}

function shortenStartingWith(passage: number, articles: Article[], by: number): Article[] {
  const shorter = [...articles];
  for (const i of [passage, ...articles.keys()]) {
    const { paragraphs } = shorter[i];
    const length = paragraphs.flat().length;
    const cut = Math.min(by, length);
    shorter[i] = { ...shorter[i], paragraphs: keepStart(paragraphs, length - cut) };
    by -= cut;
  }
  return shorter;
}

function keepStart([lettered = [], ...others]: Cell[][], length: number): Cell[][] {
  const kept = [lettered.slice(0, length)];
  let left = length - lettered.length;
  for (const cells of others) {
    if (left <= 0) break;
    kept.push(cells.slice(0, left));
    left -= cells.length;
  }
  return kept;
}

const lengthOf = (parts: Segment[]) => parts.reduce((sum, { text }) => sum + text.length, 0);

function prepare(s: Sheet, entries: Passage[], size: number, { rubyScale, joinParagraphsWithEm }: PassageFrame): Article[] {
  const style = mincho(size);
  let kaki = 0;
  let yomi = 0;
  let remaining = MAX_GLYPHS;
  return entries.map(({ body, source }, passage) => {
    let charsPastGlyphLimit = 0;
    const bounded = (text: string) => {
      const chars = graphemes(text);
      const take = Math.min(remaining, chars.length);
      remaining -= take;
      if (take === chars.length) return text;
      s.clip(`passages.${passage}`);
      return chars.slice(0, take).join('');
    };
    const paragraphs: Cell[][] = [];
    for (const paragraph of body.trim().split(/\r?\n/)) {
      const parts = parseMarkup(paragraph.trim());
      charsPastGlyphLimit += lengthOf(parts);
      if (remaining <= 0) {
        s.clip(`passages.${passage}`);
        continue;
      }
      if (!parts.length) remaining--;
      for (const part of parts) {
        part.text = bounded(part.text);
        if (part.kind === 'ruby') part.ruby = bounded(part.ruby);
      }
      charsPastGlyphLimit -= lengthOf(parts);
      const cells = markupCells(parts, style, s.fonts, {
        wavy: true,
        rubyScale,
        label: (mark) => mark.style === 'kaki' ? String(++kaki) : kanaNumbers[yomi++] ?? String(yomi),
      });
      reserveRuby(cells, true);
      for (let i = cells.length - 1; i > 0; i--) {
        if (cells[i].mark?.first && cells[i - 1].mark) cells.splice(i, 0, spaceCell(0.78 * size, style));
      }
      if (joinParagraphsWithEm !== null && paragraphs.length) {
        paragraphs[0].push(spaceCell(joinParagraphsWithEm * size, style), ...cells);
      } else paragraphs.push(cells);
    }
    const title = bounded(source.trim().replace(/^（(.+)）$/, '$1').replace(/より$/, ''));
    const credit = title ? markupCells(parseMarkup(`（${title}より）`), style, s.fonts, { rubyScale }) : undefined;
    if (credit) reserveRuby(credit, true);
    return { paragraphs, credit, charsPastGlyphLimit };
  });
}

function composeColumns(articles: Article[], size: number, height: number, emptyColumnsBetween: number) {
  const columns: (Column | null)[] = [];
  articles.forEach(({ paragraphs, credit }, passage) => {
    if (columns.length && paragraphs.some((cells) => cells.length)) columns.push(...Array<null>(emptyColumnsBetween).fill(null));
    const start = columns.length;
    for (const cells of paragraphs) {
      const indent = (columns.length === start ? 3 : 1) * size;
      const lines = breakLines(cells, height, { indent, strict: true });
      if (!lines.length) columns.push({ passage, first: columns.length === start });
      for (const text of lines) columns.push({ passage, first: columns.length === start, text });
    }
    if (credit && columns.length > start) {
      const last = columns.at(-1)!;
      const line = setLine(credit, { height, align: 'end', minSy: 0 });
      const end = last.text?.end ?? (last.first ? 2 * size : 0);
      if (end + 2 * size <= line.cells[0].y) last.source = line;
      else columns.push({ passage, first: false, source: line });
    }
  });
  return columns;
}
