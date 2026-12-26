import { useEffect, useRef } from 'preact/hooks';
import type { Paper } from '../model/paper.ts';
import { viewKey } from './drafts.ts';
import { firstPosition, pageFor, sectionsOf, tabCount } from './sections.ts';
import type { Focus, Position } from './sections.ts';

export interface Point {
  x: number;
  y: number;
}

interface Scroll {
  ref: string;
  offset: number;
}

export interface LastView {
  position: Position;
  page: number;
  zoom: number;
  focus?: Focus & { caret?: number };
  scroll?: Scroll;
  centre?: Point;
}

const isNumber = (value: unknown, min = -Infinity, max = Infinity): value is number =>
  typeof value === 'number' && Number.isFinite(value) && min <= value && value <= max;

function parseView(raw: string, paper: Paper): LastView | undefined {
  const { position, page, zoom, focus, scroll, centre } = JSON.parse(raw) as LastView;
  const { section, tab } = position;
  if (section !== 'meta' && !sectionsOf(paper).includes(section)) return;
  if (!Number.isInteger(tab) || !isNumber(tab, 0, tabCount(section, paper) - 1)) return;
  return {
    position: { section, tab },
    page: page === 1 || page === 2 ? page : 0,
    zoom: isNumber(zoom, 75, 400) ? zoom : 100,
    ...typeof focus?.ref === 'string' && { focus },
    ...typeof scroll?.ref === 'string' && isNumber(scroll.offset) && { scroll },
    ...isNumber(centre?.x) && isNumber(centre.y) && { centre },
  };
}

export function viewOf(paper: Paper, id?: string): LastView {
  try {
    const raw = id && localStorage.getItem(viewKey(id));
    const view = raw && parseView(raw, paper);
    if (view) return view;
  } catch {}
  const position = firstPosition(paper);
  return { position, page: pageFor(position.section, paper), zoom: 100 };
}

const form = () => document.querySelector<HTMLElement>('.form-scroll');
const rowsIn = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>('[data-field]')];

export function focusOf(el: Element | null): Focus | undefined {
  const ref = el?.closest<HTMLElement>('[data-field]')?.dataset.field;
  if (!(el instanceof HTMLElement) || !ref) return;
  const { answer } = el.dataset;
  return { ref, field: el.getAttribute('name') ?? undefined, answer: answer === undefined ? undefined : Number(answer) };
}

function fieldIn(list: HTMLElement, focus?: Focus) {
  const field = focus?.field && rowsIn(list).find(({ dataset }) => dataset.field === focus.ref)
    ?.querySelector(`[name="${CSS.escape(focus.field)}"]`);
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : undefined;
}

const focusedIn = (list: HTMLElement) => list.contains(document.activeElement) ? focusOf(document.activeElement) : undefined;
const withCaret = (list: HTMLElement, focus: Focus) => ({ ...focus, caret: fieldIn(list, focus)?.selectionEnd ?? undefined });

function scrollOf(list: HTMLElement): Scroll | undefined {
  if (!list.scrollTop) return;
  const { top } = list.getBoundingClientRect();
  const row = rowsIn(list).find((row) => row.getBoundingClientRect().bottom > top);
  return row && { ref: row.dataset.field!, offset: top - row.getBoundingClientRect().top };
}

function centreOfPreview(): Point | undefined {
  const frame = document.querySelector('.viewport')?.getBoundingClientRect();
  const sheet = document.querySelector('.paper')?.getBoundingClientRect();
  if (!frame?.width || !sheet?.width) return;
  return { x: (frame.left + frame.width / 2 - sheet.left) / sheet.width, y: (frame.top + frame.height / 2 - sheet.top) / sheet.height };
}

export function restoreView({ focus, scroll }: Pick<LastView, 'focus' | 'scroll'>) {
  const list = form();
  if (!list) return;
  const field = fieldIn(list, focus);
  if (field && matchMedia('(hover: hover)').matches) {
    field.focus({ preventScroll: true });
    const caret = focus?.caret ?? field.value.length;
    field.setSelectionRange(caret, caret);
  }
  const row = scroll && rowsIn(list).find(({ dataset }) => dataset.field === scroll.ref);
  if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top + scroll.offset;
}

export function keepPlace(redraw: () => void, anchor?: string) {
  const list = form();
  if (!list) return redraw();
  const { top, bottom } = list.getBoundingClientRect();
  const focused = focusedIn(list);
  const focus = focused && withCaret(list, focused);
  const inSight = rowsIn(list).filter((row) => row.getBoundingClientRect().bottom > top && row.getBoundingClientRect().top < bottom);
  const row = inSight.find(({ dataset }) => dataset.field === (anchor ?? focus?.ref)) ?? inSight[0];
  const place = row && { ref: row.dataset.field!, offset: top - row.getBoundingClientRect().top };
  redraw();
  requestAnimationFrame(() => {
    const covered = list.querySelector<HTMLElement>('.list-head')?.offsetHeight ?? 0;
    restoreView({
      focus,
      ...place && { scroll: { ref: place.ref, offset: Math.min(place.offset, -covered) } },
    });
  });
}

const SAVE_AFTER_MS = 250;

export function useLastView(id: string, view: Pick<LastView, 'position' | 'page' | 'zoom'>, selected: Focus | null) {
  const hidden = useRef<Pick<LastView, 'scroll' | 'centre'>>({});
  useEffect(() => {
    const save = () => {
      const list = form();
      if (list?.clientHeight) hidden.current.scroll = scrollOf(list);
      hidden.current.centre = view.zoom > 100 ? centreOfPreview() ?? hidden.current.centre : undefined;
      const focus = selected && list ? withCaret(list, focusedIn(list) ?? selected) : selected;
      const now: LastView = { ...view, ...hidden.current, ...focus && { focus } };
      try { localStorage.setItem(viewKey(id), JSON.stringify(now)); } catch {}
    };
    let timer = setTimeout(save, SAVE_AFTER_MS);
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_AFTER_MS);
    };
    document.addEventListener('scroll', later, true);
    window.addEventListener('pagehide', save);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('scroll', later, true);
      window.removeEventListener('pagehide', save);
    };
  });
}
