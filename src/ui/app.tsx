import {
  Bookmark, Check, CircleAlert, CircleCheck, CircleQuestionMark, CircleX, Download, Eye, FilePenLine, ListChecks, PanelLeft,
  Pencil, Redo2, Search, Settings2, Undo2, X,
} from 'lucide-preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { changedRefs } from '../model/changes.ts';
import { overlapProblem, progress, sectionFor } from '../model/check.ts';
import type { Section } from '../model/check.ts';
import { setConfirmed, unconfirmed, unconfirmedPlaces } from '../model/confirm.ts';
import { toggleFlag } from '../model/flags.ts';
import { gatherHomophones, lengthOf, moveGroupsToEnd } from '../model/homophones.ts';
import type { Misplaced } from '../model/homophones.ts';
import { levelName, levelOf } from '../model/paper.ts';
import type { Paper } from '../model/paper.ts';
import { moveRows } from '../model/rows.ts';
import { savedOverlaps } from '../model/saved-questions.ts';
import { sameData } from '../model/sharing.ts';
import { convertVariant } from '../model/variants.ts';
import type { Variant } from '../model/variants.ts';
import type { PaperSize } from '../render/pdf.ts';
import { Dialog, IconButton, Notify, Ribbon, withKeys } from './controls.tsx';
import { Editor } from './editor.tsx';
import { ExportDialog, Files, saveFile } from './files.tsx';
import { gapsOf, nextGap } from './gaps.ts';
import type { Field } from './gaps.ts';
import { Guide } from './guide.tsx';
import { AskToConvert, ConfirmIssue, issuesByRef, JumpToPlace, RegroupHomophones, selectField } from './issues.tsx';
import type { FieldRange } from './issues.tsx';
import { restoreView, useLastView, viewOf } from './last-view.ts';
import { Navigator } from './navigator.tsx';
import { Preview } from './preview.tsx';
import { problemsOf, useProof } from './proof.ts';
import { Resizer } from './resizer.tsx';
import { flaggedQuestions, Review, reviewStart, ReviewSteps } from './review.tsx';
import type { ReviewPlace, Visit } from './review.tsx';
import { SearchDialog } from './search.tsx';
import { isShown, locate, numerals, pageFor, PaperLevel, placeLabel, questionsIn, sections, sectionsOf } from './sections.ts';
import type { Focus, Position } from './sections.ts';
import { ThemeToggle } from './theme.tsx';
import { VariantDialog } from './variants.tsx';
import { useWorkspace } from './workspace.ts';

type Modal = 'check' | 'export' | 'guide' | 'search' | { title: string; messages: string[] } | { asked?: Variant };

function sameContent(a: Paper, b: Paper) {
  const content = (paper: Paper) => ({ ...paper, confirmed: undefined, flagged: undefined });
  return a === b || sameData(content(a), content(b));
}

