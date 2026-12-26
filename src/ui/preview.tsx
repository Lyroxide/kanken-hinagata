import { ChevronDown, CircleAlert, Expand, LoaderCircle, Minus, Plus, RefreshCw, Shrink } from 'lucide-preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../layout/display.ts';
import type { PaperSize } from '../render/pdf.ts';
import { IconButton } from './controls.tsx';
import type { Point } from './last-view.ts';
import { passageType, READABLE_POINTS } from './proof.ts';
import type { ProofState } from './proof.ts';
import type { Focus } from './sections.ts';

const names = ['問題 1', '問題 2', '標準解答'];
const ratio = PAGE_WIDTH / PAGE_HEIGHT;
const zoomSteps = [75, 100, 125, 150, 175, 200, 250, 300, 400];
const DOUBLE_CLICK_ZOOM = 200;
const DOUBLE_CLICK_MS = 250;

interface Props extends ProofState {
  page: number;
  setPage: (page: number) => void;
  zoom: number;
  setZoom: (next: (zoom: number) => number) => void;
  centre?: Point;
  selected: Focus | null;
  jump: (ref: string, answer?: number) => void;
  size: PaperSize;
  setSize: (size: PaperSize) => void;
  expanded: boolean;
  expand: (expanded: boolean) => void;
}

