import { ArrowDownToLine, ArrowRight, Check, ChevronRight, ChevronsDownUp, CircleAlert, Copy, Lightbulb, Repeat2 } from 'lucide-preact';
import type { LucideIcon } from 'lucide-preact';
import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import type { Problem } from '../model/check.ts';
import { unconfirmedPlaces } from '../model/confirm.ts';
import type { Misplaced } from '../model/homophones.ts';
import type { KanjiIssue } from '../model/kanji.ts';
import type { Overlap, Place } from '../model/overlaps.ts';
import type { Paper } from '../model/paper.ts';
import { isVariant } from '../model/variants.ts';
import type { Variant } from '../model/variants.ts';
import { Comparison } from './comparison.tsx';
import { IconButton } from './controls.tsx';

export type Issues = Map<string, Problem[]>;
export type FieldRange = Pick<Place, 'field' | 'start' | 'end'>;
export const JumpToPlace = createContext<(place: Place) => void>(() => {});
export const ConfirmIssue = createContext<(problem: Problem, confirmed: boolean, at?: Place) => void>(() => {});
export const RegroupHomophones = createContext<(misplaced: Misplaced) => void>(() => {});
export const AskToConvert = createContext<(variant: Variant) => void>(() => {});

export function issuesByRef(paper: Paper, problems: Problem[]): Issues {
  const issues: Issues = new Map();
  for (const p of problems) {
    if (p.level !== 'warning') continue;
    const places = p.overlap ? [...unconfirmedPlaces(paper, p.overlap), ...p.overlap.mentions] : p.misplaced?.places;
    const refs = new Set(places?.map((place) => place.ref) ?? [p.ref]);
    for (const ref of refs) {
      const list = issues.get(ref);
      if (list) list.push(p);
      else issues.set(ref, [p]);
    }
  }
  return issues;
}

export function ConfirmButton({ problem, compact, place }: { problem: Problem; compact?: boolean; place?: Place }) {
  const confirm = useContext(ConfirmIssue);
  if (!problem.confirmKey) return null;
  if (compact) return <IconButton class="confirm-issue" label="確認済みにする" onClick={() => confirm(problem, true, place)}><Check /></IconButton>;
  return <button type="button" class="text-tool confirm-issue" aria-label="確認済みにする" onClick={() => confirm(problem, true)}>
    <Check /><span class="label">確認済みにする</span>
  </button>;
}

interface PlacesWarningProps {
  kind: string;
  icon: LucideIcon;
  message: string;
  places: (Place & { paper?: Paper })[];
  paper?: Paper;
  listed?: number;
  children?: ComponentChildren;
}

function PlacesWarning({ kind, icon: Icon, message, places, paper, listed = places.length, children }: PlacesWarningProps) {
  const jump = useContext(JumpToPlace);
  const [expanded, setExpanded] = useState(false);
  const [preview, setPreview] = useState<{ index: number; trigger: HTMLButtonElement } | null>(null);
  const show = (trigger: HTMLButtonElement, index: number) => {
    if (!paper) return jump(places[index]);
    setPreview(preview?.trigger === trigger ? null : { index, trigger });
  };
  const links = (from: number, to?: number) => <div class="related-fields">
    {places.slice(from, to).map((place, i) => (
      <button type="button" aria-expanded={paper && preview?.index === from + i}
        onClick={(e) => show(e.currentTarget, from + i)}>{place.label}<ChevronRight /></button>
    ))}
  </div>;
  const selected = preview && places[preview.index];
  return (
    <div class="overlap-warning" data-kind={kind}>
      {paper && places.length ? <button type="button" class="compare-trigger" aria-expanded={!!selected} onClick={(e) => show(e.currentTarget, 0)}>
        <Icon /><span>{message}</span>
      </button> : <><Icon /><p>{message}</p></>}
      {places.length > 0 && <div class="issue-places">
        {links(0, listed)}
        {places.length > listed && <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
          <summary>ほか{places.length - listed}か所</summary>
          {expanded && links(listed)}
        </details>}
      </div>}
      <div class="issue-actions">{children}</div>
      {paper && selected && <Comparison paper={selected.paper ?? paper} trigger={preview.trigger} place={selected}
        close={() => setPreview(null)} jump={selected.paper ? undefined : jump} />}
    </div>
  );
}

function OverlapWarning({ issue, paper, at, children }: {
  issue: Overlap; paper: Paper; at: string; children?: ComponentChildren;
}) {
  const places = issue.kind === 'saved' ? issue.saved : [...issue.places, ...issue.mentions].filter((place) => place.ref !== at);
  return <PlacesWarning {...issue} paper={paper} places={places} icon={issue.kind === 'clue' ? Lightbulb : Repeat2} listed={3}>{children}</PlacesWarning>;
}

