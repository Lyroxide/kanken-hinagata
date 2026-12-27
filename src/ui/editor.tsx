import { ArrowRight, ClipboardList, Copy, ListChecks, PanelLeft, Rows2, Rows4 } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useContext, useState } from 'preact/hooks';
import { passageCounts } from '../model/answers.ts';
import type { Problem } from '../model/check.ts';
import { isFlagged } from '../model/flags.ts';
import { parseRows } from '../model/paste.ts';
import { defaultTitle } from '../model/paper.ts';
import type { Meta, Paper } from '../model/paper.ts';
import { columnOf, fillRows, tableText } from '../model/table.ts';
import type { PaperSize } from '../render/pdf.ts';
import { BulkDialog } from './bulk.tsx';
import type { BulkStart } from './bulk.tsx';
import { IconButton, Notify, Ribbon } from './controls.tsx';
import { prefix } from './drafts.ts';
import { Warnings } from './issues.tsx';
import type { Issues } from './issues.tsx';
import { focusOf, keepPlace } from './last-view.ts';
import { PassageEditor, PassageTabs } from './passages.tsx';
import type { Proof } from './proof.ts';
import { Field, Questions } from './questions.tsx';
import { nextPosition, positionLabel, questionsAt, rowRange, sections, tableAt, tabsOf } from './sections.ts';
import type { Change, Focus, Position } from './sections.ts';

const metaLabels: [keyof Meta, string, string?][] = [
  ['title', '模試の名前'],
  ['edition', '年度・版', '２０２６年度'],
  ['date', '検定日', '　　　年　　月　　日'],
  ['author', '作成者', '氏名・団体名'],
  ['note', '欄外の注記', '〔第１版〕'],
];

type Layout = 'form' | 'list';
const layoutKey = prefix + 'editor-layout';
const layouts = [['form', '通常表示', Rows2], ['list', '一覧表示', Rows4]] as const;

function savedLayout(): Layout {
  try { return localStorage.getItem(layoutKey) === 'list' ? 'list' : 'form'; }
  catch { return 'form'; }
}

function Cover({ paper, change, issues }: { paper: Paper; change: Change; issues: Issues }) {
  return (
    <div class="cover stack">
      {metaLabels.map(([key, label, hint]) => (
        <div data-field={`meta.${key}`}>
          <Field name={key} label={label} value={paper.meta[key]} hint={hint ?? `第１回　${defaultTitle(paper)}`}
            onValue={(value) => change((p) => p.meta[key] = value, `meta.${key}`)} />
          <Warnings paper={paper} issues={issues} at={`meta.${key}`} />
        </div>
      ))}
    </div>
  );
}

interface Props {
  proof: Proof | null;
  size: PaperSize;
  paper: Paper;
  change: Change;
  position: Position;
  go: (pos: Position) => void;
  openMenu: () => void;
  onFocus: (field: Focus) => void;
  problems: Problem[];
  issues: Issues;
  check: () => void;
  openedRow?: string;
  openRow: (ref?: string) => void;
  children?: ComponentChildren;
}

