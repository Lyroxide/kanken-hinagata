import { ArrowRight, Languages, Trash2, Underline, Waves, X } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { toKatakana, WORD } from '../model/edit.ts';
import { annotate, editInline, inlineText, markText, rubyText, writingText } from '../model/inline.ts';
import type { Annotation, Range } from '../model/inline.ts';
import { kanjiIn, level1Kanji, partIssues, standardForm } from '../model/kanji.ts';
import type { CharacterIssue } from '../model/kanji.ts';
import { alternatives, parseMarkup, parseQuestion } from '../model/markup.ts';
import type { MarkStyle } from '../model/markup.ts';
import { IconButton, Notify, withKeys } from './controls.tsx';
import { PaperLevel } from './sections.ts';

type Mode = MarkStyle | 'ruby';
type Touched = Mode | 'text' | 'mixed' | null;

interface Asked {
  source: string;
  mode: Mode;
  range: Range;
  word: string;
  asks: boolean;
  replaces: boolean;
  known: string;
}

type ProseName = 'source' | 'meaning' | 'first' | 'second' | 'text';
const NEXT: Partial<Record<ProseName, string>> = { source: 'body', first: 'second' };

export interface MarkedProps {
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
  floatingTools?: boolean;
}

export interface FieldTool {
  label: string;
  title: string;
  icon: ComponentChildren;
  disabled?: boolean;
  showAtCaret?: boolean;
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
const TOOL_GAP = 8;
const KANJI = /\p{Script=Han}/u;
const mixesKana = (word: string) => KANJI.test(word) && /\p{Script=Hiragana}/u.test(word);

export function ProseField(props: Pick<MarkedProps, 'source' | 'label' | 'placeholder' | 'onChange' | 'tool' | 'wrong'> & { name: ProseName }) {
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

const holds = ({ part, start, end }: Annotation, range: Range) => {
  if (range.start === range.end) return start < range.start && range.end < end;
  const automatic = part.end - part.start === part.text.length;
  return automatic ? start === range.start && range.end === end : start <= range.start && range.end <= end;
};
const meets = (a: Range, b: Range) => a.start < b.end && b.start < a.end;

export function characterRect(mirror: Element, offset: number): DOMRect | undefined {
  const nodes = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT);
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const length = node.textContent!.length;
    if (offset >= length) { offset -= length; continue; }
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, Math.min(length, offset + 1));
    return range.getBoundingClientRect();
  }
}

function placeAboveOrBelow(tools: HTMLElement, mirror: HTMLElement, { start, end }: Range) {
  const field = mirror.getBoundingClientRect();
  const list = mirror.closest('.form-scroll')!.getBoundingClientRect();
  const first = characterRect(mirror, start) ?? characterRect(mirror, start - 1) ?? field;
  const last = end > start && characterRect(mirror, end - 1) || first;
  const middle = first.top === last.top ? (first.left + last.right) / 2 : field.left + field.width / 2;
  const { offsetWidth: width, offsetHeight: height } = tools;
  const left = Math.max(field.left, Math.min(middle - width / 2, list.left + mirror.closest('.form-scroll')!.clientWidth - TOOL_GAP - width));
  const systemMenuOpensAbove = !matchMedia('(hover: hover)').matches;
  const above = field.top - height >= list.top && !systemMenuOpensAbove;
  tools.style.left = `${left - field.left}px`;
  tools.style.top = `${above ? -height : field.height}px`;
}

