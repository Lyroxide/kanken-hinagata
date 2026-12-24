import { answerSheet } from '../model/answers.ts';
import type { Paper } from '../model/paper.ts';
import { AnswerRows } from './answer-grid.ts';
import type { Fonts, Page } from './display.ts';
import { gothic, Sheet } from './sheet.ts';

const RIGHT = 883.2;
const PLACES = { tops: [19.4, 138.05, 256.58, 375.15, 493.63, 612.1], height: 95.39, right: RIGHT, nameX: 893.25 };

export function layoutAnswerPage(paper: Paper, fonts: Fonts): Page {
  const s = new Sheet(fonts);
  s.masthead(paper.meta, true);
  s.grade(934.38, 19.95, [24.35, 56.6], 1.08);
  const a = answerSheet(paper);
  const rows = new AnswerRows(s, PLACES);
  rows.grid(0, RIGHT, 'kana', 10, '1×30', a.yomi, 'yomi');
  rows.grid(1, RIGHT, 'kanji', 10, '2×20', a.kaki, 'kaki');
  rows.grid(2, RIGHT, 'kanji', 5, '2×5', a.goi, 'goi.items');
  rows.grid(2, 637.5, 'kanji', 5, '2×10', a.yojiKaki, 'yojiKaki.items');
  rows.grid(2, 244.67, 'kana', 5, '2×5', a.yojiImi, 'yojiImi.items');
  rows.grid(3, RIGHT, 'jukujikun', 5, '1×10', a.jukujikun, 'jukujikun');
  rows.grid(3, 490.1, 'onkun', 2, '1×10', a.onkun, (i) => ({ ref: `onkun.${Math.floor(i / 2)}`, answer: i % 2 }));
  rows.grid(4, RIGHT, 'kanji', 5, '2×10', a.tairui, 'tairui.items');
  rows.grid(4, 490.1, 'kanji', 5, '2×10', a.koji, 'koji');
  const { readingRight, points } = rows.passages(5, 858.6, 24.5, paper, { kaki: a.passageKaki, yomi: a.passageYomi });
  headings(s, rows, readingRight, points);
  return s.page;
}

function headings(s: Sheet, rows: AnswerRows, readingRight: number, passagePoints: number) {
  rows.label(0, 1, 893.2, 30);
  s.vertical('読', gothic(11.05), 893.2, 34.2);
  s.vertical('み', gothic(11.56), 893.2, 62.45);
  rows.label(1, 2, 893.4, 40, '書き取り');
  rows.label(2, 3, 893.4, 10);
  const compact = { ...gothic(8.9), sx: 11.05 / 8.9 };
  s.vertical('語選択', compact, 893.56, 270.93, 9.25);
  s.vertical('書き取り', compact, 893.56, 303.12, 9.25);
  rows.label(2, 4, 672.19, 30, '四字熟語');
  for (const [i, [x, top]] of [[649.82, 262.48], [256.77, 262.11]].entries()) {
    s.box(x - 6.67, top, x + 6.67, top + 24.61, 0.391);
    s.vertical(i ? '問2' : '問1', gothic(11.05), x, top + 1.29, 11.56);
    s.vertical(i ? '意味と読み' : '書き取り', gothic(11.05), x, 292.75, 11.68);
  }
  rows.label(3, 5, 893.4, 10);
  s.vertical('熟字訓・当て字', compact, 893.56, 389.28, 9.28);
  rows.label(3, 6, 500.4, 10);
  s.vertical('熟語の読み', { ...gothic(11.05), sx: 0.78 }, 504.91, 389.58, 11.68);
  s.vertical('一字訓読み', { ...gothic(11.05), sx: 0.78 }, 496.08, 389.58, 11.68);
  rows.label(4, 7, 893.4, 20);
  s.vertical('対義語・類義語', compact, 893.22, 508.08, 9.37);
  rows.label(4, 8, 500.4, 20, '故事・諺');
  rows.label(5, 9, 893.2, passagePoints, '文章題');
  s.vertical('書き取り', gothic(11.05), 868.75, 626.62, 11.56);
  s.vertical('読み', gothic(11.05), readingRight + 10.05, 626.77, 28.9);
}
