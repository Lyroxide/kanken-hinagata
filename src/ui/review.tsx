import { ArrowDown, ArrowUp, BookmarkX, Check, ChevronRight, CircleAlert, CircleCheck, ListChecks, Replace, RotateCcw, X } from 'lucide-preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { sectionFor } from '../model/check.ts';
import type { Problem } from '../model/check.ts';
import { isConfirmed } from '../model/confirm.ts';
import { isFlagged } from '../model/flags.ts';
import { parseMarkup } from '../model/markup.ts';
import type { Paper } from '../model/paper.ts';
import { columnsOf, rowsOf } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { isVariant } from '../model/variants.ts';
import { Dialog, IconButton, Segments } from './controls.tsx';
import { ConfirmButton, ConfirmIssue, JumpToPlace, KanjiComparison, MisplacedWarning, OverlapWarning } from './issues.tsx';
import type { FieldRange } from './issues.tsx';
import { fieldLabel, questionsIn, sections } from './sections.ts';

const categories = {
  all: 'すべて', missing: '未入力', repeat: '重複', clue: 'ヒント', kanji: '漢字', warning: 'その他', flagged: '見直し', confirmed: '確認済み',
};
type Category = keyof typeof categories;

function category(p: Problem): Category {
  if (p.overlap) return p.overlap.kind === 'clue' ? 'clue' : 'repeat';
  return p.kanji ? 'kanji' : p.level;
}

function listed(problems: Problem[], paper: Paper, filter: Category) {
  return problems.filter((p) => isConfirmed(paper, p) ? filter === 'confirmed'
    : filter === 'all' ? p.level !== 'flagged' : filter === category(p));
}

function excerpt(paper: Paper, ref: string) {
  const [name, ...path] = ref.split('.');
  const index = Number(path.at(-1));
  const texts = name === 'passages' ? [paper.passages[index].source, paper.passages[index].body]
    : columnsOf(name as Table, rowsOf(paper, name as Table)[index]).filter(([field]) => field !== 'half').map(([, value]) => value);
  const text = parseMarkup(texts.find((text) => text.trim()) ?? '').map((part) => part.text).join('').trim();
  return text.length > 40 ? text.slice(0, 40) + '…' : text || '（空欄）';
}

export const flaggedQuestions = (paper: Paper) => questionsIn(paper).filter((ref) => isFlagged(paper, ref)).map((ref): Problem => ({
  ref, section: sectionFor(ref), level: 'flagged', message: `${fieldLabel(ref)}　${excerpt(paper, ref)}`,
}));

export interface ReviewPlace {
  filter: Category;
  scroll: number;
  current: Problem | null;
}

export const reviewStart: ReviewPlace = { filter: 'all', scroll: 0, current: null };

export type Visit = (problem: Problem, range?: FieldRange & { ref: string }) => void;

interface ReviewProps {
  allProblems: Problem[];
  paper: Paper;
  place: ReviewPlace;
  setPlace: (place: ReviewPlace) => void;
  visit: Visit;
  close: () => void;
  convert: () => void;
  unflag: (ref: string) => void;
}

