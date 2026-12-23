import { passageCounts, passageMarks } from '../model/answers.ts';
import { boxChoices, graphemes } from '../model/choices.ts';
import { alternatives } from '../model/markup.ts';
import type { Paper } from '../model/paper.ts';
import type { Fonts, Page } from './display.ts';
import { passages } from './passages.ts';
import { choiceBox } from './choice-box.ts';
import { numbered, questionBand } from './questions.ts';
import { gothic, kanaNumbers, mincho, Sheet } from './sheet.ts';
import { textCells } from './text.ts';

export function layoutQuestionPage2(paper: Paper, fonts: Fonts): Page {
  const s = new Sheet(fonts);
  s.questionMargin(2);
  s.box(886.9, 128.4, 910.65, 474.6, 0.64);
  s.vertical('解答欄を間違えないよう設問番号を確認してください。', gothic(12.4), 898.95, 140.58, 13.18);
  for (const y of [258.5, 473.5]) s.rule(533.5, y, 877.8, y, 0.62);

  s.section(5, 869.35, 62.65);
  s.instruction('次の*熟字訓・当て字*の*読み*を記せ。', 869.15, 67.97, 9.918, 9.2);
  s.points(869, 249.16, 10, '1×10');
  s.rule(736.8, 152.35, 855.4, 152.35, 0.62);
  paper.jukujikun.forEach(({ word }, i) => {
    const x = 844.17 - 23.825 * (i % 5);
    numbered(s, i + 1, x, i < 5 ? 76.56 : 167.17);
    twoRowWord(s, `jukujikun.${i}`, word, x, i < 5 ? 81.2 : 172.35);
  });
  onkun(s, paper);
  synonyms(s, paper);
  proverbs(s, paper);

  const { writing, reading, points } = passageCounts(passageMarks(paper.passages));
  const last = kanaNumbers[reading - 1] ?? String(reading);
  s.section(9, 491.7, 62.65);
  s.instruction(`文章中の傍線（1〜${writing}）の*カタカナ*を*漢字*に直し、波線（ア〜${last}）の*漢字*の*読み*を*ひらがな*で記せ。`,
    492.09, 68.28, 9.892, 9.2);
  s.points(492.4, 678.26, points, `2×${writing}`, `1×${reading}`);
  passages(s, paper.passages);
  s.rule(21.49, 532.09, 21.49, 570.03, 0.35);
  s.vertical('おわり', mincho(11.39), 21.49, 584.17, 16.24);
  s.rule(21.49, 641.82, 21.49, 679.76, 0.35);
  return s.page;
}

function twoRowWord(s: Sheet, ref: string, word: string, x: number, y: number) {
  const size = Math.max(11, Math.min(15.5, 74 / Math.max(1, graphemes(word).length)));
  const cells = textCells(word, mincho(size), s.fonts);
  s.fit(ref, cells, x, y, { height: 64, pitch: (cells.length === 2 ? 24.21 : 15.72) / 15.5 });
  s.hit(ref, x - 11, y - 14, 22, 82);
}

function onkun(s: Sheet, paper: Paper) {
  s.section(6, 717.35, 62.65);
  s.instruction('次の*熟語*の*読み*（*音読み*）と、その*語義*', 717.15, 67.97, 9.918, 9.2);
  s.instruction('にふさわしい*訓読み*', 705.57, 68.24, 10.53, 9.2);
  s.instruction('を（送りがなに注', 705.57, 162.17, 9.93, 9.2);
  s.instruction('意して）*ひらがな*で記せ。', 693.27, 67.97, 9.93, 9.2);
  s.points(717, 249.16, 10, '1×10');
  const example = 668.19;
  s.vertical('〈例〉', mincho(9.2), example, 62.72);
  s.vertical('健勝', mincho(10.5), example, 91.72, 11.32);
  s.rule(example, 115.34, example, 130.46, 0.6, [0.8, 1.4]);
  s.vertical('勝れる', mincho(10.5), example, 132.89, 11.32);
  s.rule(example, 172.16, example, 182.45, 0.45);
  s.add({ kind: 'path', stroke: 0.45, d: [['M', example - 1.83, 177.98], ['L', example, 182.45], ['L', example + 1.83, 177.98]] });
  s.box(654.97, 189.03, 681.4, 249.77, 0.38);
  s.rule(example, 189.03, example, 249.77, 0.38);
  s.vertical('けんしょう', mincho(9.5), example + 6.6, 195.41, 9.81);
  s.vertical('すぐ', mincho(9.5), example - 6.6, 200.11, 29.44);
  paper.onkun.forEach(({ jukugo, kunWord }, i) => {
    const x = 636.91 - 23.76 * i;
    const ref = `onkun.${i}`;
    s.vertical(kanaNumbers[i], mincho(10), x, 67.29);
    numbered(s, i * 2 + 1, x, 90.72);
    numbered(s, i * 2 + 2, x, 172.97);
    onkunWord(s, ref, jukugo, x, 101.26, 31.3);
    s.rule(x, 133.6, x, 161.75, 0.63, [1.13, 1.62]);
    onkunWord(s, ref, kunWord, x, 182.89, 65);
    s.hit(ref, x - 11, 65, 22, 185);
  });
}

function onkunWord(s: Sheet, ref: string, text: string, x: number, y: number, height: number) {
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

function synonyms(s: Sheet, paper: Paper) {
  s.section(7, 869.35, 277.77);
  s.instruction('次の1〜5の*対義語*、', 869, 283.1, 9.4, 9.2);
  s.instruction('6〜10の*類義語*を', 869, 374.17, 9.5, 9.2);
  s.instruction('後の□の中から選び、*漢字*で記せ。', 857.48, 283.1, 9.918, 9.2);
  s.instruction('□の中の語は一度だけ使うこと。', 845.59, 283.1, 9.918, 9.2);
  s.points(869, 463.17, 20, '2×10');
  s.box(806.55, 295.95, 823.7, 348.74, 0.63);
  s.box(806.55, 392.43, 823.7, 445.1, 0.63);
  s.vertical('対義語', gothic(11), 815.13, 301.68, 15.72);
  s.vertical('類義語', gothic(11), 815.13, 397.97, 15.72);
  s.rule(640.8, 369.92, 793.5, 369.92, 0.62);
  paper.tairui.items.forEach(({ word }, i) => {
    const x = 780.96 - 31.757 * (i % 5);
    numbered(s, i + 1, x, i < 5 ? 295.4 : 391.34);
    twoRowWord(s, `tairui.items.${i}`, word, x, i < 5 ? 300.25 : 396.16);
  });
  choiceBox(s, 'tairui', boxChoices(paper, 'tairui'));
}

function proverbs(s: Sheet, paper: Paper) {
  s.section(8, 869.35, 491.93);
  s.instruction('次の故事・成語・諺の*カタカナ*の部分', 869.15, 498.25, 9.89, 9.2);
  s.instruction('を*漢字*で記せ。', 857.27, 498.25, 9.8, 9.2);
  s.points(868.4, 678.26, 20, '2×10');
  questionBand(s, 'koji', paper.koji.map(({ text }) => text), {
    right: 833.5, step: 292.7 / 9, baseline: 491.85, y: 495.4, lastEmOffset: 177.3,
    hit: { top: 481, width: 21, height: 205 },
  });
}
