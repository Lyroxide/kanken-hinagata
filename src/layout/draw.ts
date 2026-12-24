import type { Cell, Frame, Glyph, Mark, TextStyle } from './cells.ts';
import { glyphsOf } from './cells.ts';
import type { FontId, Fonts, Item, PathCommand, PathItem, TextItem } from './display.ts';
import type { Line, PlacedCell } from './line.ts';
import { setLine } from './line.ts';

const BASELINE = 0.88;
const TCY_BASELINE = 0.87;
const TCY_WIDTH = 1.15;

const LINE_WIDTH = 1;
const WAVE = { width: 0.5, amplitude: 0.565, halfPeriod: 1.31, inset: 0.3 };
const LABEL = { scale: 0.5655, rise: 0.8 };
const RUBY = { targetSy: 0.9, overhangKana: 0.8, overhangKanji: 0.25, markGapEm: 0.06, labelGapEm: 0.74 };

export interface DrawOptions {
  markGap?: number;
  passage?: boolean;
  columnPitch?: number;
}

export function drawLine(line: Line, x: number, y: number, options: DrawOptions = {}): Item[] {
  return [...drawGlyphs(line, x, y), ...drawRuby(line, x, y, options), ...drawMarks(line, x, y, options)];
}

function drawGlyphs(line: Line, x: number, y: number): Item[] {
  const items: Item[] = [];
  let run: TextItem | null = null;
  let previousTop = 0;
  for (const placed of line.cells) {
    const { cell } = placed;
    if (cell.shape === 'space') continue;
    if (cell.shape !== 'upright') {
      run = null;
      items.push(...drawSpecial(placed, line.sy, x, y));
      continue;
    }
    const { size: em, sx, color } = cell.style;
    const size = em * (cell.inkScale ?? 1);
    cell.glyphs.forEach((glyph, i) => {
      const top = y + placed.y + (i * em + (em - size) / 2 - cell.inset) * line.sy;
      if (run && run.font === glyph.font && run.size === size && run.sx === sx && run.color === color) {
        run.advances[run.advances.length - 1] = top - previousTop;
        previousTop = top;
        run.chars.push(glyph.char);
        run.advances.push(size * line.sy);
        return;
      }
      previousTop = top;
      run = {
        kind: 'text', font: glyph.font, size, dir: 'v', x, y: top, chars: [glyph.char], advances: [size * line.sy],
        ...scale(sx, line.sy), ...(color && { color }),
      };
      items.push(run);
    });
    if (cell.voicing) {
      const left = x + 0.22 * size * (sx ?? 1);
      items.push(...glyphRuns([cell.voicing], cell.style, left, y + placed.y + BASELINE * size * line.sy, sx, line.sy));
    }
  }
  return items;
}

const scale = (sx = 1, sy = 1) => ({ ...(sx !== 1 && { sx }), ...(sy !== 1 && { sy }) });

function drawSpecial({ cell, y: offset, length }: PlacedCell, sy: number, x: number, y: number): Item[] {
  const { glyphs, style } = cell;
  const top = y + offset;
  if (cell.shape === 'dash') {
    const margin = 0.05 * style.size * sy;
    return [{ kind: 'line', x1: x, y1: top + margin, x2: x, y2: top + length - margin, width: 0.045 * style.size }];
  }
  if (cell.shape === 'frame') return drawFrame(cell.frame!, x, top + length / 2, sy);
  if (cell.shape === 'tcy') {
    const size = style.size * (cell.inkScale ?? 1);
    const natural = widthOf(glyphs, size);
    const sx = (style.sx ?? 1) * Math.min(1, (TCY_WIDTH * size) / natural);
    return glyphRuns(glyphs, { ...style, size }, x - (natural * sx) / 2, top + TCY_BASELINE * size * sy, sx, sy);
  }
  return sidewaysRuns(glyphs, style, sy, x, top);
}

function drawFrame({ w, h, stroke, text }: Frame, x: number, middle: number, sy: number): Item[] {
  const height = h * sy;
  const top = middle - height / 2;
  const inner = setLine(text, { height, align: 'center', pitch: 1.08 });
  return [{ kind: 'rect', x: x - w / 2, y: top, w, h: height, stroke }, ...drawLine(inner, x, top)];
}

function sidewaysRuns(glyphs: Glyph[], style: TextStyle, sy: number, x: number, top: number): TextItem[] {
  const size = style.size * sy;
  let y = top;
  return sameFontRuns(glyphs).map(({ font, chars, advances }) => {
    const item: TextItem = {
      kind: 'text', font, size, dir: 'v', x, y, chars, advances: advances.map((a) => a * size), sideways: true,
      ...(style.color && { color: style.color }),
    };
    y += item.advances.reduce((sum, a) => sum + a, 0);
    return item;
  });
}