export function Review({ allProblems, paper, place, setPlace, visit, close, convert, unflag }: ReviewProps) {
  const confirm = useContext(ConfirmIssue);
  const items = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState(() => listed(allProblems, paper, place.filter).length ? place.filter : 'all');
  const list = (key: Category) => listed(allProblems, paper, key);
  const shown = list(filter);
  useLayoutEffect(() => { if (items.current && filter === place.filter) items.current.scrollTop = place.scroll; }, []);
  const remember = () => setPlace({ ...place, filter, scroll: items.current?.scrollTop ?? 0 });
  const leave = (task: () => void) => () => {
    remember();
    task();
  };
  const show: Visit = (problem, range) => {
    remember();
    visit(problem, range);
  };
  return (
    <Dialog title="入力チェック" class="review" onClose={leave(close)}>
      {!list('all').length && <div class="all-good"><CircleCheck />未入力・要確認の項目はありません。</div>}
      {allProblems.length > 0 && <>
        <div class="review-count">
          <Segments label="チェック項目" value={filter} onChange={setFilter}
            options={(Object.keys(categories) as Category[]).map((key) => [key, `${categories[key]} ${list(key).length}`])} />
        </div>
        <div key={filter} class="review-items" ref={items}>
          {!shown.length && list('all').length > 0 && <p class="all-good">該当する項目はありません。</p>}
          {filter === 'kanji' && shown.some(isVariant) && <div class="review-tools">
            <button class="button" onClick={leave(convert)}><Replace /><span class="label">標準字体に変換</span></button>
          </div>}
          {shown.map((p) => {
            const action = filter === 'confirmed'
              ? <button class="text-tool" onClick={() => confirm(p, false)}><RotateCcw /><span class="label">戻す</span></button>
              : p.level === 'flagged'
                ? <button class="text-tool" onClick={() => unflag(p.ref)}><BookmarkX /><span class="label">外す</span></button>
                : <ConfirmButton problem={p} />;
            if (p.overlap || p.misplaced) return (
              <JumpToPlace.Provider value={(at) => show(p, at)}>
                {p.overlap && <OverlapWarning issue={p.overlap}>{action}</OverlapWarning>}
                {p.misplaced && <MisplacedWarning issue={p.misplaced}>{action}</MisplacedWarning>}
              </JumpToPlace.Provider>
            );
            return (
              <div class="review-entry">
                <div class="review-row">
                  <button class="review-target" onClick={() => show(p)}>
                    <span class={p.blocksPrint ? 'error' : p.level}>{p.blocksPrint && '要修正 · '}{sections[p.section].title}</span>
                    <span>{p.message}</span><ChevronRight />
                  </button>
                  {action}
                </div>
                {filter === 'kanji' && p.kanji && <KanjiComparison issue={p.kanji} />}
              </div>
            );
          })}
        </div>
      </>}
    </Dialog>
  );
}

function relocate(problem: Problem, list: Problem[]) {
  const sameField = (p: Problem) => p.ref === problem.ref;
  const unchanged = list.findIndex((p) => sameField(p) && p.message === problem.message);
  const reworded = list.findIndex((p) => sameField(p) && category(p) === category(problem));
  return unchanged >= 0 ? unchanged : reworded;
}

interface StepProps {
  allProblems: Problem[];
  paper: Paper;
  place: ReviewPlace;
  visit: Visit;
  open: () => void;
  close: () => void;
  unflag: (ref: string) => void;
}

export function ReviewSteps({ allProblems, paper, place: { filter, current }, visit, open, close, unflag }: StepProps) {
  const confirm = useContext(ConfirmIssue);
  const list = listed(allProblems, paper, filter);
  const last = useRef(0);
  if (!current) return null;
  const at = relocate(current, list);
  if (at >= 0) last.current = at;
  const problem = list[at];
  const previous = list[(problem ? at : last.current) - 1];
  const next = list[problem ? at + 1 : last.current];
  return (
    <div class={`review-steps${filter === 'flagged' ? ' later' : ''}`} role="group" aria-label="入力チェックの項目">
      <button class="steps-list" title="一覧に戻る" onClick={open}>
        <ListChecks /><span>{categories[filter]}<small>{problem ? `${at + 1} / ${list.length}` : `残り${list.length}`}</small></span>
      </button>
      <p class={problem?.blocksPrint ? 'error' : ''} aria-live="polite">
        {problem ? <>{problem.blocksPrint && <CircleAlert />}{problem.message}</> : <><Check />{list.length ? 'この項目は解消しました。' : 'すべて確認しました。'}</>}
      </p>
      <div>
        {problem?.confirmKey && filter !== 'confirmed' && <IconButton label="確認済みにして次へ" onClick={() => {
          confirm(problem, true);
          if (next) visit(next);
        }}><Check /></IconButton>}
        {problem?.level === 'flagged' && <IconButton label="見直し済みにして次へ" onClick={() => {
          unflag(problem.ref);
          if (next) visit(next);
        }}><Check /></IconButton>}
        <IconButton label="前の項目" disabled={!previous} onClick={() => visit(previous)}><ArrowUp /></IconButton>
        <IconButton label="次の項目" disabled={!next} onClick={() => visit(next)}><ArrowDown /></IconButton>
        <IconButton label="チェックを終了" onClick={close}><X /></IconButton>
      </div>
    </div>
  );
}
