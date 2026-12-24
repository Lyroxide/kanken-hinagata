import { boxChoices } from '../model/choices.ts';
import { BLANK, parseMarkup } from '../model/markup.ts';
import type { Jun1Paper } from '../model/paper.ts';
import { brace, braceHomophones, onkunWord } from './blocks.ts';
import { choiceBox } from './choice-box.ts';
import type { Fonts, Page } from './display.ts';
import { reserveRuby } from './draw.ts';
import { numbered, questionBand } from './questions.ts';
import { gothic, kanaNumbers, mincho, Sheet } from './sheet.ts';
import type { Cell } from './text.ts';
import { markupCells, spaceCell, textCells, tightBrackets } from './text.ts';

export function layoutJun1Page1(paper: Jun1Paper, fonts: Fonts): Page {
  const s = new Sheet(fonts, 'jun1');
  s.questionMargin(1);
  s.masthead(paper.meta);
  s.box(912.91, 163.62, 936.63, 429.87, 0.6);
  s.vertical('解答は、現代仮名遣いによるものとする。', gothic(12.4), 924.8, 175.15, 13.19);
  s.box(912.83, 453.69, 936.55, 680.37, 0.6);
  s.vertical('解答は別紙', gothic(12.4), 924.75, 462.1, 13.1);
  s.vertical('（答案用紙）', gothic(12.4), 924.94, 525.2, 12.93);
  s.vertical('に書くこと。', gothic(12.4), 924.93, 600.55, 13.06);
  for (const y of [258.25, 473.1]) s.rule(112.65, y, 900.8, y, 0.6);
  reading(s, paper);
  uncommonReading(s, paper);
  onkun(s, paper);
  sharedKanji(s, paper);
  writing(s, paper);
  return s.page;
}

function reading(s: Sheet, paper: Jun1Paper) {
  s.section(1, 891.55, 62.1);
  s.instruction('次の傍線部分の読みを*ひらがな*で記せ。', 891.5, 68.1, 9.86);
  s.instruction('1〜20は*音読み*、21〜30は*訓読み*であ', 879.65, 68, 9.866);
  s.instruction('る。', 867.85, 68);
  s.points(892.2, 248, 30, '1×30');
  s.rule(361.7, 50, 361.7, 249, 0.42, [1.5, 1.4]);
  const prompts = paper.yomi.map(({ text }) => text);
  for (const [start, end, right] of [[0, 20, 833.6], [20, 30, 340]]) {
    questionBand(s, 'yomi', prompts.slice(start, end), {
      right, step: 23.73, baseline: 60.4, y: 63.7, lastEmOffset: 183.4, pitch: 11.205,
      hit: { top: 50.3, width: 23, height: 204 },
    }, start);
  }
}

function uncommonReading(s: Sheet, paper: Jun1Paper) {
  s.section(2, 891.55, 276.8);
  s.instruction('次の傍線部分は常用漢字である。', 891.45, 282.8);
  s.instruction('その*表外の読み*を*ひらがな*で記せ。', 879.6, 282.8);
  s.points(892.2, 463, 10, '1×10');
  questionBand(s, 'hyogai', paper.hyogai.map(({ text }) => text), {
    right: 853.78, step: 23.73, baseline: 275.4, y: 278.8, lastEmOffset: 185, pitch: 11.205,
    hit: { top: 265, width: 23, height: 204 },
  });
}

