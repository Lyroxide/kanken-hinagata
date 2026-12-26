import type { Problem } from './check.ts';
import type { Overlap, Place } from './overlaps.ts';
import type { ConfirmKey, Paper } from './paper.ts';

export const confirmKey = (refs: string | Iterable<string>, message: string): ConfirmKey =>
  `${typeof refs === 'string' ? refs : [...new Set(refs)].sort().join(',')} ${message}`;

function placeKey({ places, mentions, message }: Overlap, { ref, field, start, end }: Place) {
  const tagged = `${ref}:${field}:${start}:${end}`;
  return confirmKey([...places, ...mentions].map((place) => place.ref === ref ? tagged : place.ref), message);
}

export const unconfirmedPlaces = (paper: Paper, overlap: Overlap) =>
  overlap.places.filter((place) => !paper.confirmed?.includes(placeKey(overlap, place)));

export const stillClash = (places: Place[], { mentions }: Overlap) => places.length > (mentions.length ? 0 : 1);

export function isConfirmed(paper: Paper, { confirmKey, overlap }: Problem): boolean {
  if (!paper.confirmed || !confirmKey) return false;
  if (paper.confirmed.includes(confirmKey)) return true;
  if (!overlap) return false;
  const left = unconfirmedPlaces(paper, overlap);
  return left.length < overlap.places.length && !stillClash(left, overlap);
}

export const unconfirmed = (paper: Paper, problems: Problem[]) => problems.filter((p) => !isConfirmed(paper, p));

export function setConfirmed(paper: Paper, problem: Problem, confirmed: boolean, place?: Place) {
  const { confirmKey, overlap } = problem;
  if (confirmKey === undefined) return;
  const keys = new Set(paper.confirmed);
  if (overlap && place && !isConfirmed(paper, problem)) {
    const key = placeKey(overlap, place);
    if (confirmed) keys.add(key);
    else keys.delete(key);
    storeKeys(paper, [...keys]);
    if (!isConfirmed(paper, problem)) return;
  }
  for (const at of overlap?.places ?? []) keys.delete(placeKey(overlap!, at));
  if (confirmed) keys.add(confirmKey);
  else keys.delete(confirmKey);
  storeKeys(paper, [...keys]);
}

export function remapConfirmed(paper: Paper, path: string, move: (i: number) => number) {
  if (!paper.confirmed) return;
  const prefix = path + '.';
  storeKeys(paper, paper.confirmed.flatMap((key) => {
    const end = key.indexOf(' ');
    const refs = key.slice(0, end).split(',').map((ref) => {
      if (!ref.startsWith(prefix)) return ref;
      const [index, ...tag] = ref.slice(prefix.length).split(':');
      const dest = move(Number(index));
      const deleted = dest < 0;
      return deleted ? null : prefix + [dest, ...tag].join(':');
    });
    return refs.includes(null) ? [] : [refs.sort().join(',') + key.slice(end)];
  }));
}

function storeKeys(paper: Paper, keys: ConfirmKey[]) {
  if (keys.length) paper.confirmed = keys;
  else delete paper.confirmed;
}
