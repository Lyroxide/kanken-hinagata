import { parseMarkup, parseQuestion } from '../model/markup.ts';
import { canBreak, isPause } from './cells.ts';
import { reserveRuby } from './draw.ts';
import type { Cell } from './text.ts';
import { drawLine, markupCells, setLine } from './text.ts';
import { mincho, Sheet } from './sheet.ts';

const BODY = mincho(11.03);
const PITCH = 11.185;

interface Band {
  right: number;
  step: number;
  baseline: number;
  y: number;
  lastEmOffset: number;
  naturalSpanEm?: number;
  pitch?: number;
  hit: { top: number; width: number; height: number };
}

export function questionBand(
  sheet: Sheet, key: 'yomi' | 'hyogai' | 'kaki' | 'goi.items' | 'yojiImi.items' | 'koji', prompts: string[],
  { right, step, baseline, y, lastEmOffset, naturalSpanEm, pitch: natural = PITCH, hit }: Band, start = 0,
) {
  const proverb = key === 'koji';
  const style = proverb ? 'kaki' : key === 'hyogai' ? 'yomi' : key === 'kaki' || key === 'yomi' ? key : undefined;
  const questions = prompts.map((text) => {
    const parts = style ? parseQuestion(text, style) : parseMarkup(text);
    const cells = markupCells(parts, BODY, sheet.fonts);
    reserveRuby(cells);
    return { cells, lines: [cells] };
  });
  const span = step * (prompts.length - 1);
  const minPitch = questions.some((q) => q.cells.some((c) => c.ruby)) ? 17.2 : style ? 15.6 : 13.7;
  let spare = Math.floor(span / minPitch) - (prompts.length - 1);
  let extra = 0;
  for (const q of [...questions].sort((a, b) => b.cells.length - a.cells.length)) {
    if (!spare || q.cells.length <= (proverb ? 18 : 24)) break;
    const count = Math.min(3, spare + 1, Math.ceil(q.cells.length / (proverb ? 17 : 20)));
    q.lines = splitSentence(q.cells, count);
    extra += q.lines.length - 1;
    spare -= q.lines.length - 1;
  }
  const inside = Math.min(proverb ? 20.4 : Math.max(minPitch, step * 0.6), span / (prompts.length - 1 + extra));
  const gap = (span - inside * extra) / (prompts.length - 1);
  const width = Math.min(hit.width, gap);
  let x = right;
  return questions.map(({ lines }, i) => {
    const number = start + i;
    const ref = `${key}.${number}`;
    const first = x;
    const last = x - (lines.length - 1) * inside;
    numbered(sheet, number + 1, x, baseline);
    sheet.hit(ref, last - width / 2, hit.top, width + first - last, hit.height);
    const room = proverb && lines.length > 1 ? 164.2 : lastEmOffset;
    const longest = Math.max(...lines.map((l) => l.length));
    const pitch = lines.length > 1 ? Math.min(natural, room / (longest - 1)) : undefined;
    lines.forEach((line, j) => {
      const last = line.at(-1);
      const nearRule = style && !proverb && last && last.body >= BODY.size;
      const inset = nearRule ? (last.ruby || last.glued ? 4 : 2) : 0;
      sentence(sheet, ref, line, x - j * inside, y, room - inset, naturalSpanEm ?? (key === 'goi.items' ? 17 : 16), pitch, natural);
    });
    x = last - gap;
    return { first, last };
  });
}

function splitSentence(cells: Cell[], count: number): Cell[][] {
  if (count <= 1) return [cells];
  const target = Math.max(17, Math.ceil(cells.length / count));
  const least = Math.max(1, cells.length - (count - 1) * target);
  const legal = (i: number) => canBreak(cells, i, true) && (!cells[i].mark || cells[i].mark?.first);
  let at = 0;
  for (let i = Math.min(target, cells.length - 1); i >= least; i--) {
    if (!legal(i)) continue;
    at ||= i;
    const prev = cells[i - 1];
    const next = cells[i].glyphs[0]?.char ?? '';
    if (isPause(prev) || (/[ぁ-ん]/.test(prev.glyphs[0]?.char ?? '') && /[\p{Script=Han}ァ-ヺ]/u.test(next))) {
      at = i;
      break;
    }
  }
  if (!at) {
    for (let i = 1; i < cells.length; i++) {
      if (legal(i) && (!at || Math.abs(target - i) < Math.abs(target - at))) at = i;
    }
  }
  return at ? [cells.slice(0, at), ...splitSentence(cells.slice(at), count - 1)] : [cells];
}

export function sentence(
  sheet: Sheet, ref: string, cells: Cell[], x: number, y: number, lastEmOffset: number, naturalSpanEm = 16, fixedPitch?: number,
  usual = PITCH,
) {
  if (!cells.length) return;
  if (sheet.level === 'jun1' && !fixedPitch) cells = closePauses(cells, lastEmOffset);
  const natural = setLine(cells);
  const last = natural.cells.at(-1)!;
  const span = last.y / BODY.size;
  const height = lastEmOffset + BODY.size;
  const desired = fixedPitch ?? (span >= naturalSpanEm ? lastEmOffset / span : usual);
  const pitch = Math.min(desired, span > 0 && last.length < lastEmOffset ? (height - last.length) / span : usual);
  const line = setLine(cells, { pitch: Math.max(10.2, pitch) / BODY.size });
  const scale = Math.min(1, pitch / 10.2, height / Math.max(line.end, 1));
  if (scale < 0.75) sheet.flag(ref);
  if (scale < 1) {
    line.sy = scale;
    line.end *= scale;
    for (const pos of line.cells) {
      pos.y *= scale;
      pos.length *= scale;
    }
  }
  const items = drawLine(line, x, y, { markGap: 1.94 });
  if (items.some((item) => item.kind === 'text' && item.size * (item.sy ?? 1) < 4)) sheet.flag(ref);
  sheet.add(...items);
}

function closePauses(cells: Cell[], lastEmOffset: number): Cell[] {
  const length = setLine(cells).cells.at(-1)!.y;
  if (length * PITCH / BODY.size < lastEmOffset + 1.3 * BODY.size) return cells;
  return cells.map((cell, i) => (isPause(cell) && i < cells.length - 1 ? { ...cell, trail: cell.trail * 0.15 } : cell));
}

export function numbered(sheet: Sheet, n: number, x: number, baseline: number, size = 10) {
  sheet.horizontal(String(n), mincho(size), x, baseline, size * 1.075);
}
