import { sectionFor } from '../model/check.ts';
import type { Section } from '../model/check.ts';
import type { Paper } from '../model/paper.ts';
import { headings, rowRef, rowsOf } from '../model/table.ts';
import type { Table } from '../model/table.ts';

export const sections = {
  meta: { title: '基本情報', points: 0 },
  yomi: { title: '読み', points: 30 },
  kaki: { title: '書き取り', points: 40 },
  goi: { title: '語選択', points: 10 },
  yoji: { title: '四字熟語', points: 30 },
  jukujikun: { title: '熟字訓・当て字', points: 10 },
  onkun: { title: '音読み・訓読み', points: 10 },
  tairui: { title: '対義語・類義語', points: 20 },
  koji: { title: '故事・成語・諺', points: 20 },
  passages: { title: '文章題', points: 30 },
} satisfies Record<Section, { title: string; points: number }>;

export const sectionKeys = Object.keys(sections) as Section[];
export const numerals = '一二三四五六七八九';
export const pageFor = (section: Section) => sectionKeys.indexOf(section) > 4 ? 1 : 0;

export interface Position {
  section: Section;
  tab: number;
}

export interface Focus {
  ref: string;
  answer?: number;
}

export function locate(ref: string): Position {
  const section = sectionFor(ref);
  const i = Number(ref.split('.').at(-1));
  if (section === 'passages') return { section, tab: i };
  const second = (section === 'yomi' && i >= 20) || (section === 'kaki' && i >= 18)
    || (section === 'tairui' && (i >= 5 || ref.includes('dummies'))) || ref.startsWith('yojiImi');
  return { section, tab: second ? 1 : 0 };
}

export function firstPosition(paper: Paper): Position {
  for (const table of Object.keys(headings) as Table[]) {
    const i = rowsOf(paper, table).findIndex((row) =>
      Object.entries(row).some(([field, value]) => field !== 'half' && typeof value === 'string' && value.trim()));
    if (i >= 0) return locate(rowRef(table, i));
  }
  const article = paper.passages.findIndex(({ body, source }) => body.trim() || source.trim());
  return article >= 0 ? { section: 'passages', tab: article } : { section: 'meta', tab: 0 };
}

export type Change = (edit: (paper: Paper) => void, field?: string) => void;

export const tabLabels: Partial<Record<Section, [string, string][]>> = {
  yomi: [['音読み', '1〜20'], ['訓読み', '21〜30']],
  kaki: [['書き取り', '1〜18'], ['国字', '19・20']],
  yoji: [['問1', '書き取り'], ['問2', '意味と読み']],
  tairui: [['対義語', '1〜5'], ['類義語', '6〜10']],
};

export function fieldLabel(ref: string) {
  const [name, kind, index] = ref.split('.');
  if (name === 'meta') return '基本情報';
  if (name === 'passages') return `文章${String.fromCharCode(65 + Number(kind))}`;
  if (kind === 'dummies') return '追加の選択肢';
  const prefix = name === 'yojiKaki' ? '問1の' : name === 'yojiImi' ? '問2の' : '';
  return `${prefix}${Number(index ?? kind) + 1}番`;
}
