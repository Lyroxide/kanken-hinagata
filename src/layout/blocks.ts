import { boxChoices, graphemes, yojiBlank } from '../model/choices.ts';
import { alternatives, parseQuestion } from '../model/markup.ts';
import type { Level, Paper } from '../model/paper.ts';
import { choiceBox } from './choice-box.ts';
import { numbered, questionBand } from './questions.ts';
import { gothic, mincho, Sheet } from './sheet.ts';
import { textCells } from './text.ts';

export function braceHomophones(
  s: Sheet, prompts: string[], columns: { first: number; last: number }[], { y, before }: { y: number; before: number },
) {
  const marks = prompts.map((text) => {
    const marked = parseQuestion(text, 'kaki').filter((part) => part.kind === 'mark');
    const readings = new Set(marked.map((part) => part.text.trim().normalize('NFKC')));
    const [kana] = readings;
    return readings.size === 1 && /^[ァ-ヺー]+$/.test(kana) ? kana : undefined;
  });
  for (let start = 0; start < marks.length;) {
    let end = start;
    while (marks[start] && marks[end + 1] === marks[start]) end++;
    if (end > start) brace(s, columns[end].last - 4.8, columns[start].first + before, y);
    start = end + 1;
  }
}

export function brace(s: Sheet, left: number, right: number, y: number) {
  const x = (left + right) / 2;
  s.add({
    kind: 'path', stroke: 0.58, d: [
      ['M', left, y + 2.4], ['C', left, y + 1, left + 1, y, left + 2.4, y],
      ['L', x - 2.4, y], ['C', x - 1, y, x - 0.55, y - 0.75, x, y - 2.1],
      ['C', x + 0.55, y - 0.75, x + 1, y, x + 2.4, y],
      ['L', right - 2.4, y], ['C', right - 1, y, right, y + 1, right, y + 2.4],
    ],
  });
}

export function twoRowWord(s: Sheet, ref: string, word: string, x: number, y: number) {
  const size = Math.max(11, Math.min(15.5, 74 / Math.max(1, graphemes(word).length)));
  const cells = textCells(word, mincho(size), s.fonts);
  s.fit(ref, cells, x, y, { height: 64, pitch: (cells.length === 2 ? 24.21 : 15.72) / 15.5 });
  s.hit(ref, x - 11, y - 14, 22, 82);
}

export function onkunWord(s: Sheet, ref: string, text: string, x: number, y: number, height: number) {
  const words = alternatives(text);
  if (words.length <= 1) {
    s.fit(ref, textCells(text, mincho(15.4), s.fonts), x, y, { height, pitch: 1.022 });
    return;
  }
  const step = 21 / words.length;
  const sx = 0.93 * step / 15;
  if (sx < 0.6) s.flag(ref);
  words.forEach((word, i) => {
    const column = x + ((words.length - 1) / 2 - i) * step;
    s.fit(ref, textCells(word, { ...mincho(15), sx }, s.fonts), column, y, { height, pitch: 1.014 });
  });
}

type BlankRow = { open: number; close: number; number: number; word: number; hit: number };

interface IdiomPlaces {
  section: number;
  heading: { x: number; y: number };
  lead: { x: number[]; y: number };
  tags: { x: number[]; top: number; bottom: number; text: number };
  points: { x: number[]; y: number; lead?: number };
  writing: { x: number[]; y: number };
  rule: { left: number; right: number; y: number };
  blanks: { x: number[]; step: number; numberDx: number; rows: BlankRow[] };
  reading: { x: number[]; y: number };
  meanings: { right: number; step: number; baseline: number; y: number; hit: number };
}

