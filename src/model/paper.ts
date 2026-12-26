import type { SentenceWithBlank } from './markup.ts';

/** A sentence with one marked part. `text` marks it as ［漢字］ or 【カタカナ】 (see markup.ts). */
export interface Question {
  text: string;
  /** Alternatives separated by ／. */
  answer: string;
}

export interface Meta {
  /** Small line above the title, e.g. 「２０２６年度」. */
  edition: string;
  /** e.g. 「第１回 ○○模試」. 「試験問題」/「標準解答」 is appended when printed. */
  title: string;
  /** Printed after 「検定日」. Empty: 「　年　月　日」 is left to fill in by hand. */
  date: string;
  author: string;
  /** Printed at the bottom of the title column, e.g. 「〔不許複製〕」. */
  note: string;
}

export interface GoiItem {
  meaning: string;
  answer: string;
  /** Printed in the box of choices. */
  reading: string;
}

export interface YojiKakiItem {
  /** The whole 四字熟語; alternatives separated by ／. Questions 1–5 blank the first two kanji, 6–10 the last two. */
  word: string;
  /** Reading of the blanked half, printed in the box. */
  reading: string;
}

export type Half = 'first' | 'last';

export interface YojiChoice {
  word: string;
  /** Which half is underlined in the box. */
  half: Half;
}

export interface YojiImiItem extends YojiChoice {
  meaning: string;
  /** Reading of the underlined half: the answer. */
  reading: string;
}

export interface Word {
  word: string;
  reading: string;
}

export interface OnkunItem {
  jukugo: string;
  on: string;
  /** Printed with its okurigana, e.g. 「懿しい」. */
  kunWord: string;
  /** Without the okurigana, e.g. 「うるわ」. */
  kun: string;
}

export interface TairuiItem {
  word: string;
  answer: string;
  /** Printed in the box of choices. */
  reading: string;
}

export interface KyotsuItem {
  first: SentenceWithBlank;
  second: SentenceWithBlank;
  answer: string;
  reading: string;
}

export interface GojiItem {
  text: string;
  wrong: string;
  right: string;
}

export interface Passage {
  /** Marks carry their answers: 【カタカナ｜漢字】 is a 書き取り, ［漢字｜よみ］ a 読み. One line per paragraph. */
  body: string;
  /** e.g. 「幸田露伴「骨董」」; printed as 「（… より）」. */
  source: string;
}

export const choiceBoxes = ['goi', 'yojiKaki', 'yojiImi', 'tairui'] as const;
const jun1ChoiceBoxes = ['kyotsu', 'yojiKaki', 'yojiImi', 'tairui'] as const;
export type ChoiceBox = typeof choiceBoxes[number] | typeof jun1ChoiceBoxes[number];
export const hasChoices = (name: string): name is ChoiceBox => [...choiceBoxes, ...jun1ChoiceBoxes].some((box) => box === name);

interface ChoiceGroup<T, Extra = string> {
  items: T[];
  dummies: Extra[];
  /** Optional print order of field references, independent of the questions and answers. */
  order?: string[];
}

export type Level = '1' | 'jun1';

export type ConfirmKey = string;

export interface Paper {
  version: 1;
  level?: 'jun1';
  meta: Meta;
  /** ㈠ 1–20 音読み, 21–30 訓読み. */
  yomi: Question[];
  kaki: Question[];
  goi: ChoiceGroup<GoiItem>;
  yojiKaki: ChoiceGroup<YojiKakiItem>;
  yojiImi: ChoiceGroup<YojiImiItem, YojiChoice> & { seed: number };
  jukujikun: Word[];
  onkun: OnkunItem[];
  tairui: ChoiceGroup<TairuiItem>;
  koji: Question[];
  passages: Passage[];
  hyogai?: Question[];
  kyotsu?: ChoiceGroup<KyotsuItem>;
  goji?: GojiItem[];
  confirmed?: ConfirmKey[];
  flagged?: string[];
}

