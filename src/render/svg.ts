import type { GlyphData, GlyphSource, HitItem, Item, LineItem, Page, PathItem, RectItem, TextItem } from '../layout/display.ts';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../layout/display.ts';
import { svgPathOf } from './glyf.ts';
import { decimal, EM_TOP, runOf } from './run.ts';

const paths = new WeakMap<GlyphData, string>();

/**
 * The page as a complete <svg> with a transparent background. Areas of editor fields are on top, as
 * <rect class="hit" data-ref="…">. `idPrefix` keeps the ids of several pages in one document apart.
 */
export function renderSvg(page: Page, source: GlyphSource, idPrefix: string, crop?: RectItem): string {
  const ids = new Map<GlyphData, string>();
  let defs = '';
  let drawing = '';
  let hits = '';

  const idOf = (glyph: GlyphData): string => {
    let id = ids.get(glyph);
    if (id === undefined) {
      id = `${idPrefix}${ids.size}`;
      ids.set(glyph, id);
      defs += `<path id="${id}" d="${pathOf(glyph)}"/>`;
    }
    return id;
  };
  for (const item of page.items) {
    if (item.kind === 'hit') hits += hitRect(item);
    else if (item.kind === 'text') drawing += textGroup(item, source, idOf);
    else drawing += shape(item);
  }
  const bounds = crop ? [crop.x - 1, crop.y - 1, crop.w + 2, crop.h + 2] : [0, 0, PAGE_WIDTH, PAGE_HEIGHT];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.join(' ')}"><defs>${defs}</defs>${drawing}${hits}</svg>`;
}

function pathOf(glyph: GlyphData): string {
  let path = paths.get(glyph);
  if (path === undefined) {
    path = svgPathOf(glyph.outline);
    paths.set(glyph, path);
  }
  return path;
}

function textGroup(item: TextItem, source: GlyphSource, idOf: (glyph: GlyphData) => string): string {
  const { vertical, x, y, right, up, glyphs } = runOf(item, source);
  let uses = '';
  for (const { data, offset } of glyphs) {
    if (!data.outline.length) continue;
    const left = vertical ? -data.advance / 2 : offset;
    const down = vertical ? offset + EM_TOP : 0;
    uses += `<use href="#${idOf(data)}" x="${decimal(left, 1)}" y="${decimal(down, 1)}"/>`;
  }
  if (!uses) return '';
  const matrix = [right[0], right[1], -up[0], -up[1]].map((value) => decimal(value / 1000, 6));
  const color = item.color === 'white' ? ' fill="#fff"' : '';
  return `<g transform="matrix(${matrix.join(' ')} ${decimal(x)} ${decimal(y)})"${color}>${uses}</g>`;
}

function shape(item: Exclude<Item, TextItem | HitItem>): string {
  if (item.kind === 'line') {
    const { x1, y1, x2, y2 } = item;
    return `<path d="M${decimal(x1)} ${decimal(y1)}L${decimal(x2)} ${decimal(y2)}"${paint(item)}/>`;
  }
  if (item.kind === 'rect') return `<rect${box(item)}${paint(item)}/>`;
  const d = item.d.map(([command, ...numbers]) => command + numbers.map((n) => decimal(n)).join(' ')).join('');
  return `<path d="${d}"${paint(item)}/>`;
}

const box = ({ x, y, w, h }: RectItem | HitItem) =>
  ` x="${decimal(x)}" y="${decimal(y)}" width="${decimal(w)}" height="${decimal(h)}"`;

function paint(item: LineItem | RectItem | PathItem): string {
  const width = item.kind === 'line' ? item.width : item.stroke;
  const fill = item.kind === 'line' ? undefined : item.fill;
  const dash = item.kind === 'path' ? undefined : item.dash;
  return [
    ` fill="${fill ?? 'none'}"`,
    width ? ` stroke="#000" stroke-width="${decimal(width)}" stroke-miterlimit="10"` : '',
    width && dash?.length ? ` stroke-dasharray="${dash.map((n) => decimal(n)).join(' ')}"` : '',
  ].join('');
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '"': '&quot;' };

const hitRect = (item: HitItem) =>
  `<rect class="hit" data-ref="${item.ref.replace(/[&<"]/g, (c) => ESCAPES[c])}"${box(item)} fill="transparent"/>`;
