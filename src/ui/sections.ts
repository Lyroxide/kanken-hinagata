import { createContext } from 'preact';
import { kanaNumbers } from '../model/answers.ts';
import { sectionFor } from '../model/check.ts';
import type { Section } from '../model/check.ts';
import { fieldName } from '../model/kanji.ts';
import { isJun1, levelOf, mainKakiCount } from '../model/paper.ts';
import type { Level, Paper } from '../model/paper.ts';
import { questionRefs, rowRef, rowsOf } from '../model/table.ts';
import type { Table } from '../model/table.ts';

export const sections = {
  meta: { title: '基本情報', points: 0 },
  yomi: { title: '読み', points: 30 },
  hyogai: { title: '表外の読み', points: 10 },
  kaki: { title: '書き取り', points: 40 },
  goi: { title: '語選択', points: 10 },
  goji: { title: '誤字訂正', points: 10 },
  yoji: { title: '四字熟語', points: 30 },
  jukujikun: { title: '熟字訓・当て字', points: 10 },
  onkun: { title: '音読み・訓読み', points: 10 },
  kyotsu: { title: '共通の漢字', points: 10 },
  tairui: { title: '対義語・類義語', points: 20 },
  koji: { title: '故事・成語・諺', points: 20 },
  passages: { title: '文章題', points: 30 },
} satisfies Record<Section, { title: string; points: number }>;

const PAGES: Record<Level, [Section[], Section[]]> = {
  1: [['yomi', 'kaki', 'goi', 'yoji'], ['jukujikun', 'onkun', 'tairui', 'koji', 'passages']],
  jun1: [['yomi', 'hyogai', 'onkun', 'kyotsu', 'kaki'], ['goji', 'yoji', 'tairui', 'koji', 'passages']],
};
export const PaperLevel = createContext<Level>('1');
export const sectionsOf = (paper: Paper): Section[] => PAGES[levelOf(paper)].flat();
export const numerals = '一二三四五六七八九十';
export const pageFor = (section: Section, paper: Paper) => PAGES[levelOf(paper)][1].includes(section) ? 1 : 0;

export interface Position {
  section: Section;
  tab: number;
}

export interface Focus {
  ref: string;
  field?: string;
  answer?: number;
}

export function tabSplit(name: Table, paper: Paper): number | undefined {
  if (name === 'yomi') return 20;
  if (name === 'kaki') return isJun1(paper) ? undefined : mainKakiCount(paper);
  return name === 'tairui' ? 5 : undefined;
}

export function locate(ref: string, paper: Paper): Position {
  const section = sectionFor(ref);
  const i = Number(ref.split('.').at(-1));
  if (section === 'passages') return { section, tab: i };
  const split = section === 'meta' || section === 'yoji' ? undefined : tabSplit(section, paper);
  const second = (split !== undefined && (i >= split || ref.includes('dummies'))) || ref.startsWith('yojiImi');
  return { section, tab: second ? 1 : 0 };
}

const tabsShareChoices = (section: Section) => section === 'tairui';

export function isShown(ref: string, position: Position, paper: Paper) {
  const { section, tab } = locate(ref, paper);
  return section === position.section && (tab === position.tab || (tabsShareChoices(section) && !ref.includes('items')));
}

export const tablesIn = (section: Section): Table[] =>
  section === 'yoji' ? ['yojiKaki', 'yojiImi'] : section === 'meta' || section === 'passages' ? [] : [section];

export const tableAt = ({ section, tab }: Position): Table | undefined => tablesIn(section)[section === 'yoji' ? tab : 0];

export function rowRange(name: Table, tab: number, paper: Paper) {
  const length = rowsOf(paper, name).length;
  const split = tabSplit(name, paper);
  return { from: tab && split ? split : 0, to: !tab && split ? split : length };
}

export function questionsAt(position: Position, paper: Paper): string[] {
  const name = tableAt(position);
  if (!name) return [];
  const { from, to } = rowRange(name, position.tab, paper);
  return Array.from({ length: to - from }, (_, i) => rowRef(name, from + i));
}

export const questionsIn = (paper: Paper) => questionRefs(paper, sectionsOf(paper).flatMap(tablesIn));

export function firstPosition(paper: Paper): Position {
  for (const table of sectionsOf(paper).flatMap(tablesIn)) {
    const i = rowsOf(paper, table).findIndex((row) =>
      Object.entries(row).some(([field, value]) => field !== 'half' && typeof value === 'string' && value.trim()));
    if (i >= 0) return locate(rowRef(table, i), paper);
  }
  const article = paper.passages.findIndex(({ body, source }) => body.trim() || source.trim());
  return article >= 0 ? { section: 'passages', tab: article } : { section: 'meta', tab: 0 };
}

export type Change = (edit: (paper: Paper) => void, field?: string) => void;

interface Tab {
  name: string;
  range?: string;
  about?: string;
}

const tabLabels: Partial<Record<Section, Tab[]>> = {
  yomi: [{ name: '音読み', range: '1〜20' }, { name: '訓読み', range: '21〜30' }],
  kaki: [{ name: '書き取り', range: '1〜18' }, { name: '国字', range: '19・20' }],
  yoji: [{ name: '問1', about: '書き取り' }, { name: '問2', about: '意味と読み' }],
  tairui: [{ name: '対義語', range: '1〜5' }, { name: '類義語', range: '6〜10' }],
};

export const tabsOf = (section: Section, paper: Paper) =>
  section === 'kaki' && isJun1(paper) ? undefined : tabLabels[section];

export const tabCount = (section: Section, paper: Paper) =>
  section === 'passages' ? paper.passages.length : tabsOf(section, paper)?.length ?? 1;

export function fieldLabel(ref: string) {
  const [name, kind, index] = ref.split('.');
  if (name === 'meta') return '基本情報';
  if (name === 'passages') return `文章${String.fromCharCode(65 + Number(kind))}`;
  if (kind === 'dummies') return '追加の選択肢';
  if (kind === 'order') return '選択肢の順番';
  if (name === 'onkun') return kanaNumbers[Number(kind)];
  const prefix = name === 'yojiKaki' ? '問1の' : name === 'yojiImi' ? '問2の' : '';
  return `${prefix}${Number(index ?? kind) + 1}番`;
}

export function placeLabel(ref: string) {
  const section = sectionFor(ref);
  return section === 'meta' ? fieldName(ref.split('.')[1]) : section === 'passages' ? fieldLabel(ref)
    : `${sections[section].title}　${fieldLabel(ref)}`;
}

export function nextPosition({ section, tab }: Position, paper: Paper): Position | undefined {
  if (tab + 1 < tabCount(section, paper)) return { section, tab: tab + 1 };
  const order: Section[] = ['meta', ...sectionsOf(paper)];
  const next = order[order.indexOf(section) + 1];
  return next && { section: next, tab: 0 };
}

export function positionLabel({ section, tab }: Position, paper: Paper) {
  if (section === 'passages') return fieldLabel(`passages.${tab}`);
  const { title } = sections[section];
  const { name, range } = tabsOf(section, paper)?.[tab] ?? {};
  if (!name) return title;
  return range ? `${name}（${range}）` : `${title} ${name}`;
}
