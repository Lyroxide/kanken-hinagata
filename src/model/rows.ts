import { remapChoices } from './choices.ts';
import { remapConfirmed } from './confirm.ts';
import { includes, lengthOf } from './homophones.ts';
import type { Run } from './homophones.ts';
import { hasChoices } from './paper.ts';
import type { Paper } from './paper.ts';
import { rowsOf } from './table.ts';
import type { Table } from './table.ts';

export function moveRows(paper: Paper, name: Table, newIndexOf: (oldIndex: number) => number) {
  const rows: unknown[] = rowsOf(paper, name);
  [...rows].forEach((row, i) => { rows[newIndexOf(i)] = row; });
  if (hasChoices(name)) remapChoices(paper, name, 'items', newIndexOf);
  remapConfirmed(paper, hasChoices(name) ? `${name}.items` : name, newIndexOf);
}

export const swapAdjacentRuns = (a: Run, b: Run) => (i: number) => {
  const step = a.start < b.start ? 1 : -1;
  return includes(a, i) ? i + step * lengthOf(b) : includes(b, i) ? i - step * lengthOf(a) : i;
};
