import { useLayoutEffect, useRef } from 'preact/hooks';
import { prefix } from './drafts.ts';

const key = prefix + 'editor-width';
const STEP = 24;

function savedWidth() {
  try { return Number(localStorage.getItem(key)); }
  catch { return 0; }
}

export function Resizer() {
  const line = useRef<HTMLDivElement>(null);
  const drag = useRef({ grip: 0, moved: false });
  const main = () => line.current!.parentElement!;
  const editor = () => main().querySelector('.editor')!.getBoundingClientRect();
  const resize = (width: number) => main().style.setProperty('--editor-chosen', `${width}px`);
  const save = () => {
    const width = Math.round(editor().width);
    resize(width);
    try { localStorage.setItem(key, String(width)); } catch {}
  };
  const reset = () => {
    main().style.removeProperty('--editor-chosen');
    try { localStorage.removeItem(key); } catch {}
  };
  useLayoutEffect(() => {
    const width = savedWidth();
    if (width > 0) resize(width);
    const observer = new ResizeObserver(() => {
      const { left, width } = editor();
      const share = width / (main().getBoundingClientRect().right - left);
      line.current!.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    });
    observer.observe(main());
    observer.observe(main().querySelector('.editor')!);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={line} class="resizer" role="separator" aria-orientation="vertical" aria-label="編集欄の幅" aria-valuenow={50} tabIndex={0}
      title="ドラッグで幅を変更、ダブルクリックで元の幅に戻す"
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { grip: e.clientX - editor().right, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        drag.current.moved = true;
        resize(e.clientX - drag.current.grip - editor().left);
      }}
      onLostPointerCapture={() => { if (drag.current.moved) save(); }}
      onDblClick={reset}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -STEP, ArrowRight: STEP }[e.key];
        if (!step) return;
        e.preventDefault();
        resize(editor().width + step);
        save();
      }} />
  );
}
