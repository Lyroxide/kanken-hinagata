import { answerSheet } from '../model/answers.ts';
import type { Jun1Paper } from '../model/paper.ts';
import { AnswerRows } from './answer-grid.ts';
import type { Fonts, Page } from './display.ts';
import { gothic, Sheet } from './sheet.ts';

const RIGHT = 883.55;
const PLACES = {
  tops: [18.97, 138.06, 256.6, 375.19, 493.57, 612.2], height: 95.4, right: RIGHT, nameX: 893.65,
  numeralDyByRow: [0, 0.6, -0.3, 0, 0.15, -0.15],
};

export function layoutJun1AnswerPage(paper: Jun1Paper, fonts: Fonts): Page {
  const s = new Sheet(fonts, 'jun1');
  s.masthead(paper.meta, true);
  s.grade(934.72, 20.39, [21.1, 39.85, 60.7], 1.0965);
  const a = answerSheet(paper);
  const rows = new AnswerRows(s, PLACES);
  rows.grid(0, RIGHT, 'kana', 10, '1×30', a.yomi, 'yomi');
  rows.grid(1, RIGHT, 'kana', 5, '1×10', a.hyogai, 'hyogai');
  rows.grid(1, 613.4, 'onkun', 2, '1×10', a.onkun, (i) => ({ ref: `onkun.${Math.floor(i / 2)}`, answer: i % 2 }));
  rows.grid(1, 342.94, 'kanji', 5, '2×5', a.kyotsu, 'kyotsu.items');
  rows.grid(2, RIGHT, 'kanji', 10, '2×20', a.kaki, 'kaki');
  rows.pairs(3, RIGHT, ['誤', '正'], '2×5', [a.goji.wrong, a.goji.right], 'goji');
  rows.grid(3, 625.5, 'kanji', 5, '2×10', a.yojiKaki, 'yojiKaki.items');
  rows.grid(3, 232.35, 'kana', 5, '2×5', a.yojiImi, 'yojiImi.items');
  rows.grid(4, RIGHT, 'kanji', 5, '2×10', a.tairui, 'tairui.items');
  rows.grid(4, 490.4, 'kanji', 5, '2×10', a.koji, 'koji');
  const { readingRight, points } = rows.passages(5, 859.04, 24.62, paper, { kaki: a.passageKaki, yomi: a.passageYomi });
  headings(s, rows, readingRight, points);
  return s.page;
}

function headings(s: Sheet, rows: AnswerRows, readingRight: number, passagePoints: number) {
  const name = gothic(11.05);
  const narrow = { ...name, sx: 0.78 };
  rows.label(0, 1, 893.6, 30);
  s.vertical('読', name, 893.6, 34.2);
  s.vertical('み', name, 893.6, 63.05);
  rows.label(1, 2, 893.6, 10, '表外の読み');
  rows.label(1, 3, 623.8, 10);
  s.vertical('熟語の読み', narrow, 628.2, 152.6, 11.56);
  s.vertical('一字訓読み', narrow, 619.4, 152.6, 11.56);
  rows.label(1, 4, 353.2, 10, '共通の漢字');
  rows.label(2, 5, 893.6, 40, '書き取り');
  rows.label(3, 6, 893.6, 10, '誤字訂正');
  rows.label(3, 7, 660, 30, '四字熟語');
  for (const [i, [left, right]] of [[631.23, 644.63], [237.83, 251.21]].entries()) {
    const x = (left + right) / 2;
    s.box(left, 380.4, right, 405.25, 0.391);
    s.vertical(i ? '問2' : '問1', name, x, 382.3, 12);
    s.vertical(i ? '意味と読み' : '書き取り', name, x, 411.82, 11.5);
  }
  rows.label(4, 8, 893.6, 20);
  s.vertical('対義語・類義語', { ...gothic(8.9), sx: 11.05 / 8.9 }, 893.6, 508.08, 9.23);
  rows.label(4, 9, 500.6, 20, '故事・諺');
  rows.label(5, 10, 893.6, passagePoints, '文章題');
  s.vertical('書き取り', name, 869, 626.62, 11.56);
  s.vertical('読み', name, readingRight + 10.1, 626.77, 28.9);
}
