import { graphemes } from '../model/choices.ts';
import { parseMarkup } from '../model/markup.ts';
import type { Level, Passage } from '../model/paper.ts';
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
}

interface Column {
  passage: number;
  first: boolean;
  text?: Line;
  source?: Line;
}

export function passages(s: Sheet, entries: Passage[]) {
  const block = BLOCKS[s.level];
  const { top, height, letter } = block;
  const capacity = (size: number, span: number) => Math.floor(span / (block.columnEm * size)) + 1;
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
    let low = capacity(SIZE, frame.span);
    let high = capacity(MIN_SIZE, frame.span);
    const sizeFor = (count: number) => Math.min(SIZE, frame.span / (block.columnEm * (count - 1)));
    while (low < high) {
      const n = Math.floor((low + high) / 2);
      if (compose(articles, SIZE, height * SIZE / sizeFor(n)).length <= n) high = n;
      else low = n + 1;
    }
    limit = low;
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

function prepare(s: Sheet, entries: Passage[], size: number, { rubyScale, joinParagraphsWithEm }: PassageFrame): Article[] {
  const style = mincho(size);
  let kaki = 0;
  let yomi = 0;
  let remaining = MAX_GLYPHS;
  return entries.map(({ body, source }, passage) => {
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
      if (remaining <= 0) {
        s.clip(`passages.${passage}`);
        break;
      }
      const parts = parseMarkup(paragraph.trim());
      if (!parts.length) remaining--;
      for (const part of parts) {
        part.text = bounded(part.text);
        if (part.kind === 'ruby') part.ruby = bounded(part.ruby);
      }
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
    return { paragraphs, credit };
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
