import { ArrowRight, X } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { inlineText } from '../model/inline.ts';
import { fieldName, isProse } from '../model/kanji.ts';
import type { Place } from '../model/overlaps.ts';
import type { Meta, Paper } from '../model/paper.ts';
import { columnsOf, dummiesOf, headings, rowsOf } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { IconButton } from './controls.tsx';
import { Excerpt } from './marked-field.tsx';

function question(paper: Paper, place: Place) {
  const { ref, field, start, end } = place;
  const spans = [place, ...place.otherSpans ?? []];
  const [group, list, item] = ref.split('.');
  const index = Number(item ?? list);
  const line = (name: string, value: string, label = fieldName(name)) => {
    if (!value) return null;
    const { text, annotations } = isProse(name) ? inlineText(value) : { text: value, annotations: [] };
    const marks = spans.filter((span) => span.field === name);
    const rubies = annotations.filter((a) => a.part.kind === 'ruby' && marks.some((mark) => a.start < mark.end && mark.start < a.end));
    return <div class="comparison-field">
      <dt>{label}</dt>
      <dd>{marks.length ? <>
        <Excerpt text={text} marks={marks} around={32} />
        {rubies.map(({ part }) => part.kind === 'ruby' && <small>（{part.text}：{part.ruby}）</small>)}
      </> : text}</dd>
    </div>;
  };
  if (group === 'meta') return line(field, paper.meta[field as keyof Meta]);
  if (group === 'passages') {
    const { body, source } = paper.passages[index];
    if (field === 'source') return line(field, source);
    const { text, annotations } = inlineText(body);
    const marks = annotations.filter((a) => a.part.kind === 'mark');
    const mark = field === 'body' ? marks.find((a) => a.start < end && start < a.end) : marks[Number(field.split('.')[1])];
    return <>
      {field === 'body' ? line(field, body) : mark && <div class="comparison-field">
        <dt>本文</dt><dd><Excerpt text={text} marks={[mark]} around={32} /></dd>
      </div>}
      {mark?.part.kind === 'mark' && line(`answer.${marks.indexOf(mark)}`, mark.part.answer)}
    </>;
  }
  const table = group as Table;
  if (list === 'dummies') {
    const choice = dummiesOf(paper, table)[index];
    return line(field, typeof choice === 'string' ? choice : choice.word, '選択肢');
  }
  return columnsOf(table, rowsOf(paper, table)[index]).map(([name, value], i) =>
    name === 'half' ? line(name, value === 'first' ? '前半' : '後半', '傍線部') : line(name, value, headings[table][i]));
}

interface QuestionProps {
  paper: Paper;
  place: Place;
  jump?: (place: Place) => void;
}

export function ComparisonQuestion({ paper, place, jump, children }: QuestionProps & { children?: ComponentChildren }) {
  return <section class="comparison-question" aria-label={place.label}>
    <header>
      <h3>{place.label}</h3>
      {children}
      {jump && <button type="button" class="text-tool" onClick={() => jump(place)}>移動<ArrowRight /></button>}
    </header>
    <dl>{question(paper, place)}</dl>
  </section>;
}

interface ComparisonProps extends QuestionProps {
  trigger: HTMLButtonElement;
  close: () => void;
}

export function Comparison({ paper, place, trigger, close, jump }: ComparisonProps) {
  const popup = useRef<HTMLDivElement>(null);
  const dismiss = () => {
    close();
    trigger.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const panel = popup.current!;
    const editor = trigger.closest('.editor');
    const row = trigger.closest('[data-field]');
    const warning = trigger.closest('.overlap-warning')!;
    const scroller = trigger.closest('.form-scroll')!;
    if (!panel.matches(':popover-open')) panel.showPopover();
    const position = () => {
      const anchor = trigger.getBoundingClientRect();
      const bounds = scroller.getBoundingClientRect();
      if (anchor.bottom < bounds.top || anchor.top > bounds.bottom) return close();
      const gap = 10;
      const right = editor?.getBoundingClientRect().right;
      const beside = right && right + panel.offsetWidth + 2 * gap <= innerWidth;
      const avoid = [row, warning, trigger].find((element) => {
        const rect = element?.getBoundingClientRect();
        return rect && Math.max(rect.top, innerHeight - rect.bottom) >= 160;
      }) ?? trigger;
      const { top: before, bottom: after } = avoid.getBoundingClientRect();
      const above = before > innerHeight - after;
      const space = above ? before : innerHeight - after;
      panel.style.maxHeight = (beside ? innerHeight - 2 * gap : Math.max(100, space - 2 * gap)) + 'px';
      const left = beside ? right + gap : (innerWidth - panel.offsetWidth) / 2;
      const top = beside ? anchor.top - 40 : above ? before - panel.offsetHeight - gap : after + gap;
      panel.style.left = left + 'px';
      panel.style.top = Math.max(gap, Math.min(top, innerHeight - panel.offsetHeight - gap)) + 'px';
    };
    const outside = (e: Event) => {
      if (!(e.target instanceof Element) || panel.contains(e.target) || trigger.contains(e.target)) return;
      if (e.type === 'focusin' && warning.contains(e.target)) return;
      if (row?.contains(e.target) && e.target.closest('input, textarea')) return;
      close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      if (panel.contains(document.activeElement)) dismiss();
      else close();
    };
    position();
    scroller.addEventListener('scroll', position);
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      scroller.removeEventListener('scroll', position);
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [trigger, paper]);
  return <div class="comparison" ref={popup} popover="manual" role="region" aria-label="問題の比較">
    <IconButton label="比較を閉じる" onClick={dismiss}><X /></IconButton>
    <ComparisonQuestion paper={paper} place={place} jump={jump && ((at) => { close(); jump(at); })} />
  </div>;
}
