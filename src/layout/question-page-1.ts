import { boxChoices } from '../model/choices.ts';
import type { Paper } from '../model/paper.ts';
import { braceHomophones, idioms } from './blocks.ts';
import { choiceBox } from './choice-box.ts';
import type { Fonts, Page } from './display.ts';
import { questionBand } from './questions.ts';
import { gothic, Sheet } from './sheet.ts';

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
  braceHomophones(s, prompts.slice(0, 18), columns, { y: 261.43, before: 6.5 });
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