const IDIOMS: Record<Level, IdiomPlaces> = {
  1: {
    section: 4, heading: { x: 632.08, y: 488.15 }, lead: { x: [632.08, 620.2], y: 495.16 },
    tags: { x: [595.67, 343.87], top: 483.64, bottom: 504.82, text: 485.02 }, points: { x: [632.5, 582.9, 330.6], y: 675.4 },
    writing: { x: [582.56, 570.59], y: 494.75 }, rule: { left: 428.56, right: 557.2, y: 581.3 },
    blanks: {
      x: [544.94, 544.94], step: 25.785, numberDx: 0,
      rows: [
        { open: 481.16, close: 520.53, number: 514.18, word: 530.41, hit: 479 },
        { open: 622.25, close: 661.61, number: 655.27, word: 597.19, hit: 585 },
      ],
    },
    reading: { x: [330.68, 318.84, 306.95], y: 494.81 },
    meanings: { right: 282.33, step: 22.895, baseline: 487.33, y: 490.85, hit: 477 },
  },
  jun1: {
    section: 7, heading: { x: 604.43, y: 63.06 }, lead: { x: [603.78, 592.05], y: 68.4 },
    tags: { x: [567.37, 315.57], top: 57.44, bottom: 78.62, text: 58.68 }, points: { x: [604.2, 555.1, 302.9], y: 248.62, lead: 7.85 },
    writing: { x: [554.1, 542.4], y: 68.36 }, rule: { left: 400.26, right: 528.9, y: 155.1 },
    blanks: {
      x: [516.64, 516.36], step: 25.785, numberDx: 0.1,
      rows: [
        { open: 56.06, close: 94.2, number: 87.9, word: 104.08, hit: 53 },
        { open: 196.55, close: 234.96, number: 228.65, word: 171.3, hit: 159 },
      ],
    },
    reading: { x: [302.38, 290.54, 278.65], y: 68.4 },
    meanings: { right: 254.25, step: 23.04, baseline: 60.85, y: 64.3, hit: 50.8 },
  },
};

export function idioms(s: Sheet, paper: Paper) {
  const { section, heading, lead, tags, points, writing, rule, blanks, reading, meanings } = IDIOMS[s.level];
  s.section(section, heading.x, heading.y);
  s.instruction('次の[問１]と[問２]の四字熟語について', lead.x[0], lead.y);
  s.instruction('答えよ。', lead.x[1], lead.y);
  s.points(points.x[0], points.y, 30);
  for (const [i, x] of tags.x.entries()) {
    s.box(x - 5.61, tags.top, x + 5.61, tags.bottom, 0.5);
    s.vertical(i ? '問２' : '問１', gothic(9.3), x, tags.text, 9.905);
  }
  s.instruction('次の四字熟語の（1〜10）に入る適切な', writing.x[0], writing.y);
  s.instruction('語を後の□から選び*漢字二字*で記せ。', writing.x[1], writing.y);
  s.points(points.x[1], points.y, 20, '2×10', points.lead);
  s.rule(rule.left, rule.y, rule.right, rule.y, 0.66);
  paper.yojiKaki.items.forEach((item, i) => {
    const row = i < 5 ? 0 : 1;
    const { open, close, number, word, hit } = blanks.rows[row];
    const x = blanks.x[row] - blanks.step * (i % 5);
    const ref = `yojiKaki.items.${i}`;
    const { shown } = yojiBlank(item, i);
    s.vertical('（', mincho(15.62), x, open);
    s.vertical('）', mincho(15.62), x, close);
    numbered(s, i + 1, x + blanks.numberDx, number, 13);
    s.fit(ref, textCells(shown, mincho(15.4), s.fonts), x, word, { height: 31.3, pitch: 1.022 });
    s.hit(ref, x - 12, hit, 24, 95);
  });
  choiceBox(s, 'yojiKaki', boxChoices(paper, 'yojiKaki'));

  s.instruction('次の1〜5の*解説・意味*にあてはまる', reading.x[0], reading.y);
  s.instruction('四字熟語を後の□から選び、その*傍*', reading.x[1], reading.y);
  s.instruction('*線部分だけの読み*を*ひらがな*で記せ。', reading.x[2], reading.y);
  s.points(points.x[2], points.y, 10, '2×5', points.lead);
  questionBand(s, 'yojiImi.items', paper.yojiImi.items.map(({ meaning }) => meaning), {
    ...meanings, lastEmOffset: 183.7, hit: { top: meanings.hit, width: 22, height: 209 },
  });
  choiceBox(s, 'yojiImi', boxChoices(paper, 'yojiImi'));
}
