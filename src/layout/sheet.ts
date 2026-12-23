import type { Meta } from '../model/paper.ts';
import type { Fonts, Item, Page } from './display.ts';
import type { Cell, LineOptions, TextStyle } from './text.ts';
import { drawLine, horizontalText, instructionCells, setLine, spaceCell, textCells, verticalText } from './text.ts';

export const mincho = (size: number): TextStyle => ({ font: 'mincho', size });
export const gothic = (size: number): TextStyle => ({ font: 'gothic', size });
const title = (size: number): TextStyle => ({ font: 'title', size });
export { kanaNumbers } from '../model/answers.ts';

export class Sheet {
  readonly page: Page = { items: [], overflow: [] };
  readonly fonts: Fonts;

  constructor(fonts: Fonts) {
    this.fonts = fonts;
  }

  add(...items: Item[]) {
    this.page.items.push(...items);
  }

  flag(ref: string) {
    if (!this.page.overflow.includes(ref)) this.page.overflow.push(ref);
  }

  clip(ref: string) {
    this.flag(ref);
    const clipped = this.page.clipped ??= [];
    if (!clipped.includes(ref)) clipped.push(ref);
  }

  hit(ref: string, x: number, y: number, w: number, h: number, answer?: number) {
    this.add({ kind: 'hit', ref, x, y, w, h, answer });
  }

  rule(x1: number, y1: number, x2: number, y2: number, width: number, dash?: number[]) {
    this.add({ kind: 'line', x1, y1, x2, y2, width, dash });
  }

  box(left: number, top: number, right: number, bottom: number, stroke: number, dash?: number[]) {
    this.add({ kind: 'rect', x: left, y: top, w: right - left, h: bottom - top, stroke, dash });
  }

  horizontal(text: string, style: TextStyle, x: number, baseline: number, maxWidth?: number) {
    this.add(...horizontalText(text, style, this.fonts, x, baseline, { align: 'center', maxWidth }));
  }

  vertical(text: string, style: TextStyle, x: number, y: number, pitch = style.size) {
    this.add(...verticalText(text, style, this.fonts, x, y, { pitch: pitch / style.size }));
  }

  fit(ref: string, cells: Cell[], x: number, y: number, options: LineOptions, floor = 0.7) {
    const line = setLine(cells, { ...options, minSy: 0 });
    if (line.sy < floor) this.flag(ref);
    this.add(...drawLine(line, x, y));
    return line.end;
  }

  instruction(text: string, x: number, y: number, pitch = 9.904, size = 9.3) {
    const cells = instructionCells(text, mincho(size), this.fonts);
    this.add(...drawLine(setLine(cells, { pitch: pitch / size }), x, y));
  }

  section(n: number, x: number, baseline: number) {
    this.horizontal('一二三四五六七八九'[n - 1], gothic(9.27), x, baseline);
    for (const side of [-1, 1]) {
      const edge = x + side * 3.67;
      const bend = x + side * 6.9;
      this.add({
        kind: 'path', stroke: 0.52,
        d: [['M', edge, baseline - 9.25], ['C', bend, baseline - 6.3, bend, baseline - 0.6, edge, baseline + 2.4]],
      });
    }
  }

  points(x: number, baseline: number, total: number, ...parts: string[]) {
    this.horizontal(`(${total})`, { font: 'sans', size: 9.8 }, x - 0.4, baseline, 16.7);
    parts.forEach((part, i) => this.horizontal(part, { font: 'sans', size: 7 }, x - 0.4, baseline + 7.75 + i * 6.8, 16.5));
  }

  grade(x: number, y: number, scale = 1) {
    this.box(x - 12.55 * scale, y, x + 12.55 * scale, y + 64.7 * scale, 1.26);
    this.horizontal('１', { ...gothic(19.05 * scale), sx: 0.83 }, x + scale, y + 24.35 * scale);
    this.horizontal('級', gothic(20.45 * scale), x, y + 56.6 * scale);
  }

  questionMargin(page: 1 | 2) {
    const first = page === 1;
    const x = first ? 28.18 : 1009.29;
    this.add({ kind: 'rect', x: x - 12.2, y: 35.67, w: 24.4, h: 104.07, fill: 'black' });
    this.vertical('問題', { ...gothic(13.23), color: 'white' }, x, 44.38);
    this.vertical(first ? '【１まいめ】' : '【２まいめ】', { ...gothic(10.24), color: 'white' }, x, 70.25);
    this.grade(first ? 923.94 : 898.88, first ? 50.81 : 51.6);
    const left = first ? 949.56 : 921.05;
    const right = first ? 978.57 : 948.7;
    this.box(left, 515.57, right, 676.16, 0.4);
    this.rule(left, 527, right, 527, 0.4);
    this.horizontal('氏　名', mincho(9.02), (left + right) / 2, 524.6, right - left - 2.5);
  }

