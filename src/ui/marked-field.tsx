import { ChevronLeft, ChevronRight, Languages, Underline, Waves } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { toKatakana, WORD } from '../model/edit.ts';
import { editInline, inlineText, markText, rubyText, writingText } from '../model/inline.ts';
import type { Annotation, Range } from '../model/inline.ts';
import { kanjiIn, partIssues, standardForm } from '../model/kanji.ts';
import type { CharacterIssue } from '../model/kanji.ts';
import { alternatives, parseMarkup, parseQuestion } from '../model/markup.ts';
import type { MarkStyle } from '../model/markup.ts';
import { Dialog, IconButton, withKeys } from './controls.tsx';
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
  tool?: FieldTool;
  wrong?: string;
  marks?: MarkLinks;
}

export interface FieldTool {
  label: string;
  title: string;
  icon: ComponentChildren;
  disabled?: boolean;
  run: (text: string, range: Range) => { text: string; caret: number } | void;
}

interface MarkLinks {
  labels: string[];
  active: number | null;
  point: (mark: number | null) => void;
  enter: (mark: number | null) => void;
  added: (mark: number, caret: number) => void;
}

const captions = { ruby: 'ふりがな', kaki: '書き取り', yomi: '読み' };
const RUBY_KEYS = 'Ctrl+Shift+F';
const PASSAGE_KEYS = { kaki: 'Ctrl+U', yomi: 'Ctrl+I' };
const SHOWN_RUBY = 12;
const KANJI = /\p{Script=Han}/u;

export function ProseField(props: Pick<Props, 'source' | 'label' | 'placeholder' | 'onChange' | 'tool' | 'wrong'> & { name: ProseName }) {
  return <div class="prose-field"><span>{props.label}</span><MarkedField {...props} /></div>;
}

function highlighted(text: string, issues: CharacterIssue[], wrong: string[]) {
  const names = new Map(issues.map(({ start, kind }) => [start, `flagged ${kind}`]));
  if (wrong.length) for (const { 0: char, index } of kanjiIn(text)) {
    if (wrong.includes(standardForm(char))) names.set(index, `${names.get(index) ?? ''} wrong`);
  }
  if (!names.size) return text;
  const pieces: ComponentChildren[] = [];
  let first = 0;
  for (const { 0: char, index } of kanjiIn(text)) {
    if (!names.has(index)) continue;
    pieces.push(text.slice(first, index), <span class={names.get(index)}>{char}</span>);
    first = index + char.length;
  }
  return [...pieces, text.slice(first)];
}

function RubyList({ words, edit }: { words: Annotation[]; edit: (range: Range) => void }) {
  const [all, showAll] = useState(false);
  if (!words.length) return null;
  const shown = all || words.length <= SHOWN_RUBY ? words : words.slice(0, SHOWN_RUBY);
  return (
    <div class="ruby-list" role="group" aria-label="付けたふりがな">
      {shown.map(({ part, start, end }) => part.kind === 'ruby' && (
        <button type="button" key={start} title="ふりがなを編集・削除" onClick={() => edit({ start, end })}>
          {part.text}<small>（{part.ruby}）</small>
        </button>
      ))}
      {shown.length < words.length && <button type="button" class="more" onClick={() => showAll(true)}>
        ほか{words.length - shown.length}か所
      </button>}
    </div>
  );
}

