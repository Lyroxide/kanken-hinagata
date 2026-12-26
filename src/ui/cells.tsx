import type { ComponentChildren } from 'preact';
import { isProse } from '../model/kanji.ts';
import { alternatives } from '../model/markup.ts';
import type { Paper } from '../model/paper.ts';
import { columnOf, columnsOf, headings, rowRef, rowsOf, setCell } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { ChoiceLabel } from './choice-order.tsx';
import { characterRect, MarkedField } from './marked-field.tsx';
import { useProseProps } from './prose.tsx';
import type { ProseKey } from './prose.tsx';
import type { Change } from './sections.ts';

interface Cell {
  field: string;
  hint?: string;
  answer?: number;
}

interface Column {
  width: string;
  cells: Cell[];
  heading?: string;
}

const column = (width: string, ...cells: Cell[]): Column => ({ width, cells });
const prose = (field: string, width = 'minmax(0, 2.7fr)') => column(width, { field });
const kana = (field: string, answer?: number, width = 'minmax(96px, 1fr)') => column(width, { field, hint: 'ひらがな', answer });
const kanji = (field: string, answer?: number, width = 'minmax(60px, .75fr)', hint = '漢字') => column(width, { field, hint, answer });
const single = (field: string, answer: number) => kanji(field, answer, '66px', '一字');

const layouts: Record<Table, Column[]> = {
  yomi: [prose('text'), kana('answer', 0)],
  hyogai: [prose('text'), kana('answer', 0)],
  kaki: [prose('text'), kanji('answer', 0, 'minmax(90px, 1fr)')],
  koji: [prose('text'), kanji('answer', 0, 'minmax(90px, 1fr)')],
  goi: [prose('meaning', 'minmax(0, 2fr)'), kanji('answer', 0), kana('reading')],
  yojiKaki: [kanji('word', 0, 'minmax(0, 1fr)', '漢字四字'), kana('reading', undefined, 'minmax(0, 1fr)')],
  yojiImi: [prose('meaning', 'minmax(0, 2fr)'), kanji('word', undefined, '80px', '漢字四字'), kana('reading', 0, 'minmax(104px, 1fr)')],
  jukujikun: [kanji('word', undefined, 'minmax(0, 1fr)'), kana('reading', 0, 'minmax(0, 1.3fr)')],
  onkun: [
    kanji('jukugo', undefined, 'minmax(0, .8fr)', '健勝'), kana('on', 0, 'minmax(0, 1.2fr)'),
    kanji('kunWord', undefined, 'minmax(0, 1fr)', '勝れる'), { ...kana('kun', 1, 'minmax(0, 1fr)'), heading: '訓読み' },
  ],
  tairui: [kanji('word', undefined, 'minmax(0, 1fr)'), kanji('answer', 0, 'minmax(0, 1fr)'), kana('reading', undefined, 'minmax(0, 1.4fr)')],
  kyotsu: [{ ...column('minmax(0, 2.7fr)', { field: 'first' }, { field: 'second' }), heading: '文' }, single('answer', 0), kana('reading')],
  goji: [prose('text'), single('wrong', 0), single('right', 1)],
};

const nameOf = (table: Table, field: string) => headings[table][columnOf(table, field)];

export const columnWidths = (name: Table) => layouts[name].map(({ width }) => width).join(' ');

export function ListHead({ name }: { name: Table }) {
  return <div class="list-head" aria-hidden="true">
    <div class="cells">{layouts[name].map(({ heading, cells }) => <span>{heading ?? nameOf(name, cells[0].field)}</span>)}</div>
  </div>;
}

export function Cells({ name, paper, change, i, printed }: {
  name: Table; paper: Paper; change: Change; i: number; printed?: ComponentChildren;
}) {
  const proseProps = useProseProps({ name, paper, change, i });
  const row = Object.fromEntries(columnsOf(name, rowsOf(paper, name)[i]));
  const drawn = printed ?? (name === 'yojiImi' && alternatives(row.word).length === 1 && <ChoiceLabel {...paper.yojiImi.items[i]} />);
  return <div class="cells">
    {layouts[name].map(({ cells }) => <div>{cells.map(({ field, hint, answer }) => {
      const label = `${i + 1}番の${nameOf(name, field)}`;
      if (isProse(field)) return <MarkedField {...proseProps(field as ProseKey)} label={label} floatingTools />;
      const overlay = field === 'word' && drawn;
      return <div class="cell-field">
        {overlay && <div class="printed" aria-hidden="true">{overlay}</div>}
        <input class="field" name={field} aria-label={label} data-answer={answer} value={row[field]} placeholder={hint}
          spellcheck={false} autoComplete="off" onInput={(e) => {
            const { value } = e.currentTarget;
            change((p) => setCell(p, name, i, field, value), rowRef(name, i) + field);
          }} />
      </div>;
    })}</div>)}
  </div>;
}

function onEdgeLine(field: HTMLInputElement | HTMLTextAreaElement, step: number) {
  const mirror = field.closest('.marked-field')?.querySelector('.mirror');
  const last = field.value.length - 1;
  const caret = step < 0 ? field.selectionStart! : field.selectionEnd!;
  if (!mirror || (step < 0 ? !caret : caret > last)) return true;
  const here = characterRect(mirror, caret);
  const edge = characterRect(mirror, step < 0 ? 0 : last);
  return !here || !edge || Math.abs(here.top - edge.top) < here.height / 2;
}

export function moveInColumn(e: KeyboardEvent, name: Table) {
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  const { target: field, currentTarget: list } = e;
  if (!step || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !(list instanceof Element)) return;
  const cells = layouts[name].find(({ cells }) => cells.some((cell) => cell.field === field.name))?.cells;
  if (!cells || !field.closest('.question-row') || !onEdgeLine(field, step)) return;
  e.preventDefault();
  const names = cells.map((cell) => `.question-row [name="${cell.field}"]`).join();
  const fields = [...list.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(names)];
  const next = fields[fields.indexOf(field) + step];
  if (!next) return;
  next.focus();
  if (next instanceof HTMLInputElement) next.select();
  else next.setSelectionRange(field.selectionEnd, field.selectionEnd);
}