export function MarkedField({ source, label, name, style, placeholder, onChange, children, tool, wrong = '', marks, floatingTools }: MarkedProps) {
  const notify = useContext(Notify);
  const area = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState<Touched>(null);
  const [selecting, setSelecting] = useState(false);
  const floating = useRef<HTMLDivElement>(null);
  const [composition, setComposition] = useState<string | null>(null);
  const restore = useRef<Range | null>(null);
  const composing = useRef(false);
  const asking = asked?.source === source ? asked : null;
  useLayoutEffect(() => {
    if (!restore.current || asking) return;
    area.current?.focus({ preventScroll: true });
    area.current?.setSelectionRange(restore.current.start, restore.current.end);
    restore.current = null;
  }, [source, asking]);
  const parts = style ? parseQuestion(source, style) : parseMarkup(source);
  const passage = !style && !name;
  const jun1 = useContext(PaperLevel) === 'jun1';
  const issues = partIssues(parts, jun1).map((found, i) => {
    const part = parts[i];
    return jun1 && part.kind === 'mark' && part.style === 'yomi' ? [...found, ...level1Kanji(part.text)] : found;
  });
  const value = parts.map((part) => part.text).join('');
  const annotations = annotate(parts);
  const markRanges = annotations.filter(({ part }) => part.kind === 'mark');
  const wrongKanji = alternatives(wrong).map(standardForm);
  const selection = (): Range => ({ start: area.current!.selectionStart, end: area.current!.selectionEnd });
  const touch = () => {
    const range = selection();
    const part = annotations.find((a) => holds(a, range))?.part;
    const text = value.slice(range.start, range.end);
    setTouched(part ? part.kind === 'mark' ? part.style : 'ruby'
      : !text.trim() || text.includes('\n') || mixesKana(text) ? null
      : annotations.some((a) => meets(a, range)) ? 'mixed' : 'text');
    setSelecting(!!text && text !== value);
  };
  const follow = useRef(touch);
  follow.current = touch;
  useLayoutEffect(() => {
    if (!focused) return setTouched(null);
    const moved = () => follow.current();
    moved();
    document.addEventListener('selectionchange', moved);
    return () => document.removeEventListener('selectionchange', moved);
  }, [source, focused]);
  const edit = (el: HTMLTextAreaElement) => {
    const raw = editInline(source, el.value, el.selectionEnd);
    if (raw !== source) onChange(raw, true);
  };
  const apply = (mode: Mode, range: Range, reading = '') => {
    const writing = mode === 'kaki' && !!reading;
    const next = mode === 'ruby' ? rubyText(source, range, reading)
      : writing ? writingText(source, range, reading, !!style) : markText(source, range, mode, !!style);
    const caret = range.end + inlineText(next).text.length - value.length;
    if (next !== source || asking) restore.current = { start: caret, end: caret };
    if (marks && mode !== 'ruby' && !writing) {
      const added = inlineText(next).annotations.filter(({ part }) => part.kind === 'mark')
        .findIndex(({ part, start, end }) => part.kind === 'mark' && part.style === mode && start <= range.start && caret <= end);
      if (added >= 0) {
        restore.current = null;
        marks.added(added, caret);
      }
    }
    onChange(next, false);
    setAsked(null);
  };
  const runTool = ({ run }: FieldTool) => {
    const el = area.current!;
    const end = document.activeElement === el ? el.selectionEnd : value.length;
    const start = document.activeElement === el ? el.selectionStart : end;
    const next = run(value, { start, end });
    if (!next) return;
    restore.current = { start: next.caret, end: next.caret };
    onChange(editInline(source, next.text, next.caret), false);
  };
  const enterMark = () => {
    const { start, end } = selection();
    const at = markRanges.findIndex((mark) => mark.start <= start && end <= mark.end);
    marks?.enter(at < 0 ? null : at);
  };
  const pointAtMark = ({ clientX: x, clientY: y }: MouseEvent) => {
    const at = [...mirror.current!.querySelectorAll('.mark')].findIndex((mark) =>
      [...mark.getClientRects()].some((box) => box.left <= x && x <= box.right && box.top <= y && y <= box.bottom));
    marks?.point(at < 0 ? null : at);
  };
  const chosenWord = (): Range | undefined => {
    if (document.activeElement !== area.current && !tools.current?.contains(document.activeElement)) return;
    const range = selection();
    if (range.start < range.end) return value.slice(range.start, range.end).trim() ? range : undefined;
    const word = annotations.find((a) => holds(a, range));
    if (word) return { start: word.start, end: word.end };
    const run = [...value.matchAll(WORD)].find((m) => m.index <= range.start && range.start <= m.index + m[0].length);
    return run && { start: run.index, end: run.index + run[0].length };
  };
  const format = (mode: Mode, chosen = chosenWord()) => {
    if (!chosen) return notify('先に文字を選択してください。');
    const current = annotations.find((a) => holds(a, chosen));
    const editsRuby = mode === 'ruby' && current?.part.kind === 'ruby';
    const range = editsRuby ? { start: current.start, end: current.end } : chosen;
    const word = value.slice(range.start, range.end);
    const removes = mode !== 'ruby' && current?.part.kind === 'mark' && current.part.style === mode;
    const asks = mode === 'ruby' || (mode === 'kaki' && !removes && KANJI.test(word));
    if (word.includes('\n')) return notify('1行の中で選択してください。');
    if (/[【】［］〔〕｜|]/.test(word) || (asks && /[／/]/.test(word))) return notify('かっこや「／」を含む文字には付けられません。');
    if (!removes && !editsRuby && mixesKana(word)) return notify('漢字とひらがなが混ざっています。どちらか一方だけを選択してください。');
    if (mode === 'ruby' && !editsRuby && annotations.some((a) => meets(a, range))) {
      return notify('傍線や別のふりがなとは重ねられません。');
    }
    const runs = value.match(/[ァ-ヺー]+/g);
    if (removes && style === 'kaki' && runs?.length === 1 && runs[0] === word) {
      return notify('カタカナが1か所だけのときは、自動で傍線が付きます。');
    }
    const replaces = passage && !removes && annotations.some((a) => a.part.kind === 'mark' && !!a.part.answer && meets(a, range));
    if (!asks && !replaces) return apply(mode, range);
    const known = current?.part.text !== word ? ''
      : current.part.kind === 'ruby' ? current.part.ruby : current.part.style === 'yomi' ? alternatives(current.part.answer)[0] ?? '' : '';
    setFocused(false);
    setAsked({ source, mode, range, word, asks, replaces, known });
  };
  const describe = (mode: Mode) => {
    const keys = mode === 'ruby' ? RUBY_KEYS : style ? 'Ctrl+U' : PASSAGE_KEYS[mode];
    if (touched === mode) return withKeys(mode === 'ruby' ? 'ふりがなを編集・削除' : '傍線を外す', keys);
    return withKeys(mode === 'ruby' ? '選択した文字にふりがなを付ける' : mode === 'yomi' ? '選択した文字に傍線を付ける'
      : '選択した文字に傍線を付ける。漢字は読みを入力、ひらがなはカタカナに変換', keys);
  };
  const shortcutMode = (e: KeyboardEvent): Mode | undefined => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (e.shiftKey) return key === 'f' ? 'ruby' : undefined;
    if (style) return key === 'u' ? style : undefined;
    return passage ? { u: 'kaki', i: 'yomi' }[key] as MarkStyle | undefined : undefined;
  };
  const button = (mode: Mode, name: string, icon: ComponentChildren) => {
    const live = touched && (mode !== 'ruby' || touched === 'ruby' || touched === 'text');
    return (
      <button type="button" class={`text-tool tool-${style && mode !== 'ruby' ? 'kaki' : mode}${live ? ' live' : ''}`} disabled={!value}
        aria-label={name} aria-pressed={touched === mode} title={describe(mode)}
        onMouseDown={(e) => e.preventDefault()} onClick={() => format(mode)}>
        {icon}<span class="label">{name}</span>
      </button>
    );
  };
  const readingBar = asking && <ReadingBar key={`${asking.mode} ${asking.range.start}`} {...asking}
    apply={(reading) => apply(asking.mode, asking.range, reading)}
    cancel={() => {
      restore.current = asking.range;
      setAsked(null);
    }}
    leave={() => setAsked(null)} />;
  const formatTools = (
    <div class="format-tools" ref={tools} onFocusOut={({ relatedTarget }) => {
      if (relatedTarget !== area.current && !(relatedTarget instanceof Node && tools.current?.contains(relatedTarget))) setFocused(false);
    }}>
      {tool && <button type="button" class="text-tool" disabled={tool.disabled} title={tool.title}
        onMouseDown={(e) => e.preventDefault()} onClick={() => runTool(tool)}>{tool.icon}<span class="label">{tool.label}</span></button>}
      {style ? button(style, '傍線', <Underline />) : passage && <>
        {button('kaki', '書き取り', <Underline />)}
        {button('yomi', '読み', <Waves />)}
      </>}
      {button('ruby', 'ふりがな', <Languages />)}
    </div>
  );
  const floats = floatingTools && (!!asking || (focused && (!!touched || selecting || (!!tool?.showAtCaret && !tool.disabled))));
  useLayoutEffect(() => {
    if (floats) placeAboveOrBelow(floating.current!, mirror.current!, asking?.range ?? selection());
  });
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
        {asking && <div class="asked" aria-hidden="true">
          {value.slice(0, asking.range.start)}<span>{value.slice(asking.range.start, asking.range.end)}</span>{value.slice(asking.range.end)}
        </div>}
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
          onFocus={() => {
            setAsked(null);
            setFocused(true);
            enterMark();
          }}
          onBlur={({ relatedTarget }) => {
            if (!(relatedTarget instanceof Node && tools.current?.contains(relatedTarget))) setFocused(false);
            marks?.enter(null);
          }}
          {...marks && { onKeyUp: enterMark, onClick: enterMark, onMouseMove: pointAtMark, onMouseLeave: () => marks.point(null) }}
          onKeyDown={(e) => {
            if (e.isComposing || e.keyCode === 229 || composing.current) return;
            if (!passage && e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
              e.preventDefault();
              area.current?.closest('[data-field]')?.querySelector<HTMLElement>(name && NEXT[name] ? `[name="${NEXT[name]}"]` : 'input')?.focus();
            }
            const mode = shortcutMode(e);
            if (mode) {
              e.preventDefault();
              if (value) format(mode);
            }
          }} />
        {floats && <div class="floating-tools" ref={floating}>{readingBar ?? formatTools}</div>}
      </div>
      {!floatingTools && <>
      <RubyList words={annotations.filter(({ part }) => part.kind === 'ruby')} edit={(range) => format('ruby', range)} />
      <div class="prompt-footer">{readingBar ?? <>{children}{formatTools}</>}</div>
      </>}
    </>
  );
}

