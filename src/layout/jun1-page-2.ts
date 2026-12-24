import { passageCounts } from '../model/answers.ts';
import { boxChoices } from '../model/choices.ts';
import { parseMarkup } from '../model/markup.ts';
import type { Jun1Paper } from '../model/paper.ts';
import { idioms, twoRowWord } from './blocks.ts';
import { choiceBox } from './choice-box.ts';
import type { Fonts, Page } from './display.ts';
import { reserveRuby } from './draw.ts';
import { passages } from './passages.ts';
import { numbered, questionBand, sentence } from './questions.ts';
import { gothic, kanaNumbers, mincho, Sheet } from './sheet.ts';
import type { Cell } from './text.ts';
import { breakLines, markupCells } from './text.ts';

export function layoutJun1Page2(paper: Jun1Paper, fonts: Fonts): Page {
  const s = new Sheet(fonts, 'jun1');
  s.questionMargin(2);
  s.box(881.97, 128.75, 905.7, 474.06, 0.6);
  s.vertical('解答欄を間違えないよう設問番号を確認してください。', gothic(12.4), 893.84, 140.5, 13.18);
  for (const y of [258.61, 453.64]) s.rule(84.56, y, 872.7, y, 0.6);
  misprints(s, paper);
  idioms(s, paper);
  synonyms(s, paper);
  proverbs(s, paper);

  const { writing, reading, points } = passageCounts(paper);
  const last = kanaNumbers[reading - 1] ?? String(reading);
  s.section(10, 863.6, 472.4);
  s.instruction(`文章中の傍線（1〜${writing}）の*カタカナ*を*漢字*に`, 863.5, 478.3, 9.9, 9.2);
  s.instruction(`直し、波線（ア〜${last}）の*漢字*の*読み*を*ひらが*`, 851.7, 478.3, 9.9, 9.2);
  s.instruction('*な*で記せ。', 839.9, 478.4, 9.9, 9.2);
  s.points(864, 678.3, points, [`2×${writing}`, `1×${reading}`]);
  passages(s, paper.passages);
  s.rule(67.42, 537.35, 67.42, 574.35, 0.35);
  s.vertical('おわり', mincho(11.39), 67.52, 589.47, 15.97);
  s.rule(67.42, 648.08, 67.42, 685.08, 0.35);
  return s.page;
}

function misprints(s: Sheet, paper: Jun1Paper) {
  s.section(6, 863.55, 62.43);
  s.instruction('次の各文にまちがって使われている', 863.72, 68.25);
  s.instruction('*同じ音訓の漢字*が*一字*ある。', 851.7, 68.3);
  s.instruction('*上に誤字*を、*下に正しい漢字*を記せ。', 839.87, 68.2);
  s.points(863.8, 248.58, 10, '2×5', 7.75);
  paper.goji.forEach(({ text }, i) => {
    const ref = `goji.${i}`;
    const x = 813.8 - 40.9 * i;
    const inside = 14.35;
    numbered(s, i + 1, x + 0.1, 60.75);
    const cells = markupCells(parseMarkup(text), mincho(MISPRINT.size), s.fonts);
    reserveRuby(cells);
    twoLines(cells).forEach((line, j) => sentence(s, ref, line, x - j * inside, 64.7, 184, MISPRINT.columns + 1));
    s.hit(ref, x - inside - 8, 50, inside + 16, 204);
  });
}

const MISPRINT = { size: 11.03, columns: 16 };

function twoLines(cells: Cell[]): Cell[][] {
  for (let columns = MISPRINT.columns; ; columns++) {
    const lines = breakLines(cells, columns * MISPRINT.size);
    if (lines.length < 3) return lines.map((line) => line.cells.map(({ cell }) => cell));
  }
}

function synonyms(s: Sheet, paper: Jun1Paper) {
  s.section(8, 863.52, 277.55);
  s.instruction('次の1〜5の*対義語*、', 863.55, 283.2, 9.53, 9.2);
  s.instruction('6〜10の*類義*', 863.55, 374.65, 9.5, 9.2);
  s.instruction('*語*を後の□の中から選び、*漢字*', 851.7, 283.35, 9.9, 9.2);
  s.instruction('で記せ。', 839.85, 283.3, 9.9, 9.2);
  s.instruction('□の中の語は一度だけ使うこと。', 828.08, 283.3, 9.9, 9.2);
  s.points(863.8, 443.5, 20, '2×10');
  for (const [i, top] of [292.16, 381.81].entries()) {
    s.box(789.74, top, 806.88, top + 52.74, 0.6);
    s.vertical(i ? '類義語' : '対義語', gothic(11), 798.31, top + 5.1, 15.72);
  }
  s.rule(623.61, 359.44, 776.49, 359.44, 0.62);
  paper.tairui.items.forEach(({ word }, i) => {
    const x = 763.3 - 31.61 * (i % 5);
    numbered(s, i + 1, x, i < 5 ? 291.33 : 381);
    twoRowWord(s, `tairui.items.${i}`, word, x, i < 5 ? 296.25 : 385.85);
  });
  choiceBox(s, 'tairui', boxChoices(paper, 'tairui'));
}

function proverbs(s: Sheet, paper: Jun1Paper) {
  s.section(9, 472.28, 277);
  s.instruction('次の故事・成語・諺の*カタカナ*の', 472, 283.2, 9.9, 9.2);
  s.instruction('部分を*漢字*で記せ。', 460.2, 283.2, 9.9, 9.2);
  s.points(472.5, 443.5, 20, '2×10');
  questionBand(s, 'koji', paper.koji.map(({ text }) => text), {
    right: 428.3, step: 34.81, baseline: 276.7, y: 278.8, lastEmOffset: 163, pitch: 11.235,
    hit: { top: 265, width: 22, height: 186 },
  });
}
