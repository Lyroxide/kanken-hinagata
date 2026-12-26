import type { Paper } from './paper.ts';

export const isFlagged = (paper: Paper, ref: string) => !!paper.flagged?.includes(ref);

function store(paper: Paper, refs: string[]) {
  if (refs.length) paper.flagged = refs;
  else delete paper.flagged;
}

export function toggleFlag(paper: Paper, ref: string) {
  const flagged = paper.flagged ?? [];
  store(paper, isFlagged(paper, ref) ? flagged.filter((other) => other !== ref) : [...flagged, ref]);
}

export function remapFlagged(paper: Paper, path: string, newIndexOf: (oldIndex: number) => number) {
  if (!paper.flagged) return;
  const prefix = path + '.';
  store(paper, paper.flagged.flatMap((ref) => {
    if (!ref.startsWith(prefix)) return [ref];
    const index = newIndexOf(Number(ref.slice(prefix.length)));
    return index < 0 ? [] : [prefix + index];
  }));
}
