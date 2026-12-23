/**
 * What the layout engine produces and both renderers (SVG preview, PDF) consume.
 * Units are points; the origin is the top left of a B4 landscape page, y pointing down.
 */
export const PAGE_WIDTH = 1031.81;
export const PAGE_HEIGHT = 728.5;

/**
 * mincho: body text. gothic: bold emphasis. title: heavy mincho. sans: digits of the 配点.
 * fallback: rare ideographs the others lack; only `Fonts.resolve` chooses it.
 */
export type FontId = 'mincho' | 'gothic' | 'title' | 'sans' | 'fallback';

export interface TextItem {
  kind: 'text';
  font: FontId;
  size: number;
  /** v: upright glyphs going down (vertical forms where the font has them). h: left to right. */
  dir: 'v' | 'h';
  /** v: x is the column's centre line, y the top of the first em box. h: x is the left edge, y the baseline. */
  x: number;
  y: number;
  /** One entry per glyph: a character, plus its variation selector if any. */
  chars: string[];
  /** Distance from each glyph's origin to the next one's, in points, scaling included. */
  advances: number[];
  /** Glyph scale on top of `size`, default 1: sx narrows (長体), sy flattens (平体). */
  sx?: number;
  sy?: number;
  color?: 'black' | 'white';
  /** v only: glyphs lie on their side, turned 90° clockwise (Latin words). */
  sideways?: boolean;
}

export interface LineItem {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  dash?: number[];
}

export interface RectItem {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  stroke?: number;
  fill?: 'black' | 'white';
  dash?: number[];
}

export type PathCommand = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];

export interface PathItem {
  kind: 'path';
  d: PathCommand[];
  stroke?: number;
  fill?: 'black' | 'white';
}

/** Not drawn: the area belonging to an editor field, e.g. 'yomi.3', 'goi.items.0', 'passages.1', 'meta.title'. */
export interface HitItem {
  kind: 'hit';
  x: number;
  y: number;
  w: number;
  h: number;
  ref: string;
  /** Local answer field within this question or passage, when clicking the answer key. */
  answer?: number;
}

export type Item = TextItem | LineItem | RectItem | PathItem | HitItem;

export interface Page {
  items: Item[];
  /** Places where text had to be squeezed past legibility or ran out of room; refs as in HitItem. */
  overflow: string[];
  /** Subset of overflow where some content did not fit at all. Never silently export a partial page. */
  clipped?: string[];
  /** Body size of section nine, before scaling to the selected print format. */
  passageSize?: number;
}

export interface Fonts {
  resolve(font: FontId, char: string): FontId | null;
  supportsVariant?(char: string): boolean;
  advance(font: FontId, char: string): number;
}

/** One glyph as stored in the font packs: a TrueType `glyf` entry without instructions. */
export interface GlyphData {
  /** 1000 units per em. */
  advance: number;
  outline: Uint8Array;
}

export interface GlyphSource {
  glyph(font: FontId, char: string, vertical: boolean): GlyphData | undefined;
}
