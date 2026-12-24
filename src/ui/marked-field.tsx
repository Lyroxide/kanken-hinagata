import { Languages, Underline, Waves } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { editInline, inlineText, markText, rubyText } from '../model/inline.ts';
import type { Range } from '../model/inline.ts';
import { partIssues } from '../model/kanji.ts';
import type { CharacterIssue } from '../model/kanji.ts';
import { parseMarkup, parseQuestion } from '../model/markup.ts';
import type { MarkStyle } from '../model/markup.ts';
import { Dialog } from './controls.tsx';
import { PaperLevel } from './sections.ts';

type Mode = MarkStyle | 'ruby';

type ProseName = 'source' | 'meaning' | 'first' | 'second' | 'text';
const NEXT: Partial<Record<ProseName, string>> = { source: 'body', first: 'second' };

interface Props {
  name?: ProseName;
  source: string;
  label: string;
  style?: MarkStyle;
  placeholder: string;
  onChange: (source: string, typing: boolean) => void;
  children?: ComponentChildren;
}

const captions = { ruby: 'ふりがな', kaki: '書き取り', yomi: '読み' };

export function ProseField(props: Pick<Props, 'source' | 'label' | 'placeholder' | 'onChange'> & { name: ProseName }) {
  return <div class="prose-field"><span>{props.label}</span><MarkedField {...props} /></div>;
}

function highlighted(text: string, issues: CharacterIssue[]) {
  if (!issues.length) return text;
  const pieces: ComponentChildren[] = [];
  let first = 0;
  for (const { start, end, char, kind } of issues) {
    pieces.push(text.slice(first, start), <span class={`flagged ${kind}`}>{char}</span>);
    first = end;
  }
  return [...pieces, text.slice(first)];
}

export function MarkedField({ source, label, name, style, placeholder, onChange, children }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [picker, setPicker] = useState<{ mode: Mode; range: Range } | null>(null);
  const [composition, setComposition] = useState<string | null>(null);
  const restore = useRef<number | null>(null);
  const composing = useRef(false);
  useLayoutEffect(() => {
    if (restore.current === null || picker) return;
    area.current?.focus({ preventScroll: true });
    area.current?.setSelectionRange(restore.current, restore.current);
    restore.current = null;
  }, [source, picker]);
  const parts = style ? parseQuestion(source, style) : parseMarkup(source);
  const passage = !style && !name;
  const jun1 = useContext(PaperLevel) === 'jun1';
  const issues = partIssues(parts, jun1);
  const value = parts.map((part) => part.text).join('');
  const edit = (el: HTMLTextAreaElement) => {
    const raw = editInline(source, el.value, el.selectionEnd);
    if (raw !== source) onChange(raw, true);
  };
  const apply = (mode: Mode, range: Range, reading = '') => {
    const next = mode === 'ruby' ? rubyText(source, range, reading) : markText(source, range, mode, !!style);
    if (next !== source || picker) restore.current = range.end;
    onChange(next, false);
    setPicker(null);
  };
  const format = (mode: Mode) => {
    const el = area.current!;
    const range = { start: el.selectionStart, end: el.selectionEnd };
    const { annotations } = inlineText(source);
    const current = annotations.find((a) => a.start <= range.start && a.end >= range.end &&
      (range.end > range.start || (a.start < range.start && a.end > range.start)));
    if (range.start === range.end) {
      const word = document.activeElement === el && [...value.matchAll(/(?:\p{Script=Han}\p{M}*)+|[ァ-ヺー]+/gu)]
        .find((m) => m.index <= range.start && range.start <= m.index + m[0].length);
      if (current) Object.assign(range, { start: current.start, end: current.end });
      else if (word) Object.assign(range, { start: word.index, end: word.index + word[0].length });
    }
    const replacesAnswers = passage && annotations.some((a) => a.part.kind === 'mark' && a.part.answer &&
      a.start < range.end && range.start < a.end &&
      (a.part.style !== mode || !(a.start <= range.start && a.end >= range.end)));
    if (mode === 'ruby' || replacesAnswers || range.start === range.end || value.slice(range.start, range.end).includes('\n')) {
      setPicker({ mode, range });
    } else apply(mode, range);
  };
  const button = (mode: Mode, name: string, icon: ComponentChildren) => (
    <button type="button" class="text-tool" disabled={!value} aria-label={name}
      title={mode === 'ruby' ? '選択した文字にふりがなを付ける' : style === 'kaki'
        ? '傍線部を指定（カタカナが1か所なら自動）' : '選択した文字の傍線を付け外し'}
      onMouseDown={(e) => e.preventDefault()} onClick={() => format(mode)}>
      {icon}<span class="label">{name}</span>
    </button>
  );
  return (
    <>
      <div class={`marked-field${passage ? ' passage-text' : ''}${composition === null ? '' : ' composing'}`}>
        <div class="mirror" aria-hidden="true">
          {composition ?? parts.map((part, i) => {
            const contents = highlighted(part.text, issues[i]);
            if (part.kind === 'text') return contents;
            if (part.kind === 'ruby') return <span class="ruby">{contents}</span>;
            return <span class={style ? 'mark' : `mark ${part.style}`}>{contents}</span>;
          })}<wbr />
        </div>
        <textarea ref={area} name={name ?? (style ? 'text' : 'body')} aria-label={label} spellcheck={false} autoComplete="off" rows={1}
          value={composition ?? value} placeholder={placeholder}
          onCompositionStart={(e) => {
            composing.current = true;
            setComposition(e.currentTarget.value);
          }}
          onCompositionEnd={(e) => {
            composing.current = false;
            setComposition(null);
            edit(e.currentTarget);
          }}
          onInput={(e) => {
            if (composing.current) setComposition(e.currentTarget.value);
            else edit(e.currentTarget);
          }}
          onKeyDown={(e) => {
            if (e.isComposing || e.keyCode === 229 || composing.current) return;
            if (!passage && e.key === 'Enter') {
              e.preventDefault();
              area.current?.closest('[data-field]')?.querySelector<HTMLElement>(name && NEXT[name] ? `[name="${NEXT[name]}"]` : 'input')?.focus();
            }
            if (style && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
              e.preventDefault();
              format(style);
            }
          }} />
      </div>
      <div class="prompt-footer">
        {children}
        <div class="format-tools">
          {style ? button(style, '傍線', <Underline />) : passage && <>
            {button('kaki', '書き取り', <Underline />)}
            {button('yomi', '読み', <Waves />)}
          </>}
          {button('ruby', 'ふりがな', <Languages />)}
        </div>
      </div>
      {picker && <WordDialog source={source} single={!!style} {...picker} close={() => setPicker(null)}
        apply={(range, reading) => apply(picker.mode, range, reading)} />}
    </>
  );
}