export interface Jun1Paper extends Paper {
  level: 'jun1';
  goi: ChoiceGroup<never, never>;
  jukujikun: never[];
  hyogai: Question[];
  kyotsu: ChoiceGroup<KyotsuItem>;
  goji: GojiItem[];
}

export const isJun1 = (paper: Paper): paper is Jun1Paper => paper.level === 'jun1';
export const levelNames: Record<Level, string> = { 1: '一級', jun1: '準一級' };
export const levelOf = (paper: Paper): Level => paper.level ?? '1';
export const levelName = (paper: Paper) => levelNames[levelOf(paper)];
export const defaultTitle = (paper: Paper) => `漢検${levelName(paper)}模試`;
export const choiceBoxesOf = (paper: Paper): readonly ChoiceBox[] => isJun1(paper) ? jun1ChoiceBoxes : choiceBoxes;

export const COUNTS = {
  yomi: 30,
  kaki: 20,
  kokuji: 2,
  goi: 5,
  goiDummies: 3,
  yojiKaki: 10,
  yojiImi: 5,
  yojiImiDummies: 3,
  jukujikun: 10,
  onkun: 5,
  tairui: 10,
  koji: 10,
  passageKaki: 10,
  passageYomi: 10,
  hyogai: 10,
  kyotsu: 5,
  kyotsuDummies: 3,
  goji: 5,
  jun1PassageKaki: 5,
} as const;

export const MAX_PASSAGES = 6;

export const mainKakiCount = (paper: Paper) => isJun1(paper) ? COUNTS.kaki : COUNTS.kaki - COUNTS.kokuji;

export const passageKakiCount = (paper: Paper) => isJun1(paper) ? COUNTS.jun1PassageKaki : COUNTS.passageKaki;

const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));

export function emptyPaper(level?: '1'): Paper;
export function emptyPaper(level: 'jun1'): Jun1Paper;
export function emptyPaper(level?: Level): Paper;
export function emptyPaper(level: Level = '1'): Paper {
  const question = (): Question => ({ text: '', answer: '' });
  const paper: Paper = {
    version: 1,
    meta: { edition: '', title: '', date: '', author: '', note: '〔不許複製〕' },
    yomi: times(COUNTS.yomi, question),
    kaki: times(COUNTS.kaki, question),
    goi: { items: times(COUNTS.goi, () => ({ meaning: '', answer: '', reading: '' })), dummies: times(COUNTS.goiDummies, () => '') },
    yojiKaki: { items: times(COUNTS.yojiKaki, () => ({ word: '', reading: '' })), dummies: [] },
    yojiImi: {
      items: times(COUNTS.yojiImi, () => ({ meaning: '', word: '', half: 'first', reading: '' })),
      dummies: times(COUNTS.yojiImiDummies, () => ({ word: '', half: 'first' })),
      seed: 0,
    },
    jukujikun: times(COUNTS.jukujikun, () => ({ word: '', reading: '' })),
    onkun: times(COUNTS.onkun, () => ({ jukugo: '', on: '', kunWord: '', kun: '' })),
    tairui: { items: times(COUNTS.tairui, () => ({ word: '', answer: '', reading: '' })), dummies: [] },
    koji: times(COUNTS.koji, question),
    passages: times(3, () => ({ body: '', source: '' })),
  };
  if (level === '1') return paper;
  const { version, ...sections } = paper;
  return {
    version,
    level,
    ...sections,
    goi: { items: [], dummies: [] },
    jukujikun: [],
    passages: paper.passages.slice(0, 2),
    hyogai: times(COUNTS.hyogai, question),
    kyotsu: {
      items: times(COUNTS.kyotsu, () => ({ first: '', second: '', answer: '', reading: '' })),
      dummies: times(COUNTS.kyotsuDummies, () => ''),
    },
    goji: times(COUNTS.goji, () => ({ text: '', wrong: '', right: '' })),
  };
}
