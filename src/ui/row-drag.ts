import type { HTMLAttributes } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { includes } from '../model/homophones.ts';
import type { Run } from '../model/homophones.ts';
import { useEdgeScroll } from './edge-scroll.ts';
import type { Point } from './last-view.ts';

interface Drag {
  row: number;
  insertBefore: number;
}

interface Settling {
  row: number;
  releasedTop: number;
  cancelled: boolean;
}

interface Options {
  refOf: (row: number) => string;
  laneOf: (row: number) => number[];
  settle: (row: number, insertBefore: number) => number;
  drop: (row: number, destination: number) => void;
}

const SETTLE_MS = 180;

function shiftOf({ row, insertBefore }: Drag, i: number) {
  if (row < i && i < insertBefore) return 'up';
  if (insertBefore <= i && i < row) return 'down';
  return '';
}

export function useRowDrag({ refOf, laneOf, settle, drop }: Options) {
  const list = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [settling, setSettling] = useState<Settling | null>(null);
  const live = useRef<Drag | null>(null);
  const grabbed = useRef(0);
  const pointer = useRef<Point>({ x: 0, y: 0 });
  const update = (now: Drag | null) => {
    live.current = now;
    setDrag(now);
  };
  const rowAt = (row: number) => list.current!.querySelector<HTMLElement>(`[data-field="${refOf(row)}"]`)!;
  const endOf = (el: HTMLElement) => el.offsetTop + el.offsetHeight;
  const middleOf = (row: number) => rowAt(row).offsetTop + rowAt(row).offsetHeight / 2;

  const follow = ({ y }: Point) => {
    if (!live.current) return;
    const { row, insertBefore } = live.current;
    const el = rowAt(row);
    const lane = laneOf(row);
    const lowest = endOf(rowAt(lane.at(-1)!)) - el.offsetHeight;
    const top = Math.max(rowAt(lane[0]).offsetTop, Math.min(lowest, y - list.current!.getBoundingClientRect().top - grabbed.current));
    list.current!.style.setProperty('--lift', `${top - el.offsetTop}px`);
    const passedUp = lane.find((i) => i < row && middleOf(i) > top);
    const passedDown = lane.findLast((i) => i > row && middleOf(i) < top + el.offsetHeight);
    const next = settle(row, passedDown !== undefined ? passedDown + 1 : passedUp ?? row);
    if (next !== insertBefore) update({ row, insertBefore: next });
  };
  const release = (cancelled: boolean) => {
    if (!live.current) return;
    const { row, insertBefore } = live.current;
    const destination = cancelled ? row : insertBefore > row ? insertBefore - 1 : insertBefore;
    setSettling({ row: destination, releasedTop: rowAt(row).getBoundingClientRect().top, cancelled: destination === row });
    update(null);
    if (destination !== row) drop(row, destination);
  };

  const scroller = () => list.current!.closest('.form-scroll')!;
  useEdgeScroll(!!drag, scroller, pointer, follow);
  useEffect(() => {
    if (!drag) return;
    const el = scroller();
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') release(true); };
    const scrolled = () => follow(pointer.current);
    window.addEventListener('keydown', cancel);
    el.addEventListener('scroll', scrolled);
    return () => {
      window.removeEventListener('keydown', cancel);
      el.removeEventListener('scroll', scrolled);
    };
  }, [!!drag]);
  useLayoutEffect(() => {
    if (!drag) return;
    const el = rowAt(drag.row);
    const down = list.current!.querySelector<HTMLElement>(':scope > .down');
    const up = [...list.current!.querySelectorAll<HTMLElement>(':scope > .up')].at(-1);
    slot.current!.style.transform = `translateY(${down ? down.offsetTop : up ? endOf(up) - el.offsetHeight : el.offsetTop}px)`;
  }, [drag]);
  useLayoutEffect(() => {
    if (!settling) return;
    const el = rowAt(settling.row);
    const timing = { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SETTLE_MS, easing: 'cubic-bezier(.2, 0, 0, 1)' };
    const animations = [
      el.animate({ transform: [`translateY(${settling.releasedTop - el.getBoundingClientRect().top}px)`, 'none'] }, timing),
      el.animate({ opacity: [1, 0] }, { ...timing, pseudoElement: '::before' }),
    ];
    animations[0].onfinish = () => setSettling(null);
    return () => animations.forEach((animation) => animation.cancel());
  }, [settling]);

  const grip = (row: number): HTMLAttributes<HTMLSpanElement> => ({
    onPointerDown: (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const el = rowAt(row);
      pointer.current = { x: e.clientX, y: e.clientY };
      grabbed.current = e.clientY - el.getBoundingClientRect().top;
      list.current!.style.setProperty('--lift', '0px');
      list.current!.style.setProperty('--room', `${el.offsetHeight}px`);
      setSettling(null);
      update({ row, insertBefore: row });
    },
    onPointerMove: (e) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      pointer.current = { x: e.clientX, y: e.clientY };
      follow(pointer.current);
    },
    onPointerUp: () => release(false),
    onLostPointerCapture: () => release(true),
  });
  const listMotion = drag ? 'dragging' : settling?.cancelled ? 'returning' : '';
  const rowMotion = (row: number) => {
    if (settling?.row === row) return 'settling';
    if (!drag) return '';
    return drag.row === row ? 'dragged' : shiftOf(drag, row);
  };
  const headingMotion = (run: Run) => {
    if (!drag) return '';
    const memberDragged = includes(run, drag.row);
    const landsAboveHeading = drag.insertBefore < run.start;
    if (memberDragged) return landsAboveHeading ? 'down' : '';
    return shiftOf(drag, run.start);
  };
  return { dragging: !!drag, list, slot, grip, listMotion, rowMotion, headingMotion };
}
