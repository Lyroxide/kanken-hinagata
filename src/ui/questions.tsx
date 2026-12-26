import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, CircleAlert, CircleX, GripVertical, Plus, X } from 'lucide-preact';
import { Fragment } from 'preact';
import type { TargetedMouseEvent } from 'preact';
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { FontStore } from '../fonts/store.ts';
import { toFullWidth } from '../layout/cells.ts';
import { remapChoices, splitYoji, yojiBlank, yojiHalf } from '../model/choices.ts';
import { MAX_DUMMIES } from '../model/file.ts';
import type { Problem } from '../model/check.ts';
import { isFlagged, toggleFlag } from '../model/flags.ts';
import { homophones, includes, lengthOf } from '../model/homophones.ts';
import type { Run } from '../model/homophones.ts';
import { hasChoices } from '../model/paper.ts';
import type { Half, Paper, YojiChoice } from '../model/paper.ts';
import { insertionOutsideRuns, moveOne, moveRows, remapNotes, swapAdjacentRuns } from '../model/rows.ts';
import { rowRef } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { Cells, columnWidths, ListHead, moveInColumn } from './cells.tsx';
import { ChoiceTools } from './choice-order.tsx';
import { Dialog, IconButton, Segments, withKeys } from './controls.tsx';
import { prefix } from './drafts.ts';
import { Warnings } from './issues.tsx';
import type { Issues } from './issues.tsx';
import { keepPlace } from './last-view.ts';
import { MarkedField, ProseField } from './marked-field.tsx';
import { useProseProps } from './prose.tsx';
import { useRowDrag } from './row-drag.ts';
import { rowRange } from './sections.ts';
import type { Change } from './sections.ts';

interface Props {
  name: Table;
  paper: Paper;
  change: Change;
}

interface FieldProps {
  name: string;
  label: string;
  value: string;
  onValue: (text: string) => void;
  hint?: string;
  answer?: number;
  printed?: string;
  class?: string;
}

