import type { Segment } from '../model/markup.ts';
import type { FontId, Fonts } from './display.ts';

export interface TextStyle {
  font: FontId;
  size: number;
  sx?: number;
  color?: 'black' | 'white';
}

export interface Glyph {
  char: string;
  font: FontId;
  advance: number;
  missing?: string;
}

export interface Mark {
  line: 'straight' | 'wavy';
  label: Glyph[];
}

export interface Frame {
  w: number;
  h: number;
  stroke: number;
  text: Cell[];
}

export interface Cell {
  shape: 'upright' | 'tcy' | 'sideways' | 'dash' | 'space' | 'frame';
  glyphs: Glyph[];
  style: TextStyle;
  inkScale?: number;
  body: number;
  lead: number;
  trail: number;
  inset: number;
  glued?: boolean;
  mark?: Mark & { first: boolean };
  ruby?: { cells: Cell[]; span: number };
  voicing?: Glyph;
  frame?: Frame;
}

const OPENING = '（〔［｛〈《「『【〘〖｟〝';
const CLOSING = '）〕］｝〉》」』】〙〗｠〟';
const PAUSE = '、。，．';
const NOT_FIRST = `${CLOSING}${PAUSE}・：；？！‼⁇⁈⁉々〻ゝゞヽヾ〜～`;
const STRICT_NOT_FIRST = 'ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶー';

const WORD_SPACE = 0.26;
const RUBY_SCALE = 0.5;