const regroupings = {
  apart: { icon: ChevronsDownUp, label: 'まとめる', title: '離れている問題を移動して、連続させます' },
  early: { icon: ArrowDownToLine, label: '末尾に移動', title: '同音の問題を、順番を変えずに末尾へ移動します' },
};

export function MisplacedWarning({ issue, children }: { issue: Misplaced; children?: ComponentChildren }) {
  const regroup = useContext(RegroupHomophones);
  const { kind, message, places } = issue;
  const { icon, label, title } = regroupings[kind];
  return <PlacesWarning {...{ kind, icon, message, places }}>
    <button type="button" class="text-tool regroup" title={title} onClick={() => regroup(issue)}><span class="label">{label}</span></button>
    {children}
  </PlacesWarning>;
}

export function KanjiComparison({ issue: { char, standard } }: { issue: KanjiIssue }) {
  const [copied, setCopied] = useState(false);
  const recommended = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const codes = (word: string) => <span class="codepoints">{Array.from(word, (ch) =>
    <small>U+{ch.codePointAt(0)!.toString(16).toUpperCase()}</small>)}</span>;
  return (
    <div class="compare-glyphs">
      <b>{char}</b>{codes(char)}
      {standard && <>
        <ArrowRight />
        <b ref={recommended}>{standard}</b>{codes(standard)}
        <IconButton label={copied ? 'コピーしました' : `標準字体「${standard}」をコピー`} onClick={async () => {
          try {
            await navigator.clipboard.writeText(standard);
            setCopied(true);
          } catch {
            if (recommended.current) getSelection()?.selectAllChildren(recommended.current);
          }
        }}>{copied ? <Check class="copied" /> : <Copy />}</IconButton>
      </>}
    </div>
  );
}

export function selectField(row: HTMLElement, issue: FieldRange) {
  const field = row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${issue.field}"]`);
  if (!field) return false;
  field.focus({ preventScroll: true });
  field.setSelectionRange(issue.start, issue.end);
  field.scrollIntoView({ block: 'center', inline: 'nearest' });
  if (field instanceof HTMLInputElement && field.scrollWidth > field.clientWidth) {
    const context = document.createElement('canvas').getContext('2d');
    if (context) {
      context.font = getComputedStyle(field).font;
      field.scrollLeft = context.measureText(field.value.slice(0, issue.start)).width - field.clientWidth / 2;
    }
  }
  const mirror = field.closest('.marked-field')?.querySelector('.mirror');
  const scroll = field.closest('.form-scroll');
  if (scroll && mirror && field.clientHeight > scroll.clientHeight) {
    const nodes = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT);
    let offset = issue.start;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const length = node.textContent!.length;
      if (offset >= length) { offset -= length; continue; }
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, Math.min(length, offset + 1));
      scroll.scrollTop += range.getBoundingClientRect().top - scroll.getBoundingClientRect().top - scroll.clientHeight / 2;
      break;
    }
  }
  return true;
}

export function Warnings({ paper, issues, at }: { paper: Paper; issues: Issues; at: string }) {
  const [expanded, setExpanded] = useState(false);
  const convert = useContext(AskToConvert);
  const problems = issues.get(at);
  if (!problems?.length) return null;
  const confirm = (p: Problem) => {
    const place = p.overlap && unconfirmedPlaces(paper, p.overlap).find((place) => place.ref === at);
    return (!p.overlap || place) && <ConfirmButton problem={p} compact place={place} />;
  };
  const item = (p: Problem) => p.overlap ? <OverlapWarning key={p.confirmKey} paper={paper} at={at} issue={p.overlap}>{confirm(p)}</OverlapWarning>
    : p.misplaced ? <MisplacedWarning issue={p.misplaced}>{confirm(p)}</MisplacedWarning> : p.kanji ? (
    <div class="kanji-warning">
      <button type="button" class="kanji-issue" onClick={(e) => {
        const row = e.currentTarget.closest<HTMLElement>('[data-field]');
        if (row) selectField(row, p.kanji!);
      }}>
        <CircleAlert /><span>{p.message}</span>{!isVariant(p) && <ChevronRight />}
      </button>
      {isVariant(p) && <button type="button" class="text-tool" aria-label={`「${p.kanji.char}」を標準字体に変換`}
        onClick={() => convert(p)}><span class="label">変換</span></button>}
      {confirm(p)}
    </div>
  ) : <div class="plain-warning"><p class={p.blocksPrint ? 'error' : ''}>{p.message}</p>{confirm(p)}</div>;
  return (
    <div class="field-warnings">
      {problems.slice(0, 3).map(item)}
      {problems.length > 3 && <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>ほか{problems.length - 3}件</summary>{expanded && problems.slice(3).map(item)}
      </details>}
    </div>
  );
}
