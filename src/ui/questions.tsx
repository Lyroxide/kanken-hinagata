import { ArrowDown, ArrowUp, Parentheses, Plus, SpellCheck, X } from 'lucide-preact';
import { Fragment } from 'preact';
import type { TargetedMouseEvent } from 'preact';
import { useContext, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { FontStore } from '../fonts/store.ts';
import { toFullWidth } from '../layout/cells.ts';
import { remapChoices, splitYoji, yojiBlank, yojiHalf } from '../model/choices.ts';
import { splitInlineAnswer, splitInlineCorrection } from '../model/edit.ts';
import { MAX_DUMMIES } from '../model/file.ts';
import { isFlagged, toggleFlag } from '../model/flags.ts';
import { homophones, includes, lengthOf } from '../model/homophones.ts';
import type { Run } from '../model/homophones.ts';
import { kanjiIn } from '../model/kanji.ts';
import { BLANK } from '../model/markup.ts';
import { hasChoices } from '../model/paper.ts';
import type { Half, Paper, YojiChoice } from '../model/paper.ts';
import { moveRows, remapNotes, swapAdjacentRuns } from '../model/rows.ts';
import { rowRef } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { ChoiceTools } from './choice-order.tsx';
import { Dialog, IconButton, Notify, Segments, withKeys } from './controls.tsx';
import { prefix } from './drafts.ts';
import { Warnings } from './issues.tsx';
import type { Issues } from './issues.tsx';
import { MarkedField, ProseField } from './marked-field.tsx';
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

function Question({ name, paper, change, i, asPrinted }: Props & { i: number; asPrinted: boolean }) {
  const ref = rowRef(name, i);
  const notify = useContext(Notify);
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
        <MarkedField source={q.text} label={`${i + 1}番の問題文`} style={reading ? 'yomi' : 'kaki'}
          placeholder={reading ? '問題文' : '問題文（書き取り部分はカタカナ）'}
          onChange={(text, typing) => change((p) => {
            p[name]![i] = splitInlineAnswer({ text, answer: p[name]![i].answer });
          }, typing ? ref + '.text' : undefined)}>
          {input('answer', '答え', q.answer, (p, value) => p[name]![i].answer = value, reading ? 'ひらがな' : '漢字', 0, 'short-answer')}
        </MarkedField>
      );
    }
    case 'goi': {
      const q = paper.goi.items[i];
      return <>
        <ProseField name="meaning" label="意味" source={q.meaning} placeholder="語の意味"
          onChange={(v, typing) => change((p) => p.goi.items[i].meaning = v, typing ? ref + '.meaning' : undefined)} />
        <div class="paired">
          {input('answer', '答え', q.answer, (p, value) => p.goi.items[i].answer = value, '漢字', 0)}
          {input('reading', '選択肢の読み', q.reading, (p, value) => p.goi.items[i].reading = value, 'ひらがな')}
        </div>
      </>;
    }
    case 'yojiKaki': {
      const q = paper.yojiKaki.items[i];
      const { shown, answers } = yojiBlank(q, i);
      const number = Array.from(String(i + 1), toFullWidth).join('');
      const printed = yojiHalf(i) === 'first' ? `（${number}）${shown}` : `${shown}（${number}）`;
      return (
        <div class="paired">
          {input('word', '四字熟語', q.word, (p, value) => p.yojiKaki.items[i].word = value, '漢字四字', 0, undefined,
            asPrinted && q.word.trim() ? printed : undefined)}
          {input('reading', i < 5 ? '前半の読み' : '後半の読み', q.reading, (p, value) => p.yojiKaki.items[i].reading = value,
            answers[0] || 'ひらがな')}
        </div>
      );
    }
    case 'yojiImi': {
      const q = paper.yojiImi.items[i];
      return <>
        <ProseField name="meaning" label="解説・意味" source={q.meaning} placeholder="四字熟語の意味"
          onChange={(v, typing) => change((p) => p.yojiImi.items[i].meaning = v, typing ? ref + '.meaning' : undefined)} />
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
      const sentence = (key: 'first' | 'second', label: string) =>
        <ProseField name={key} label={label} source={q[key]} placeholder="文（漢字が入る所に（　）と入力）"
          tool={{
            label: '空欄', title: '漢字が入る所に（　）を入れる', icon: <Parentheses />, disabled: !!q[key].match(BLANK),
            run: (text, { start, end }) => ({ text: text.slice(0, start) + '（　）' + text.slice(end), caret: start + 3 }),
          }}
          onChange={(v, typing) => change((p) => p.kyotsu!.items[i][key] = v, typing ? `${ref}.${key}` : undefined)} />;
      return <>
        {sentence('first', '一つ目の文')}
        {sentence('second', '二つ目の文')}
        <div class="paired">
          {input('answer', '共通の漢字', q.answer, (p, value) => p.kyotsu!.items[i].answer = value, '常用漢字一字', 0)}
          {input('reading', '選択肢の読み', q.reading, (p, value) => p.kyotsu!.items[i].reading = value, 'ひらがな')}
        </div>
      </>;
    }
    case 'goji': {
      const q = paper.goji![i];
      return <>
        <ProseField name="text" label="問題文" source={q.text} placeholder="誤字を一字だけ含む文" wrong={q.wrong}
          tool={{
            label: '誤字に指定', title: '選択した漢字を誤字の欄に入れる', icon: <SpellCheck />, disabled: !q.text,
            run: (text, { start, end }) => {
              const chosen = Array.from(kanjiIn(text), ({ 0: char, index }) => ({ char, index }))
                .filter(({ char, index }) => start === end ? index <= start && start <= index + char.length : index < end && start < index + char.length);
              if (!chosen.length || (start < end && chosen.length > 1)) return notify('問題文の漢字を一字選んでから押してください。');
              change((p) => p.goji![i].wrong = chosen.at(-1)!.char);
              document.querySelector<HTMLElement>(`[data-field="${ref}"] [name="right"]`)?.focus();
            },
          }}
          onChange={(v, typing) => change((p) => {
            p.goji![i] = splitInlineCorrection({ ...p.goji![i], text: v });
          }, typing ? ref + '.text' : undefined)} />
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
            <Warnings problems={issues.get(ref)} />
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

export function Questions(props: Props & { tab: number; issues: Issues; fonts?: FontStore }) {
  const { name, paper, change, tab, issues } = props;
  const [asPrinted, setAsPrinted] = useState(savedAsPrinted);
  const togglePrinted = () => {
    setAsPrinted(!asPrinted);
    try { localStorage.setItem(idiomViewKey, asPrinted ? 'full' : 'printed'); } catch {}
  };
  const { from, to } = rowRange(name, tab, paper);
  const groups = name === 'kaki' && !tab ? homophones(paper.kaki.slice(from, to).map(({ text }) => text)) : [];
  const groupAt = (i: number) => groups.find((group) => includes(group, i));
  const adjacentBlock = (block: Run, step: number): Run | undefined => {
    const next = step < 0 ? block.start - 1 : block.end + 1;
    if (next < from || next >= to || (name === 'yojiKaki' && yojiHalf(block.start) !== yojiHalf(next))) return;
    const group = groupAt(next);
    return group && group !== groupAt(block.start) ? group : questionAt(next);
  };
  const rowTools = (list: Element, i: number) => list.querySelector(`[data-field="${rowRef(name, i)}"] .move-tools`);
  const arrow = (block: Run, step: number, label: string) => {
    const other = adjacentBlock(block, step);
    return <IconButton label={label} disabled={!other} onClick={(e) => {
      if (!other) return;
      const start = block.start + step * lengthOf(other);
      const toolsIn = e.currentTarget.closest('.group-tools') ? groupTools : rowTools;
      keepArrowInPlace(e, step, (list) => toolsIn(list, start));
      change((p) => moveRows(p, name, swapAdjacentRuns(block, other)));
    }}>{step < 0 ? <ArrowUp /> : <ArrowDown />}</IconButton>;
  };
  return (
    <>
      {hasChoices(name) && <ChoiceTools {...{ name, paper, change }} fonts={props.fonts} />}
      {Array.from({ length: to - from }, (_, index) => {
        const i = from + index;
        const ref = rowRef(name, i);
        const warnings = issues.get(ref);
        const group = groupAt(i);
        const label = name === 'onkun' ? 'アイウエオ'[i] : `${i + 1}番`;
        const flagged = isFlagged(paper, ref);
        return <Fragment key={ref}>
          {name === 'yojiKaki' && i % 5 === 0 && <div class="half-heading">
            <h3>{i ? '6〜10' : '1〜5'}<span>{i ? '後半が空欄' : '前半が空欄'}</span></h3>
            <button type="button" class="half-toggle" aria-pressed={asPrinted} aria-label="問題用紙と同じ表示"
              data-tip={asPrinted ? '四字とも表示' : '問題用紙と同じ表示'} onClick={togglePrinted}>
              {i ? '〇〇□□' : '□□〇〇'}
            </button>
          </div>}
          {group?.start === i && <div class="group-heading">
            <span class="homophone first" />
            <h3 title="同じ読みが続くため、印刷時に一つの括弧でまとまります">同音<span>{i + 1}〜{group.end + 1}番</span></h3>
            <div class="group-tools" data-start={i} role="group" aria-label={`同音の${i + 1}〜${group.end + 1}番`}>
              まとめて移動
              {arrow(group, -1, 'まとめて上へ移動')}
              {arrow(group, 1, 'まとめて下へ移動')}
            </div>
          </div>}
          <div class="question-row" data-field={ref} role="group" aria-label={`${i + 1}番`}>
            {group && <span class={`homophone${group.end === i ? ' last' : ''}`} />}
            <div class="number-col">
              <button type="button" class="number" aria-pressed={flagged} aria-label={`${label}をあとで見直す`}
                data-tip={withKeys(flagged ? '見直しの印を外す' : 'あとで見直す', 'Ctrl+B')} onClick={() => change((p) => toggleFlag(p, ref))}>
                {name === 'onkun' ? label : i + 1}
              </button>
              <div class="move-tools">
                {arrow(questionAt(i), -1, '上へ移動')}
                {arrow(questionAt(i), 1, '下へ移動')}
              </div>
            </div>
            <div class="question-fields">
              <Question {...props} i={i} asPrinted={asPrinted} />
              <Warnings problems={warnings} />
            </div>
          </div>
        </Fragment>;
      })}
      <Dummies {...props} />
    </>
  );
}