function sameFontRuns(glyphs: Glyph[]): { font: FontId; chars: string[]; advances: number[] }[] {
  const runs: { font: FontId; chars: string[]; advances: number[] }[] = [];
  for (const g of glyphs) {
    if (runs.at(-1)?.font !== g.font) runs.push({ font: g.font, chars: [], advances: [] });
    runs.at(-1)!.chars.push(g.char);
    runs.at(-1)!.advances.push(g.advance);
  }
  return runs;
}

const widthOf = (glyphs: Glyph[], size: number) => glyphs.reduce((sum, g) => sum + g.advance * size, 0);

function glyphRuns(glyphs: Glyph[], style: TextStyle, x: number, baseline: number, sx = 1, sy = 1): TextItem[] {
  let left = x;
  return sameFontRuns(glyphs).map(({ font, chars, advances }) => {
    const item: TextItem = {
      kind: 'text', font, size: style.size, dir: 'h', x: left, y: baseline, chars, advances: advances.map((a) => a * style.size * sx),
      ...scale(sx, sy), ...(style.color && { color: style.color }),
    };
    left += item.advances.reduce((sum, a) => sum + a, 0);
    return item;
  });
}

const rubyClearance = (em: number, label = false) => (label ? RUBY.labelGapEm : RUBY.markGapEm) * em;

export function reserveRuby(cells: Cell[], passage = false) {
  cells.forEach(({ style: { size: em }, ruby }, i) => {
    if (!ruby?.cells.length) return;
    const base = cells.slice(i, i + ruby.span);
    const prev = cells[i - 1];
    const next = cells[i + ruby.span];
    const size = ruby.cells[0].style.size;
    const before = prev?.mark ? -rubyClearance(em) : overhang(prev, size, em, passage);
    const after = next?.mark ? -rubyClearance(em, passage) : overhang(next, size, em, passage);
    const room = before + after + base.reduce((sum, c) => sum + c.body, 0);
    const extra = Math.min(2 * em, (RUBY.targetSy * setLine(ruby.cells).end - room) / base.length);
    if (extra <= 0.01) return;
    for (const cell of base) {
      cell.body += extra;
      cell.inset -= extra / 2;
    }
  });
}

function drawRuby(line: Line, x: number, y: number, { passage = false }: DrawOptions): Item[] {
  return line.cells.flatMap(({ cell }, i) => {
    if (!cell.ruby?.cells.length) return [];
    const { cells: ruby, span } = cell.ruby;
    const { size } = ruby[0].style;
    const last = line.cells[i + span - 1];
    const previous = line.cells[i - 1];
    const next = line.cells[i + span];
    const label = passage && next?.cell.mark?.first;
    const em = cell.style.size;
    const top = previous?.cell.mark ? Math.max(line.cells[i].y, previous.y + previous.length + rubyClearance(em)) : line.cells[i].y;
    const bottom = next?.cell.mark ? next.y - rubyClearance(em, label) : Infinity;
    const length = Math.max(size / 2, Math.min(bottom, last.y + last.length) - top);
    const natural = setLine(ruby).end;
    const column = x + cell.style.size / 2 + size / 2;
    if (natural <= length) {
      const gap = (length - natural) / ruby.length;
      return drawLine(setLine(ruby, { height: length - gap, align: 'spread' }), column, y + top + gap / 2);
    }
    const wanted = Math.max(0, natural * RUBY.targetSy - length);
    const before = overhang(previous?.cell, size, em, passage);
    const after = overhang(next?.cell, size, em, passage);
    const up = Math.min(before, Math.max(wanted / 2, wanted - after));
    const down = Math.min(after, wanted - up);
    return drawLine(setLine(ruby, { height: up + length + down, minSy: 0 }), column, y + top - up);
  });
}

function overhang(neighbour: Cell | undefined, size: number, em: number, passage: boolean): number {
  if (neighbour?.mark || neighbour?.ruby || neighbour?.glued) return 0;
  if (passage) return 0.4 * em;
  if (!neighbour) return 0;
  const isBlankOrKana = neighbour?.shape === 'space' || /^[、。\u3041-\u30ff]/.test(neighbour?.glyphs[0]?.char ?? '');
  return size * (isBlankOrKana ? RUBY.overhangKana : RUBY.overhangKanji);
}

