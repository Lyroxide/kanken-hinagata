import { passageCounts, passageMarks } from '../model/answers.ts';
import type { Answers } from '../model/answers.ts';
import { graphemes } from '../model/choices.ts';
import type { Paper } from '../model/paper.ts';
import { gothic, kanaNumbers, mincho, Sheet } from './sheet.ts';
import type { Cell } from './text.ts';
import { isClosing, isOpening, setLine, textCells } from './text.ts';

const WIDE = 36.855;
const NARROW = 24.572;
const RULE = 0.433;
const GROUP_RULE = 1.157;
const MAX_MARKS = 20;
const MIN_READABLE_SIDE_B4_PT = { kanji: 8.6, kana: 7.4 };

interface Places {
  tops: number[];
  height: number;
  right: number;
  nameX: number;
  numeralDyByRow?: number[];
}

type Refs = string | ((i: number) => { ref: string; answer?: number });

const FACES = {
  kanji: { width: WIDE, size: 20.19, middle: 55, pair: 30.3, height: 72.8, offset: 8.31, sx: 0.75 },
  kana: { width: NARROW, size: 12.24, middle: 55, pair: 37.1, height: 61.57, offset: 5.6, sx: 0.7 },
  jukujikun: { width: WIDE, size: 13.67, middle: 54.8, pair: 42.05, height: 69.4, offset: 8.4, sx: 0.85 },
  onkun: { width: NARROW, size: 12.24, middle: 61.75, pair: 36.75, height: 61.3, offset: 5.6, sx: 0.7 },
};
type Face = keyof typeof FACES;

export class AnswerRows {
  readonly sheet: Sheet;
  readonly places: Places;

  constructor(sheet: Sheet, places: Places) {
    this.sheet = sheet;
    this.places = places;
  }

  grid(
    row: number, right: number, face: Face, group: number, points: string, answers: Answers,
    ref: Refs, count = answers.length, width = FACES[face].width,
  ) {
    const { sheet: s } = this;
    const { tops, right: edgeOfPage, height } = this.places;
    const top = tops[row];
    const left = right - count * width;
    const paired = face === 'onkun';
    const katakana = row === 5 && face === 'kana';
    const header = paired ? 14.23 : 14.45;
    s.box(left, top, right, top + height, RULE);
    s.rule(left, top + header, right, top + header, RULE);
    if (paired) s.rule(left, top + 28.3, right, top + 28.3, RULE);
    const short = points.length === 3;
    const inset = right === edgeOfPage ? (s.level === 'jun1' ? 12.6 : 11.7) : short ? 10 : 12.45;
    s.horizontal(points, { ...gothic(5.25), sx: short ? 1.22 : 1.1 }, right - inset, top + (row ? 101.8 : 102.35));
    const field = (i: number) => typeof ref === 'function' ? ref(i) : { ref: `${ref}.${i}`, answer: 0 };
    for (let i = 0; i < count; i++) {
      const edge = right - width * i;
      const x = edge - width / 2;
      const thick = i % group === 0;
      if (i) s.rule(edge, top + (paired && !thick ? header : 0), edge, top + height, thick ? GROUP_RULE : RULE);
      if (paired && thick) s.horizontal(kanaNumbers[i / 2], mincho(9.6), edge - width, top + (s.level === 'jun1' ? 9.7 : 10.6));
      if (katakana) s.horizontal(kanaNumbers[i], mincho(9.6), x, top + 10.8);
      else s.horizontal(String(i + 1), mincho(10.1), x, top + (paired ? 25.23 : 11.08), 10.25);
      const target = field(i);
      answerCell(s, target.ref, face, answers[i] ?? [], x, top, width);
      s.hit(target.ref, edge - width, top, width, height, target.answer);
    }
    for (let i = count; i < answers.length; i++) s.clip(field(i).ref);
  }

