import { passageMarks } from '../model/answers.ts';
import type { Problem } from '../model/check.ts';
import { alternatives, BLANK, parseQuestion } from '../model/markup.ts';
import type { Paper } from '../model/paper.ts';
import { columnsOf, dummiesOf, rowRef, rowsOf } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { locate, sectionsOf, tablesIn } from './sections.ts';
import type { Focus, Position } from './sections.ts';

export interface Field {
  ref: string;
  field: string;
}

interface Filled extends Field {
  value: string;
}

const keyOf = ({ ref, field }: Field) => `${ref} ${field}`;

function fieldsOf(paper: Paper): Filled[] {
  const inTable = (name: Table): Filled[] => [
    ...rowsOf(paper, name).flatMap((row, i) => columnsOf(name, row).filter(([field]) => field !== 'half')
      .map(([field, value]) => ({ ref: rowRef(name, i), field, value }))),
    ...dummiesOf(paper, name).map((dummy, i) => ({
      ref: `${name}.dummies.${i}`,
      ...typeof dummy === 'string' ? { field: 'reading', value: dummy } : { field: 'word', value: dummy.word },
    })),
  ];
  const marks = passageMarks(paper.passages);
  return [
    { ref: 'meta.title', field: 'title', value: paper.meta.title },
    ...sectionsOf(paper).flatMap(tablesIn).flatMap(inTable),
    ...paper.passages.flatMap(({ body }, i) => [
      { ref: `passages.${i}`, field: 'body', value: body },
      ...marks.filter((mark) => mark.passage === i).map(({ answer }, n) => ({ ref: `passages.${i}`, field: `answer.${n}`, value: answer })),
    ]),
  ];
}

const groupOf = (ref: string) => ref.replace(/\.dummies\.\d+$/, '.dummies');

function lacksMark({ ref, field, value }: Filled) {
  const table = ref.split('.')[0];
  if (table === 'kyotsu') return (field === 'first' || field === 'second') && !value.match(BLANK);
  if (field !== 'text' || table === 'goji') return false;
  return !parseQuestion(value, table === 'kaki' || table === 'koji' ? 'kaki' : 'yomi').some((part) => part.kind === 'mark');
}

export function gapsOf(paper: Paper, unconfirmedProblems: Problem[]): Field[] {
  const missing = unconfirmedProblems.filter((p) => p.level === 'missing');
  const unfinished = new Set(missing.filter((p) => !p.missingMarks).map((p) => groupOf(p.ref)));
  const empty = fieldsOf(paper).filter((field) => unfinished.has(groupOf(field.ref)) && (!alternatives(field.value).length || lacksMark(field)));
  const needsMarks = missing.some((p) => p.missingMarks) && !empty.some(({ ref }) => ref.startsWith('passages.'));
  return needsMarks ? [...empty, { ref: `passages.${paper.passages.length - 1}`, field: 'body' }] : empty;
}

export function nextGap(paper: Paper, gaps: Field[], position: Position, selected: Focus | null): Field | undefined {
  const open = new Map(gaps.map((gap) => [keyOf(gap), gap]));
  const needsMarks = (field: Filled) => field.field === 'body' && !!field.value.trim() && open.has(keyOf(field));
  const inOrder = fieldsOf(paper);
  const fields = [...inOrder.filter((field) => !needsMarks(field)), ...inOrder.filter(needsMarks)];
  const shown = ({ ref }: Field) => {
    const { section, tab } = locate(ref, paper);
    return section === position.section && tab === position.tab;
  };
  const current = fields.findIndex(({ ref, field }) => ref === selected?.ref && field === selected.field);
  const sameQuestion = fields.findIndex(({ ref }) => ref === selected?.ref);
  const start = current >= 0 ? current + 1 : sameQuestion >= 0 ? sameQuestion : Math.max(0, fields.findIndex(shown));
  const next = [...fields.slice(start), ...fields.slice(0, start)].find((field) => open.has(keyOf(field)));
  return next && open.get(keyOf(next));
}