export function Entry({ name, value, onValue, hint, answer, printed, id, label }: Omit<FieldProps, 'label'> & { id?: string; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const adding = useRef(false);
  useLayoutEffect(() => {
    if (!adding.current) return;
    adding.current = false;
    ref.current?.focus();
    ref.current?.setSelectionRange(value.length, value.length);
  }, [value]);
  const input = <input class="field" id={id} name={name} aria-label={label} data-answer={answer} value={value} placeholder={hint}
    ref={ref} spellcheck={false} autoComplete="off" onInput={(e) => onValue(e.currentTarget.value)} />;
  if (answer === undefined) return input;
  return (
    <div class="answer-entry">
      {printed && <div class="printed" aria-hidden="true">{printed}</div>}
      {input}
      {value.trim() && !/[／/]\s*$/.test(value) && <IconButton class="add-answer" label="別解を追加"
        onMouseDown={(e) => e.preventDefault()} onClick={() => {
          adding.current = true;
          onValue(value.trimEnd() + '／');
        }}><Plus /></IconButton>}
    </div>
  );
}

export function Field({ label, class: name = '', ...props }: FieldProps) {
  const id = useId();
  return <div class={`input-label ${name}`}><label for={id}>{label}</label><Entry id={id} {...props} /></div>;
}

function printedIdiom(paper: Paper, i: number) {
  const q = paper.yojiKaki.items[i];
  if (!q.word.trim()) return;
  const { shown } = yojiBlank(q, i);
  const number = Array.from(String(i + 1), toFullWidth).join('');
  return yojiHalf(i) === 'first' ? `（${number}）${shown}` : `${shown}（${number}）`;
}

function Question({ name, paper, change, i, printed }: Props & { i: number; printed?: string }) {
  const ref = rowRef(name, i);
  const prose = useProseProps({ name, paper, change, i });
  const input = (key: string, label: string, value: string, set: (p: Paper, value: string) => void, hint?: string, answer?: number, className?: string, printed?: string) =>
    <Field name={key} label={label} value={value} onValue={(value) => change((p) => set(p, value), ref + key)}
      hint={hint} answer={answer} printed={printed} class={className} />;
  switch (name) {
    case 'yomi':
    case 'hyogai':
    case 'koji':
    case 'kaki': {
      const q = paper[name]![i];
      const reading = name === 'yomi' || name === 'hyogai';
      return (
        <MarkedField {...prose('text')} label={`${i + 1}番の問題文`}>
          {input('answer', '答え', q.answer, (p, value) => p[name]![i].answer = value, reading ? 'ひらがな' : '漢字', 0, 'short-answer')}
        </MarkedField>
      );
    }
    case 'goi': {
      const q = paper.goi.items[i];
      return <>
        <ProseField {...prose('meaning')} label="意味" />
        <div class="paired">
          {input('answer', '答え', q.answer, (p, value) => p.goi.items[i].answer = value, '漢字', 0)}
          {input('reading', '選択肢の読み', q.reading, (p, value) => p.goi.items[i].reading = value, 'ひらがな')}
        </div>
      </>;
    }
    case 'yojiKaki': {
      const q = paper.yojiKaki.items[i];
      const { answers } = yojiBlank(q, i);
      return (
        <div class="paired">
          {input('word', '四字熟語', q.word, (p, value) => p.yojiKaki.items[i].word = value, '漢字四字', 0, undefined, printed)}
          {input('reading', i < 5 ? '前半の読み' : '後半の読み', q.reading, (p, value) => p.yojiKaki.items[i].reading = value,
            answers[0] || 'ひらがな')}
        </div>
      );
    }
    case 'yojiImi': {
      const q = paper.yojiImi.items[i];
      return <>
        <ProseField {...prose('meaning')} label="解説・意味" />
        <div class="paired">
          {input('word', '四字熟語', q.word, (p, value) => p.yojiImi.items[i].word = value, '漢字四字')}
          {input('reading', '傍線部の読み', q.reading, (p, value) => p.yojiImi.items[i].reading = value, 'ひらがな', 0)}
        </div>
        <ChangeHalf {...{ paper, change, i }} />
      </>;
    }
    case 'jukujikun': {
      const q = paper.jukujikun[i];
      return (
        <div class="paired">
          {input('word', '熟字訓・当て字', q.word, (p, value) => p.jukujikun[i].word = value, '漢字')}
          {input('reading', '読み', q.reading, (p, value) => p.jukujikun[i].reading = value, 'かな', 0)}
        </div>
      );
    }
    case 'onkun': {
      const q = paper.onkun[i];
      return (
        <div class="paired">
          {input('jukugo', '熟語', q.jukugo, (p, value) => p.onkun[i].jukugo = value, '健勝')}
          {input('on', '音読み', q.on, (p, value) => p.onkun[i].on = value, 'けんしょう', 0)}
          {input('kunWord', '訓読みの語', q.kunWord, (p, value) => p.onkun[i].kunWord = value, '勝れる')}
          {input('kun', '訓読み（送りがなを除く）', q.kun, (p, value) => p.onkun[i].kun = value, 'すぐ', 1)}
        </div>
      );
    }
    case 'kyotsu': {
      const q = paper.kyotsu!.items[i];
      return <>
        <ProseField {...prose('first')} label="一つ目の文" />
        <ProseField {...prose('second')} label="二つ目の文" />
        <div class="paired">
          {input('answer', '共通の漢字', q.answer, (p, value) => p.kyotsu!.items[i].answer = value, '常用漢字一字', 0)}
          {input('reading', '選択肢の読み', q.reading, (p, value) => p.kyotsu!.items[i].reading = value, 'ひらがな')}
        </div>
      </>;
    }
    case 'goji': {
      const q = paper.goji![i];
      return <>
        <ProseField {...prose('text')} label="問題文" />
        <div class="paired">
          {input('wrong', '誤字', q.wrong, (p, value) => p.goji![i].wrong = value, '漢字一字', 0)}
          {input('right', '正しい漢字', q.right, (p, value) => p.goji![i].right = value, '漢字一字', 1)}
        </div>
      </>;
    }
    case 'tairui': {
      const q = paper.tairui.items[i];
      return (
        <div class="triplet">
          {input('word', '問題の語', q.word, (p, value) => p.tairui.items[i].word = value)}
          {input('answer', i < 5 ? '対義語' : '類義語', q.answer, (p, value) => p.tairui.items[i].answer = value, '漢字', 0)}
          {input('reading', '選択肢の読み', q.reading, (p, value) => p.tairui.items[i].reading = value)}
        </div>
      );
    }
  }
}

function HalfPicker({ choice, set }: { choice: YojiChoice; set: (half: Half) => void }) {
  return <Segments label="傍線の位置" options={[[ 'first', '前半' ], [ 'last', '後半' ]]} value={choice.half} onChange={set} />;
}

function ChangeHalf({ paper, change, i }: { paper: Paper; change: Change; i: number }) {
  const choice = paper.yojiImi.items[i];
  const [pending, setPending] = useState<Half | null>(null);
  const [reading, setReading] = useState('');
  const select = (half: Half) => {
    if (half === choice.half) return;
    if (!choice.reading.trim()) return change((p) => p.yojiImi.items[i].half = half);
    setReading(choice.reading);
    setPending(half);
  };
  const cancel = () => setPending(null);
  return (
    <div class="half-select">
      傍線の位置<HalfPicker choice={choice} set={select} />
      {pending && <Dialog title="傍線部の読みを確認" onClose={cancel}>
        <form onSubmit={(e) => {
          e.preventDefault();
          change((p) => {
            p.yojiImi.items[i].half = pending;
            p.yojiImi.items[i].reading = reading;
          });
          cancel();
        }}>
          <div class="dialog-body stack">
            <label>{pending === 'first' ? '前半' : '後半'}「{splitYoji(choice.word)[pending === 'first' ? 0 : 1]}」の読み
              <input class="field" data-autofocus="" value={reading} onFocus={(e) => e.currentTarget.select()}
                onInput={(e) => setReading(e.currentTarget.value)} />
            </label>
          </div>
          <footer class="dialog-footer">
            <button type="button" class="button" onClick={cancel}><span class="label">キャンセル</span></button>
            <button class="button primary"><span class="label">変更</span></button>
          </footer>
        </form>
      </Dialog>}
    </div>
  );
}

function Dummies({ name, paper, change, issues }: Props & { issues: Issues }) {
  if (!hasChoices(name)) return null;
  const choices = paper[name]!.dummies;
  const minimum = name === 'yojiKaki' || name === 'tairui' ? 0 : 3;
  return (
    <div class="dummies">
      <div class="row-heading">
        <h3>答え以外の選択肢</h3>
        <button class="text-tool" disabled={choices.length >= MAX_DUMMIES} onClick={() => change((p) => {
          if (name === 'yojiImi') p.yojiImi.dummies.push({ word: '', half: 'first' });
          else p[name]!.dummies.push('');
        })}><Plus /><span class="label">追加</span></button>
      </div>
      {choices.map((choice, i) => {
        const ref = `${name}.dummies.${i}`;
        return (
          <div data-field={ref}>
            <div class="dummy">
              <input class="field" name={typeof choice === 'string' ? 'reading' : 'word'} aria-label={`答え以外の選択肢${i + 1}`} spellcheck={false}
                placeholder={name === 'yojiImi' ? '四字熟語' : 'ひらがな'}
                value={typeof choice === 'string' ? choice : choice.word}
                onInput={(e) => {
                  const value = e.currentTarget.value;
                  change((p) => {
                    if (name === 'yojiImi') p.yojiImi.dummies[i].word = value;
                    else p[name]!.dummies[i] = value;
                  }, ref);
                }} />
              {typeof choice !== 'string' && <HalfPicker choice={choice} set={(half) => change((p) => p.yojiImi.dummies[i].half = half)} />}
              {i >= minimum && <IconButton label="選択肢を削除" onClick={() => change((p) => {
                p[name]!.dummies.splice(i, 1);
                const move = (n: number) => n === i ? -1 : n > i ? n - 1 : n;
                remapChoices(p, name, 'dummies', move);
                remapNotes(p, `${name}.dummies`, move);
              })}><X /></IconButton>}
            </div>
            <Warnings paper={paper} issues={issues} at={ref} />
          </div>
        );
      })}
    </div>
  );
}

const questionAt = (i: number): Run => ({ start: i, end: i });

const groupTools = (list: Element, i: number) => Array.from(list.querySelectorAll<HTMLElement>('.group-tools'))
  .filter(({ dataset }) => Number(dataset.start) <= i).at(-1);

const middleOf = (el: Element) => el.getBoundingClientRect().top + el.clientHeight / 2;

function scrollUnderPointer(list: Element, button: Element, pointerY: number) {
  list.scrollTop += middleOf(button) - pointerY;
}

function focusEnabled(...buttons: HTMLButtonElement[]) {
  buttons.find((button) => !button.disabled)?.focus({ preventScroll: true });
}

type ArrowClick = TargetedMouseEvent<HTMLButtonElement>;

function keepArrowInPlace({ currentTarget, detail: clicks, clientY }: ArrowClick, step: number, movedTools: (list: Element) => Element | null | undefined) {
  const list = currentTarget.closest('.form-scroll')!;
  const pointerY = clicks ? clientY : middleOf(currentTarget);
  requestAnimationFrame(() => {
    const tools = movedTools(list);
    if (!tools) return;
    const [up, down] = tools.querySelectorAll('button');
    const [pressed, opposite] = step < 0 ? [up, down] : [down, up];
    scrollUnderPointer(list, pressed, pointerY);
    focusEnabled(pressed, opposite);
  });
}

const idiomViewKey = prefix + 'idiom-view';

function savedAsPrinted() {
  try { return localStorage.getItem(idiomViewKey) === 'printed'; }
  catch { return false; }
}

interface RowToggleProps {
  open: boolean;
  problems?: Problem[];
  toggle: () => void;
}

function RowToggle({ open, problems = [], toggle }: RowToggleProps) {
  const mark = open || !problems.length ? '' : problems.some((p) => p.blocksPrint) ? 'blocked' : 'warned';
  const label = open ? '閉じる' : mark ? `警告${problems.length}件を表示` : '開いて編集';
  return <IconButton class={`row-toggle ${mark}`} label={label} aria-expanded={open}
    onMouseDown={(e) => {
      const editing = e.currentTarget.closest('.question-row')!.contains(document.activeElement);
      if (editing) e.preventDefault();
    }} onClick={toggle}>
    {open ? <ChevronUp /> : mark === 'blocked' ? <CircleX /> : mark ? <CircleAlert /> : <ChevronDown />}
  </IconButton>;
}

interface QuestionsProps extends Props {
  tab: number;
  issues: Issues;
  fonts?: FontStore;
  listing: boolean;
  opened?: string;
  setOpened: (ref?: string) => void;
}

export function Questions(props: QuestionsProps) {
  const { name, paper, change, tab, issues, listing, opened, setOpened } = props;
  const [asPrinted, setAsPrinted] = useState(savedAsPrinted);
  const togglePrinted = () => {
    setAsPrinted(!asPrinted);
    try { localStorage.setItem(idiomViewKey, asPrinted ? 'full' : 'printed'); } catch {}
  };
  const { from, to } = rowRange(name, tab, paper);
  const groups = name === 'kaki' && !tab ? homophones(paper.kaki.slice(from, to).map(({ text }) => text)) : [];
  const groupAt = (i: number) => groups.find((group) => includes(group, i));
  const sameHalf = (a: number, b: number) => name !== 'yojiKaki' || yojiHalf(a) === yojiHalf(b);
  const adjacentBlock = (block: Run, step: number): Run | undefined => {
    const next = step < 0 ? block.start - 1 : block.end + 1;
    if (next < from || next >= to || !sameHalf(block.start, next)) return;
    const group = groupAt(next);
    return group && group !== groupAt(block.start) ? group : questionAt(next);
  };
  const move = (newIndexOf: (i: number) => number) => {
    change((p) => moveRows(p, name, newIndexOf));
    if (opened?.startsWith(name + '.')) setOpened(rowRef(name, newIndexOf(Number(opened.split('.').at(-1)))));
  };
  const rows = Array.from({ length: to - from }, (_, n) => from + n);
  const { dragging, list, slot, grip, listMotion, rowMotion, headingMotion } = useRowDrag({
    refOf: (row) => rowRef(name, row),
    laneOf: (row) => rows.filter((i) => sameHalf(row, i)),
    settle: (row, insertBefore) => insertionOutsideRuns(row, insertBefore, groups),
    drop: (row, destination) => move(moveOne(row, destination)),
  });
  const rowTools = (list: Element, i: number) => list.querySelector(`[data-field="${rowRef(name, i)}"] .move-tools`);
  const arrow = (block: Run, step: number, label: string) => {
    const other = adjacentBlock(block, step);
    return <IconButton label={label} disabled={!other} onClick={(e) => {
      if (!other) return;
      const start = block.start + step * lengthOf(other);
      const toolsIn = e.currentTarget.closest('.group-tools') ? groupTools : rowTools;
      keepArrowInPlace(e, step, (list) => toolsIn(list, start));
      move(swapAdjacentRuns(block, other));
    }}>{step < 0 ? <ArrowUp /> : <ArrowDown />}</IconButton>;
  };
  return (
    <>
      {hasChoices(name) && <ChoiceTools {...{ name, paper, change }} fonts={props.fonts} />}
      <div ref={list} class={`question-list${listing ? ' listing' : ''} ${listMotion}`}
        style={listing ? `--columns: ${columnWidths(name)}` : undefined}
        onKeyDown={listing ? (e) => moveInColumn(e, name) : undefined}>
        {listing && <ListHead name={name} />}
        {dragging && <div class="slot" ref={slot} />}
        {rows.map((i) => {
          const ref = rowRef(name, i);
          const group = groupAt(i);
          const label = name === 'onkun' ? 'アイウエオ'[i] : `${i + 1}番`;
          const flagged = isFlagged(paper, ref);
          const open = listing && opened === ref;
          const whole = !listing || open;
          const printed = name === 'yojiKaki' && asPrinted ? printedIdiom(paper, i) : undefined;
          return <Fragment key={ref}>
            {name === 'yojiKaki' && i % 5 === 0 && <div class="half-heading">
              <h3>{i ? '6〜10' : '1〜5'}<span>{i ? '後半が空欄' : '前半が空欄'}</span></h3>
              <button type="button" class="half-toggle" aria-pressed={asPrinted} aria-label="問題用紙と同じ表示"
                data-tip={asPrinted ? '四字とも表示' : '問題用紙と同じ表示'} onClick={togglePrinted}>
                {i ? '〇〇□□' : '□□〇〇'}
              </button>
            </div>}
            {group?.start === i && <div class={`group-heading ${headingMotion(group)}`}>
              <span class="homophone first" />
              <h3 title="同じ読みが続くため、印刷時に一つの括弧でまとまります">同音<span>{i + 1}〜{group.end + 1}番</span></h3>
              <div class="group-tools" data-start={i} role="group" aria-label={`同音の${i + 1}〜${group.end + 1}番`}>
                まとめて移動
                {arrow(group, -1, 'まとめて上へ移動')}
                {arrow(group, 1, 'まとめて下へ移動')}
              </div>
            </div>}
            <div class={`question-row${open ? ' open' : ''} ${rowMotion(i)}`} data-field={ref} role="group" aria-label={`${i + 1}番`}>
              {group && <span class={`homophone${group.end === i ? ' last' : ''}`} />}
              {listing && <span class="grip" aria-hidden="true" title="ドラッグで移動" {...grip(i)}><GripVertical /></span>}
              <div class="number-col">
                <button type="button" class="number" aria-pressed={flagged} aria-label={`${label}をあとで見直す`}
                  data-tip={withKeys(flagged ? '見直しの印を外す' : 'あとで見直す', 'Ctrl+B')} onClick={() => change((p) => toggleFlag(p, ref))}>
                  {name === 'onkun' ? label : i + 1}
                </button>
                {whole && <div class="move-tools">
                  {arrow(questionAt(i), -1, '上へ移動')}
                  {arrow(questionAt(i), 1, '下へ移動')}
                </div>}
              </div>
              {whole ? <div class="question-fields">
                <Question {...{ name, paper, change, i, printed }} />
                <Warnings paper={paper} issues={issues} at={ref} />
              </div> : <Cells {...{ name, paper, change, i, printed }} />}
              {listing && <RowToggle open={open} problems={issues.get(ref)}
                toggle={() => keepPlace(() => setOpened(open ? undefined : ref), ref)} />}
            </div>
          </Fragment>;
        })}
      </div>
      <Dummies {...props} />
    </>
  );
}
