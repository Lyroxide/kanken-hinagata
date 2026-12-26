import { remapChoices } from './choices.ts';
import { remapConfirmed } from './confirm.ts';
import { remapFlagged } from './flags.ts';
import { includes, lengthOf } from './homophones.ts';
import type { Run } from './homophones.ts';
import { hasChoices } from './paper.ts';
import type { Paper } from './paper.ts';
import { rowsOf } from './table.ts';
import type { Table } from './table.ts';

export function remapNotes(paper: Paper, path: string, newIndexOf: (oldIndex: number) => number) {
  remapConfirmed(paper, path, newIndexOf);
  remapFlagged(paper, path, newIndexOf);
}

export function moveRows(paper: Paper, name: Table, newIndexOf: (oldIndex: number) => number) {
  const rows: unknown[] = rowsOf(paper, name);
  [...rows].forEach((row, i) => { rows[newIndexOf(i)] = row; });
  if (hasChoices(name)) remapChoices(paper, name, 'items', newIndexOf);
  remapNotes(paper, hasChoices(name) ? `${name}.items` : name, newIndexOf);
}

export const moveOne = (row: number, destination: number) => (i: number) =>
  i === row ? destination : row < i && i <= destination ? i - 1 : destination <= i && i < row ? i + 1 : i;

export function insertionOutsideRuns(row: number, insertBefore: number, runs: Run[]) {
  const split = runs.find((run) => !includes(run, row) && run.start < insertBefore && insertBefore <= run.end);
  if (!split) return insertBefore;
  const after = split.end + 1;
  return insertBefore - split.start <= after - insertBefore ? split.start : after;
}

export const swapAdjacentRuns = (a: Run, b: Run) => (i: number) => {
  const step = a.start < b.start ? 1 : -1;
  return includes(a, i) ? i + step * lengthOf(b) : includes(b, i) ? i - step * lengthOf(a) : i;
};
