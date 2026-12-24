import type { BoxChoice } from '../model/choices.ts';
import type { ChoiceBox, Level } from '../model/paper.ts';
import { mincho, Sheet } from './sheet.ts';
import { drawLine, setLine, textCells, withMark } from './text.ts';

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
  columns: number;
  maxPerColumn?: number;
  step: number;
  first: number;
  last: number;
  size: number;
  gap: number;
  dx?: number;
  minGapEm?: number;
}

type KanaBox = Exclude<ChoiceBox, 'yojiImi'>;

const YOJI_KAKI = { columns: 4, step: 13.2, size: 11.59, gap: 16.87 };
const TAIRUI = { columns: 4, step: 18.4, size: 10.57, gap: 15.87 };
const BOXES: Record<Level, Partial<Record<KanaBox, Box>>> = {
  1: {
    goi: {
      left: 671.53, right: 726.89, top: 488.26, bottom: 676.39, columns: 3,
      step: 15.86, first: 501.2, last: 661.7, size: 10.585, gap: 15.9,
    },
    yojiKaki: { ...YOJI_KAKI, left: 361.2, right: 423.17, top: 486.39, bottom: 676.23, first: 499.93, last: 661.5 },
    tairui: { ...TAIRUI, left: 533.72, right: 626.02, top: 280.16, bottom: 459.48, first: 292.13, last: 446 },
  },
  jun1: {
    kyotsu: {
      left: 121.18, right: 160.7, top: 276, bottom: 455.27, columns: 2, maxPerColumn: 4,
      step: 15.9, first: 290.05, last: 440.6, size: 10.5, gap: 15.85,
    },
    yojiKaki: { ...YOJI_KAKI, left: 332.9, right: 394.87, top: 60.19, bottom: 250.03, first: 73.73, last: 235.3, minGapEm: 0.45 },
    tairui: { ...TAIRUI, left: 516.87, right: 609.09, dx: 0.65, top: 267.12, bottom: 445.09, first: 279.4, last: 431, size: 10.5 },
  },
};

export function choiceBox(sheet: Sheet, name: ChoiceBox, choices: BoxChoice[]) {
  if (name === 'yojiImi') return idiomBox(sheet, choices);
  const { left, right, top, bottom, columns, maxPerColumn = 3, step, first, last, size, gap, dx: shift = 0, minGapEm = 0.5 } = BOXES[sheet.level][name]!;
  sheet.box(left, top, right, bottom, 0.48);
  const words = choices.map(({ ref, word }) => {
    const cells = textCells(word, mincho(size), sheet.fonts);
    return { ref, cells, length: setLine(cells).end };
  });
  const width = right - left;
  const room = last - first + size;
  const packed: (typeof words)[] = [];
  let used = 0;
  for (const word of words) {
    if (!packed.length || packed.at(-1)!.length === maxPerColumn || used + word.length + minGapEm * size > room) {
      packed.push([]);
      used = 0;
    }
    used += (used ? minGapEm * size : 0) + word.length;
    packed.at(-1)!.push(word);
  }
  const count = Math.max(columns, packed.length);
  const dx = Math.min(step, (width - 4) / count);
  const sx = Math.min(1, (dx - 0.8) / size);
  packed.forEach((column, i) => {
    const x = (left + right) / 2 + shift + ((count - 1) / 2 - i) * dx;
    const total = column.reduce((sum, w) => sum + w.length, 0);
    const between = Math.min(2 * gap - size, (room - total) / Math.max(1, column.length - 1));
    let y = first - size / 2;
    column.forEach(({ ref, cells, length }, j) => {
      if (sx < 0.7) sheet.flag(ref);
      if (j > 0) {
        sheet.vertical('・', { ...mincho(size), sx }, x, y + (between - size) / 2);
        y += between;
      }
      const h = Math.min(room, length);
      sheet.fit(ref, cells.map((cell) => ({ ...cell, style: { ...cell.style, sx } })), x, y, { height: h });
      sheet.hit(ref, x - dx / 2, y, dx, h);
      y += h;
    });
  });
}

const IDIOM_BOX = {
  1: { left: 121.28, top: 486.14, right: 174.01, bottom: 675.98, middle: 147.66, first: 493.9, apart: 15.2, pitch: 1.05 },
  jun1: { left: 92.98, top: 59.94, right: 145.71, bottom: 249.78, middle: 119.64, first: 67.7, apart: 15.15, pitch: 1.09 },
};

function idiomBox(s: Sheet, choices: BoxChoice[]) {
  const { left, top, right, bottom, middle, first, apart, pitch } = IDIOM_BOX[s.level];
  s.box(left, top, right, bottom, 0.48);
  const count = Math.max(3, Math.ceil(choices.length / 3));
  const step = Math.min(15.615, 48 / count);
  const sx = Math.min(1, (step - 3.5) / 10.8);
  choices.forEach(({ word, half, ref }, i) => {
    const x = middle + ((count - 1) / 2 - Math.floor(i / 3)) * step;
    const y = first + (i % 3) * 64.75;
    const face = { ...mincho(10.8), sx };
    if (i % 3) s.vertical('・', face, x, y - apart);
    const cells = textCells(word, face, s.fonts);
    const start = half === 'first' ? 0 : 2;
    cells.splice(start, 2, ...withMark(cells.slice(start, start + 2), 'straight'));
    const line = setLine(cells, { pitch, height: 45 + (pitch - 1.05) * 32.4, minSy: 0 });
    if (line.sy < 0.7 || sx < 0.67) s.flag(ref);
    s.add(...drawLine(line, x, y, { markGap: 1.7 - (1 - sx) * 5.4 }));
    s.hit(ref, x - step / 2 + 1.6, y - 2, step, 49);
  });
}
