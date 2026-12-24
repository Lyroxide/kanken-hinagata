import {
  Check, ChevronRight, CircleAlert, CircleCheck, CircleQuestionMark, Download, Eye, FilePenLine, ListChecks, PanelLeft,
  Pencil, Redo2, Replace, Settings2, Undo2, X,
} from 'lucide-preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { checkPaper, progress, sectionFor } from '../model/check.ts';
import type { Problem, Section } from '../model/check.ts';
import { levelName, levelOf } from '../model/paper.ts';
import { convertVariant, isVariant } from '../model/variants.ts';
import type { Variant } from '../model/variants.ts';
import type { PaperSize } from '../render/pdf.ts';
import { Dialog, IconButton, Segments } from './controls.tsx';
import { Editor } from './editor.tsx';
import { ExportDialog, Files, saveFile } from './files.tsx';
import { Guide } from './guide.tsx';
import { AskToConvert, issuesByRef, JumpToPlace, KanjiComparison, OverlapWarning, selectField } from './issues.tsx';
import type { FieldRange } from './issues.tsx';
import { Preview } from './preview.tsx';
import { useProof } from './proof.ts';
import { firstPosition, locate, numerals, pageFor, PaperLevel, sections, sectionsOf } from './sections.ts';
import type { Focus, Position } from './sections.ts';
import { VariantDialog } from './variants.tsx';
import { useWorkspace } from './workspace.ts';

type Modal = 'check' | 'export' | 'guide' | { title: string; messages: string[] } | { asked?: Variant };

const categories = { all: 'すべて', missing: '未入力', repeat: '重複', clue: 'ヒント', kanji: '漢字', warning: 'その他' };
function category(p: Problem) {
  if (p.overlap) return p.overlap.kind === 'clue' ? 'clue' : 'repeat';
  return p.kanji ? 'kanji' : p.level;
}

function Review({ problems, close, jump, convert }: {
  problems: Problem[]; close: () => void; jump: (problem: Problem) => void; convert: () => void;
}) {
  const [filter, setFilter] = useState('all');
  const list = (key: string) => key === 'all' ? problems : problems.filter((p) => category(p) === key);
  const shown = list(filter);
  return (
    <Dialog title="入力チェック" class="review" onClose={close}>
      {!problems.length ? <div class="all-good"><CircleCheck />未入力・要確認の項目はありません。</div> : <>
        <div class="review-count">
          <Segments label="チェック項目" value={filter} onChange={setFilter}
            options={Object.entries(categories).map(([key, label]) => [key, `${label} ${list(key).length}`])} />
        </div>
        <div key={filter} class="review-items">
          {!shown.length && <p class="all-good">該当する項目はありません。</p>}
          {filter === 'kanji' && shown.some(isVariant) && <div class="review-tools">
            <button class="button" onClick={convert}><Replace /><span class="label">標準字体に変換</span></button>
          </div>}
          {shown.map((p) => p.overlap ? <OverlapWarning issue={p.overlap} /> : (
            <div class="review-entry">
              <button class="review-target" onClick={() => jump(p)}>
                <span class={p.blocksPrint ? 'error' : p.level}>{p.blocksPrint && '要修正 · '}{sections[p.section].title}</span>
                <span>{p.message}</span><ChevronRight />
              </button>
              {filter === 'kanji' && p.kanji && <KanjiComparison issue={p.kanji} />}
            </div>
          ))}
        </div>
      </>}
    </Dialog>
  );
}