const HALF_WIDTH_KANA = /[\uff61-\uff9f]+/g;
const DETACHED_VOICING = /[\u3041-\u30ff][\u3099\u309a]/g;
const INVISIBLE = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g;
const TOKEN = /([0-9A-Za-zÀ-ÖØ-öø-ɏ]+(?:[.,:'’&/+-][0-9A-Za-zÀ-ÖØ-öø-ɏ]+)*)|([—―─]+)|([…‥]+)|([\t \u00a0\u2000-\u200a\u202f])|(\u3000)|([^0-9A-Za-zÀ-ÖØ-öø-ɏ—―─…‥\t \u00a0\u2000-\u200a\u202f\u3000]+)/g;

const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
// Japanese characters that never join their neighbours: no combining marks, selectors, surrogates or half-width kana.
const JAPANESE = '\\u3001-\\u3029\\u3030-\\u3098\\u309b-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff01-\\uff60';
const PLAIN = new RegExp(`^[${JAPANESE}]*$`);
export const SEPARATE = new RegExp(`^[ -~\\u2010-\\u2027\\u3000${JAPANESE}]*$`);

/** The segmenter is exact but slow, and nearly all text can do without it. */
const graphemes = (text: string): string[] =>
  SEPARATE.test(text) ? text.split('') : Array.from(segmenter.segment(text), ({ segment }) => segment);

export const toFullWidth = (c: string) => (c === '~' ? '〜' : c.length === 1 && c >= '!' && c <= '~' ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c);

export function glyphsOf(text: string, font: FontId, fonts: Fonts): Glyph[] {
  return graphemes(text).map((grapheme) => glyphOf(grapheme, font, fonts));
}

function glyphOf(char: string, font: FontId, fonts: Fonts): Glyph {
  const found = fonts.resolve(font, char);
  if (found) return { char, font: found, advance: fonts.advance(found, char) };
  const withoutSelector = char.replace(/[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]+$/u, '');
  if (withoutSelector !== char) return glyphOf(withoutSelector, font, fonts);
  return { char: '〓', font: fonts.resolve(font, '〓') ?? font, advance: 1, missing: char };
}

export function textCells(text: string, style: TextStyle, fonts: Fonts): Cell[] {
  if (PLAIN.test(text)) return text.split('').map((char) => characterCell(char, style, fonts));
  const clean = text
    .replace(INVISIBLE, '')
    .replace(HALF_WIDTH_KANA, (s) => s.normalize('NFKC'))
    // Not the whole string: NFC would turn compatibility ideographs into their unified forms.
    .replace(DETACHED_VOICING, (s) => s.normalize('NFC'));
  return Array.from(clean.matchAll(TOKEN)).flatMap(([, word, dash, leader, space, wideSpace, other]) => {
    if (word) return wordCells(word, style, fonts);
    if (dash) return [plainCell('dash', [], style, dash.length)];
    if (leader) return [plainCell('upright', glyphsOf(leader, style.font, fonts), style, leader.length)];
    if (space) return [spaceCell(WORD_SPACE * style.size, style)];
    if (wideSpace) return [spaceCell(style.size, style)];
    return graphemes(other).map((grapheme) => characterCell(grapheme, style, fonts));
  });
}

function wordCells(word: string, style: TextStyle, fonts: Fonts): Cell[] {
  if (/^[0-9]{1,3}$/.test(word)) return [plainCell('tcy', glyphsOf(word, style.font, fonts), style, 1)];
  if (/^([0-9]+|[A-Za-z])$/.test(word)) return Array.from(word, (c) => characterCell(toFullWidth(c), style, fonts));
  const glyphs = glyphsOf(word, style.font, fonts);
  return [plainCell('sideways', glyphs, style, glyphs.reduce((sum, g) => sum + g.advance, 0))];
}

function characterCell(grapheme: string, style: TextStyle, fonts: Fonts): Cell {
  const voicing = grapheme.length > 1 ? /^.([\u3099\u309a])$/su.exec(grapheme)?.[1] : undefined;
  const char = toFullWidth(voicing ? grapheme.slice(0, -1) : grapheme);
  const cell = plainCell('upright', [glyphOf(char, style.font, fonts)], style, 1);
  if (voicing) cell.voicing = glyphOf(voicing === '\u3099' ? '゛' : '゜', style.font, fonts);
  const half = style.size / 2;
  if (OPENING.includes(char)) return { ...cell, lead: half, body: half, inset: half };
  if (CLOSING.includes(char) || PAUSE.includes(char)) return { ...cell, body: half, trail: half };
  if (char === '・') return { ...cell, lead: half / 2, body: half, trail: half / 2, inset: half / 2 };
  return cell;
}

const plainCell = (shape: Cell['shape'], glyphs: Glyph[], style: TextStyle, em: number): Cell => ({
  shape, glyphs, style, body: em * style.size, lead: 0, trail: 0, inset: 0,
});

export const spaceCell = (length: number, style: TextStyle): Cell => ({ ...plainCell('space', [], style, 0), body: length });

export function frameCell(style: TextStyle, text: Cell[] = []): Cell {
  const { size } = style;
  const frame = { w: (text.length ? 1.1 : 0.97) * size, h: 2.07 * size, stroke: 0.5, text };
  return { ...plainCell('frame', [], style, 2), frame };
}

export const tightBrackets = (cells: Cell[]): Cell[] =>
  cells.map((c) => (isOpening(c) || isClosing(c) ? { ...c, lead: 0, trail: 0 } : c));

export const withMark = (cells: Cell[], line: Mark['line'], label: Glyph[] = []): Cell[] =>
  cells.map((c, i) => ({ ...c, mark: { line, label, first: i === 0 } }));

export const withRuby = (cells: Cell[], ruby: string, fonts: Fonts, scale = RUBY_SCALE): Cell[] =>
  cells.map((c, i) => {
    if (i > 0) return { ...c, glued: true };
    const style: TextStyle = { ...c.style, size: c.style.size * scale };
    return { ...c, ruby: { cells: textCells(ruby, style, fonts), span: cells.length } };
  });

type MarkSegment = Extract<Segment, { kind: 'mark' }>;

export interface MarkupOptions {
  wavy?: boolean;
  rubyScale?: number;
  label?: (mark: MarkSegment) => string;
}

export function markupCells(segments: Segment[], style: TextStyle, fonts: Fonts, options: MarkupOptions = {}): Cell[] {
  return segments.flatMap((s) => {
    if (s.kind === 'text') return textCells(s.text, style, fonts);
    if (s.kind === 'ruby') return withRuby(textCells(s.text, style, fonts), s.ruby, fonts, options.rubyScale);
    const cells = textCells(s.text, s.style === 'kaki' ? { ...style, font: 'gothic' } : style, fonts);
    const label = glyphsOf(options.label?.(s) ?? '', style.font, fonts);
    const marked = withMark(cells, options.wavy && s.style === 'yomi' ? 'wavy' : 'straight', label);
    if (s.style === 'kaki') {
      for (const cell of marked) cell.inkScale = 0.935;
    }
    return marked;
  });
}

export function instructionCells(source: string, style: TextStyle, fonts: Fonts): Cell[] {
  const gothic: TextStyle = { ...style, font: 'gothic' };
  return Array.from(source.matchAll(/\*([^*]+)\*|\[([^\]]+)\]|(□)|[^*[□]+/g)).flatMap(([plain, emphasis, framed, blank]) => {
    if (blank) return [frameCell(style)];
    if (framed) return [frameCell(style, textCells(framed, { ...gothic, size: style.size * 0.91 }, fonts))];
    const cells = tightBrackets(textCells(emphasis ?? plain, emphasis ? gothic : style, fonts));
    if (!emphasis && style.font === 'mincho') {
      for (const cell of cells) cell.inkScale = 1.076;
    }
    return cells;
  });
}

export function missingChars(cells: Cell[]): string[] {
  const found = (list: Cell[]): string[] => list.flatMap((c) => [
    ...[...c.glyphs, ...(c.mark?.first ? c.mark.label : [])].flatMap((g) => g.missing ?? []),
    ...found(c.ruby?.cells ?? []),
    ...found(c.frame?.text ?? []),
  ]);
  return [...new Set(found(cells))];
}

const isOneOf = (set: string) => (cell: Cell) => cell.shape === 'upright' && set.includes(cell.glyphs[0].char);
export const isOpening = isOneOf(OPENING);
export const isClosing = isOneOf(CLOSING);
export const isPause = isOneOf(PAUSE);
const isNotFirst = isOneOf(NOT_FIRST);
const isSmallKanaOrChoon = isOneOf(STRICT_NOT_FIRST);

export const canBreak = (cells: Cell[], k: number, strict = false): boolean =>
  k >= cells.length || (!cells[k].glued && !isNotFirst(cells[k]) && !isOpening(cells[k - 1])
    && (!strict || !isSmallKanaOrChoon(cells[k])));
