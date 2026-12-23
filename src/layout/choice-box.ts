import type { BoxChoice } from '../model/choices.ts';
import type { ChoiceBox } from '../model/paper.ts';
import { mincho, Sheet } from './sheet.ts';
import { drawLine, setLine, textCells, withMark } from './text.ts';

const BOXES = {
  goi: {
    left: 671.53, right: 726.89, top: 488.26, bottom: 676.39, columns: 3,
    step: 15.86, first: 501.2, last: 661.7, size: 10.585, gap: 15.9,
  },
  yojiKaki: {
    left: 361.2, right: 423.17, top: 486.39, bottom: 676.23, columns: 4,
    step: 13.2, first: 499.93, last: 661.5, size: 11.59, gap: 16.87,
  },
  tairui: {
    left: 533.72, right: 626.02, top: 280.16, bottom: 459.48, columns: 4,
    step: 18.4, first: 292.13, last: 446, size: 10.57, gap: 15.87,
  },
};

export function choiceBox(sheet: Sheet, name: ChoiceBox, choices: BoxChoice[]) {
  if (name === 'yojiImi') return idiomBox(sheet, choices);
  const { left, right, top, bottom, columns, step, first, last, size, gap } = BOXES[name];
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
    if (!packed.length || packed.at(-1)!.length === 3 || used + word.length + 0.5 * size > room) {
      packed.push([]);
      used = 0;
    }
    used += (used ? 0.5 * size : 0) + word.length;
    packed.at(-1)!.push(word);
  }
  const count = Math.max(columns, packed.length);
  const dx = Math.min(step, (width - 4) / count);
  const sx = Math.min(1, (dx - 0.8) / size);
  packed.forEach((column, i) => {
    const x = (left + right) / 2 + ((count - 1) / 2 - i) * dx;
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

function idiomBox(s: Sheet, choices: BoxChoice[]) {
  s.box(121.28, 486.14, 174.01, 675.98, 0.48);
  const count = Math.max(3, Math.ceil(choices.length / 3));
  const step = Math.min(15.615, 48 / count);
  const sx = Math.min(1, (step - 3.5) / 10.8);
  choices.forEach(({ word, half, ref }, i) => {
    const x = 147.66 + ((count - 1) / 2 - Math.floor(i / 3)) * step;
    const y = 493.9 + (i % 3) * 64.75;
    const face = { ...mincho(10.8), sx };
    if (i % 3) s.vertical('・', face, x, y - 15.2);
    const cells = textCells(word, face, s.fonts);
    const start = half === 'first' ? 0 : 2;
    cells.splice(start, 2, ...withMark(cells.slice(start, start + 2), 'straight'));
    const line = setLine(cells, { pitch: 1.05, height: 45, minSy: 0 });
    if (line.sy < 0.7 || sx < 0.67) s.flag(ref);
    s.add(...drawLine(line, x, y, { markGap: 1.7 - (1 - sx) * 5.4 }));
    s.hit(ref, x - step / 2 + 1.6, y - 2, step, 49);
  });
}
