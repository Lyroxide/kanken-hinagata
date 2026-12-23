import { shapeOf } from '../src/render/glyf.ts';
import { EM_TOP } from '../src/render/run.ts';
import type { Run, RunGlyph } from '../src/render/run.ts';

export function inkBounds(run: Run, { data, offset }: RunGlyph) {
  const bounds = shapeOf(data.outline);
  if (!bounds) return;
  const left = run.vertical ? -data.advance / 2 : offset;
  const base = run.vertical ? -EM_TOP - offset : 0;
  const point = (dx: number, dy: number) => [
    run.x + (run.right[0] * (left + dx) + run.up[0] * (base + dy)) / 1000,
    run.y + (run.right[1] * (left + dx) + run.up[1] * (base + dy)) / 1000,
  ];
  const [x1, y1] = point(bounds.xMin, bounds.yMin);
  const [x2, y2] = point(bounds.xMax, bounds.yMax);
  return { left: Math.min(x1, x2), right: Math.max(x1, x2), top: Math.min(y1, y2), bottom: Math.max(y1, y2) };
}