export function App() {
  const workspace = useWorkspace();
  const { paper, change, undo, redo, saved } = workspace;
  const state = useProof(paper);
  const [resumed, setResumed] = useState(() => viewOf(paper, workspace.id));
  const [position, setPosition] = useState(resumed.position);
  const [page, setPage] = useState(resumed.page);
  const [zoom, setZoom] = useState(resumed.zoom);
  const [selected, setSelected] = useState<Focus | null>(resumed.focus ?? null);
  const [openedRow, openRow] = useState<string>();
  const [modal, setModal] = useState<Modal | null>(null);
  const [size, setSize] = useState<PaperSize>('B4');
  const [menu, setMenu] = useState(false);
  const [expanded, expand] = useState(false);
  const [previewing, showPreview] = useState(false);
  const [review, setReview] = useState<ReviewPlace>(reviewStart);
  const [toast, setToast] = useState<{ message: string } | null>(null);
  const query = useRef('');
  const localProblems = useMemo(() => state.proof && sameContent(state.proof.paper, paper) ? state.proof.problems : problemsOf(paper, state.proof?.fonts),
    [state.proof, paper]);
  const repeats = useMemo(() => savedOverlaps(paper, workspace.savedQuestions).map(overlapProblem), [paper, workspace.savedQuestions]);
  const allProblems = useMemo(() => [...localProblems, ...repeats], [localProblems, repeats]);
  const lastProofProblems = state.proof?.problems ?? localProblems;
  const problems = useMemo(() => unconfirmed(paper, allProblems), [paper, allProblems]);
  const issues = useMemo(() => issuesByRef(paper, problems), [paper, problems]);
  const warned = new Set([...issues.keys()].map(sectionFor));
  const blocked = new Set(problems.filter((p) => p.blocksPrint).map((p) => p.section));
  const counts = useMemo(() => progress(paper, problems), [paper, problems]);
  const flagged = useMemo(() => flaggedQuestions(paper), [paper]);
  const flaggedSections = new Set(flagged.map((p) => p.section));
  const sectionKeys = sectionsOf(paper);
  const done = sectionKeys.reduce((n, name) => n + counts[name].done, 0);
  const total = sectionKeys.reduce((n, name) => n + counts[name].total, 0);
  const level = levelName(paper);
  const title = paper.meta.title || '無題の模試';
  const active = position.section === 'passages' ? { ...position, tab: Math.min(position.tab, paper.passages.length - 1) } : position;
  const gaps = useMemo(() => gapsOf(paper, problems), [paper, problems]);
  const gap = useMemo(() => nextGap(paper, gaps, active, selected), [paper, gaps, active.section, active.tab, selected]);
  useLastView(workspace.id, { position: active, page, zoom }, selected);
  const close = () => setModal(null);
  const openList = () => setModal('check');
  const check = () => {
    if (review.filter === 'flagged') setReview((place) => ({ ...place, filter: 'all', scroll: 0 }));
    openList();
  };
  const checkFlagged = () => {
    setReview((place) => ({ ...place, filter: 'flagged', scroll: 0 }));
    openList();
  };
  const notify = (message: string) => setToast({ message });

  const go = (pos: Position) => {
    setPosition(pos);
    if (pos.section !== active.section || pos.tab !== active.tab) openRow(undefined);
    showPreview(false);
    expand(false);
    setMenu(false);
    setSelected(null);
    setPage((current) => current === 2 ? 2 : pageFor(pos.section, paper));
  };
  const visit: Visit = (problem, range) => {
    setReview((place) => ({ ...place, current: problem }));
    const places = problem.overlap ? unconfirmedPlaces(paper, problem.overlap) : problem.misplaced?.places;
    const place = range ?? (problem.kanji ? { ref: problem.ref, ...problem.kanji } : places?.[0]);
    const ref = place?.ref ?? problem.ref;
    jump(ref, undefined, place);
    if (problem.level === 'warning') openRow(ref);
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
  const fill = ({ ref, field }: Field) => jump(ref, undefined, { field, start: 0, end: 0 });
  const fillNext = () => {
    if (gap) fill(gap);
    else notify('未入力の項目はありません。');
  };
  const flag = (ref: string) => change((p) => toggleFlag(p, ref));
  const flagSelected = () => {
    if (selected && questionsIn(paper).includes(selected.ref)) flag(selected.ref);
    else notify('見直す問題の入力欄を選んでください。');
  };
  const focus = (field: Focus) => {
    setSelected(field);
    if (page !== 2) setPage(pageFor(active.section, paper));
  };

  const reveal = (now: Paper | undefined, done: string) => {
    if (!now) return;
    const refs = changedRefs(paper, now);
    if (!refs.length) return notify(`「確認済み」の変更を${done}`);
    const ref = refs.find((ref) => isShown(ref, active, now)) ?? refs[0];
    const elsewhere = !isShown(ref, active, now);
    if (elsewhere) {
      const pos = locate(ref, now);
      setPosition(pos);
      setPage((current) => current === 2 ? 2 : pageFor(pos.section, now));
      notify(`${placeLabel(ref)}を${done}`);
    }
    setSelected({ ref });
    requestAnimationFrame(() => {
      const field = document.querySelector(`[data-field="${ref}"]`);
      if (elsewhere || !ref.startsWith('passages.')) field?.scrollIntoView({ block: elsewhere ? 'center' : 'nearest' });
    });
  };
  const goBack = () => reveal(undo(), '元に戻しました。');
  const goForward = () => reveal(redo(), 'やり直しました。');
  const search = () => {
    const el = document.activeElement;
    const selection = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
      ? el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0) : '';
    if (selection.trim() && selection.length <= 20 && !selection.includes('\n')) query.current = selection;
    setModal('search');
  };

  const resume = () => {
    restoreView(resumed);
    setPage(resumed.page);
  };
  useLayoutEffect(resume, [resumed]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => { document.title = `${title} | 漢検${level} 模試メーカー`; }, [title, level]);
  useLayoutEffect(() => {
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
        case 'z': e.preventDefault(); if (e.shiftKey) goForward(); else goBack(); break;
        case 'y': e.preventDefault(); goForward(); break;
        case 'p': e.preventDefault(); setModal('export'); break;
        case 'b': if (!e.shiftKey) { e.preventDefault(); flagSelected(); } break;
        case 'enter': e.preventDefault(); fillNext(); break;
        case 'k': case 'f': if (!e.shiftKey) { e.preventDefault(); search(); } break;
      }
    };
    window.addEventListener('keydown', command);
    return () => window.removeEventListener('keydown', command);
  });

  const convert = (variants: Variant[]) => {
    change((p) => variants.forEach((variant) => convertVariant(p, variant)));
    close();
    if (variants.length > 1) return;
    const [{ ref, kanji: { field, start, standard } }] = variants;
    jump(ref, undefined, { field, start, end: start + standard.length });
  };

  const regroup = (misplaced: Misplaced) => {
    const regrouping = misplaced.kind === 'apart' ? gatherHomophones(paper, misplaced.reading) : moveGroupsToEnd(paper);
    if (!regrouping) return;
    const { destination, newIndexOf } = regrouping;
    change((p) => moveRows(p, 'kaki', newIndexOf));
    openRow(undefined);
    jump(`kaki.${destination.start}`);
    const place = `${destination.start + 1}〜${destination.end + 1}番`;
    notify(misplaced.kind === 'apart' ? `「${misplaced.reading}」の${lengthOf(destination)}問を${place}にまとめました。`
      : `同音の問題を${place}に移動しました。`);
  };

  const navigate = (name: Section) => go({ section: name, tab: 0 });
  return <PaperLevel.Provider value={levelOf(paper)}><AskToConvert.Provider value={(asked) => setModal({ asked })}>
  <JumpToPlace.Provider value={(place) => jump(place.ref, undefined, place)}><Notify.Provider value={notify}>
  <ConfirmIssue.Provider value={(problem, confirmed, at) => change((p) => setConfirmed(p, problem, confirmed, at))}>
  <RegroupHomophones.Provider value={regroup}>
    <div class={`application${menu ? ' menu-open' : ''}${previewing ? ' previewing' : ''}`}>
      <header class="app-header">
        <div class="brand">
          <img src="./seal.svg" alt="" />
          <span>漢検{level} <span>模試メーカー</span></span>
        </div>
        <span class="divider" />
        <button class="document-title" title="基本情報を編集" onClick={() => jump('meta.title')}>
          <span>{title}</span><small>漢検{level}</small><Pencil />
        </button>
        {saved ? <span class="save-state" title="このブラウザに自動保存"><Check />{workspace.forked ? '別の下書きに保存済み' : '保存済み'}</span>
          : <button class="save-state error" title="編集データを保存（JSON）" onClick={() => saveFile(paper)}>
            <CircleAlert />{workspace.status === 'changed' ? '別タブで変更' : '未保存'}
          </button>}
        <div class="app-actions">
          <IconButton label="検索" keys="Ctrl+K" class="search-button" aria-haspopup="dialog" onClick={search}><Search /></IconButton>
          <IconButton label="使い方" aria-haspopup="dialog" onClick={() => setModal('guide')}><CircleQuestionMark /></IconButton>
          <ThemeToggle />
          <div class="history">
            <IconButton label="元に戻す" keys="Ctrl+Z" onClick={goBack} disabled={!workspace.canUndo}><Undo2 /></IconButton>
            <IconButton label="やり直す" keys="Ctrl+Shift+Z" onClick={goForward} disabled={!workspace.canRedo}><Redo2 /></IconButton>
          </div>
          <span class="divider" />
          <Files workspace={workspace} loaded={(loadedPaper, id) => {
            const view = viewOf(loadedPaper, id);
            go(view.position);
            setSelected(view.focus ?? null);
            setZoom(view.zoom);
            setResumed(view);
            setReview(reviewStart);
          }} report={(title, messages) => setModal({ title, messages })} />
          <button class="button primary export-button" aria-label="PDF出力" title={withKeys('PDF出力', 'Ctrl+P')} onClick={() => setModal('export')}><Download /><span class="label">PDF出力</span></button>
        </div>
      </header>
      <main>
        {menu && <button class="nav-scrim" aria-label="メニューを閉じる" onClick={() => setMenu(false)} />}
        <aside class="sidebar">
          <div class="nav-title">編集メニュー<IconButton label="閉じる" onClick={() => setMenu(false)}><X /></IconButton></div>
          <nav aria-label="編集メニュー">
            <button class="basic" onClick={() => navigate('meta')} aria-current={active.section === 'meta' ? 'page' : undefined}>
              <Settings2 /><span class="label">基本情報</span>
              {blocked.has('meta') ? <span class="completion" title="印刷できない項目があります"><CircleX class="blocked" /></span>
                : (warned.has('meta') || !counts.meta.done) && <span class="completion"><CircleAlert class="warning" /></span>}
            </button>
            <h2>大問</h2>
            {sectionKeys.map((name, i) => {
              const count = counts[name];
              const warning = warned.has(name);
              const complete = !warning && count.done === count.total && !problems.some((p) => p.section === name);
              const left = count.total - count.done;
              const state = [left ? `残り${left}問（${count.done} / ${count.total} 入力済み）` : `${count.total}問すべて入力済み`,
                blocked.has(name) ? '印刷できない項目があります' : !complete && (warning || !left) && '確認する項目があります'].filter(Boolean).join('。');
              return (
                <button class="section-link" key={name} onClick={() => navigate(name)}
                  aria-current={name === active.section ? 'page' : undefined}>
                  <span class="numeral">{numerals[i]}{flaggedSections.has(name) && <Ribbon />}</span>{sections[name].title}
                  <span class="completion" title={state}>
                    {complete ? <Check /> : blocked.has(name) ? <CircleX class="blocked" />
                      : (warning || !left) && <CircleAlert class="warning" />}
                    {left > 0 && <span>{left}</span>}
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
              {problems.length > 0 ? <small class={blocked.size ? 'blocked' : ''}>{problems.length}</small> : <CircleCheck class="complete" />}
            </button>
            {flagged.length > 0 && <button onClick={checkFlagged} class="check-button later">
              <Bookmark /><span class="label">あとで見直す</span><small>{flagged.length}</small>
            </button>}
          </div>
        </aside>
        <Editor key={workspace.editorKey} paper={paper} change={change} position={active} go={go}
          openMenu={() => setMenu(true)} onFocus={focus} problems={problems} issues={issues} proof={state.proof} size={size} check={check}
          openedRow={openedRow} openRow={openRow}>
          <Navigator {...{ paper, position: active, selected, problems, issues, gaps, next: gap, jump, fill }} />
          <ReviewSteps allProblems={[...lastProofProblems, ...repeats, ...flagged]} paper={paper} place={review} visit={visit} open={openList} unflag={flag}
            close={() => setReview((place) => ({ ...place, current: null }))} />
        </Editor>
        <Resizer />
        <Preview {...{ ...state, page, setPage, zoom, setZoom, centre: resumed.centre, selected, jump, size, setSize, expanded, expand }} />
      </main>
      <nav class="mobile-nav" aria-label="表示切替">
        <button onClick={() => setMenu(true)}><PanelLeft /><span class="label">大問</span></button>
        <button onClick={search}><Search /><span class="label">検索</span></button>
        <button aria-pressed={!previewing} onClick={() => showPreview(false)}><FilePenLine /><span class="label">編集</span></button>
        <button aria-pressed={previewing} onClick={() => showPreview(true)}><Eye /><span class="label">プレビュー</span></button>
      </nav>
      {modal === 'guide' && <Guide close={close} />}
      {modal === 'search' && <SearchDialog paper={paper} initial={query.current} jump={(ref, range) => jump(ref, undefined, range)}
        close={(text) => { query.current = text; close(); }} />}
      {modal === 'check' && <Review allProblems={[...allProblems, ...flagged]} unflag={flag} paper={paper} place={review} setPlace={setReview} visit={visit} close={close}
        convert={() => setModal({})} />}
      {modal === 'export' && <ExportDialog {...{ ...state, size, setSize, close }} unconfirmedProblems={problems} check={() => {
        if (blocked.size) setReview((place) => ({ ...place, filter: 'all', scroll: 0 }));
        check();
      }} flagged={flagged.length} checkFlagged={checkFlagged} />}
      {modal && typeof modal === 'object' && ('messages' in modal ? <Dialog title={modal.title} onClose={close}>
        <ul class="messages">{modal.messages.map((message) => <li>{message}</li>)}</ul>
      </Dialog> : <VariantDialog problems={problems} preselected={modal.asked} close={close} apply={convert} />)}
      {toast && <p class="toast" role="status">{toast.message}</p>}
    </div>
  </RegroupHomophones.Provider></ConfirmIssue.Provider></Notify.Provider></JumpToPlace.Provider></AskToConvert.Provider></PaperLevel.Provider>;
}
