type Data = Record<string, unknown>;

const isData = (value: unknown): value is Data => typeof value === 'object' && value !== null;
const alike = (a: unknown, b: unknown): boolean => isData(a) && isData(b) && Array.isArray(a) === Array.isArray(b);

/** Compares plain data. What both sides share is not looked into. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((value, i) => sameData(value, b[i]));
  if (!alike(a, b)) return false;
  const [before, after] = [a as Data, b as Data];
  const keys = Object.keys(before);
  return keys.length === Object.keys(after).length && keys.every((key) => key in after && sameData(before[key], after[key]));
}

/**
 * `next`, a changed copy of `previous`, with every part that is still equal taken from `previous`; `previous` itself
 * if nothing changed. Undo steps that share their parts take the room of the edits, not of a paper each.
 */
export function shareUnchanged<T>(previous: T, next: T): T {
  if (previous === next || !alike(previous, next)) return next;
  const [before, after] = [previous as Data, next as Data];
  const keys = Object.keys(after);
  let same = keys.length === Object.keys(before).length;
  for (const key of keys) {
    after[key] = shareUnchanged(before[key], after[key]);
    same &&= key in before && after[key] === before[key];
  }
  return same ? previous : next;
}
