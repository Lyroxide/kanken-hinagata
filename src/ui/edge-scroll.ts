import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Point } from './last-view.ts';

const EDGE = 18;
const SPEED = 6;

export function useEdgeScroll(dragging: boolean, scroller: () => Element, pointer: { current: Point }, follow: (at: Point) => void) {
  const latest = useRef(follow);
  latest.current = follow;
  useLayoutEffect(() => {
    if (!dragging) return;
    const el = scroller();
    let frame: number;
    const tick = () => {
      const { x, y } = pointer.current;
      const { top, bottom } = el.getBoundingClientRect();
      const direction = y < top + EDGE ? -1 : y > bottom - EDGE ? 1 : 0;
      if (direction) {
        el.scrollTop += direction * SPEED;
        latest.current({ x, y: Math.max(top + 1, Math.min(bottom - 1, y)) });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [dragging]);
}