function onkun(s: Sheet, paper: Jun1Paper) {
  s.section(3, 605.62, 276.8);
  s.instruction('次の*熟語*の*読み*（*音読み*）と、その*語義*', 605.55, 282.78);
  s.instruction('にふさわしい*訓読み*', 593.7, 282.8, 10.53);
  s.instruction('を（送りがなに注', 593.7, 376.8);
  s.instruction('意して）*ひらがな*で記せ。', 582, 282.8);
  s.points(606, 463, 10, '1×10');
  const example = 558.1;
  s.vertical('〈例〉', mincho(9.2), example, 277.3);
  s.vertical('健勝', mincho(10.5), example, 306.4, 11.32);
  s.rule(example, 330, example, 345, 0.6, [0.8, 1.4]);
  s.vertical('勝れる', mincho(10.5), example - 0.2, 347.15, 11.25);
  s.rule(example, 387, example, 397.3, 0.45);
  s.add({ kind: 'path', stroke: 0.45, d: [['M', example - 1.83, 392.8], ['L', example, 397.3], ['L', example + 1.83, 392.8]] });
  s.box(544.92, 403.93, 571.29, 464.46, 0.36);
  s.rule(example, 403.93, example, 464.46, 0.36);
  s.vertical('けんしょう', mincho(9.5), example + 6.6, 409.75, 9.95);
  s.vertical('すぐ', mincho(9.5), example - 6.7, 414.45, 29.7);
  paper.onkun.forEach(({ jukugo, kunWord }, i) => {
    const x = 526.7 - 26.4 * i;
    const ref = `onkun.${i}`;
    s.vertical(kanaNumbers[i], mincho(10), x, 281.4);
    numbered(s, i * 2 + 1, x, 306);
    numbered(s, i * 2 + 2, x, 388.15);
    onkunWord(s, ref, jukugo, x - 0.2, 315.7, 31.3);
    s.rule(x, 348.4, x, 376.5, 0.63, [1.13, 1.62]);
    onkunWord(s, ref, kunWord, x - 0.2, 397.6, 65);
    s.hit(ref, x - 12, 280, 24, 185);
  });
}

function sharedKanji(s: Sheet, paper: Jun1Paper) {
  s.section(4, 384.3, 277);
  s.instruction('次の各組の二文の（', 384.25, 282.85);
  s.instruction('）には*共通*する', 384.3, 386.65);
  s.instruction('漢字が入る。その読みを後の□から', 372.3, 282.8);
  s.instruction('選び、*常用漢字*（*一字*）で記せ。', 360.45, 282.8);
  s.points(384.5, 463, 10, '2×5');
  paper.kyotsu.items.forEach(({ first, second }, i) => {
    const ref = `kyotsu.items.${i}`;
    const right = 338.97 - 36.88 * i;
    const left = right - 17.12;
    numbered(s, i + 1, (left + right) / 2, 275.4);
    brace(s, left - 5.7, right + 5.7, 281);
    for (const [text, x] of [[first, right], [second, left]] as const) {
      const cells = blankCells(s, text, i + 1);
      s.fit(ref, cells, x, 286.7, { height: 176, pitch: 1.014 });
    }
    s.hit(ref, left - 9.6, 263, right - left + 19.2, 204);
  });
  choiceBox(s, 'kyotsu', boxChoices(paper, 'kyotsu'));
}

function blankCells(s: Sheet, text: string, number: number): Cell[] {
  const style = mincho(11.03);
  const cells = (part: string) => markupCells(parseMarkup(part), style, s.fonts);
  const [before, ...rest] = text.split(BLANK);
  const blank = () => {
    const [open, digit, close] = tightBrackets(textCells(`（${number}）`, style, s.fonts));
    const space = (em: number) => spaceCell(em * style.size, style);
    return [open, space(0.23), digit, space(0.08), close].map((cell) => ({ ...cell, glued: cell !== open }));
  };
  const line = [...cells(before), ...rest.flatMap((part) => [...blank(), ...cells(part)])];
  reserveRuby(line);
  return line;
}

function writing(s: Sheet, paper: Jun1Paper) {
  s.section(5, 891.5, 491.9);
  s.instruction('次の傍線部分の*カタカナ*を*漢字*で記せ。', 891.5, 497.95, 9.58);
  s.points(892.2, 678.1, 40, '2×20', 7.6);
  const prompts = paper.kaki.map(({ text }) => text);
  const columns = questionBand(s, 'kaki', prompts, {
    right: 853.04, step: 38.22, baseline: 491.35, y: 494.59, lastEmOffset: 184.8, naturalSpanEm: 17, pitch: 11.205,
    hit: { top: 480, width: 30, height: 206 },
  });
  braceHomophones(s, prompts, columns, { y: 479.09, before: 4.6 });
}

