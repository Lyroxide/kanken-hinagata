import type { Problem } from './check.ts';
import type { ConfirmKey, Paper } from './paper.ts';

export function isConfirmed(paper: Paper, { confirmKey }: Problem): boolean {
  return confirmKey !== undefined && !!paper.confirmed?.includes(confirmKey);
}

export const unconfirmed = (paper: Paper, problems: Problem[]) => problems.filter((p) => !isConfirmed(paper, p));

export function setConfirmed(paper: Paper, { confirmKey }: Problem, confirmed: boolean) {
  if (confirmKey === undefined) return;
  const others = (paper.confirmed ?? []).filter((other) => other !== confirmKey);
  storeKeys(paper, confirmed ? [...others, confirmKey] : others);
}

export function remapConfirmed(paper: Paper, path: string, move: (i: number) => number) {
  if (!paper.confirmed) return;
  const prefix = path + '.';
  storeKeys(paper, paper.confirmed.flatMap((key) => {
    const end = key.indexOf(' ');
    const refs = key.slice(0, end).split(',').map((ref) => {
      if (!ref.startsWith(prefix)) return ref;
      const dest = move(Number(ref.slice(prefix.length)));
      const deleted = dest < 0;
      return deleted ? null : prefix + dest;
    });
    return refs.includes(null) ? [] : [refs.sort().join(',') + key.slice(end)];
  }));
}

function storeKeys(paper: Paper, keys: ConfirmKey[]) {
  if (keys.length) paper.confirmed = keys;
  else delete paper.confirmed;
}
