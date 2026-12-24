import type { TextStyle } from './cells.ts';
import { textCells } from './cells.ts';
import type { Fonts, Item } from './display.ts';
import { drawLine } from './draw.ts';
import type { LineOptions } from './line.ts';
import { setLine } from './line.ts';

export type { Cell, Glyph, MarkupOptions, TextStyle } from './cells.ts';
export {
  frameCell, glyphsOf, instructionCells, isClosing, isOpening, markupCells, missingChars, spaceCell, textCells, tightBrackets, withMark, withRuby,
} from './cells.ts';
export type { BreakOptions, Line, LineOptions, PlacedCell } from './line.ts';
export { breakLines, setLine, splitAtPause } from './line.ts';
export type { DrawOptions, HorizontalOptions } from './draw.ts';
export { drawLine, horizontalText } from './draw.ts';

export function verticalText(text: string, style: TextStyle, fonts: Fonts, x: number, y: number, options: LineOptions = {}): Item[] {
  return drawLine(setLine(textCells(text, style, fonts), options), x, y);
}
