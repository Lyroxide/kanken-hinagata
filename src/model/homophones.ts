import { parseQuestion } from './markup.ts';
import type { Place } from './overlaps.ts';
import { mainKakiCount } from './paper.ts';
import type { Paper } from './paper.ts';

export interface Run {
  start: number;
  end: number;
}

export type Misplaced = { message: string; places: Place[] } & ({ kind: 'apart'; reading: string } | { kind: 'early' });

export interface Regrouping {
  destination: Run;
  newIndexOf: (oldIndex: number) => number;
}

export const lengthOf = ({ start, end }: Run) => end - start + 1;
export const includes = ({ start, end }: Run, i: number) => start <= i && i <= end;

const readingsOf = (prompts: string[]) => prompts.map((text) => {
  const marked = parseQuestion(text, 'kaki').filter((part) => part.kind === 'mark');
  const readings = new Set(marked.map((part) => part.text.trim().normalize('NFKC')));
  const [kana] = readings;
  return readings.size === 1 && /^[ァ-ヺー]+$/.test(kana) ? kana : undefined;
});

function runsOf(readings: (string | undefined)[]): Run[] {
  const runs: Run[] = [];
  for (let start = 0; start < readings.length;) {
    let end = start;
    while (readings[start] && readings[end + 1] === readings[start]) end++;
    if (readings[start]) runs.push({ start, end });
    start = end + 1;
  }
  return runs;
}

export const homophones = (prompts: string[]): Run[] => runsOf(readingsOf(prompts)).filter((run) => lengthOf(run) > 1);

const mainPrompts = (paper: Paper) => paper.kaki.slice(0, mainKakiCount(paper)).map(({ text }) => text);

function splitByGroup(prompts: string[]) {
  const groups = homophones(prompts);
  const rows = prompts.map((_, i) => i);
  const isGrouped = (i: number) => groups.some((group) => includes(group, i));
  return { groups, grouped: rows.filter(isGrouped), ungrouped: rows.filter((i) => !isGrouped(i)) };
}

export function scatteredHomophones(paper: Paper): { reading: string; rows: number[] }[] {
  const readings = readingsOf(mainPrompts(paper));
  const runs = runsOf(readings).map(({ start }) => readings[start]!);
  const scattered = new Set(runs.filter((reading, i) => runs.indexOf(reading) < i));
  return [...scattered].map((reading) => ({ reading, rows: readings.flatMap((other, i) => other === reading ? [i] : []) }));
}

export function groupsBeforeOtherQuestions(paper: Paper): Run[] {
  const prompts = mainPrompts(paper);
  const { groups, ungrouped } = splitByGroup(prompts);
  const lastOtherQuestion = ungrouped.findLast((i) => prompts[i].trim()) ?? -1;
  return groups.filter(({ end }) => end < lastOtherQuestion);
}

export function checkHomophones(paper: Paper): Misplaced[] {
  const place = (i: number, label: string): Place => {
    const parts = parseQuestion(paper.kaki[i].text, 'kaki');
    const mark = parts.findIndex((part) => part.kind === 'mark');
    const start = parts.slice(0, mark).reduce((sum, { text }) => sum + text.length, 0);
    return { ref: `kaki.${i}`, field: 'text', label, start, end: start + parts[mark].text.length };
  };
  const apart = scatteredHomophones(paper).map(({ reading, rows }): Misplaced => ({
    kind: 'apart', reading, message: `同音「${reading}」の書き取りが離れています`, places: rows.map((i) => place(i, `${i + 1}番`)),
  }));
  const early = groupsBeforeOtherQuestions(paper).map(({ start, end }) => place(start, `${start + 1}〜${end + 1}番`));
  return early.length ? [...apart, { kind: 'early', message: '書き取りの同音が末尾にありません', places: early }] : apart;
}

function regroup(before: number[], together: number[], after: number[] = []): Regrouping {
  const order = [...before, ...together, ...after];
  return {
    destination: { start: before.length, end: before.length + together.length - 1 },
    newIndexOf: (i) => i < order.length ? order.indexOf(i) : i,
  };
}

const lastLongest = (runs: Run[]) => runs.reduce((longest, run) => lengthOf(run) >= lengthOf(longest) ? run : longest);

export function gatherHomophones(paper: Paper, reading: string): Regrouping | undefined {
  const prompts = mainPrompts(paper);
  const readings = readingsOf(prompts);
  const runs = runsOf(readings).filter(({ start }) => readings[start] === reading);
  if (runs.length < 2) return;
  const rows = readings.map((_, i) => i);
  const members = rows.filter((i) => readings[i] === reading);
  const others = rows.filter((i) => readings[i] !== reading);
  const ungroupedOthers = splitByGroup(prompts).ungrouped.filter((i) => readings[i] !== reading);
  const longest = lastLongest(runs);
  const atLongestRun = others.filter((i) => i < longest.start).length;
  const beforeClosingGroups = others.indexOf(ungroupedOthers.at(-1) ?? -1) + 1;
  const wouldBeEarly = ungroupedOthers.some((i) => i > longest.end && prompts[i].trim());
  const at = wouldBeEarly ? beforeClosingGroups : atLongestRun;
  return regroup(others.slice(0, at), members, others.slice(at));
}

export function moveGroupsToEnd(paper: Paper): Regrouping | undefined {
  if (!groupsBeforeOtherQuestions(paper).length) return;
  const { grouped, ungrouped } = splitByGroup(mainPrompts(paper));
  return regroup(ungrouped, grouped);
}
