import { ChevronDown, Expand, LoaderCircle, Minus, Plus, RefreshCw, Shrink } from 'lucide-preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../layout/display.ts';
import type { PaperSize } from '../render/pdf.ts';
import { IconButton } from './controls.tsx';
import type { ProofState } from './proof.ts';
import type { Focus } from './sections.ts';

const names = ['問題 1', '問題 2', '標準解答'];
const ratio = PAGE_WIDTH / PAGE_HEIGHT;
const zoomSteps = [75, 100, 125, 150, 175, 200, 250, 300, 400];

interface Props extends ProofState {
  page: number;
  setPage: (page: number) => void;
  selected: Focus | null;
  jump: (ref: string, answer?: number) => void;
  size: PaperSize;
  setSize: (size: PaperSize) => void;
  expanded: boolean;
  expand: (expanded: boolean) => void;
}

export function Preview({ proof, error, retry, ready, page, setPage, selected, jump, size, setSize, expanded, expand }: Props) {
  const view = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  const [zoom, setZoom] = useState(1);
  const pct = zoomSteps[zoom];
  const width = fit * pct / 100;
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  useLayoutEffect(() => {
    const viewport = view.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const gutter = width > 600 ? 54 : 28;
      setFit(Math.max(0, Math.min(width - gutter, (height - gutter) * ratio)));
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = view.current!;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
  }, [page, width]);
  useEffect(() => {
    if (!selected || pct <= 100) return;
    const target = view.current?.querySelector('.selected');
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, page, pct]);
  const setZoomBy = (by: number) => setZoom((n) => Math.min(zoomSteps.length - 1, Math.max(0, n + by)));
  return (
    <section class={`preview${expanded ? ' expanded' : ''}`} aria-label="プレビュー">
      <header class="preview-heading">
        <h2>プレビュー</h2>
        <label class="size-select">
          <select aria-label="用紙サイズ" value={size} onChange={(e) => setSize(e.currentTarget.value as PaperSize)}>
            <option value="B4">B4 横</option>
            <option value="A4">A4 横</option>
          </select>
          <ChevronDown />
        </label>
        <div class="zoom">
          <IconButton label="縮小" disabled={zoom === 0} onClick={() => setZoomBy(-1)}><Minus /></IconButton>
          <button class="zoom-level" aria-label="全体を表示" data-tip="全体を表示" onClick={() => setZoom(1)}>{pct}%</button>
          <IconButton label="拡大" disabled={zoom === zoomSteps.length - 1} onClick={() => setZoomBy(1)}><Plus /></IconButton>
        </div>
        <span class="divider" />
        <IconButton label={expanded ? '編集画面に戻る' : 'プレビューを広げる'} class="expand" onClick={() => expand(!expanded)}>
          {expanded ? <Shrink /> : <Expand />}
        </IconButton>
      </header>
      <div class="viewport" ref={view} aria-busy={!ready}
        onPointerDown={(e) => {
          drag.current = null;
          if (pct > 100 && e.pointerType === 'mouse' && e.button === 0) {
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
        onClick={(e) => {
          if (!(e.target instanceof HTMLElement)) return;
          const { hit, answer } = e.target.dataset;
          if (hit && !drag.current?.moved && ready) jump(hit, answer === undefined ? undefined : Number(answer));
        }}>
        {error ? <div class="loading error">
          <p>{error}</p><button class="button" onClick={retry}><RefreshCw /><span class="label">再読み込み</span></button>
        </div> : (
          <div class="page-center" style={{ minWidth: `${width}px`, minHeight: `${width / ratio}px` }}>
            <div class={`paper${pct > 100 ? ' magnified' : ''}`} style={{ width: `${width}px` }}>
              {proof ? <>
                <img src={proof.urls[page]} alt={names[page]} draggable={false} />
                {proof.pages[page].items.map((item) => item.kind === 'hit' &&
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