export function App() {
  const workspace = useWorkspace();
  const { paper, change, undo, redo, saved } = workspace;
  const state = useProof(paper);
  const [position, setPosition] = useState<Position>(() => firstPosition(paper));
  const [page, setPage] = useState(() => pageFor(position.section, paper));
  const [selected, setSelected] = useState<Focus | null>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [size, setSize] = useState<PaperSize>('B4');
  const [menu, setMenu] = useState(false);
  const [expanded, expand] = useState(false);
  const [previewing, showPreview] = useState(false);
  const problems = useMemo(() => state.proof?.paper === paper ? state.proof.problems : checkPaper(paper), [state.proof, paper]);
  const issues = useMemo(() => issuesByRef(problems), [problems]);
  const warned = new Set([...issues.keys()].map(sectionFor));
  const counts = useMemo(() => progress(paper, problems), [paper, problems]);
  const sectionKeys = sectionsOf(paper);
  const done = sectionKeys.reduce((n, name) => n + counts[name].done, 0);
  const total = sectionKeys.reduce((n, name) => n + counts[name].total, 0);
  const level = levelName(paper);
  const title = paper.meta.title || '無題の模試';
  const active = position.section === 'passages' ? { ...position, tab: Math.min(position.tab, paper.passages.length - 1) } : position;
  const close = () => setModal(null);
  const check = () => setModal('check');

  const go = (pos: Position) => {
    setPosition(pos);
    showPreview(false);
    expand(false);
    setMenu(false);
    setSelected(null);
    setPage((current) => current === 2 ? 2 : pageFor(pos.section, paper));
  };
  const jump = (ref: string, answer?: number, issue?: FieldRange) => {
    close();
    go(locate(ref, paper));
    setSelected({ ref, answer });
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-field="${ref}"]`);
      if (row && issue && selectField(row, issue)) return;
      const cell = answer === undefined ? null : row?.querySelector<HTMLInputElement>(`input[data-answer="${answer}"]`);
      const passage = ref.startsWith('passages.');
      const input = cell ?? row?.querySelector<HTMLElement>(passage ? '[name="body"]' : 'input, textarea');
      (cell ?? row)?.scrollIntoView({ block: !cell && passage ? 'start' : 'center' });
      input?.focus({ preventScroll: true });
      cell?.select();
    });
  };
  const focus = (field: Focus) => {
    setSelected(field);
    if (page !== 2) setPage(pageFor(active.section, paper));
  };

  useEffect(() => { document.title = `${title} | 漢検${level} 模試メーカー`; }, [title, level]);
  useEffect(() => {
    const command = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || e.isComposing) return;
      if (e.key === 'Escape') {
        expand(false);
        setMenu(false);
        setSelected(null);
      }
      if (!e.metaKey && !e.ctrlKey) return;
      switch (e.key.toLowerCase()) {
        case 's': e.preventDefault(); saveFile(paper); break;
        case 'z': e.preventDefault(); if (e.shiftKey) redo(); else undo(); break;
        case 'y': e.preventDefault(); redo(); break;
        case 'p': e.preventDefault(); setModal('export'); break;
      }
    };
    window.addEventListener('keydown', command);
    return () => window.removeEventListener('keydown', command);
  }, [paper]);

  const convert = (variants: Variant[]) => {
    change((p) => variants.forEach((variant) => convertVariant(p, variant)));
    close();
    if (variants.length > 1) return;
    const [{ ref, kanji: { field, start, standard } }] = variants;
    jump(ref, undefined, { field, start, end: start + standard.length });
  };

  const navigate = (name: Section) => go({ section: name, tab: 0 });
  return <PaperLevel.Provider value={levelOf(paper)}><AskToConvert.Provider value={(asked) => setModal({ asked })}><JumpToPlace.Provider value={(place) => jump(place.ref, undefined, place)}>
    <div class={`application${menu ? ' menu-open' : ''}${previewing ? ' previewing' : ''}`}>
      <header class="app-header">
        <div class="brand">
          <img src="./seal.svg" alt="" />
          <span>漢検{level} <span>模試メーカー</span></span>
        </div>
        <span class="divider" />
        <button class="document-title" title="基本情報を編集" onClick={() => jump('meta.title')}>
          <span>{title}</span><Pencil />
        </button>
        {saved ? <span class="save-state" title="このブラウザに自動保存"><Check />{workspace.forked ? '別の下書きに保存済み' : '保存済み'}</span>
          : <button class="save-state error" title="編集データを保存（JSON）" onClick={() => saveFile(paper)}>
            <CircleAlert />{workspace.status === 'changed' ? '別タブで変更' : '未保存'}
          </button>}
        <div class="app-actions">
          <IconButton label="使い方" aria-haspopup="dialog" onClick={() => setModal('guide')}><CircleQuestionMark /></IconButton>
          <div class="history">
            <IconButton label="元に戻す" onClick={undo} disabled={!workspace.canUndo}><Undo2 /></IconButton>
            <IconButton label="やり直す" onClick={redo} disabled={!workspace.canRedo}><Redo2 /></IconButton>
          </div>
          <span class="divider" />
          <Files workspace={workspace} loaded={(loadedPaper) => {
            const pos = firstPosition(loadedPaper);
            go(pos);
            setPage(pageFor(pos.section, loadedPaper));
          }} report={(title, messages) => setModal({ title, messages })} />
          <button class="button primary export-button" onClick={() => setModal('export')}><Download /><span class="label">PDF出力</span></button>
        </div>
      </header>
      <main>
        {menu && <button class="nav-scrim" aria-label="メニューを閉じる" onClick={() => setMenu(false)} />}
        <aside class="sidebar">
          <div class="nav-title">編集メニュー<IconButton label="閉じる" onClick={() => setMenu(false)}><X /></IconButton></div>
          <nav aria-label="編集メニュー">
            <button class="basic" onClick={() => navigate('meta')} aria-current={active.section === 'meta' ? 'page' : undefined}>
              <Settings2 /><span class="label">基本情報</span>
              {(warned.has('meta') || !counts.meta.done) && <span class="completion"><CircleAlert class="warning" /></span>}
            </button>
            <h2>大問</h2>
            {sectionKeys.map((name, i) => {
              const count = counts[name];
              const warning = warned.has(name);
              const complete = !warning && count.done === count.total && !problems.some((p) => p.section === name);
              return (
                <button class="section-link" key={name} onClick={() => navigate(name)}
                  aria-current={name === active.section ? 'page' : undefined}>
                  <span class="numeral">{numerals[i]}</span>{sections[name].title}
                  <span class="completion" title={`${count.done} / ${count.total}`}>
                    {complete ? <Check /> : warning || count.total === count.done ? <CircleAlert class="warning" /> : count.total - count.done}
                  </span>
                </button>
              );
            })}
          </nav>
          <div class="progress">
            <div class="row-heading"><span>入力状況</span><span><b>{done}</b> / {total}</span></div>
            <progress max={total} value={done} aria-label="入力状況" />
            <button onClick={check} class="check-button">
              <ListChecks /><span class="label">入力チェック</span>
              {problems.length > 0 ? <small>{problems.length}</small> : <CircleCheck class="complete" />}
            </button>
          </div>
        </aside>
        <Editor key={workspace.editorKey} paper={paper} change={change} position={active} go={go}
          openMenu={() => setMenu(true)} onFocus={focus} issues={issues} fonts={state.proof?.fonts} />
        <Preview {...{ ...state, page, setPage, selected, jump, size, setSize, expanded, expand }} />
      </main>
      <nav class="mobile-nav" aria-label="表示切替">
        <button onClick={() => setMenu(true)}><PanelLeft /><span class="label">大問</span></button>
        <button aria-pressed={!previewing} onClick={() => showPreview(false)}><FilePenLine /><span class="label">編集</span></button>
        <button aria-pressed={previewing} onClick={() => showPreview(true)}><Eye /><span class="label">プレビュー</span></button>
      </nav>
      {modal === 'guide' && <Guide close={close} />}
      {modal === 'check' && <Review problems={problems} close={close} jump={(p) => jump(p.ref, undefined, p.kanji)}
        convert={() => setModal({})} />}
      {modal === 'export' && <ExportDialog {...{ ...state, size, setSize, close, check }} />}
      {modal && typeof modal === 'object' && ('messages' in modal ? <Dialog title={modal.title} onClose={close}>
        <ul class="messages">{modal.messages.map((message) => <li>{message}</li>)}</ul>
      </Dialog> : <VariantDialog problems={problems} preselected={modal.asked} close={close} apply={convert} />)}
    </div>
  </JumpToPlace.Provider></AskToConvert.Provider></PaperLevel.Provider>;
}