export function Preview({ proof, error, retry, ready, page, setPage, zoom, setZoom, centre, selected, jump, size, setSize, expanded, expand }: Props) {
  const view = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  const width = fit * zoom / 100;
  const sheet = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ pageFraction: Point; viewportPixel: Point } | null>(null);
  const restored = useRef<Point>(undefined);
  const jumping = useRef<ReturnType<typeof setTimeout>>(undefined);
  const type = passageType(proof, size);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const hold = ({ x, y }: Point) => {
    const frame = view.current!.getBoundingClientRect();
    const paper = sheet.current!.getBoundingClientRect();
    anchor.current = {
      pageFraction: { x: (x - paper.left) / paper.width, y: (y - paper.top) / paper.height },
      viewportPixel: { x: x - frame.left, y: y - frame.top },
    };
  };
  useLayoutEffect(() => {
    const viewport = view.current!;
    let last = { width: 0, height: 0, fit: 0 };
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const gutter = width > 600 ? 54 : 28;
      const fit = Math.max(0, Math.min(width - gutter, (height - gutter) * ratio));
      if (last.fit && fit) {
        viewport.scrollBy((last.width - width) / 2, (last.height - height) / 2);
        const frame = viewport.getBoundingClientRect();
        if (fit !== last.fit && sheet.current) hold({ x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 });
      }
      last = { width, height, fit };
      setFit(fit);
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = view.current!;
    if (!width) return;
    if (centre && centre !== restored.current) {
      anchor.current = { pageFraction: centre, viewportPixel: { x: el.offsetWidth / 2, y: el.offsetHeight / 2 } };
    }
    restored.current = centre;
    if (anchor.current && sheet.current) {
      const { pageFraction, viewportPixel } = anchor.current;
      const frame = el.getBoundingClientRect();
      const paper = sheet.current.getBoundingClientRect();
      el.scrollLeft += paper.left + pageFraction.x * paper.width - frame.left - viewportPixel.x;
      el.scrollTop += paper.top + pageFraction.y * paper.height - frame.top - viewportPixel.y;
    } else {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    }
    anchor.current = null;
  }, [page, width, centre]);
  useEffect(() => {
    if (!selected || zoom <= 100) return;
    const target = view.current?.querySelector('.selected');
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, page]);
  const zoomTo = (next: (zoom: number) => number, pointer?: Point) => {
    if (!sheet.current) return;
    const frame = view.current!.getBoundingClientRect();
    const target = zoom <= 100 ? sheet.current.querySelector('.selected')?.getBoundingClientRect() : undefined;
    const middle = target ?? frame;
    hold(pointer ?? { x: middle.left + middle.width / 2, y: middle.top + middle.height / 2 });
    setZoom((now) => Math.min(zoomSteps.at(-1)!, Math.max(zoomSteps[0], next(now))));
  };
  const zoomIn = () => zoomTo((now) => zoomSteps.find((step) => step > now + 0.5) ?? now);
  const zoomOut = () => zoomTo((now) => zoomSteps.findLast((step) => step < now - 0.5) ?? now);
  const showAll = () => zoomTo(() => 100);
  useEffect(() => {
    const command = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !view.current?.offsetParent || document.querySelector('dialog[open]')) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      const action = { '+': zoomIn, '=': zoomIn, '-': zoomOut, '0': showAll }[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener('keydown', command);
    return () => window.removeEventListener('keydown', command);
  });
  useEffect(() => () => clearTimeout(jumping.current), []);
  return (
    <section class={`preview${expanded ? ' expanded' : ''}`} aria-label="プレビュー">
      <header class="preview-heading">
        <h2>プレビュー</h2>
        <label class="size-select" title="PDF・印刷時の用紙です。プレビューの見え方は変わりません。">
          <span>用紙</span>
          <select aria-label="用紙サイズ" value={size} onChange={(e) => setSize(e.currentTarget.value as PaperSize)}>
            <option value="B4">B4 横</option>
            <option value="A4">A4 横</option>
          </select>
          <ChevronDown />
        </label>
        {type && <span class={`print-type${type.small ? ' small' : ''}`}
          title={`文章題の本文を${size}に印刷したときの文字の大きさです。${type.small ? `${READABLE_POINTS} pt未満は読みにくくなります。` : ''}`}>
          本文 {type.points} pt{type.small && <CircleAlert aria-label="文字が小さくなります" />}
        </span>}
        <div class="zoom">
          <IconButton label="縮小" keys="-" disabled={zoom <= zoomSteps[0]} onClick={zoomOut}><Minus /></IconButton>
          <button class="zoom-level" aria-label="全体を表示" data-tip="全体を表示（0）" onClick={showAll}>{Math.round(zoom)}%</button>
          <IconButton label="拡大" keys="+" disabled={zoom >= zoomSteps.at(-1)!} onClick={zoomIn}><Plus /></IconButton>
        </div>
        <span class="divider" />
        <IconButton label={expanded ? '編集画面に戻る' : 'プレビューを広げる'} class="expand" onClick={() => expand(!expanded)}>
          {expanded ? <Shrink /> : <Expand />}
        </IconButton>
      </header>
      <div class="viewport" ref={view} aria-busy={!ready}
        onPointerDown={(e) => {
          drag.current = null;
          if (zoom > 100 && e.pointerType === 'mouse' && e.button === 0) {
            drag.current = { x: e.clientX, y: e.clientY, left: e.currentTarget.scrollLeft, top: e.currentTarget.scrollTop, moved: false };
          }
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !e.buttons) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (d.moved || Math.abs(dx) + Math.abs(dy) > 5) {
            d.moved = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.scrollTo(d.left - dx, d.top - dy);
          }
        }}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          const lines = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
          const delta = Math.max(-25, Math.min(25, e.deltaY * lines));
          zoomTo((now) => now * Math.exp(-delta / 100), { x: e.clientX, y: e.clientY });
        }}
        onDblClick={(e) => {
          clearTimeout(jumping.current);
          zoomTo((now) => now > 100 ? 100 : DOUBLE_CLICK_ZOOM, { x: e.clientX, y: e.clientY });
        }}
        onClick={(e) => {
          if (!(e.target instanceof HTMLElement) || e.detail > 1) return;
          const { hit, answer } = e.target.dataset;
          if (!hit || drag.current?.moved || !ready) return;
          const go = () => jump(hit, answer === undefined ? undefined : Number(answer));
          clearTimeout(jumping.current);
          const jumpHidesPreview = expanded || matchMedia('(max-width: 850px)').matches;
          if (jumpHidesPreview) jumping.current = setTimeout(go, DOUBLE_CLICK_MS);
          else go();
        }}>
        {error ? <div class="loading error">
          <p>{error}</p><button class="button" onClick={retry}><RefreshCw /><span class="label">再読み込み</span></button>
        </div> : (
          <div class="page-center" style={{ minWidth: `${width}px`, minHeight: `${width / ratio}px` }}>
            <div ref={sheet} class={`paper${zoom > 100 ? ' magnified' : ''}`} style={{ width: `${width}px` }}>
              {proof ? <>
                <img src={proof.urls[page]} alt={names[page]} draggable={false} />
                {proof.pages[page].items.filter((item) => item.kind === 'hit').map((item) =>
                  <span data-hit={item.ref} data-answer={item.answer} class={`hotspot${selected?.ref === item.ref &&
                    (page !== 2 || selected.answer === undefined || item.answer === selected.answer) ? ' selected' : ''}`} style={{
                    left: `${item.x * 100 / PAGE_WIDTH}%`, top: `${item.y * 100 / PAGE_HEIGHT}%`,
                    width: `${item.w * 100 / PAGE_WIDTH}%`, height: `${item.h * 100 / PAGE_HEIGHT}%`,
                  }} />)}
              </> : <div class="loading"><LoaderCircle class="spin" />組版中</div>}
            </div>
          </div>
        )}
      </div>
      <nav class="thumbnails" aria-label="プレビューのページ">
        {names.map((name, i) => <button aria-current={page === i ? 'page' : undefined} onClick={() => setPage(i)}>
          <span class="miniature">{proof && <img src={proof.urls[i]} alt="" draggable={false} />}</span>
          <span>{name}</span>
        </button>)}
      </nav>
    </section>
  );
}