export function Editor({ paper, proof, size, change, position, go, openMenu, onFocus, problems, issues, check, openedRow, openRow, children }: Props) {
  const { section, tab } = position;
  const [bulk, setBulk] = useState<BulkStart | null>(null);
  const [layout, setLayout] = useState(savedLayout);
  const switchLayout = (next: Layout) => {
    if (next === layout) return;
    keepPlace(() => {
      setLayout(next);
      openRow(undefined);
    });
    try { localStorage.setItem(layoutKey, next); } catch {}
  };
  const notify = useContext(Notify);
  const next = nextPosition(position, paper);
  const { title } = sections[section];
  const points = section === 'passages' ? passageCounts(paper).points : sections[section].points;
  const switchTab = (tab: number) => go({ section, tab });
  const name = tableAt(position);
  const tabs = tabsOf(section, paper);
  const unfinished = new Set(problems.filter((p) => p.level === 'missing').map((p) => p.ref));
  const passageProps = { tab, paper, change, switchTab, issues };
  return (
    <section class="editor" aria-label="問題編集">
      <header class="editor-heading">
        <IconButton label="大問一覧" class="open-nav" onClick={openMenu}><PanelLeft /></IconButton>
        <h1>{title}</h1>
        {points > 0 && <span class="points">{points}点</span>}
        {name && <div class="table-tools">
          <div class="segments layouts" role="group" aria-label="表示方法" onMouseDown={(e) => e.preventDefault()}>
            {layouts.map(([key, label, Icon]) => <button type="button" aria-label={label} data-tip={label} aria-pressed={layout === key}
              onClick={() => switchLayout(key)}><Icon /></button>)}
          </div>
          <IconButton label="表をコピー" data-tip="表計算ソフト用にコピー" onClick={async () => {
            const { from, to } = rowRange(name, tab, paper);
            try {
              await navigator.clipboard.writeText(tableText(paper, name, from, to));
              notify(`${to - from}問をコピーしました。表計算ソフトや「一括入力」に貼り付けられます。`);
            } catch { notify('コピーできませんでした。ブラウザの設定を確認してください。'); }
          }}><Copy /></IconButton>
          <button class="button bulk-button" onClick={() => setBulk({ name, index: rowRange(name, tab, paper).from })}>
            <ClipboardList />一括入力
          </button>
        </div>}
      </header>
      {tabs && <div class="editor-tabs" role="group" aria-label={title}>
        {tabs.map(({ name, range, about }, i) => {
          const refs = questionsAt({ section, tab: i }, paper);
          const done = refs.filter((ref) => !unfinished.has(ref)).length;
          return <button aria-pressed={i === tab} title={range && `${range}番`} onClick={() => switchTab(i)}>
            {name}{about && <span>{about}</span>}
            <span class={`tab-count${done === refs.length ? ' complete' : ''}`} aria-label={`${refs.length}問中${done}問入力済み`}>{done}/{refs.length}</span>
            {refs.some((ref) => isFlagged(paper, ref)) && <Ribbon />}
          </button>;
        })}
      </div>}
      {section === 'passages' && <PassageTabs {...passageProps} />}
      {children}
      <div key={section + tab} class="form-scroll" onFocusIn={(e) => {
        const focus = e.target instanceof Element && focusOf(e.target);
        if (focus) onFocus(focus);
      }} onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229 || !(e.target instanceof HTMLInputElement)) return;
        if (e.target.closest('dialog')) return;
        const fields = [...e.currentTarget.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement>('input, textarea, .next-section')];
        const next = fields[fields.indexOf(e.target) + 1];
        if (next) {
          e.preventDefault();
          next.focus();
          if (!(next instanceof HTMLButtonElement)) next.select();
        }
      }} onPaste={(e) => {
        if (!name || !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) return;
        const field = e.target.closest<HTMLElement>('.question-row');
        const column = columnOf(name, e.target.name);
        if (!field || column < 0) return;
        const value = e.clipboardData?.getData('text/plain');
        if (!value?.trim()) return;
        const index = Number(field.dataset.field?.split('.').at(-1));
        if (parseRows(value)) {
          e.preventDefault();
          setBulk({ name, index, column, value });
        } else if (!column && e.target.value && e.target.selectionStart === 0 && e.target.selectionEnd === e.target.value.length
          && value.trim() !== e.target.value) {
          e.preventDefault();
          change((p) => fillRows(p, name, index, [[value.trim()]]));
        }
      }}>
        {section === 'meta' && <Cover paper={paper} change={change} issues={issues} />}
        {section === 'passages' && <PassageEditor {...passageProps} proof={proof} size={size} />}
        {name && <Questions {...{ name, tab, paper, change, issues }} fonts={proof?.fonts} listing={layout === 'list'} opened={openedRow} setOpened={openRow} />}
        <button class="button next-section" onClick={(e) => {
          if (!next) return check();
          go(next);
          const byKeyboard = !e.detail;
          if (byKeyboard) requestAnimationFrame(() => document.querySelector<HTMLElement>('.form-scroll :is(input, textarea)')?.focus());
        }}>
          {next ? <><span class="label">次へ：{positionLabel(next, paper)}</span><ArrowRight /></>
            : <><ListChecks /><span class="label">入力チェックを開く</span></>}
        </button>
      </div>
      {bulk && <BulkDialog start={bulk} paper={paper} change={change} close={() => setBulk(null)} />}
    </section>
  );
}
