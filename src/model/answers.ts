import { yojiBlank } from './choices.ts';
import { alternatives, parseMarkup } from './markup.ts';
import type { MarkStyle } from './markup.ts';
import type { Paper, Passage } from './paper.ts';
import { COUNTS, passageKakiCount } from './paper.ts';

export const kanaNumbers = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン';

export interface PassageMark {
  passage: number;
  start: number;
  end: number;
  style: MarkStyle;
  number: number;
  text: string;
  answer: string;
}

export function passageMarks(passages: Passage[]): PassageMark[] {
  const count = { kaki: 0, yomi: 0 };
  return passages.flatMap(({ body }, passage) =>
    parseMarkup(body).flatMap((s) =>
      s.kind === 'mark'
        ? [{ passage, start: s.start, end: s.end, style: s.style, number: ++count[s.style], text: s.text, answer: s.answer }]
        : [],
    ),
  );
}

export function passageCounts(paper: Paper, marks = passageMarks(paper.passages)) {
  const n = marks.filter((m) => m.style === 'kaki').length;
  const writing = Math.max(passageKakiCount(paper), n);
  const reading = Math.max(COUNTS.passageYomi, marks.length - n);
  return { writing, reading, points: writing * 2 + reading };
}

export type Answers = string[][];

export interface AnswerSheet {
  yomi: Answers;
  kaki: Answers;
  goi: Answers;
  yojiKaki: Answers;
  yojiImi: Answers;
  jukujikun: Answers;
  onkun: Answers;
  tairui: Answers;
  koji: Answers;
  passageKaki: Answers;
  passageYomi: Answers;
  hyogai: Answers;
  kyotsu: Answers;
  goji: { wrong: Answers; right: Answers };
}

export function answerSheet(paper: Paper): AnswerSheet {
  const marks = passageMarks(paper.passages);
  const marked = (style: MarkStyle) => marks.filter((m) => m.style === style).map((m) => alternatives(m.answer));
  const answer = (q: { answer: string }) => alternatives(q.answer);
  const reading = (q: { reading: string }) => alternatives(q.reading);
  return {
    yomi: paper.yomi.map(answer),
    kaki: paper.kaki.map(answer),
    goi: paper.goi.items.map(answer),
    yojiKaki: paper.yojiKaki.items.map((item, i) => yojiBlank(item, i).answers),
    yojiImi: paper.yojiImi.items.map(reading),
    jukujikun: paper.jukujikun.map(reading),
    onkun: paper.onkun.flatMap(({ on, kun }) => [alternatives(on), alternatives(kun)]),
    tairui: paper.tairui.items.map(answer),
    koji: paper.koji.map(answer),
    passageKaki: marked('kaki'),
    passageYomi: marked('yomi'),
    hyogai: (paper.hyogai ?? []).map(answer),
    kyotsu: (paper.kyotsu?.items ?? []).map(answer),
    goji: {
      wrong: (paper.goji ?? []).map(({ wrong }) => alternatives(wrong)),
      right: (paper.goji ?? []).map(({ right }) => alternatives(right)),
    },
  };
}