function WordDialog({ source, mode, range, single, close, apply }: {
  source: string; mode: Mode; range: Range; single: boolean;
  close: () => void; apply: (range: Range, reading: string) => void;
}) {
  const { text, annotations } = inlineText(source);
  const ruby = mode === 'ruby';
  const [target, setTarget] = useState(text.slice(range.start, range.end));
  const [start, setStart] = useState(range.start);
  const covered = (a: Range) => a.start <= start && a.end >= start + target.length;
  const existing = annotations.find(covered)?.part;
  const [reading, setReading] = useState(existing?.kind === 'ruby' ? existing.ruby : '');
  const overlaps = annotations.some((a) => a.start < start + target.length && start < a.end && !(a.part.kind === 'ruby' && covered(a)));
  const valid = start >= 0 && !!target.trim() && !/[\n【】［］〔〕｜|]/.test(target) &&
    (!ruby || (!overlaps && !/[【】［］〔〕\n]/.test(reading) && !/[／/]/.test(target)));
  const automatic = single && mode === 'kaki' && (text.match(/[ァ-ヺー]+/g) ?? []).length === 1 && /^[ァ-ヺー]+$/.test(target);
  const remove = !ruby && !automatic && existing?.kind === 'mark' && existing.style === mode;
  const replacing = !ruby && !single && !remove && annotations.some((a) => a.start < start + target.length && start < a.end &&
    a.part.kind === 'mark' && a.part.answer);
  const suggestions = [...text.matchAll(mode === 'kaki' ? /[ァ-ヺー]+/g : /(?:\p{Script=Han}\p{M}*)+/gu)].slice(0, 14);
  const choose = (word: string, at: number) => {
    setTarget(word);
    setStart(at);
    const selected = annotations.find((a) => a.start <= at && a.end >= at + word.length)?.part;
    setReading(selected?.kind === 'ruby' ? selected.ruby : '');
  };
  const selection = { start, end: start + target.length };
  return (
    <Dialog title={single && !ruby ? '傍線' : captions[mode]} onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); if (valid) apply(selection, reading); }}>
        <div class="dialog-body stack">
          <label>対象の文字
            <input class="field" value={target} data-autofocus={!target || !ruby ? '' : undefined}
              onInput={(e) => choose(e.currentTarget.value, text.indexOf(e.currentTarget.value))} />
          </label>
          {suggestions.length > 0 && (
            <div class="word-choices">{suggestions.map((m) =>
              <button type="button" aria-pressed={start === m.index && target === m[0]} onClick={() => choose(m[0], m.index)}>{m[0]}</button>)}</div>
          )}
          {ruby && <label>ふりがな<input class="field" value={reading} data-autofocus=""
            onInput={(e) => setReading(e.currentTarget.value)} /></label>}
          {replacing && <p class="error">選択範囲にある傍線と答えが置き換わります。</p>}
          {target && !valid && <p class="error">{ruby && overlaps ? '傍線とふりがなは重ねられません。' : '本文中の文字を指定してください。'}</p>}
        </div>
        <footer class="dialog-footer">
          {ruby && existing?.kind === 'ruby' &&
            <button type="button" class="button danger" onClick={() => apply(selection, '')}><span class="label">削除</span></button>}
          <button type="button" class="button" onClick={close}><span class="label">キャンセル</span></button>
          <button class="button primary" disabled={!valid || (ruby && !reading.trim())}><span class="label">{remove ? '傍線を外す' : '適用'}</span></button>
        </footer>
      </form>
    </Dialog>
  );
}
