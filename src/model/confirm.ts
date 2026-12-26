import type { Problem } from './check.ts';
import type { Overlap, Place } from './overlaps.ts';
import type { ConfirmKey, Paper } from './paper.ts';

export const confirmKey = (refs: string | Iterable<string>, message: string): ConfirmKey =>
  `${typeof refs === 'string' ? refs : [...new Set(refs)].sort().join(',')} ${message}`;

function placeKey({ places, message }: Overlap, { ref, field, start, end }: Place) {
  const tagged = `${ref}:${field}:${start}:${end}`;
  return confirmKey(places.map((place) => place.ref === ref ? tagged : place.ref), message);
}

export function isConfirmed(paper: Paper, { confirmKey, overlap }: Problem, place?: Place): boolean {
  if (!paper.confirmed || !confirmKey) return false;
  return paper.confirmed.includes(confirmKey) || !!(place && overlap && paper.confirmed.includes(placeKey(overlap, place)));
}

export const unconfirmed = (paper: Paper, problems: Problem[]) => problems.filter((p) => !isConfirmed(paper, p));

export function setConfirmed(paper: Paper, { confirmKey, overlap }: Problem, confirmed: boolean, place?: Place) {
  if (confirmKey === undefined) return;
  const keys = new Set(paper.confirmed);
  const wasGroupConfirmed = keys.delete(confirmKey);
  if (overlap) {
    const parts = overlap.places.map((at) => placeKey(overlap, at));
    if (place) {
      if (wasGroupConfirmed) for (const part of parts) keys.add(part);
      const key = placeKey(overlap, place);
      if (confirmed) keys.add(key);
      else keys.delete(key);
      if (!parts.every((part) => keys.has(part))) {
        storeKeys(paper, [...keys]);
        return;
      }
    }
    for (const part of parts) keys.delete(part);
  }
  if (confirmed) keys.add(confirmKey);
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
