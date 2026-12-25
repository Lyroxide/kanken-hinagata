import type { GlyphData } from '../layout/display.ts';
import type { GlyphShape } from './glyf.ts';
import { shapeOf } from './glyf.ts';

export const UNITS_PER_EM = 1000;
export const ASCENT = 880;
export const DESCENT = -120;

export interface TrueTypeFont {
  file: Uint8Array;
  bounds: Pick<GlyphShape, 'xMin' | 'yMin' | 'xMax' | 'yMax'>;
}

/** CIDFontType2 needs only outlines and metrics. A browser fallback also supplies Unicode and naming tables. */
export function buildTrueType(glyphs: GlyphData[], extra: Record<string, Uint8Array> = {}): TrueTypeFont {
  const shapes = glyphs.map((glyph) => shapeOf(glyph.outline));
  const inked = shapes.filter((shape) => shape !== undefined);
  const extreme = (pick: (...values: number[]) => number, key: keyof GlyphShape) => pick(0, ...inked.map((shape) => shape[key]));
  const bounds = {
    xMin: extreme(Math.min, 'xMin'),
    yMin: extreme(Math.min, 'yMin'),
    xMax: extreme(Math.max, 'xMax'),
    yMax: extreme(Math.max, 'yMax'),
  };

  const loca = new Bytes(4 * glyphs.length + 4);
  const hmtx = new Bytes(4 * glyphs.length);
  let end = 0;
  glyphs.forEach((glyph, i) => {
    loca.u32(end);
    hmtx.u16(glyph.advance, shapes[i]?.xMin ?? 0);
    end += padded(glyph.outline.length);
  });
  loca.u32(end);
  const glyf = new Uint8Array(end);
  let at = 0;
  for (const { outline } of glyphs) {
    glyf.set(outline, at);
    at += padded(outline.length);
  }

  const minRightBearing = Math.min(...glyphs.map((glyph, i) => glyph.advance - (shapes[i]?.xMax ?? glyph.advance)));
  const head = new Bytes(54)
    .u32(0x00010000, 0x00010000, 0, 0x5f0f3cf5)
    .u16(0b11, UNITS_PER_EM)
    .u32(0, 0, 0, 0)
    .u16(bounds.xMin, bounds.yMin, bounds.xMax, bounds.yMax)
    .u16(0, 8, 2, 1, 0);
  const hhea = new Bytes(36)
    .u32(0x00010000)
    .u16(ASCENT, DESCENT, 0, Math.max(...glyphs.map((glyph) => glyph.advance)), bounds.xMin, minRightBearing, bounds.xMax)
    .u16(1, 0, 0, 0, 0, 0, 0, 0, glyphs.length);
  const maxp = new Bytes(32)
    .u32(0x00010000)
    .u16(glyphs.length, extreme(Math.max, 'points'), extreme(Math.max, 'contours'), 0, 0, 2);

  const tables = { glyf, head: head.data, hhea: hhea.data, hmtx: hmtx.data, loca: loca.data, maxp: maxp.data };
  return { file: assemble({ ...tables, ...extra }), bounds };
}

export function buildScreenFont(chars: Map<number, GlyphData>, family = 'Moshi Print'): Uint8Array {
  const codes = [...chars.keys()].sort((a, b) => a - b);
  const glyphs = [{ advance: UNITS_PER_EM, outline: new Uint8Array() }, ...codes.map((code) => chars.get(code)!)];
  // Windows UCS-4, format 12, one group per character. A 16-bit cmap loses Extension B and beyond.
  const length = 16 + 12 * codes.length;
  const cmap = new Bytes(12 + length).u16(0, 1, 3, 10).u32(12).u16(12, 0).u32(length, 0, codes.length);
  codes.forEach((code, i) => cmap.u32(code, code, i + 1));
  const names = new Map([
    [1, family],
    [2, 'Regular'],
    [4, `${family} Regular`],
    [6, `${family.replace(/\s+/g, '')}-Regular`],
  ]);
  const offset = 6 + 12 * names.size;
  const name = new Bytes(offset + [...names.values()].join('').length * 2).u16(0, names.size, offset);
  let at = 0;
  for (const [id, value] of names) {
    name.u16(3, 1, 0x409, id, value.length * 2, at);
    at += value.length * 2;
  }
  for (const value of names.values()) for (const ch of value) name.u16(ch.charCodeAt(0));
  const os2 = new Bytes(78)
    .u16(0, UNITS_PER_EM, 400, 5, 0)
    .u16(650, 699, 0, 140, 650, 699, 0, 479, 49, 258, 0)
    .u16(0, 0, 0, 0, 0)
    .u32(0, 1 << 27, 0, 0, tagNumber('MSHI'))
    .u16(0x40, Math.min(65535, codes[0]), Math.min(65535, codes.at(-1)!), ASCENT, DESCENT, 0, ASCENT, -DESCENT);
  const post = new Bytes(32).u32(0x30000, 0).u16(-75, 50);
  return buildTrueType(glyphs, { 'OS/2': os2.data, cmap: cmap.data, name: name.data, post: post.data }).file;
}

const padded = (length: number) => (length + 3) & ~3;

class Bytes {
  readonly data: Uint8Array;
  readonly #view: DataView;
  #at = 0;

  constructor(length: number) {
    this.data = new Uint8Array(length);
    this.#view = new DataView(this.data.buffer);
  }

  u16(...values: number[]): this {
    for (const value of values) {
      this.#view.setUint16(this.#at, value);
      this.#at += 2;
    }
    return this;
  }

  u32(...values: number[]): this {
    for (const value of values) {
      this.#view.setUint32(this.#at, value);
      this.#at += 4;
    }
    return this;
  }
}

/** The table directory must be ordered by unsigned tag. */
function assemble(tables: Record<string, Uint8Array>): Uint8Array {
  const entries = Object.entries(tables).sort(([a], [b]) => tagNumber(a) - tagNumber(b));
  const log = Math.floor(Math.log2(entries.length));
  const range = 16 << log;
  const directory = new Bytes(12 + 16 * entries.length)
    .u32(0x00010000)
    .u16(entries.length, range, log, 16 * entries.length - range);
  const starts: Record<string, number> = {};
  let length = directory.data.length;
  for (const [tag, data] of entries) {
    starts[tag] = length;
    directory.u32(tagNumber(tag), checksum(data), length, data.length);
    length += padded(data.length);
  }
  const file = new Uint8Array(length);
  file.set(directory.data);
  for (const [tag, data] of entries) file.set(data, starts[tag]);
  const checkSumAdjustment = 8;
  new DataView(file.buffer).setUint32(starts.head + checkSumAdjustment, 0xb1b0afba - checksum(file));
  return file;
}

const tagNumber = (tag: string) => [...tag].reduce((number, letter) => number * 256 + letter.charCodeAt(0), 0);

function checksum(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const whole = data.length & ~3;
  let sum = 0;
  for (let at = 0; at < whole; at += 4) sum = (sum + view.getUint32(at)) >>> 0;
  for (let at = whole; at < data.length; at++) sum = (sum + data[at] * 2 ** (24 - 8 * (at - whole))) >>> 0;
  return sum;
}