  masthead(meta: Meta, answers = false) {
    const left = answers ? 962.85 : 949.68;
    const top = answers ? 22.05 : 52.68;
    const side = answers ? 28.5 : 26.58;
    this.box(left, top, left + 2 * side, top + side, 0.65);
    this.add({ kind: 'rect', x: left + side, y: top, w: side, h: side, fill: 'black' });
    this.horizontal('模', title(side * 0.92), left + side / 2, top + side * 0.84);
    this.horizontal('試', { ...title(side * 0.92), color: 'white' }, left + side * 1.5, top + side * 0.84);

    const main = answers ? 977.7 : 964.55;
    const outer = answers ? 1009 : 993.25;
    const y = answers ? 76.6 : 102.25;
    const dateY = answers ? 546.75 : meta.author ? 292 : 488.55;
    const field = (key: keyof Meta, text: string | Cell[], style: TextStyle, x: number, start: number, end: number,
      pitch = style.size, align: LineOptions['align'] = 'start') => {
      const ref = `meta.${key}`;
      const cells = typeof text === 'string' ? textCells(text, style, this.fonts) : text;
      for (const cell of cells) {
        if (cell.glyphs.length === 1 && /^[0-9０-９]$/.test(cell.glyphs[0].char)) {
          cell.style = { ...cell.style, size: style.size * 1.13, sx: style.font === 'title' ? 1.16 : 1.1 };
          cell.inset += style.size * 0.065;
        }
      }
      this.fit(ref, cells, x, start, { height: end - start, pitch: pitch / style.size, align });
      this.hit(ref, x - style.size / 2, start, style.size, end - start);
    };
    field('edition', meta.edition, title(answers ? 16.85 : 15.6), outer, y, answers ? 420 : dateY - 8, answers ? 17.34 : 16);
    const [, round, name] = /^(第[０-９0-9一二三四五六七八九十百]+回)\s*(.*)$/u.exec(meta.title.trim()) ?? ['', '', meta.title.trim()];
    const headingY = round ? y + (answers ? 77.3 : 70) : y;
    if (round) field('title', round, title(answers ? 17.75 : 16.45), main, y, headingY - 7, answers ? 20 : 18.45);
    const suffix = answers ? '標準解答' : '試験問題';
    const heading = name.replace(/(?:試験問題|標準解答)$/, '').trim() || (round ? '' : '漢検一級模試');
    const headingBottom = answers ? 515 : 504;
    const normal = answers ? 27.45 : 25.55;
    const headingCells = (style: TextStyle) => [
      ...textCells(heading, style, this.fonts),
      ...(heading ? [spaceCell(style.size / 3, style)] : []),
      ...textCells(suffix, style, this.fonts),
    ];
    const length = setLine(headingCells(title(normal))).end;
    const size = Math.max(16, Math.min(normal, normal * (headingBottom - headingY) / length));
    field('title', headingCells(title(size)), title(size), main, headingY, headingBottom, size * (answers ? 1.017 : 1));
    const date = meta.date.trim() ? `検定日　${meta.date}` : '検定日　　　　年　　月　　日';
    field('date', date, mincho(answers ? 13 : 12.25), outer, dateY, answers ? 709 : dateY + 188, answers ? 13.34 : 12.27);
    if (meta.author) {
      const style = mincho(answers ? 13.5 : 12.35);
      const [prefix] = /^[（(][^（）()]{1,4}[）)](?=.)/u.exec(meta.author) ?? [''];
      const author = [
        ...textCells(prefix, mincho(style.size * 0.56), this.fonts),
        ...textCells(meta.author.slice(prefix.length), style, this.fonts),
      ];
      field('author', author, style, answers ? main : outer, answers ? 529 : 514, answers ? 709 : 676,
        answers ? 13.65 : 12.5, 'end');
    }
    if (answers) {
      field('note', meta.note, gothic(10.75), outer, 427.5, 533.5, 13.25, 'center');
    } else {
      if (Array.from(meta.note).length > 9) this.flag('meta.note');
      this.horizontal(meta.note, gothic(10.45), 975.5, 689.43, 68);
      this.hit('meta.note', 941.5, 679, 68, 14);
    }
  }
}
