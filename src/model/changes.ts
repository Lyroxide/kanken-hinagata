import { isFlagged } from './flags.ts';
import type { Paper } from './paper.ts';
import { dummiesOf, questionRefs, rowRef, rowsOf, tables } from './table.ts';

const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

export function changedRefs(before: Paper, after: Paper): string[] {
  const refs: string[] = [];
  const compare = (old: unknown[], now: unknown[], refOf: (i: number) => string) => {
    const lastRemaining = Math.max(0, now.length - 1);
    for (let i = 0; i < Math.max(old.length, now.length); i++) {
      if (differs(old[i], now[i])) refs.push(refOf(Math.min(i, lastRemaining)));
    }
  };
  for (const field of Object.keys(after.meta) as (keyof Paper['meta'])[]) {
    if (before.meta[field] !== after.meta[field]) refs.push(`meta.${field}`);
  }
  for (const name of tables) {
    compare(rowsOf(before, name), rowsOf(after, name), (i) => rowRef(name, i));
    compare(dummiesOf(before, name), dummiesOf(after, name), (i) => `${name}.dummies.${i}`);
    const order = (paper: Paper) => {
      const group = paper[name];
      return group && 'order' in group ? group.order : undefined;
    };
    if (differs(order(before), order(after))) refs.push(`${name}.order`);
  }
  compare(before.passages, after.passages, (i) => `passages.${i}`);
  refs.push(...questionRefs(after).filter((ref) => isFlagged(before, ref) !== isFlagged(after, ref)));
  return [...new Set(refs)];
}
