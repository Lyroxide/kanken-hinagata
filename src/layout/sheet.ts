import { levelNames } from '../model/paper.ts';
import type { Level, Meta } from '../model/paper.ts';
import type { Fonts, Item, Page } from './display.ts';
import type { Cell, LineOptions, TextStyle } from './text.ts';
import { drawLine, horizontalText, instructionCells, setLine, spaceCell, textCells, verticalText } from './text.ts';

export const mincho = (size: number): TextStyle => ({ font: 'mincho', size });
export const gothic = (size: number): TextStyle => ({ font: 'gothic', size });
const title = (size: number): TextStyle => ({ font: 'title', size });
export { kanaNumbers } from '../model/answers.ts';

interface Margin {
  tab: { x: number; top: number; title: number; sheet: number };
  grade: { x: number; y: number; lines: number[] };
  name: { left: number; right: number; top: number; bottom: number; rule: number };
}

const MARGINS: Record<Level, [Margin, Margin]> = {
  1: [
    {
      tab: { x: 28.18, top: 35.67, title: 8.71, sheet: 34.58 }, grade: { x: 923.94, y: 50.81, lines: [24.35, 56.6] },
      name: { left: 949.56, right: 978.57, top: 515.57, bottom: 676.16, rule: 527 },
    },
    {
      tab: { x: 1009.29, top: 35.67, title: 8.71, sheet: 34.58 }, grade: { x: 898.88, y: 51.6, lines: [24.35, 56.6] },
      name: { left: 921.05, right: 948.7, top: 515.57, bottom: 676.16, rule: 527 },
    },
  ],
  jun1: [
    {
      tab: { x: 28.36, top: 35.9, title: 10.62, sheet: 37.62 }, grade: { x: 924.55, y: 51.1, lines: [19.58, 40.2, 61.47] },
      name: { left: 949.89, right: 978.9, top: 515.62, bottom: 676.4, rule: 527.42 },
    },
    {
      tab: { x: 1009.35, top: 34.6, title: 10.36, sheet: 36.85 }, grade: { x: 893.88, y: 52.66, lines: [20.6, 39.71, 60.09] },
      name: { left: 919.19, right: 946.87, top: 516.72, bottom: 677.42, rule: 528.51 },
    },
  ],
};

interface Type {
  size: number;
  pitch: number;
}

interface Masthead {
  seal: { left: number; top: number; side: number };
  main: number;
  outer: number;
  top: number;
  edition: Type & { bottom?: number; dx?: number };
  round: Type;
  roundHeight: number;
  heading: { size: number; pitchEm: number; bottom: number };
  date: Type & { top: number; bottom: number; gapEm: number };
  author: Type & { top: number; bottom: number; prefixScale: number; dx?: number };
  note?: { x: number; pitch: number };
  digit: { size: number; body: number; inset: number };
}

const MASTHEADS: Record<Level, Record<'questions' | 'answers', Masthead>> = {
  1: {
    questions: {
      seal: { left: 949.68, top: 52.68, side: 26.58 }, main: 964.55, outer: 993.25, top: 102.25,
      edition: { size: 15.6, pitch: 16 }, round: { size: 16.45, pitch: 18.45 }, roundHeight: 70,
      heading: { size: 25.55, pitchEm: 1, bottom: 504 }, date: { size: 12.25, pitch: 12.27, top: 292, bottom: 480, gapEm: 1 },
      author: { size: 12.35, pitch: 12.5, top: 514, bottom: 676, prefixScale: 0.56 }, digit: { size: 1.13, body: 1, inset: 0.065 },
    },
    answers: {
      seal: { left: 962.85, top: 22.05, side: 28.5 }, main: 977.7, outer: 1009, top: 76.6,
      edition: { size: 16.85, pitch: 17.34, bottom: 420 }, round: { size: 17.75, pitch: 20 }, roundHeight: 77.3,
      heading: { size: 27.45, pitchEm: 1.017, bottom: 515 }, date: { size: 13, pitch: 13.34, top: 546.75, bottom: 709, gapEm: 1 },
      author: { size: 13.5, pitch: 13.65, top: 529, bottom: 709, prefixScale: 0.56 }, note: { x: 1009, pitch: 13.25 },
      digit: { size: 1.13, body: 1, inset: 0.065 },
    },
  },
  jun1: {
    questions: {
      seal: { left: 949.68, top: 52.68, side: 26.58 }, main: 964.55, outer: 993.25, top: 102.5,
      edition: { size: 15.6, pitch: 16 }, round: { size: 16.45, pitch: 18.7 }, roundHeight: 69.97,
      heading: { size: 24.9, pitchEm: 1.0237, bottom: 504 }, date: { size: 12, pitch: 12.7, top: 291.45, bottom: 480, gapEm: 0.68 },
      author: { size: 12.5, pitch: 12.6, top: 505, bottom: 676.9, prefixScale: 0.5, dx: 0.65 },
      digit: { size: 1.13, body: 0.986, inset: 0.015 },
    },
    answers: {
      seal: { left: 962.85, top: 22.05, side: 28.5 }, main: 977.8, outer: 1009.35, top: 77.05,
      edition: { size: 16.85, pitch: 17.34, bottom: 420, dx: 0.6 }, round: { size: 17.75, pitch: 20.25 }, roundHeight: 76.55,
      heading: { size: 27.3, pitchEm: 1.0255, bottom: 515 }, date: { size: 13.2, pitch: 13.08, top: 547.35, bottom: 712, gapEm: 0.39 },
      author: { size: 14.9, pitch: 15.2, top: 519, bottom: 707.7, prefixScale: 0.52, dx: 0.2 }, note: { x: 1009.45, pitch: 13.45 },
      digit: { size: 1.13, body: 1, inset: 0.015 },
    },
  },
};