export function Excerpt({ text, marks, around }: { text: string; marks: Range[]; around: number }) {
  const part = (from: number, to: number) => text.slice(Math.max(0, from), to).replaceAll('\n', ' ');
  const between = (from: number, to: number) => to - from > 2 * around
    ? part(from, from + around) + '…' + part(to - around, to) : part(from, to);
  const from = marks[0].start - around;
  const to = marks.at(-1)!.end + around;
  return <span>
    {from > 0 && '…'}{part(from, marks[0].start)}
    {marks.map(({ start, end }, i) => <>
      <mark>{part(start, end)}</mark>{i + 1 < marks.length ? between(end, marks[i + 1].start) : part(end, to)}
    </>)}
    {to < text.length && '…'}
  </span>;
}

function ReadingBar({ mode, word, asks, replaces, known, apply, cancel, leave }: Asked & {
  apply: (reading: string) => void; cancel: () => void; leave: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [reading, setReading] = useState(known);
  const ready = !asks || (mode === 'ruby' ? !!reading.trim() && !/[【】［］〔〕\n]/.test(reading) : !!toKatakana(reading));
  useLayoutEffect(() => {
    const first = form.current!.querySelector<HTMLInputElement | HTMLButtonElement>('input, .primary');
    first?.focus({ preventScroll: true });
    if (first instanceof HTMLInputElement) first.select();
  }, []);
  return (
    <form ref={form} class="reading-bar" aria-label={`${captions[mode]}「${word.trim()}」`}
      onSubmit={(e) => { e.preventDefault(); if (ready) apply(asks ? reading : ''); }}
      onPaste={(e) => e.stopPropagation()}
      onFocusOut={({ relatedTarget }) => {
        if (relatedTarget instanceof Node && !form.current?.contains(relatedTarget)) leave();
      }}
      onKeyDown={(e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') cancel();
        if (e.key === 'Escape' || e.key === 'Enter' || e.key.toLowerCase() === 'z') e.stopPropagation();
      }}>
      {replaces && <p class="error">今の傍線と答えは置き換わります。</p>}
      <div>
        <b>{word.trim()}</b>
        {asks && <>
          <ArrowRight />
          <input class="field" aria-label={mode === 'ruby' ? 'ふりがな' : '読み'} placeholder={mode === 'ruby' ? 'ふりがな' : '読み（かな）'}
            value={reading} spellcheck={false} autoComplete="off" onInput={(e) => setReading(e.currentTarget.value)} />
        </>}
        <button class="button primary" disabled={!ready}><span class="label">適用</span></button>
        {mode === 'ruby' && known && <IconButton label="ふりがなを削除" onClick={() => apply('')}><Trash2 /></IconButton>}
        <IconButton label="キャンセル" onClick={cancel}><X /></IconButton>
      </div>
    </form>
  );
}
