import { answerSheet, passageCounts, passageMarks } from '../model/answers.ts';
import type { Answers } from '../model/answers.ts';
import { graphemes } from '../model/choices.ts';
import type { Paper } from '../model/paper.ts';
import type { Fonts, Page } from './display.ts';
import { gothic, kanaNumbers, mincho, Sheet } from './sheet.ts';
import { textCells } from './text.ts';

const TOPS = [19.4, 138.05, 256.58, 375.15, 493.63, 612.1];
const RIGHT = 883.2;
const HEIGHT = 95.39;
const WIDE = 36.855;
const NARROW = 24.572;
const RULE = 0.433;
const GROUP_RULE = 1.157;
const MAX_MARKS = 20;
const MIN_READABLE_SIDE_B4_PT = { kanji: 8.6, kana: 7.4 };

const FACES = {
  kanji: { width: WIDE, size: 20.19, middle: 55, pair: 30.3, height: 72.8, offset: 8.31, sx: 0.75 },
  kana: { width: NARROW, size: 12.24, middle: 55, pair: 37.1, height: 61.57, offset: 5.6, sx: 0.7 },
  jukujikun: { width: WIDE, size: 13.67, middle: 54.8, pair: 42.05, height: 69.4, offset: 8.4, sx: 0.85 },
  onkun: { width: NARROW, size: 12.24, middle: 61.75, pair: 36.75, height: 61.3, offset: 5.6, sx: 0.7 },
};
type Face = keyof typeof FACES;

export function layoutAnswerPage(paper: Paper, fonts: Fonts): Page {
  const s = new Sheet(fonts);
  s.masthead(paper.meta, true);
  s.grade(934.38, 19.95, 1.08);
  const a = answerSheet(paper);
  const grid = (
    row: number, right: number, face: Face, group: number, points: string, answers: Answers,
    ref: string | ((i: number) => { ref: string; answer?: number }), count = answers.length, width = FACES[face].width,
  ) => {
    const top = TOPS[row];
    const left = right - count * width;
    const paired = face === 'onkun';
    const katakana = row === 5 && face === 'kana';
    const header = paired ? 14.23 : 14.45;
    s.box(left, top, right, top + HEIGHT, RULE);
    s.rule(left, top + header, right, top + header, RULE);
    if (paired) s.rule(left, top + 28.3, right, top + 28.3, RULE);
    const short = points.length === 3;
    const inset = right === RIGHT ? 11.7 : short ? 10 : 12.45;
    s.horizontal(points, { ...gothic(5.25), sx: short ? 1.22 : 1.1 }, right - inset, top + (row ? 101.8 : 102.35));
    const field = (i: number) => typeof ref === 'function' ? ref(i) : { ref: `${ref}.${i}`, answer: 0 };
    for (let i = 0; i < count; i++) {
      const edge = right - width * i;
      const x = edge - width / 2;
      const thick = i % group === 0;
      if (i) s.rule(edge, top + (paired && !thick ? header : 0), edge, top + HEIGHT, thick ? GROUP_RULE : RULE);
      if (paired && thick) s.horizontal(kanaNumbers[i / 2], mincho(9.6), edge - width, top + 10.6);
      if (katakana) s.horizontal(kanaNumbers[i], mincho(9.6), x, top + 10.8);
      else s.horizontal(String(i + 1), mincho(10.1), x, top + (paired ? 25.23 : 11.08), 10.25);
      const target = field(i);
      answerCell(s, target.ref, face, answers[i] ?? [], x, top, width);
      s.hit(target.ref, edge - width, top, width, HEIGHT, target.answer);
    }
    for (let i = count; i < answers.length; i++) s.clip(field(i).ref);
  };

  grid(0, RIGHT, 'kana', 10, '1×30', a.yomi, 'yomi');
  grid(1, RIGHT, 'kanji', 10, '2×20', a.kaki, 'kaki');
  grid(2, RIGHT, 'kanji', 5, '2×5', a.goi, 'goi.items');
  grid(2, 637.5, 'kanji', 5, '2×10', a.yojiKaki, 'yojiKaki.items');
  grid(2, 244.67, 'kana', 5, '2×5', a.yojiImi, 'yojiImi.items');
  grid(3, RIGHT, 'jukujikun', 5, '1×10', a.jukujikun, 'jukujikun');
  grid(3, 490.1, 'onkun', 2, '1×10', a.onkun, (i) => ({ ref: `onkun.${Math.floor(i / 2)}`, answer: i % 2 }));
  grid(4, RIGHT, 'kanji', 5, '2×10', a.tairui, 'tairui.items');
  grid(4, 490.1, 'kanji', 5, '2×10', a.koji, 'koji');
  const marks = passageMarks(paper.passages);
  const indices = paper.passages.map(() => 0);
  const targets = marks.map(({ passage }) => ({ ref: `passages.${passage}`, answer: indices[passage]++ }));
  const passage = (style: 'kaki' | 'yomi') => {
    const refs = targets.filter((_, i) => marks[i].style === style);
    return (i: number) => refs[i] ?? { ref: 'passages.0' };
  };
  const counts = passageCounts(marks);
  const writing = Math.min(MAX_MARKS, counts.writing);
  const reading = Math.min(MAX_MARKS, counts.reading);
  const right = 858.6;
  const gap = 24.5;
  const scale = Math.min(1, (right - gap - 121.55) / (WIDE * writing + NARROW * reading));
  const readingRight = right - WIDE * writing * scale - gap;
  grid(5, right, 'kanji', 5, `2×${writing}`, a.passageKaki, passage('kaki'), writing, WIDE * scale);
  grid(5, readingRight, 'kana', 5, `1×${reading}`, a.passageYomi, passage('yomi'), reading, NARROW * scale);
  headings(s, readingRight, 2 * writing + reading);
  return s.page;
}