export class Sheet {
  readonly page: Page = { items: [], overflow: [] };
  readonly fonts: Fonts;
  readonly level: Level;

  constructor(fonts: Fonts, level: Level = '1') {
    this.fonts = fonts;
    this.level = level;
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

  horizontal(text: string, style: TextStyle, x: number, baseline: number, maxWidth?: number, spacing?: number) {
    this.add(...horizontalText(text, style, this.fonts, x, baseline, { align: 'center', maxWidth, spacing }));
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
    this.horizontal('一二三四五六七八九十'[n - 1], gothic(9.27), x, baseline);
    for (const side of [-1, 1]) {
      const edge = x + side * 3.67;
      const bend = x + side * 6.9;
      this.add({
        kind: 'path', stroke: 0.52,
        d: [['M', edge, baseline - 9.25], ['C', bend, baseline - 6.3, bend, baseline - 0.6, edge, baseline + 2.4]],
      });
    }
  }

  points(x: number, baseline: number, total: number, parts: string | string[] = [], lead = this.level === 'jun1' ? 8.35 : 7.75) {
    this.horizontal(`(${total})`, { font: 'sans', size: 9.8 }, x - 0.4, baseline, 16.7);
    [parts].flat().forEach((part, i) => {
      const spacing = this.level === 'jun1' ? (part.length < 4 ? 1.17 : 0.35) : 0;
      this.horizontal(part, { font: 'sans', size: 7 }, x - 0.4, baseline + lead + i * 6.8, 16.5, spacing);
    });
  }

  grade(x: number, y: number, lines: number[], scale = 1) {
    if (this.level === 'jun1') {
      this.box(x - 12.53 * scale, y, x + 12.53 * scale, y + 64.62 * scale, 1.12);
      const middle = x + 0.18 * scale;
      this.horizontal('準', gothic(20.7 * scale), middle, y + lines[0] * scale);
      this.horizontal('１', { ...gothic(17 * scale), sx: 0.93 }, middle, y + lines[1] * scale);
      this.horizontal('級', gothic(20.45 * scale), middle, y + lines[2] * scale);
      return;
    }
    this.box(x - 12.55 * scale, y, x + 12.55 * scale, y + 64.7 * scale, 1.26);
    this.horizontal('１', { ...gothic(19.05 * scale), sx: 0.83 }, x + scale, y + lines[0] * scale);
    this.horizontal('級', gothic(20.45 * scale), x, y + lines[1] * scale);
  }

  questionMargin(page: 1 | 2) {
    const jun1 = this.level === 'jun1';
    const { tab, grade, name: { left, right, top, bottom, rule } } = MARGINS[this.level][page - 1];
    this.add({ kind: 'rect', x: tab.x - 12.2, y: tab.top, w: 24.4, h: 104.07, fill: 'black' });
    const x = tab.x + (jun1 ? 0.15 : 0);
    this.vertical('問題', { ...gothic(jun1 ? 12.9 : 13.23), color: 'white' }, x, tab.top + tab.title, 13.23);
    this.vertical(page === 1 ? '【１まいめ】' : '【２まいめ】', { ...gothic(jun1 ? 9.5 : 10.24), color: 'white' }, x,
      tab.top + tab.sheet, jun1 ? 10.03 : 10.24);
    this.grade(grade.x, grade.y, grade.lines);
    this.box(left, top, right, bottom, 0.4);
    this.rule(left, rule, right, rule, 0.4);
    const middle = (left + right) / 2;
    if (jun1) this.horizontal('氏名', mincho(8.3), middle + 0.15, rule - 2.45, undefined, 6.45);
    else this.horizontal('氏　名', mincho(9.02), middle, rule - 2.4, right - left - 2.5);
  }

  masthead(meta: Meta, answers = false) {
    const {
      seal: { left, top, side }, main, outer, top: y, edition, round: roundType, roundHeight, heading: headingType, date, author, note, digit,
    } = MASTHEADS[this.level][answers ? 'answers' : 'questions'];
    this.box(left, top, left + 2 * side, top + side, 0.65);
    this.add({ kind: 'rect', x: left + side, y: top, w: side, h: side, fill: 'black' });
    this.horizontal('模', title(side * 0.92), left + side / 2, top + side * 0.84);
    this.horizontal('試', { ...title(side * 0.92), color: 'white' }, left + side * 1.5, top + side * 0.84);

    const dateY = answers || meta.author ? date.top : date.top + 196.55;
    const field = (key: keyof Meta, text: string | Cell[], style: TextStyle, x: number, start: number, end: number,
      pitch = style.size, align: LineOptions['align'] = 'start') => {
      const ref = `meta.${key}`;
      const cells = typeof text === 'string' ? textCells(text, style, this.fonts) : text;
      for (const cell of cells) {
        if (cell.glyphs.length === 1 && /^[0-9０-９]$/.test(cell.glyphs[0].char)) {
          cell.style = { ...cell.style, size: style.size * digit.size, sx: style.font === 'title' ? 1.16 : 1.1 };
          cell.inset += style.size * digit.inset;
          cell.body *= digit.body;
        }
      }
      this.fit(ref, cells, x, start, { height: end - start, pitch: pitch / style.size, align });
      this.hit(ref, x - style.size / 2, start, style.size, end - start);
    };
    field('edition', meta.edition, title(edition.size), outer + (edition.dx ?? 0), y, edition.bottom ?? dateY - 8, edition.pitch);
    const [, round, name] = /^(第[０-９0-9一二三四五六七八九十百]+回)\s*(.*)$/u.exec(meta.title.trim()) ?? ['', '', meta.title.trim()];
    const headingY = round ? y + roundHeight : y;
    if (round) field('title', round, title(roundType.size), main, y, headingY - 7, roundType.pitch);
    const suffix = answers ? '標準解答' : '試験問題';
    const heading = name.replace(/(?:試験問題|標準解答)$/, '').trim() || (round ? '' : `漢検${levelNames[this.level]}模試`);
    const headingCells = (style: TextStyle) => [
      ...textCells(heading, style, this.fonts),
      ...(heading ? [spaceCell(style.size / 3, style)] : []),
      ...textCells(suffix, style, this.fonts),
    ];
    const length = setLine(headingCells(title(headingType.size))).end;
    const size = Math.max(16, Math.min(headingType.size, headingType.size * (headingType.bottom - headingY) / length));
    field('title', headingCells(title(size)), title(size), main, headingY, headingType.bottom, size * headingType.pitchEm);
    const dateStyle = mincho(date.size);
    const dateText = meta.date.trim() ? [
      ...textCells('検定日', dateStyle, this.fonts), spaceCell(date.gapEm * date.size, dateStyle), ...textCells(meta.date, dateStyle, this.fonts),
    ] : '検定日　　　　年　　月　　日';
    field('date', dateText, dateStyle, outer, dateY, answers ? date.bottom : dateY + 188, date.pitch);
    if (meta.author) {
      const style = mincho(author.size);
      const [prefix] = /^[（(][^（）()]{1,4}[）)](?=.)/u.exec(meta.author) ?? [''];
      const cells = [
        ...textCells(prefix, mincho(style.size * author.prefixScale), this.fonts),
        ...textCells(meta.author.slice(prefix.length), style, this.fonts),
      ];
      const bracket = cells[Array.from(prefix).length - 1];
      if (bracket && this.level === 'jun1') bracket.trail *= 0.2;
      field('author', cells, style, (answers ? main : outer) + (author.dx ?? 0), author.top, author.bottom, author.pitch, 'end');
    }
    if (note) {
      field('note', meta.note, gothic(10.75), note.x, 427.5, 533.5, note.pitch, 'center');
    } else {
      if (Array.from(meta.note).length > 9) this.flag('meta.note');
      if (this.level === 'jun1') this.horizontal(meta.note, gothic(10), 974.85, 689.55, 68, 0.62);
      else this.horizontal(meta.note, gothic(10.45), 975.5, 689.43, 68);
      this.hit('meta.note', 941.5, 679, 68, 14);
    }
  }
}