  pairs(row: number, right: number, names: string[], points: string, answers: Answers[], ref: string) {
    const { sheet: s } = this;
    const { tops, height } = this.places;
    const top = tops[row];
    const header = 14.45;
    const half = (height - header) / 2;
    const first = right - 24.6;
    const count = answers[0].length;
    const left = first - count * WIDE;
    s.box(left, top, right, top + height, RULE);
    s.rule(left, top + header, right, top + header, RULE);
    s.rule(left, top + header + half, right, top + header + half, RULE);
    s.horizontal(points, { ...gothic(5.25), sx: 1.22 }, right - 12.2, top + 101.8);
    const middle = (part: number) => top + header + half * (part + 0.5);
    names.forEach((name, part) => s.vertical(name, gothic(12.4), (first + right) / 2, middle(part) - 6.2));
    for (let i = 0; i < count; i++) {
      const edge = first - WIDE * i;
      s.rule(edge, top, edge, top + height, i ? RULE : GROUP_RULE);
      s.horizontal(String(i + 1), mincho(10.1), edge - WIDE / 2, top + 11.08, 10.25);
      answers.forEach((entries, part) => {
        const words = [...new Set(entries[i])];
        const { size } = FACES.kanji;
        const step = Math.min(size, (WIDE - 2) / Math.max(1, words.length));
        const sx = words.length === 1 ? 1 : Math.min(1, (step - 0.6) / size);
        if (size * sx < MIN_READABLE_SIDE_B4_PT.kanji) s.flag(`${ref}.${i}`);
        words.forEach((word, j) => {
          const x = edge - WIDE / 2 + ((words.length - 1) / 2 - j) * step;
          const cells = textCells(word, { ...mincho(size), sx }, s.fonts);
          const length = Math.min(half - 3, setLine(cells).end);
          s.fit(`${ref}.${i}`, cells, x, middle(part) - length / 2, { height: length });
        });
        s.hit(`${ref}.${i}`, edge - WIDE, top + header + half * part, WIDE, half, part);
      });
    }
  }

  label(row: number, n: number, x: number, points: number, text?: string) {
    const { sheet: s } = this;
    const { tops, right, nameX, numeralDyByRow = [] } = this.places;
    const top = tops[row];
    const bracket = { ...mincho(11.1), sx: 0.57 };
    const number = x > right ? nameX : x;
    const line = top + (numeralDyByRow[row] ?? 0);
    s.horizontal('（', bracket, number - 6.4, line + 9.35);
    s.horizontal('一二三四五六七八九十'[n - 1], gothic(8.05), number, line + 8.1);
    s.horizontal('）', bracket, number + 6.4, line + 9.35);
    const paren = { ...mincho(9.6), sx: 0.79 };
    const score = x > right ? nameX + 0.31 : x;
    s.horizontal('（', paren, score - 9, top + 94.15);
    s.horizontal(String(points), { ...gothic(8.6), sx: 1.11 }, score, top + 94.15);
    s.horizontal('）', paren, score + 9, top + 94.15);
    if (text) s.vertical(text, gothic(11.05), x, top + 14.5, 11.56);
  }

  passages(row: number, right: number, gap: number, paper: Paper, answers: { kaki: Answers; yomi: Answers }) {
    const marks = passageMarks(paper.passages);
    const indices = paper.passages.map(() => 0);
    const targets = marks.map(({ passage }) => ({ ref: `passages.${passage}`, answer: indices[passage]++ }));
    const target = (style: 'kaki' | 'yomi') => {
      const refs = targets.filter((_, i) => marks[i].style === style);
      return (i: number) => refs[i] ?? { ref: 'passages.0' };
    };
    const counts = passageCounts(paper, marks);
    const writing = Math.min(MAX_MARKS, counts.writing);
    const reading = Math.min(MAX_MARKS, counts.reading);
    const scale = Math.min(1, (right - gap - 121.55) / (WIDE * writing + NARROW * reading));
    const readingRight = right - WIDE * writing * scale - gap;
    this.grid(row, right, 'kanji', 5, `2×${writing}`, answers.kaki, target('kaki'), writing, WIDE * scale);
    this.grid(row, readingRight, 'kana', 5, `1×${reading}`, answers.yomi, target('yomi'), reading, NARROW * scale);
    return { readingRight, points: 2 * writing + reading };
  }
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
    const plain = textCells(word, { ...mincho(size), sx: scale }, s.fonts);
    const cells = kanji && s.level === 'jun1' ? otherForms(plain) : plain;
    let h = height;
    if (cells !== plain) h = Math.min(maxHeight, setLine(cells).end);
    else if (cells.length === 1) h = size;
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

function otherForms(cells: Cell[]): Cell[] {
  let inside = false;
  let found = false;
  const set = cells.map((cell) => {
    const { size } = cell.style;
    const style = { ...cell.style, size: size * 0.855 };
    const body = size * 0.277;
    if (isOpening(cell) || isClosing(cell)) {
      inside = isOpening(cell);
      found = true;
      const start = inside ? 0.5 * style.size : 0;
      return { ...cell, style, lead: 0, trail: 0, body, inset: start + (0.5 * style.size - body) / 2 };
    }
    return inside ? { ...cell, style, body: style.size } : cell;
  });
  return found ? set : cells;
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