function headings(s: Sheet, readingRight: number, passagePoints: number) {
  const label = (row: number, n: number, x: number, points: number, text?: string) => {
    const top = TOPS[row];
    const bracket = { ...mincho(11.1), sx: 0.57 };
    const number = x > RIGHT ? 893.25 : x;
    s.horizontal('（', bracket, number - 6.4, top + 9.35);
    s.horizontal('一二三四五六七八九'[n - 1], gothic(8.05), number, top + 8.1);
    s.horizontal('）', bracket, number + 6.4, top + 9.35);
    const paren = { ...mincho(9.6), sx: 0.79 };
    const score = x > RIGHT ? 893.56 : x;
    s.horizontal('（', paren, score - 9, top + 94.15);
    s.horizontal(String(points), { ...gothic(8.6), sx: 1.11 }, score, top + 94.15);
    s.horizontal('）', paren, score + 9, top + 94.15);
    if (text) s.vertical(text, gothic(11.05), x, top + 14.5, 11.56);
  };
  label(0, 1, 893.2, 30);
  s.vertical('読', gothic(11.05), 893.2, 34.2);
  s.vertical('み', gothic(11.56), 893.2, 62.45);
  label(1, 2, 893.4, 40, '書き取り');
  label(2, 3, 893.4, 10);
  const compact = { ...gothic(8.9), sx: 11.05 / 8.9 };
  s.vertical('語選択', compact, 893.56, 270.93, 9.25);
  s.vertical('書き取り', compact, 893.56, 303.12, 9.25);
  label(2, 4, 672.19, 30, '四字熟語');
  for (const [i, [x, top]] of [[649.82, 262.48], [256.77, 262.11]].entries()) {
    s.box(x - 6.67, top, x + 6.67, top + 24.61, 0.391);
    s.vertical(i ? '問2' : '問1', gothic(11.05), x, top + 1.29, 11.56);
    s.vertical(i ? '意味と読み' : '書き取り', gothic(11.05), x, 292.75, 11.68);
  }
  label(3, 5, 893.4, 10);
  s.vertical('熟字訓・当て字', compact, 893.56, 389.28, 9.28);
  label(3, 6, 500.4, 10);
  s.vertical('熟語の読み', { ...gothic(11.05), sx: 0.78 }, 504.91, 389.58, 11.68);
  s.vertical('一字訓読み', { ...gothic(11.05), sx: 0.78 }, 496.08, 389.58, 11.68);
  label(4, 7, 893.4, 20);
  s.vertical('対義語・類義語', compact, 893.22, 508.08, 9.37);
  label(4, 8, 500.4, 20, '故事・諺');
  label(5, 9, 893.2, passagePoints, '文章題');
  s.vertical('書き取り', gothic(11.05), 868.75, 626.62, 11.56);
  s.vertical('読み', gothic(11.05), readingRight + 10.05, 626.77, 28.9);
}

