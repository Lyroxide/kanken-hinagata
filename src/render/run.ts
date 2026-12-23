import type { GlyphData, GlyphSource, TextItem } from '../layout/display.ts';

/** Top of the em box above the baseline, in 1/1000 em. */
export const EM_TOP = 880;
const EM_MIDDLE = 380;

export interface RunGlyph {
  char: string;
  data: GlyphData;
  offset: number;
}

export interface Run {
  vertical: boolean;
  x: number;
  y: number;
  right: [number, number];
  up: [number, number];
  glyphs: RunGlyph[];
}

export function runOf(item: TextItem, source: GlyphSource): Run {
  const width = item.size * (item.sx ?? 1);
  const height = item.size * (item.sy ?? 1);
  const sideways = item.dir === 'v' && item.sideways === true;
  const vertical = item.dir === 'v' && !sideways;
  const em = item.dir === 'v' ? height : width;
  const glyphs: RunGlyph[] = [];
  let distance = 0;
  if (em > 0) {
    item.chars.forEach((char, i) => {
      const data = source.glyph(item.font, char, vertical);
      if (data) glyphs.push({ char, data, offset: (distance / em) * 1000 });
      distance += item.advances[i];
    });
  }
  return {
    vertical,
    x: sideways ? item.x - (EM_MIDDLE / 1000) * width : item.x,
    y: item.y,
    right: sideways ? [0, height] : [width, 0],
    up: sideways ? [width, 0] : [0, -height],
    glyphs,
  };
}

export function decimal(value: number, places = 3): string {
  const unit = 10 ** places;
  return String(Math.round(value * unit) / unit);
}
