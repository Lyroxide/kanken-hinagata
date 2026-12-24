import { ArrowDown, ArrowUp, GripVertical, ListOrdered, RotateCcw, Shuffle } from 'lucide-preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { FontStore } from '../fonts/store.ts';
import { choiceBox } from '../layout/choice-box.ts';
import { Sheet } from '../layout/sheet.ts';
import { boxChoices, choiceKey, shuffleChoices, splitYoji } from '../model/choices.ts';
import type { BoxChoice } from '../model/choices.ts';
import type { ChoiceBox, Paper } from '../model/paper.ts';
import { renderSvg } from '../render/svg.ts';
import { Dialog, IconButton } from './controls.tsx';
import { PaperLevel } from './sections.ts';
import type { Change } from './sections.ts';

interface Props {
  name: ChoiceBox;
  paper: Paper;
  change: Change;
  fonts?: FontStore;
}

function Label({ word, half }: BoxChoice) {
  if (!half) return <>{word}</>;
  const [first, last] = splitYoji(word);
  return half === 'first' ? <><u>{first}</u>{last}</> : <>{first}<u>{last}</u></>;
}

function PrintBox({ name, fonts, choices }: Pick<Props, 'name' | 'fonts'> & { choices: BoxChoice[] }) {
  const level = useContext(PaperLevel);
  if (!fonts) return null;
  const sheet = new Sheet(fonts, level);
  choiceBox(sheet, name, choices);
  const { items } = sheet.page;
  const frame = items.find((item) => item.kind === 'rect');
  if (!frame || !fonts.ready(items)) return null;
  const svg = renderSvg(sheet.page, fonts, 'c', frame);
  return <div class="choice-print"><img alt="選択肢の印刷プレビュー" src={'data:image/svg+xml,' + encodeURIComponent(svg)} /></div>;
}

function Arrange({ name, paper, fonts, change, close }: Props & { close: () => void }) {
  const [order, setOrder] = useState(paper[name]!.order);
  const [dragging, setDragging] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const choices = boxChoices({ ...paper, [name]: { ...paper[name]!, order } }, name);
  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || to >= choices.length) return;
    const next = choices.map(choiceKey);
    next.splice(to, 0, ...next.splice(from, 1));
    setOrder(next);
    if (!dragging) requestAnimationFrame(() => list.current?.children[to]?.scrollIntoView({ block: 'nearest' }));
  };
  const dragTo = (x: number, y: number) => {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-choice-index]');
    if (target && list.current?.contains(target)) {
      move(choices.findIndex((c) => choiceKey(c) === dragging), Number(target.dataset.choiceIndex));
    }
  };
  useLayoutEffect(() => {
    if (!dragging) return;
    const el = list.current!;
    let frame: number;
    const tick = () => {
      const { x, y } = pointer.current;
      const { top, bottom } = el.getBoundingClientRect();
      const direction = y < top + 18 ? -1 : y > bottom - 18 ? 1 : 0;
      if (direction) {
        el.scrollTop += direction * 6;
        dragTo(x, Math.max(top + 1, Math.min(bottom - 1, y)));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [dragging, order]);
  const apply = () => {
    change((p) => {
      if (order) p[name]!.order = order;
      else delete p[name]!.order;
    });
    close();
  };
  return (
    <Dialog title="選択肢の並べ替え" class="choice-dialog" onClose={close}>
      <div class="choice-actions">
        <button class="text-tool" onClick={() => setOrder(shuffleChoices(choices))}><Shuffle /><span class="label">シャッフル</span></button>
        <button class="text-tool" disabled={!order} onClick={() => setOrder(undefined)}>
          <RotateCcw /><span class="label">{name === 'yojiImi' ? '初期順に戻す' : '五十音順に戻す'}</span>
        </button>
      </div>
      <div class="choice-body">
        <ol ref={list} class="choice-list" aria-label="印刷順" onLostPointerCapture={() => setDragging(null)}
          onPointerMove={(e) => {
            if (!dragging || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            pointer.current = { x: e.clientX, y: e.clientY };
            dragTo(e.clientX, e.clientY);
          }}>
          {choices.map((c, i) => (
            <li key={choiceKey(c)} data-choice-index={i} class={dragging === choiceKey(c) ? 'moving' : ''}>
              <span class="grip" aria-hidden="true" onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                e.preventDefault();
                pointer.current = { x: e.clientX, y: e.clientY };
                list.current!.setPointerCapture(e.pointerId);
                setDragging(choiceKey(c));
              }}><GripVertical /></span>
              <span class="choice-index">{i + 1}</span>
              <span class="choice-word"><Label {...c} /></span>
              <IconButton label={`${c.word}を上へ`} disabled={!i} onClick={() => move(i, i - 1)}><ArrowUp /></IconButton>
              <IconButton label={`${c.word}を下へ`} disabled={i === choices.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></IconButton>
            </li>
          ))}
        </ol>
        <PrintBox {...{ name, fonts, choices }} />
      </div>
      <footer class="dialog-footer">
        <button class="button" onClick={close}><span class="label">キャンセル</span></button>
        <button class="button primary" onClick={apply}><span class="label">適用</span></button>
      </footer>
    </Dialog>
  );
}

export function ChoiceTools(props: Props) {
  const { paper, name, change } = props;
  const [open, setOpen] = useState(false);
  const choices = boxChoices(paper, name);
  const disabled = choices.length < 2;
  return (
    <div class="choice-tools" data-field={`${name}.order`}>
      <div class="row-heading">
        <h3>選択肢</h3>
        <button class="text-tool" disabled={disabled} onClick={() => {
          const order = shuffleChoices(choices);
          change((p) => p[name]!.order = order);
        }}><Shuffle /><span class="label">シャッフル</span></button>
        <button class="text-tool" disabled={disabled} onClick={() => setOpen(true)}><ListOrdered /><span class="label">並べ替え</span></button>
      </div>
      {choices.length > 0 && <div class="choice-summary" aria-live="polite" aria-atomic="true">
        {choices.map((c) => <span key={choiceKey(c)}><Label {...c} /></span>)}
      </div>}
      {open && <Arrange {...props} close={() => setOpen(false)} />}
    </div>
  );
}
