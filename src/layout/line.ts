import type { Cell } from './cells.ts';
import { canBreak, isClosing, isOpening, isPause } from './cells.ts';

export interface PlacedCell {
  cell: Cell;
  y: number;
  length: number;
}

export interface Line {
  cells: PlacedCell[];
  end: number;
  sy: number;
  overflow: boolean;
}

export interface LineOptions {
  height?: number;
  pitch?: number;
  align?: 'start' | 'center' | 'end' | 'spread';
  minSy?: number;
}

export interface BreakOptions {
  pitch?: number;
  indent?: number;
  strict?: boolean;
}

const EPSILON = 0.01;
const MIN_SY = 0.7;
const PULL_IN = 3;

interface Stack {
  tops: number[];
  last: number;
}

function stack(cells: Cell[], squeeze: number): Stack {
  const tops: number[] = [];
  let y = 0;
  cells.forEach((cell, i) => {
    y += gap(cells[i - 1], cell) * (1 - squeeze);
    tops.push(y);
    y += cell.body;
  });
  return { tops, last: cells.at(-1)?.body ?? 0 };
}

const isStop = (cell: Cell) => isClosing(cell) || isPause(cell);

function gap(previous: Cell | undefined, cell: Cell): number {
  if (!previous) return cell.lead;
  const trail = previous.trail && isStop(previous) && isStop(cell) ? 0 : previous.trail;
  const lead = cell.lead && isOpening(cell) && (isOpening(previous) || previous.trail > 0) ? 0 : cell.lead;
  return trail + lead;
}

const lengthOf = ({ tops, last }: Stack, pitch: number) => (tops.at(-1) ?? 0) * pitch + last;

const pitchToFill = ({ tops, last }: Stack, height: number) => (tops.at(-1) ? (height - last) / tops.at(-1)! : 1);

function place(cells: Cell[], { tops, last }: Stack, pitch: number, start: number, sy = 1): Line {
  return {
    cells: cells.map((cell, i) => ({ cell, y: start + tops[i] * pitch * sy, length: cell.body * sy })),
    end: start + lengthOf({ tops, last }, pitch) * sy,
    sy,
    overflow: false,
  };
}

export function setLine(cells: Cell[], options: LineOptions = {}): Line {
  const { height = Infinity, pitch = 1, align = 'start', minSy = MIN_SY } = options;
  const loose = stack(cells, 0);
  const slack = cells.length ? height - lengthOf(loose, pitch) : 0;
  if (slack >= -EPSILON && align === 'spread' && cells.length > 1) return place(cells, loose, pitchToFill(loose, height), 0);
  const line = slack < -EPSILON ? squeeze(cells, height, pitch, minSy) : place(cells, loose, pitch, 0);
  if (align === 'start' || !cells.length || line.end > height) return line;
  return shift(line, (height - line.end) / (align === 'end' ? 1 : 2));
}

const shift = (line: Line, by: number): Line => ({
  ...line, cells: line.cells.map((c) => ({ ...c, y: c.y + by })), end: line.end + by,
});

function squeeze(cells: Cell[], height: number, pitch: number, minSy: number): Line {
  const tight = stack(cells, 1);
  const solid = lengthOf(tight, 1);
  if (solid <= height + EPSILON) return place(cells, tight, Math.min(pitch, pitchToFill(tight, height)), 0);
  const sy = Math.max(minSy, height / solid);
  return { ...place(cells, tight, 1, 0, sy), overflow: solid * sy > height + EPSILON };
}

export function breakLines(cells: Cell[], height: number, options: BreakOptions = {}): Line[] {
  const { pitch = 1, indent = 0, strict = false } = options;
  const lines: Line[] = [];
  let from = 0;
  while (from < cells.length) {
    const start = lines.length ? 0 : indent;
    const to = lineEnd(cells, from, height - start, pitch, strict);
    lines.push(justify(cells.slice(from, to), start, height - start, pitch, to === cells.length, strict));
    from = to;
  }
  return lines;
}

function lineEnd(cells: Cell[], from: number, room: number, pitch: number, strict: boolean): number {
  const allowed = (k: number) => canBreak(cells, k, strict);
  let full = from;
  let y = 0;
  while (full < cells.length) {
    const cell = cells[full];
    y += gap(full === from ? undefined : cells[full - 1], cell);
    if (y * pitch + cell.body > room + EPSILON) break;
    y += cell.body;
    full++;
  }
  if (full === cells.length) return full;
  if (full > from) {
    if (!strict && mayHang(cells[full]) && allowed(full + 1)) return full + 1;
    if (allowed(full)) return full;
    for (let k = full + 1; k <= Math.min(full + PULL_IN, cells.length); k += 1) {
      if (allowed(k) && lengthOf(stack(cells.slice(from, k), 1), pitch) <= room + EPSILON) return k;
    }
    for (let k = full - 1; k > from; k -= 1) if (allowed(k)) return k;
  }
  let k = full + 1;
  while (!allowed(k)) k += 1;
  return k;
}

const mayHang = (cell: Cell) => isPause(cell) || (cell.shape === 'space' && cell.body < cell.style.size / 2);

function justify(cells: Cell[], start: number, room: number, pitch: number, isLast: boolean, strict: boolean): Line {
  const loose = stack(cells, 0);
  const natural = lengthOf(loose, pitch);
  if (natural > room + EPSILON) {
    const inside = stack(cells.slice(0, -1), 0);
    if (!strict && mayHang(cells.at(-1)!) && lengthOf(inside, pitch) <= room + EPSILON) {
      return place(cells, loose, isLast ? pitch : pitchToFill(inside, room), start);
    }
    const saving = natural - lengthOf(stack(cells, 1), pitch);
    if (saving < natural - room) return shift(squeeze(cells, room, pitch, strict ? 0 : MIN_SY), start);
    return place(cells, stack(cells, (natural - room) / saving), pitch, start);
  }
  const target = strict ? room : room - cells.at(-1)!.trail;
  return place(cells, loose, isLast || natural >= target ? pitch : pitchToFill(loose, target), start);
}

export function splitAtPause(cells: Cell[]): [Cell[], Cell[]] | null {
  const { tops } = stack(cells, 0);
  const middle = lengthOf(stack(cells, 0), 1) / 2;
  const breaks = cells.flatMap((c, i) => (isPause(c) && i + 1 < cells.length && canBreak(cells, i + 1) ? [i + 1] : []));
  if (!breaks.length) return null;
  const at = breaks.reduce((best, k) => (Math.abs(tops[k] - middle) < Math.abs(tops[best] - middle) ? k : best));
  return [cells.slice(0, at), cells.slice(at)];
}
