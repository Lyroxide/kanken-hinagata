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

export interface Passage {
  /** Marks carry their answers: 【カタカナ｜漢字】 is a 書き取り, ［漢字｜よみ］ a 読み. One line per paragraph. */
  body: string;
  /** e.g. 「幸田露伴「骨董」」; printed as 「（… より）」. */
  source: string;
}

export const choiceBoxes = ['goi', 'yojiKaki', 'yojiImi', 'tairui'] as const;
export type ChoiceBox = typeof choiceBoxes[number];
export const hasChoices = (name: string): name is ChoiceBox => choiceBoxes.some((box) => box === name);

interface ChoiceGroup<T, Extra = string> {
  items: T[];
  dummies: Extra[];
  /** Optional print order of field references, independent of the questions and answers. */
  order?: string[];
}

export interface Paper {
  version: 1;
  meta: Meta;
  /** ㈠ 1–20 音読み, 21–30 訓読み. */
  yomi: Question[];
  /** ㈡ 19 and 20 are 国字. */
  kaki: Question[];
  goi: ChoiceGroup<GoiItem>;
  yojiKaki: ChoiceGroup<YojiKakiItem>;
  /** ㈣ 問2. `seed` picks the default order of the box. */
  yojiImi: ChoiceGroup<YojiImiItem, YojiChoice> & { seed: number };
  jukujikun: Word[];
  onkun: OnkunItem[];
  /** ㈦ 1–5 対義語, 6–10 類義語. */
  tairui: ChoiceGroup<TairuiItem>;
  koji: Question[];
  passages: Passage[];
}

export const COUNTS = {
  yomi: 30,
  kaki: 20,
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
} as const;

const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));

export function emptyPaper(): Paper {
  const question = (): Question => ({ text: '', answer: '' });
  return {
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
}
