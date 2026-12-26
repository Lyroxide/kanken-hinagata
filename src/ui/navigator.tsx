import { ArrowRight, Check } from 'lucide-preact';
import { kanaNumbers, passageCounts, passageMarks } from '../model/answers.ts';
import type { Problem } from '../model/check.ts';
import { unconfirmedPlaces } from '../model/confirm.ts';
import { isFlagged } from '../model/flags.ts';
import type { Paper } from '../model/paper.ts';
import { dummiesOf } from '../model/table.ts';
import { withKeys } from './controls.tsx';
import type { Field } from './gaps.ts';
import type { Issues } from './issues.tsx';
import { questionsAt, tableAt } from './sections.ts';
import type { Focus, Position } from './sections.ts';

interface Cell {
  label: string;
  name: string;
  ref: string;
  answer?: number;
  unfinished: boolean;
  issues: Problem[];
  flagged?: boolean;
  kind?: 'choices' | 'yomi';
}

interface Props {
  paper: Paper;
  position: Position;
  selected: Focus | null;
  problems: Problem[];
  issues: Issues;
  gaps: Field[];
  next?: Field;
  jump: (ref: string, answer?: number) => void;
  fill: (gap: Field) => void;
}

function questionCells({ paper, position, problems, issues }: Props): Cell[] {
  const table = tableAt(position);
  if (!table) return [];
  const unfinished = new Set(problems.filter((p) => p.level === 'missing').map((p) => p.ref));
  const cells = questionsAt(position, paper).map((ref): Cell => {
    const i = Number(ref.split('.').at(-1));
    const label = table === 'onkun' ? kanaNumbers[i] : String(i + 1);
    return { ref, label, name: table === 'onkun' ? label : `${label}番`, unfinished: unfinished.has(ref),
      issues: issues.get(ref) ?? [], flagged: isFlagged(paper, ref) };
  });
  const dummies = dummiesOf(paper, table).map((_, i) => `${table}.dummies.${i}`);
  if (dummies.length) cells.push({
    ref: dummies[0], label: '選択肢', name: '答え以外の選択肢', kind: 'choices', unfinished: dummies.some((ref) => unfinished.has(ref)),
    issues: dummies.flatMap((ref) => issues.get(ref) ?? []),
  });
  return cells;
}

function markCells({ paper, position, issues }: Props): Cell[] {
  const marks = passageMarks(paper.passages);
  const places = new Map<string, Cell>();
  paper.passages.forEach((_, passage) => {
    const ref = `passages.${passage}`;
    marks.filter((mark) => mark.passage === passage).forEach(({ style, number, answer }, n) => {
      const field = `answer.${n}`;
      const about = (p: Problem) => p.answer === n || p.kanji?.field === field
        || !!p.overlap && unconfirmedPlaces(paper, p.overlap).some((place) => place.ref === ref && place.field === field);
      const label = style === 'kaki' ? String(number) : kanaNumbers[number - 1] ?? String(number);
      places.set(style + number, { ref, label, answer: n, unfinished: !answer.trim(), issues: (issues.get(ref) ?? []).filter(about),
        name: `文章${String.fromCharCode(65 + passage)}の${style === 'kaki' ? '書き取り' : '読み'}${label}` });
    });
  });
  const { writing, reading } = passageCounts(paper, marks);
  const list = (style: 'kaki' | 'yomi', count: number) => Array.from({ length: count }, (_, i): Cell => {
    const label = style === 'kaki' ? String(i + 1) : kanaNumbers[i] ?? String(i + 1);
    return places.get(style + (i + 1)) ?? { ref: `passages.${position.tab}`, label, unfinished: true, issues: [],
      name: `${style === 'kaki' ? '書き取り' : '読み'}${label}（傍線なし）` };
  });
  return [...list('kaki', writing), ...list('yomi', reading).map((cell, i) => i ? cell : { ...cell, kind: 'yomi' as const })];
}

const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -10, ArrowDown: 10 };

function moveFocus(e: KeyboardEvent) {
  const step = steps[e.key];
  if (!step || !(e.currentTarget instanceof HTMLElement)) return;
  const cells = [...e.currentTarget.querySelectorAll('button')];
  e.preventDefault();
  cells[cells.findIndex((cell) => cell === document.activeElement) + step]?.focus();
}

export function Navigator(props: Props) {
  const { position, selected, gaps, next, jump, fill } = props;
  const cells = position.section === 'passages' ? markCells(props) : questionCells(props);
  if (!cells.length) return null;
  const isCurrent = ({ ref, answer, kind }: Cell) => !!selected && (kind === 'choices' ? selected.ref.startsWith(ref.replace(/\d+$/, ''))
    : ref === selected.ref && (position.section !== 'passages' || (answer !== undefined && answer === selected.answer)));
  const entry = Math.max(0, cells.findIndex(isCurrent));
  return (
    <div class="navigator">
      <div>
        <nav aria-label="問題一覧" onKeyDown={moveFocus}>
          {cells.map((cell, i) => {
            const { ref, answer, label, name, unfinished, issues, flagged, kind } = cell;
            const blocked = issues.some((p) => p.blocksPrint);
            const states = [unfinished ? '未入力' : '入力済み', blocked ? '印刷できない項目があります' : issues.length > 0 && '確認する項目があります',
              flagged && 'あとで見直す'].filter(Boolean);
            return <button type="button" tabIndex={i === entry ? 0 : -1} aria-current={isCurrent(cell) ? 'true' : undefined}
              aria-label={[name, ...states].join('、')} title={[`${name}　${states.join('・')}`, ...issues.map((p) => p.message)].join('\n')}
              class={['cell', kind, unfinished && 'unfinished', blocked ? 'blocked' : issues.length > 0 && 'warned', flagged && 'flagged'].filter(Boolean).join(' ')}
              onClick={() => {
                const gap = answer === undefined && gaps.find((gap) => gap.ref === ref);
                if (gap) fill(gap);
                else jump(ref, answer);
              }}>{label}</button>;
          })}
        </nav>
        {next ? <button type="button" class="button next-gap" aria-label="次の未入力へ" data-tip={withKeys('次の未入力へ', 'Ctrl+Enter')} onClick={() => fill(next)}>
          <span class="label">次の未入力</span><ArrowRight />
        </button> : <span class="all-filled"><Check /><span>入力完了</span></span>}
      </div>
    </div>
  );
}