export function MarkedField({ source, label, name, style, placeholder, onChange, children, tool, wrong = '', marks }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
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
  const { annotations } = inlineText(source);
  const markRanges = annotations.filter(({ part }) => part.kind === 'mark');
  const wrongKanji = alternatives(wrong).map(standardForm);
  const edit = (el: HTMLTextAreaElement) => {
    const raw = editInline(source, el.value, el.selectionEnd);
    if (raw !== source) onChange(raw, true);
  };
  const apply = (mode: Mode, range: Range, reading = '') => {
    const writing = mode === 'kaki' && !!reading;
    const next = mode === 'ruby' ? rubyText(source, range, reading)
      : writing ? writingText(source, range, reading, !!style) : markText(source, range, mode, !!style);
    const caret = range.end + inlineText(next).text.length - value.length;
    if (next !== source || picker) restore.current = caret;
    if (marks && mode !== 'ruby' && !writing) {
      const added = inlineText(next).annotations.filter(({ part }) => part.kind === 'mark')
        .findIndex(({ part, start, end }) => part.kind === 'mark' && part.style === mode && start <= range.start && caret <= end);
      if (added >= 0) {
        restore.current = null;
        marks.added(added, caret);
      }
    }
    onChange(next, false);
    setPicker(null);
  };
  const runTool = ({ run }: FieldTool) => {
    const el = area.current!;
    const end = document.activeElement === el ? el.selectionEnd : value.length;
    const start = document.activeElement === el ? el.selectionStart : end;
    const next = run(value, { start, end });
    if (!next) return;
    restore.current = next.caret;
    onChange(editInline(source, next.text, next.caret), false);
  };
  const enterMark = () => {
    const { selectionStart: start, selectionEnd: end } = area.current!;
    const at = markRanges.findIndex((mark) => mark.start <= start && end <= mark.end);
    marks?.enter(at < 0 ? null : at);
  };
  const pointAtMark = ({ clientX: x, clientY: y }: MouseEvent) => {
    const at = [...mirror.current!.querySelectorAll('.mark')].findIndex((mark) =>
      [...mark.getClientRects()].some((box) => box.left <= x && x <= box.right && box.top <= y && y <= box.bottom));
    marks?.point(at < 0 ? null : at);
  };
  const format = (mode: Mode) => {
    const el = area.current!;
    const range = { start: el.selectionStart, end: el.selectionEnd };
    const current = annotations.find((a) => a.start <= range.start && a.end >= range.end &&
      (range.end > range.start || (a.start < range.start && a.end > range.start)));
    if (range.start === range.end) {
      const word = document.activeElement === el && [...value.matchAll(WORD)]
        .find((m) => m.index <= range.start && range.start <= m.index + m[0].length);
      if (current) Object.assign(range, { start: current.start, end: current.end });
      else if (word) Object.assign(range, { start: word.index, end: word.index + word[0].length });
    }
    const replacesAnswers = passage && annotations.some((a) => a.part.kind === 'mark' && a.part.answer &&
      a.start < range.end && range.start < a.end &&
      (a.part.style !== mode || !(a.start <= range.start && a.end >= range.end)));
    const selected = value.slice(range.start, range.end);
    const asksReading = mode === 'kaki' && KANJI.test(selected) && !(current?.part.kind === 'mark' && current.part.style === mode);
    if (mode === 'ruby' || asksReading || replacesAnswers || !selected || selected.includes('\n')) {
      setPicker({ mode, range });
    } else apply(mode, range);
  };
  const describe = (mode: Mode) => mode === 'ruby' ? withKeys('選択した文字にふりがなを付ける', RUBY_KEYS)
    : withKeys(mode === 'yomi' ? '選択した文字の傍線を付け外し'
      : style ? '傍線部を指定。漢字は読みを入力、ひらがなはカタカナに変換。カタカナが1か所なら自動'
        : '選択した文字の傍線を付け外し。漢字は読みを入力、ひらがなはカタカナに変換',
      style ? 'Ctrl+U' : PASSAGE_KEYS[mode]);
  const shortcutMode = (e: KeyboardEvent): Mode | undefined => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey) return key === 'f' ? 'ruby' : undefined;
    if (style) return key === 'u' ? style : undefined;
    return passage ? { u: 'kaki', i: 'yomi' }[key] as MarkStyle | undefined : undefined;
  };
  const button = (mode: Mode, name: string, icon: ComponentChildren) => (
    <button type="button" class="text-tool" disabled={!value} aria-label={name} title={describe(mode)}
      onMouseDown={(e) => e.preventDefault()} onClick={() => format(mode)}>
      {icon}<span class="label">{name}</span>
    </button>
  );
  let markNumber = 0;
  return (
    <>
      <div class={`marked-field${passage ? ' passage-text' : ''}${composition === null ? '' : ' composing'}`}>
        <div class="mirror" aria-hidden="true" ref={mirror}>
          {composition ?? parts.map((part, i) => {
            const contents = highlighted(part.text, issues[i], wrongKanji);
            if (part.kind === 'text') return contents;
            if (part.kind === 'ruby') return <span class="ruby">{contents}</span>;
            const number = markNumber++;
            return <span data-number={marks?.labels[number]}
              class={`mark${style ? '' : ` ${part.style}`}${marks?.active === number ? ' active' : ''}`}>{contents}</span>;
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
          {...marks && { onFocus: enterMark, onBlur: () => marks.enter(null), onKeyUp: enterMark, onClick: enterMark, onMouseMove: pointAtMark, onMouseLeave: () => marks.point(null) }}
          onKeyDown={(e) => {
            if (e.isComposing || e.keyCode === 229 || composing.current) return;
            if (!passage && e.key === 'Enter') {
              e.preventDefault();
              area.current?.closest('[data-field]')?.querySelector<HTMLElement>(name && NEXT[name] ? `[name="${NEXT[name]}"]` : 'input')?.focus();
            }
            const mode = shortcutMode(e);
            if (mode) {
              e.preventDefault();
              if (value) format(mode);
            }
          }} />
      </div>
      <RubyList words={annotations.filter(({ part }) => part.kind === 'ruby')} edit={(range) => setPicker({ mode: 'ruby', range })} />
      <div class="prompt-footer">
        {children}
        <div class="format-tools">
          {tool && <button type="button" class="text-tool" disabled={tool.disabled} title={tool.title}
            onMouseDown={(e) => e.preventDefault()} onClick={() => runTool(tool)}>{tool.icon}<span class="label">{tool.label}</span></button>}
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

function occurrences(text: string, word: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) found.push(at);
  return found;
}

export function Excerpt({ text, start, end, around }: Range & { text: string; around: number }) {
  const from = Math.max(0, start - around);
  const to = end + around;
  const flat = (part: string) => part.replaceAll('\n', ' ');
  return <span>{from > 0 && '…'}{flat(text.slice(from, start))}<mark>{flat(text.slice(start, end))}</mark>{flat(text.slice(end, to))}{to < text.length && '…'}</span>;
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
  const knownReading = (word: string, at: number) => {
    const part = annotations.find((a) => a.start <= at && a.end >= at + word.length)?.part;
    if (part?.kind === 'ruby') return ruby || part.text === word ? part.ruby : '';
    return mode === 'kaki' && part?.style === 'yomi' && part.text === word ? alternatives(part.answer)[0] ?? '' : '';
  };
  const [reading, setReading] = useState(() => knownReading(target, start));
  const overlaps = annotations.some((a) => a.start < start + target.length && start < a.end && !(a.part.kind === 'ruby' && covered(a)));
  const automatic = single && mode === 'kaki' && (text.match(/[ァ-ヺー]+/g) ?? []).length === 1 && /^[ァ-ヺー]+$/.test(target);
  const remove = !ruby && !automatic && existing?.kind === 'mark' && existing.style === mode;
  const writing = mode === 'kaki' && !remove && KANJI.test(target);
  const kana = toKatakana(writing ? reading : target);
  const converts = mode === 'kaki' && !remove && !writing && !!kana && kana !== target.trim();
  const valid = start >= 0 && !!target.trim() && !/[\n【】［］〔〕｜|]/.test(target) && !((ruby || writing) && /[／/]/.test(target)) &&
    (!ruby || (!overlaps && !/[【】［］〔〕\n]/.test(reading)));
  const ready = valid && (ruby ? !!reading.trim() : !writing || !!kana);
  const replacing = !ruby && !single && !remove && annotations.some((a) => a.start < start + target.length && start < a.end &&
    a.part.kind === 'mark' && a.part.answer);
  const suggestions = [...text.matchAll(mode === 'kaki' ? WORD : /(?:\p{Script=Han}\p{M}*)+/gu)];
  const places = target ? occurrences(text, target) : [];
  const place = places.indexOf(start);
  const nearest = (word: string) => word ? occurrences(text, word).reduce((best, at) =>
    best < 0 || Math.abs(at - range.start) < Math.abs(best - range.start) ? at : best, -1) : -1;
  const words = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = words.current;
    const near = list?.querySelector<HTMLElement>('[aria-pressed=true]')
      ?? list?.children[Math.max(0, suggestions.findIndex((m) => m.index >= range.start))] as HTMLElement | undefined;
    if (list && near) list.scrollTop = near.offsetTop - (list.clientHeight - near.offsetHeight) / 2;
  }, [start]);
  const choose = (word: string, at: number) => {
    setTarget(word);
    setStart(at);
    setReading(knownReading(word, at));
  };
  const selection = { start, end: start + target.length };
  return (
    <Dialog title={single && !ruby ? '傍線' : captions[mode]} onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) apply(selection, ruby || writing ? reading : ''); }}>
        <div class="dialog-body stack">
          <label>対象の文字
            <input class="field" value={target} data-autofocus={!target || !(ruby || writing) ? '' : undefined}
              onInput={(e) => choose(e.currentTarget.value, nearest(e.currentTarget.value))} />
          </label>
          {place >= 0 && <div class="word-place">
            <Excerpt text={text} start={start} end={start + target.length} around={10} />
            {places.length > 1 && <>
              <small>{place + 1} / {places.length}か所目</small>
              <IconButton label="前の箇所" disabled={!place} onClick={() => choose(target, places[place - 1])}><ChevronLeft /></IconButton>
              <IconButton label="次の箇所" disabled={place === places.length - 1} onClick={() => choose(target, places[place + 1])}><ChevronRight /></IconButton>
            </>}
          </div>}
          {suggestions.length > 0 && (
            <div class="word-choices" ref={words}>{suggestions.map((m) =>
              <button type="button" aria-pressed={start === m.index && target === m[0]} onClick={() => choose(m[0], m.index)}>{m[0]}</button>)}</div>
          )}
          {ruby && <label>ふりがな<input class="field" value={reading} data-autofocus=""
            onInput={(e) => setReading(e.currentTarget.value)} /></label>}
          {writing && <>
            <label>読み<input class="field" name="reading" value={reading} placeholder="ひらがな・カタカナ" data-autofocus=""
              spellcheck={false} autoComplete="off" onInput={(e) => setReading(e.currentTarget.value)} /></label>
            {valid && <p class="word-result">{single ? '問題文' : '本文'}は{kana ? <b>{kana}</b> : 'カタカナの読み'}、答えは<b>{target.trim()}</b>になります。</p>}
          </>}
          {converts && valid && <p class="word-result">{single ? '問題文' : '本文'}は<b>{kana}</b>になります。</p>}
          {replacing && <p class="error">選択範囲にある傍線と答えが置き換わります。</p>}
          {target && !valid && <p class="error">{ruby && overlaps ? '傍線とふりがなは重ねられません。' : '本文中の文字を指定してください。'}</p>}
        </div>
        <footer class="dialog-footer">
          {ruby && existing?.kind === 'ruby' &&
            <button type="button" class="button danger" onClick={() => apply(selection, '')}><span class="label">削除</span></button>}
          <button type="button" class="button" onClick={close}><span class="label">キャンセル</span></button>
          <button class="button primary" disabled={!ready}><span class="label">{remove ? '傍線を外す' : '適用'}</span></button>
        </footer>
      </form>
    </Dialog>
  );
}