function sharedKanjiRows(uniqueAnswers: string[]) {
  if (uniqueAnswers.length < 2 || uniqueAnswers.length > 9 || uniqueAnswers.some((word) => word.includes('々'))) return;
  const pairs = uniqueAnswers.map(graphemes);
  if (pairs.some((pair) => pair.length !== 2)) return;
  const rows = [0, 1].map((i) => [...new Set(pairs.map((pair) => pair[i]))]);
  const allCombinationsAccepted = rows[0].length * rows[1].length === pairs.length;
  if (allCombinationsAccepted && rows.every((row) => row.length <= 3)) return rows;
}

function answerCell(s: Sheet, ref: string, face: Face, entries: string[], x: number, top: number, width: number) {
  const answers = [...new Set(entries)];
  if (!answers.length) return;
  const { size, middle, pair, height, offset, sx } = FACES[face];
  const kanji = face === 'kanji';
  const center = top + middle;
  const minSide = kanji ? MIN_READABLE_SIDE_B4_PT.kanji : MIN_READABLE_SIDE_B4_PT.kana;
  const maxHeight = face === 'onkun' ? 64 : 77.5;
  const columnSize = (step: number) => Math.min(size, step - 0.1, Math.max(minSide, step - 0.9));
  const across = (n: number, put: (i: number, cx: number, scale: number) => void) => {
    const fitPair = Math.min(1, (width - 2) / (2 * offset + size * sx));
    const step = n === 2 ? 2 * offset * fitPair : (width - 2) / n;
    const scale = n === 1 ? 1 : n === 2 ? sx * fitPair : columnSize(step) / size;
    if (size * scale < minSide - 0.01) s.flag(ref);
    for (let i = 0; i < n; i++) put(i, x + ((n - 1) / 2 - i) * step, scale);
  };
  const single = (text: string) => graphemes(text).length === 1;
  const draw = (word: string, cx: number, scale: number, y = center) => {
    const cells = textCells(word, { ...mincho(size), sx: scale }, s.fonts);
    let h = height;
    if (cells.length === 1) h = size;
    else if (cells.length === 2) h = size + pair;
    else if (kanji && cells.length === 3) h = size * 3;
    else if (cells.length > 7) h = Math.min(maxHeight, height * cells.length / 7);
    s.fit(ref, cells, cx, y - h / 2, { height: h, align: 'spread' }, kanji ? 0.57 : minSide / size);
  };

  const rows = kanji && sharedKanjiRows(answers);
  if (rows) {
    const pitch = rows[1].length === 1 ? pair - 1 : pair;
    rows.forEach((row, i) => {
      across(row.length, (j, cx, scale) => draw(row[j], cx, scale, center + (i - 0.5) * pitch));
    });
    return;
  }

  const columns: string[][] = [];
  for (const word of answers) {
    const last = columns.at(-1);
    if (kanji && single(word) && last?.length === 1 && single(last[0])) last.push(word);
    else columns.push([word]);
  }
  if (columns.length > 3) {
    const groups = stackAlternatives(answers, maxHeight / minSide);
    const step = (width - 2) / groups.length;
    const em = columnSize(step);
    if (em < minSide) s.flag(ref);
    groups.forEach((group, i) => {
      const cx = x + ((groups.length - 1) / 2 - i) * step;
      if (group.length === 1) return draw(group[0], cx, em / size);
      const text = group.join('・');
      const length = graphemes(text).length - (group.length - 1) * 0.5;
      const compact = Math.min(em, Math.max(minSide, 1.5 * maxHeight / length));
      const cells = textCells(text, mincho(compact), s.fonts);
      s.fit(ref, cells, cx, center - maxHeight / 2, { height: maxHeight, align: 'center', pitch: 1.05 }, minSide / compact);
    });
    return;
  }
  across(columns.length, (i, cx, scale) => {
    const [a, b] = columns[i];
    if (!b) return draw(a, cx, scale);
    draw(a, cx, scale, center - pair / 2);
    s.vertical('・', { ...mincho(size), sx: scale }, cx, center - size / 2);
    draw(b, cx, scale, center + pair / 2);
  });
}

function stackAlternatives(words: string[], capacity: number) {
  if (words.length === 4) {
    const lengths = words.map((word) => graphemes(word).length);
    const pairs = lengths.slice(1).map((n, i) => lengths[i] + 0.5 + n);
    if (Math.max(pairs[0], pairs[2]) <= capacity) return [words.slice(0, 2), words.slice(2)];
    const i = pairs.indexOf(Math.min(...pairs));
    const groups = words.map((word) => [word]);
    groups.splice(i, 2, words.slice(i, i + 2));
    return groups;
  }
  return [0, 1, 2].map((i) => words.slice(Math.ceil(i * words.length / 3), Math.ceil((i + 1) * words.length / 3)));
}