function drawMarks(line: Line, x: number, y: number, { markGap = 2, passage, columnPitch = Infinity }: DrawOptions): Item[] {
  const groups: PlacedCell[][] = [];
  line.cells.forEach((placed, i) => {
    if (!placed.cell.mark) return;
    if (i > 0 && line.cells[i - 1].cell.mark && !placed.cell.mark.first) groups.at(-1)!.push(placed);
    else groups.push([placed]);
  });
  return groups.flatMap((group, index) => {
    const { mark, style } = group[0].cell;
    const rubyWidth = Math.max(0, ...group.map(({ cell }) => cell.ruby?.cells[0]?.style.size ?? 0));
    const wavy = mark!.line === 'wavy';
    const lineX = passage ? x + style.size * (wavy ? 0.711 : 0.621) : x + style.size / 2 + rubyWidth + markGap;
    const top = y + group[0].y;
    const bottom = y + group.at(-1)!.y + group.at(-1)!.length;
    const ratio = passage ? style.size / 10.544 : 1;
    const side: Item = wavy ? wave(lineX, top, bottom, passage, ratio)
      : { kind: 'line', x1: lineX, y1: top, x2: lineX, y2: bottom, width: LINE_WIDTH * ratio };
    if (passage && mark!.first) {
      const size = style.size * (style.size < 7.5 ? 0.74 : 2 / 3);
      const previous = groups[index - 1]?.at(-1);
      const adjacent = previous && group[0].y - (previous.y + previous.length) < size;
      const offset = adjacent ? (previous.cell.mark!.line === 'wavy' ? 0.84 : 0.72) : (wavy ? 0.5 : 0.57);
      const left = x + style.size * offset;
      const room = columnPitch - (offset + 0.51) * style.size;
      const sx = Math.min(wavy || style.size < 7.5 ? 1 : 0.85, room / widthOf(mark!.label, size));
      return [side, ...glyphRuns(mark!.label, { ...style, size }, left, top - 0.65 * ratio, sx)];
    }
    return [side, ...(mark!.first ? drawLabel(mark!, style, lineX, top) : [])];
  });
}

function drawLabel({ label }: Mark, style: TextStyle, lineX: number, top: number): TextItem[] {
  if (!label.length) return [];
  const size = style.size * LABEL.scale;
  const left = lineX - (label[0].advance >= 1 ? 0.2 : 0.1) * size;
  return glyphRuns(label, { ...style, size, sx: undefined }, left, top - LABEL.rise);
}

function wave(x: number, top: number, bottom: number, passage = false, ratio = 1): PathItem {
  const inset = passage ? 0 : WAVE.inset;
  const amplitude = passage ? 0.65 * ratio : WAVE.amplitude;
  const from = top + inset;
  const count = Math.max(2, Math.round((bottom - inset - from) / (WAVE.halfPeriod * ratio)));
  const step = (bottom - inset - from) / count;
  const side = (i: number) => x + (i % 2 ? -amplitude : amplitude);
  const d: PathCommand[] = [['M', side(0), from]];
  for (let i = 0; i < count; i += 1) {
    const middle = from + (i + 0.5) * step;
    if (passage) d.push(['L', side(i + 1), from + (i + 1) * step]);
    else d.push(['C', side(i), middle, side(i + 1), middle, side(i + 1), from + (i + 1) * step]);
  }
  return { kind: 'path', d, stroke: WAVE.width * ratio };
}

export interface HorizontalOptions {
  align?: 'left' | 'center' | 'right';
  maxWidth?: number;
  spacing?: number;
}

export function horizontalText(
  text: string, style: TextStyle, fonts: Fonts, x: number, baseline: number, options: HorizontalOptions = {},
): TextItem[] {
  const { align = 'left', maxWidth = Infinity, spacing = 0 } = options;
  const glyphs = glyphsOf(text, style.font, fonts);
  const natural = widthOf(glyphs, style.size) * (style.sx ?? 1);
  const width = Math.min(natural, maxWidth);
  const left = x - { left: 0, center: width / 2, right: width }[align];
  if (!natural) return [];
  const sx = ((style.sx ?? 1) * width) / natural;
  if (!spacing) return glyphRuns(glyphs, style, left, baseline, sx);
  const extra = spacing * (glyphs.length - 1) * { left: 0, center: 0.5, right: 1 }[align];
  const spaced = glyphs.map((glyph) => ({ ...glyph, advance: glyph.advance + spacing / (style.size * sx) }));
  return glyphRuns(spaced, style, left - extra, baseline, sx);
}
