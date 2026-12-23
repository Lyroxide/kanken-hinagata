import { boxChoices, yojiBlank } from '../model/choices.ts';
import { parseQuestion } from '../model/markup.ts';
import type { Paper } from '../model/paper.ts';
import { choiceBox } from './choice-box.ts';
import type { Fonts, Page } from './display.ts';
import { numbered, questionBand } from './questions.ts';
import { gothic, mincho, Sheet } from './sheet.ts';
import { textCells } from './text.ts';

export function layoutQuestionPage1(paper: Paper, fonts: Fonts): Page {
  const s = new Sheet(fonts);
  s.questionMargin(1);
  s.masthead(paper.meta);
  s.box(912.05, 166.3, 935.76, 433.4, 0.64);
  s.vertical('解答は、現代仮名遣いによるものとする。', gothic(12.4), 924.3, 178.45, 13.19);
  s.box(912.11, 456.4, 935.81, 683.6, 0.64);
  s.vertical('解答は別紙', gothic(12.4), 924.3, 464.92, 13.2);
  s.vertical('（答案用紙）', gothic(12.4), 924.3, 528.18, 13.08);
  s.vertical('に書くこと。', gothic(12.4), 924.3, 603.19, 13.23);
  for (const y of [251.56, 470.48]) s.rule(112.1, y, 900.1, y, 0.48);
  reading(s, paper);
  writing(s, paper);
  vocabulary(s, paper);
  idioms(s, paper);
  return s.page;
}

function reading(s: Sheet, paper: Paper) {
  s.section(1, 891, 59.21);
  s.instruction('次の傍線部分の読みを*ひらがな*で記せ。', 891, 65.54, 9.565);
  s.instruction('1〜20は*音読み*、21〜30は*訓読み*であ', 879.18, 65.34, 9.866);
  s.instruction('る。', 867.25, 65.28);
  s.points(892, 242, 30, '1×30');
  s.rule(361.52, 47.58, 361.52, 246.87, 0.42, [1.5, 1.4]);
  const prompts = paper.yomi.map(({ text }) => text);
  for (const [start, end, right] of [[0, 20, 833.38], [20, 30, 339.87]]) {
    questionBand(s, 'yomi', prompts.slice(start, end), {
      right, step: 23.745, baseline: 57, y: 60.7, lastEmOffset: 180,
      hit: { top: 47.5, width: 23, height: 201 },
    }, start);
  }
}

function writing(s: Sheet, paper: Paper) {
  s.section(2, 891, 273.51);
  s.instruction('次の傍線部分の*カタカナ*を*漢字*で記せ。', 891, 280.53, 9.58);
  s.instruction('19、20は*国字*で答えること。', 878.92, 280.49, 9.849);
  s.points(892, 460.33, 40, '2×20');
  s.rule(193.72, 258.22, 193.72, 465.7, 0.42, [1.5, 1.4]);
  const prompts = paper.kaki.map(({ text }) => text);
  const columns = [[0, 18, 842], [18, 20, 162.33]].flatMap(([start, end, right]) =>
    questionBand(s, 'kaki', prompts.slice(start, end), {
      right, step: 36.365, baseline: 272.49, y: 276, lastEmOffset: 184.3,
      hit: { top: 262, width: 30, height: 206 },
    }, start));
  const marks = prompts.slice(0, 18).map((text) => {
    const marked = parseQuestion(text, 'kaki').filter((part) => part.kind === 'mark');
    const readings = new Set(marked.map((part) => part.text.trim().normalize('NFKC')));
    const [kana] = readings;
    return readings.size === 1 && /^[ァ-ヺー]+$/.test(kana) ? kana : undefined;
  });
  for (let start = 0; start < marks.length;) {
    let end = start;
    while (marks[start] && marks[end + 1] === marks[start]) end++;
    if (end > start) brace(s, columns[end].last - 4.8, columns[start].first + 6.5);
    start = end + 1;
  }
}

function brace(s: Sheet, left: number, right: number) {
  const x = (left + right) / 2;
  const y = 261.43;
  s.add({
    kind: 'path', stroke: 0.58, d: [
      ['M', left, y + 2.4], ['C', left, y + 1, left + 1, y, left + 2.4, y],
      ['L', x - 2.4, y], ['C', x - 1, y, x - 0.55, y - 0.75, x, y - 2.1],
      ['C', x + 0.55, y - 0.75, x + 1, y, x + 2.4, y],
      ['L', right - 2.4, y], ['C', right - 1, y, right, y + 1, right, y + 2.4],
    ],
  });
}

function vocabulary(s: Sheet, paper: Paper) {
  s.section(3, 891, 488.15);
  s.instruction('次の1〜5の意味を的確に表す語を、', 891.02, 494.99);
  s.instruction('後の□から選び、*漢字*で記せ。', 879.3, 494.99);
  s.points(892, 675.4, 10, '2×5');
  questionBand(s, 'goi.items', paper.goi.items.map(({ meaning }) => meaning), {
    right: 850.95, step: 25.02, baseline: 487.33, y: 490.85, lastEmOffset: 186.1,
    hit: { top: 477, width: 24, height: 209 },
  });
  choiceBox(s, 'goi', boxChoices(paper, 'goi'));
}

function idioms(s: Sheet, paper: Paper) {
  s.section(4, 632.08, 488.15);
  s.instruction('次の[問１]と[問２]の四字熟語について', 632.08, 495.16);
  s.instruction('答えよ。', 620.2, 495.16);
  s.points(632.5, 675.4, 30);
  for (const [i, x] of [595.67, 343.87].entries()) {
    s.box(x - 5.61, 483.64, x + 5.61, 504.82, 0.5);
    s.vertical(i ? '問２' : '問１', gothic(9.3), x, 485.02, 9.905);
  }
  s.instruction('次の四字熟語の（1〜10）に入る適切な', 582.56, 494.75);
  s.instruction('語を後の□から選び*漢字二字*で記せ。', 570.59, 494.75);
  s.points(582.9, 675.4, 20, '2×10');
  s.rule(428.56, 581.3, 557.2, 581.3, 0.66);
  paper.yojiKaki.items.forEach((item, i) => {
    const x = 544.94 - 25.785 * (i % 5);
    const first = i < 5;
    const ref = `yojiKaki.items.${i}`;
    const { shown } = yojiBlank(item, i);
    s.vertical('（', mincho(15.62), x, first ? 481.16 : 622.25);
    s.vertical('）', mincho(15.62), x, first ? 520.53 : 661.61);
    numbered(s, i + 1, x, first ? 514.18 : 655.27, 13);
    s.fit(ref, textCells(shown, mincho(15.4), s.fonts), x, first ? 530.41 : 597.19, { height: 31.3, pitch: 1.022 });
    s.hit(ref, x - 12, first ? 479 : 585, 24, 95);
  });
  choiceBox(s, 'yojiKaki', boxChoices(paper, 'yojiKaki'));

  s.instruction('次の1〜5の*解説・意味*にあてはまる', 330.68, 494.81);
  s.instruction('四字熟語を後の□から選び、その*傍*', 318.84, 494.81);
  s.instruction('*線部分だけの読み*を*ひらがな*で記せ。', 306.95, 494.81);
  s.points(330.6, 675.4, 10, '2×5');
  questionBand(s, 'yojiImi.items', paper.yojiImi.items.map(({ meaning }) => meaning), {
    right: 282.33, step: 22.895, baseline: 487.33, y: 490.85, lastEmOffset: 183.7,
    hit: { top: 477, width: 22, height: 209 },
  });
  choiceBox(s, 'yojiImi', boxChoices(paper, 'yojiImi'));
}
