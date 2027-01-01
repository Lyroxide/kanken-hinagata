import type { Fonts } from '../layout/display.ts';
import { kanaNumbers, passageCounts, passageMarks } from './answers.ts';
import { graphemes, splitYoji, yojiHalf } from './choices.ts';
import { confirmKey, unconfirmed } from './confirm.ts';
import { checkHomophones } from './homophones.ts';
import type { Misplaced } from './homophones.ts';
import { annotate, inlineText } from './inline.ts';
import { inspectField, kanjiIn, kanjiMessage, level1Kanji, levelOf, standardForm } from './kanji.ts';
import type { KanjiIssue } from './kanji.ts';
import { alternatives, BLANK, parseMarkup, parseQuestion } from './markup.ts';
import type { MarkStyle } from './markup.ts';
import { checkOverlaps } from './overlaps.ts';
import type { Overlap, Place } from './overlaps.ts';
import { COUNTS, isJun1, passageKakiCount } from './paper.ts';
import type { ConfirmKey, Half, Jun1Paper, Paper, Question } from './paper.ts';

export type Section = 'meta' | 'yomi' | 'kaki' | 'goi' | 'yoji' | 'jukujikun' | 'onkun' | 'tairui' | 'koji' | 'passages'
  | 'hyogai' | 'kyotsu' | 'goji';

export const sectionFor = (ref: string): Section => ref.startsWith('yoji') ? 'yoji' : ref.split('.')[0] as Section;

export interface Problem {
  /** The field it is about, as in HitItem: a path into the paper, counting from 0. */
  ref: string;
  answer?: number;
  section: Section;
  level: 'missing' | 'warning' | 'flagged';
  blocksPrint?: true;
  kanji?: KanjiIssue;
  overlap?: Overlap;
  misplaced?: Misplaced;
  message: string;
  confirmKey?: ConfirmKey;
  missingMarks?: number;
}

function aboutPlaces(places: Place[], message: string): Problem {
  return {
    ref: places[0].ref, section: sectionFor(places[0].ref), level: 'warning', message,
    confirmKey: confirmKey(places.map((place) => place.ref), message),
  };
}

export const overlapProblem = (overlap: Overlap): Problem => ({
  ...aboutPlaces([...overlap.places, ...overlap.mentions], overlap.message), overlap,
});

const HIRAGANA = /^[ぁ-ゖー]+$/;
const KATAKANA = /^[ァ-ヺー]+$/;
const KANA = /^[ぁ-ゖァ-ヺー・]+$/;
const KANJI = /\p{Script=Han}/u;
const ONLY_KANJI = /^[\p{Script=Han}\p{Variation_Selector}（）()]+$/u;
const NOT_HIRAGANA = 'にひらがな以外の文字があります';
const EXPOSED_ANSWER = /[【［][^】］\n]*[｜|]|[｜|][^【［\n]*[】］]/;

const DUMMY = '答えにならない選択肢';
const filled = (text: string) => !!alternatives(text).length;

class Report {
  readonly problems: Problem[];
  readonly section: Section;
  readonly ref: string;
  readonly who: string;
  readonly subject: string;
  readonly answer?: number;

  constructor(problems: Problem[], section: Section, ref: string, who: string, subject: string, answer?: number) {
    this.problems = problems;
    this.section = section;
    this.ref = ref;
    this.who = who;
    this.subject = subject;
    this.answer = answer;
  }

  get place() {
    return { ref: this.ref, section: this.section, ...this.answer !== undefined && { answer: this.answer } };
  }

  missing(message: string) {
    this.problems.push({ ...this.place, level: 'missing', message: this.who + message });
  }

  warn(message: string) {
    this.problems.push({
      ...this.place, level: 'warning', message: this.who + message,
      confirmKey: confirmKey(this.ref, this.subject + message),
    });
  }

  block(message: string) {
    this.problems.push({ ...this.place, level: 'warning', blocksPrint: true, message: this.who + message });
  }

  spelling(kanji: KanjiIssue, who: string, message = kanjiMessage(kanji)) {
    this.problems.push({
      ...this.place, level: 'warning', kanji, message: who + message,
      confirmKey: confirmKey(this.ref, `${kanji.field} ${message}`),
    });
  }

  started(parts: Record<string, string>): boolean {
    const names = Object.keys(parts);
    const empty = names.filter((name) => !filled(parts[name]));
    if (empty.length === names.length) this.missing('がまだ空欄です');
    else for (const name of empty) this.missing(`の${name}がありません`);
    return empty.length < names.length;
  }

  expect(pattern: RegExp, name: string, value: string, wrong: string) {
    const odd = alternatives(value).find((v) => !pattern.test(v));
    if (odd) this.warn(`の${name}「${odd}」${wrong}`);
  }

  hiragana(name: string, value: string) {
    this.expect(HIRAGANA, name, value, NOT_HIRAGANA);
  }

  kanji(name: string, value: string) {
    const odd = alternatives(value).find((v) => !KANJI.test(v) || !ONLY_KANJI.test(v));
    if (odd) this.warn(`の${name}「${odd}」に漢字${KANJI.test(odd) ? '以外の文字があります' : 'がありません'}`);
  }

  withinJun1(field: string, word: string, offset = 0) {
    const seen = new Set<string>();
    for (const issue of level1Kanji(word)) {
      const { char, start, end } = issue;
      if (seen.has(char)) continue;
      seen.add(char);
      this.spelling({ ...issue, field, count: 1, canRuby: false, start: offset + start, end: offset + end }, this.who,
        `${word === char ? '' : `「${word}」の`}「${char}」は一級配当漢字です（準一級の出題範囲外）`);
    }
  }

  fourKanji(word: string) {
    const odd = alternatives(word).find((w) => graphemes(w).length !== 4);
    if (odd) this.warn(`の「${odd}」が四文字ではありません`);
  }

  plain(...texts: string[]) {
    if (texts.some((text) => EXPOSED_ANSWER.test(text))) this.block('に答えの記号が残っています。問題と答えは別の欄に入力してください');
  }
}

export function checkPaper(paper: Paper, fonts?: Fonts): Problem[] {
  const problems: Problem[] = [];
  const at: At = (section, ref, who = '', subject = '', answer) => new Report(problems, section, ref, who, subject, answer);

  const questions = (section: 'yomi' | 'kaki' | 'koji' | 'hyogai', style: MarkStyle) =>
    paper[section]?.forEach((question, i) => checkQuestion(at(section, `${section}.${i}`, `${i + 1}番`), question, style));

  const box = (section: Section, path: string, items: string[], dummies: string[], who = '') => {
    items.forEach((entry, i) => at(section, `${path}.items.${i}`, who).plain(entry));
    dummies.forEach((entry, i) => at(section, `${path}.dummies.${i}`, who).plain(entry));
  };
  const blankDummies = (section: Section, path: string, dummies: string[], who = '') => {
    const blank = dummies.flatMap((dummy, i) => (filled(dummy) ? [] : [i]));
    if (blank.length) at(section, `${path}.dummies.${blank[0]}`, who).missing(`${DUMMY}があと${blank.length}つ空欄です`);
  };
  const dummyReadings = (section: Section, path: string, dummies: string[], who = '') =>
    dummies.forEach((dummy, i) => at(section, `${path}.dummies.${i}`, `${who}${DUMMY}`).hiragana('読み', dummy));

  if (!paper.meta.title.trim()) at('meta', 'meta.title').missing('模試の名前がまだ空欄です');

  questions('yomi', 'yomi');
  if (isJun1(paper)) {
    questions('hyogai', 'yomi');
    paper.hyogai.forEach(({ text }, i) => {
      const target = parseQuestion(text, 'yomi').find((s) => s.kind === 'mark')?.text ?? '';
      const rare = notJouyou(target);
      if (rare) at('hyogai', `hyogai.${i}`, `${i + 1}番`).warn(`の「${rare}」は常用漢字ではありません`);
    });
    checkKyotsu(paper, at);
    const { items, dummies } = paper.kyotsu;
    blankDummies('kyotsu', 'kyotsu', dummies);
    dummyReadings('kyotsu', 'kyotsu', dummies);
    box('kyotsu', 'kyotsu', items.map((item) => item.reading), dummies);
  }
  questions('kaki', 'kaki');
  if (isJun1(paper)) checkGoji(paper, at);

  const { goi, yojiKaki, yojiImi, tairui } = paper;
  goi.items.forEach(({ meaning, answer, reading }, i) => {
    const report = at('goi', `goi.items.${i}`, `${i + 1}番`);
    if (!report.started({ 意味: meaning, 答え: answer, 読み: reading })) return;
    checkDelimiters(report, meaning);
    report.kanji('答え', answer);
    report.hiragana('読み', reading);
  });
  blankDummies('goi', 'goi', goi.dummies);
  dummyReadings('goi', 'goi', goi.dummies);
  box('goi', 'goi', goi.items.map((item) => item.reading), goi.dummies);

  yojiKaki.items.forEach(({ word, reading }, i) => {
    const report = at('yoji', `yojiKaki.items.${i}`, `問1の${i + 1}番`);
    if (!report.started({ 四字熟語: word, 読み: reading })) return;
    report.plain(word);
    report.fourKanji(word);
    const visible = yojiHalf(i) === 'first' ? 1 : 0;
    const shown = new Set(alternatives(word).map((entry) => splitYoji(entry)[visible]));
    if (shown.size > 1) report.warn('の別解で、問題に印刷される二字が一致していません');
    report.hiragana('読み', reading);
  });
  dummyReadings('yoji', 'yojiKaki', yojiKaki.dummies, '問1の');
  box('yoji', 'yojiKaki', yojiKaki.items.map((item) => item.reading), yojiKaki.dummies, '問1の');

  yojiImi.items.forEach(({ meaning, word, reading }, i) => {
    const report = at('yoji', `yojiImi.items.${i}`, `問2の${i + 1}番`);
    if (!report.started({ 意味: meaning, 四字熟語: word, 読み: reading })) return;
    checkDelimiters(report, meaning);
    report.fourKanji(word);
    report.hiragana('読み', reading);
  });
  const dummyWords = yojiImi.dummies.map((dummy) => dummy.word);
  blankDummies('yoji', 'yojiImi', dummyWords, '問2の');
  dummyWords.forEach((word, i) => at('yoji', `yojiImi.dummies.${i}`, `問2の${DUMMY}`).fourKanji(word));
  box('yoji', 'yojiImi', yojiImi.items.map((item) => item.word), dummyWords, '問2の');

  paper.jukujikun.forEach(({ word, reading }, i) => {
    const report = at('jukujikun', `jukujikun.${i}`, `${i + 1}番`);
    report.plain(word);
    if (report.started({ 言葉: word, 読み: reading })) report.expect(KANA, '読み', reading, 'にかな以外の文字があります');
  });

  paper.onkun.forEach(({ jukugo, on, kunWord, kun }, i) => {
    const report = at('onkun', `onkun.${i}`, kanaNumbers[i]);
    if (!report.started({ 熟語: jukugo, 音読み: on, 訓読みの語: kunWord, 訓読み: kun })) return;
    report.plain(jukugo, kunWord);
    report.hiragana('音読み', on);
    report.hiragana('訓読み', kun);
    for (const word of alternatives(jukugo)) {
      const inWord = new Set(standardKanji(word));
      for (const other of alternatives(kunWord)) {
        if (!standardKanji(other).some((ch) => inWord.has(ch))) report.warn(`の「${word}」と「${other}」に共通の漢字がありません`);
      }
    }
  });

  tairui.items.forEach(({ word, answer, reading }, i) => {
    const report = at('tairui', `tairui.items.${i}`, `${i + 1}番`);
    if (!report.started({ 問題の語: word, 答え: answer, 読み: reading })) return;
    report.plain(word);
    report.kanji('答え', answer);
    report.hiragana('読み', reading);
  });
  dummyReadings('tairui', 'tairui', tairui.dummies);
  box('tairui', 'tairui', tairui.items.map((item) => item.reading), tairui.dummies);

  questions('koji', 'kaki');
  checkPassages(paper, problems, at);
  checkCharacters(paper, fonts, at);
  if (isJun1(paper)) checkTestedLevel(paper, at);
  for (const misplaced of checkHomophones(paper)) problems.push({ ...aboutPlaces(misplaced.places, misplaced.message), misplaced });
  for (const overlap of checkOverlaps(paper)) problems.push(overlapProblem(overlap));
  return problems;
}

type At = (section: Section, ref: string, who?: string, subject?: string, answer?: number) => Report;

const standardKanji = (text: string) => Array.from(kanjiIn(text), (m) => standardForm(m[0]));

const notJouyou = (text: string) => Array.from(kanjiIn(text), (m) => m[0]).find((ch) => levelOf(ch) !== 'jouyou');

const isKanji = (text: string) => graphemes(text).length === 1 && KANJI.test(text);

function checkKyotsu({ kyotsu }: Jun1Paper, at: At) {
  kyotsu.items.forEach(({ first, second, answer, reading }, i) => {
    const report = at('kyotsu', `kyotsu.items.${i}`, `${i + 1}番`);
    if (!report.started({ 一つ目の文: first, 二つ目の文: second, 答え: answer, 読み: reading })) return;
    for (const [name, text] of [['一つ目', first], ['二つ目', second]]) {
      checkDelimiters(report, text);
      const blanks = text.match(BLANK)?.length ?? 0;
      if (text.trim() && !blanks) report.missing(`の${name}の文に空欄（　）がありません`);
      if (blanks > 1) report.warn(`の${name}の文に空欄が${blanks}か所あります。1か所だけにしてください`);
    }
    const shown = new Set(standardKanji(first + second));
    for (const kanji of alternatives(answer)) {
      if (!isKanji(kanji)) report.warn(`の答え「${kanji}」が漢字一字ではありません`);
      else if (notJouyou(kanji)) report.warn(`の答え「${kanji}」は常用漢字ではありません`);
      if (shown.has(standardForm(kanji))) report.warn(`の答え「${kanji}」が問題文に出ています`);
    }
    report.hiragana('読み', reading);
  });
}

function checkGoji({ goji }: Jun1Paper, at: At) {
  goji.forEach(({ text, wrong, right }, i) => {
    const report = at('goji', `goji.${i}`, `${i + 1}番`);
    if (!report.started({ 問題文: text, 誤字: wrong, 正しい漢字: right })) return;
    checkDelimiters(report, text);
    for (const kanji of [...alternatives(wrong), ...alternatives(right)]) {
      if (!isKanji(kanji)) report.warn(`の「${kanji}」が漢字一字ではありません`);
    }
    if (!isKanji(wrong.trim()) || !text.trim()) return;
    const found = standardKanji(inlineText(text).text).filter((ch) => ch === standardForm(wrong.trim())).length;
    if (!found) report.warn(`の誤字「${wrong.trim()}」が問題文にありません`);
    if (found > 1) report.warn(`の誤字「${wrong.trim()}」が問題文に${found}か所あります`);
    if (alternatives(right).includes(wrong.trim())) report.warn('の誤字と正しい漢字が同じです');
  });
}

function checkDelimiters(report: Report, source: string) {
  const exposed = parseMarkup(source).some((s) => s.kind === 'text' && EXPOSED_ANSWER.test(s.text));
  if (exposed) report.block('の傍線のかっこが正しくありません。答えが問題文に残っています');
}

function checkQuestion(report: Report, { text, answer }: Question, style: MarkStyle) {
  if (!report.started({ 問題文: text, 答え: answer })) return;
  checkDelimiters(report, text);
  const marks = parseQuestion(text, style).filter((s) => s.kind === 'mark');
  if (text.trim() && !marks.length) report.missing('に傍線がありません。答えさせる部分を選んで、傍線を付けてください');
  if (marks.length > 1) report.warn(`に傍線が${marks.length}か所あります。1か所だけにしてください`);
  if (style === 'yomi') return report.hiragana('答え', answer);
  report.kanji('答え', answer);
  for (const mark of marks) if (!KATAKANA.test(mark.text)) report.warn(`の傍線部「${mark.text}」がカタカナではありません`);
}

const aboutAllPassages = (message: string) =>
  ({ ref: 'passages.0', section: 'passages', message, confirmKey: confirmKey('passages', message) }) as const;

function checkPassages(paper: Paper, problems: Problem[], at: At) {
  const { passages } = paper;
  const marks = passageMarks(passages);
  passages.forEach(({ body, source }, i) => {
    const ref = `passages.${i}`;
    const who = `文章${String.fromCharCode(65 + i)}`;
    const report = at('passages', ref, who);
    checkDelimiters(report, source);
    if (!body.trim()) return report.missing(source.trim() ? 'の本文がありません' : 'がまだ空欄です。使わないときは削除してください');
    checkDelimiters(report, body);
    if (!source.trim()) report.warn('に出典（作者と作品名）がありません');
    marks.filter((m) => m.passage === i).forEach((mark, n) => {
      const number = mark.style === 'kaki' ? `書き取り${mark.number}` : `読み${kanaNumbers[mark.number - 1] ?? mark.number}`;
      const question = at('passages', ref, `${who}の${number}「${mark.text}」`, `「${mark.text}」`, n);
      if (!filled(mark.answer)) question.missing('の答えがありません');
      else if (mark.style === 'yomi') question.hiragana('答え', mark.answer);
      else question.kanji('答え', mark.answer);
      if (mark.style === 'kaki' && !KATAKANA.test(mark.text)) question.warn('がカタカナではありません');
    });
  });
  if (!passages.some(({ body }) => body.trim())) return;
  const count = (style: MarkStyle, name: string, wanted: number) => {
    const found = marks.filter((m) => m.style === style).length;
    const message = `文章題の${name}が${found}問あります（本番は${wanted}問）`;
    if (found < wanted) problems.push({ ...aboutAllPassages(message), level: 'missing', missingMarks: wanted - found });
    if (found > wanted) problems.push({ ...aboutAllPassages(message), level: 'warning' });
  };
  count('kaki', '書き取り', passageKakiCount(paper));
  count('yomi', '読み', COUNTS.passageYomi);
}

function checkCharacters(paper: Paper, fonts: Fonts | undefined, at: At) {
  const look = (section: Section, ref: string, fields: object, who = '') => {
    const report = at(section, ref);
    const texts: string[] = [];
    for (const [field, value] of Object.entries(fields)) {
      if (typeof value !== 'string') continue;
      texts.push(value);
      for (const issue of inspectField(value, field, isJun1(paper))) report.spelling(issue, who);
    }
    if (!fonts) return;
    const chars = graphemes(texts.join(' '));
    const lacking = new Set(chars.filter((c) => c.trim() && !fonts.resolve('mincho', c)));
    if (lacking.size) report.block(`「${[...lacking].join('」「')}」は印刷できない文字です。ほかの字に替えてください`);
    if (fonts.supportsVariant) {
      const generic = new Set(chars.filter((c) => /\p{Script=Han}[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/u.test(c)
        && !lacking.has(c) && !fonts.supportsVariant!(c)));
      if (generic.size) report.warn(`「${[...generic].join('」「')}」は指定された異体字ではなく、標準の字形で印刷されます`);
    }
  };
  const { meta, goi, yojiKaki, yojiImi, tairui } = paper;
  const list = (section: Section, path: string, entries: (object | string)[]) =>
    entries.forEach((entry, i) => {
      const prefix = path.startsWith('yojiKaki') ? '問1の' : path.startsWith('yojiImi') ? '問2の' : '';
      const who = section === 'passages' ? `文章${String.fromCharCode(65 + i)}` : section === 'onkun' ? kanaNumbers[i] :
        prefix + (path.endsWith('.dummies') ? `追加の選択肢${i + 1}` : `${i + 1}番`);
      look(section, `${path}.${i}`, typeof entry === 'string' ? { reading: entry } : entry, who + 'の');
    });
  for (const [name, text] of Object.entries(meta)) look('meta', `meta.${name}`, { [name]: text });
  list('yomi', 'yomi', paper.yomi);
  list('kaki', 'kaki', paper.kaki);
  list('goi', 'goi.items', goi.items);
  list('goi', 'goi.dummies', goi.dummies);
  list('yoji', 'yojiKaki.items', yojiKaki.items);
  list('yoji', 'yojiKaki.dummies', yojiKaki.dummies);
  list('yoji', 'yojiImi.items', yojiImi.items);
  list('yoji', 'yojiImi.dummies', yojiImi.dummies);
  list('jukujikun', 'jukujikun', paper.jukujikun);
  list('onkun', 'onkun', paper.onkun);
  list('tairui', 'tairui.items', tairui.items);
  list('tairui', 'tairui.dummies', tairui.dummies);
  list('koji', 'koji', paper.koji);
  list('passages', 'passages', paper.passages);
  if (!isJun1(paper)) return;
  list('hyogai', 'hyogai', paper.hyogai);
  list('kyotsu', 'kyotsu.items', paper.kyotsu.items);
  list('kyotsu', 'kyotsu.dummies', paper.kyotsu.dummies);
  list('goji', 'goji', paper.goji);
}

function checkTestedLevel(paper: Jun1Paper, at: At) {
  const words = (report: Report, field: string, text: string, part = (word: string) => ({ word, offset: 0 })) => {
    for (const whole of alternatives(text)) {
      const { word, offset } = part(whole);
      report.withinJun1(field, word, text.indexOf(whole) + offset);
    }
  };
  const half = (which: Half) => (whole: string) => {
    const [first, last] = splitYoji(whole);
    return which === 'first' ? { word: first, offset: 0 } : { word: last, offset: first.length };
  };
  paper.yomi.forEach(({ text }, i) => {
    for (const { part, start } of annotate(parseQuestion(text, 'yomi'))) {
      if (part.kind === 'mark') at('yomi', `yomi.${i}`, `${i + 1}番の`).withinJun1('text', part.text, start);
    }
  });
  paper.onkun.forEach((item, i) => {
    for (const field of ['jukugo', 'kunWord'] as const) words(at('onkun', `onkun.${i}`, `${kanaNumbers[i]}の`), field, item[field]);
  });
  paper.kaki.forEach(({ answer }, i) => words(at('kaki', `kaki.${i}`, `${i + 1}番の`), 'answer', answer));
  paper.goji.forEach(({ wrong, right }, i) => {
    const report = at('goji', `goji.${i}`, `${i + 1}番の`);
    words(report, 'wrong', wrong);
    words(report, 'right', right);
  });
  paper.yojiKaki.items.forEach(({ word }, i) =>
    words(at('yoji', `yojiKaki.items.${i}`, `問1の${i + 1}番の`), 'word', word, half(yojiHalf(i))));
  paper.yojiImi.items.forEach((item, i) =>
    words(at('yoji', `yojiImi.items.${i}`, `問2の${i + 1}番の`), 'word', item.word, half(item.half)));
  paper.tairui.items.forEach(({ answer }, i) => words(at('tairui', `tairui.items.${i}`, `${i + 1}番の`), 'answer', answer));
  paper.koji.forEach(({ answer }, i) => words(at('koji', `koji.${i}`, `${i + 1}番の`), 'answer', answer));
  const marks = passageMarks(paper.passages);
  paper.passages.forEach(({ body }, i) => {
    const numbered = marks.filter((mark) => mark.passage === i);
    annotate(parseMarkup(body)).filter(({ part }) => part.kind === 'mark').forEach(({ part, start }, n) => {
      const { style, number, answer } = numbered[n];
      const label = style === 'kaki' ? `書き取り${number}` : `読み${kanaNumbers[number - 1] ?? number}`;
      const report = at('passages', `passages.${i}`, `文章${String.fromCharCode(65 + i)}の${label}の`, '', n);
      if (style === 'kaki') words(report, `answer.${n}`, answer);
      else report.withinJun1('body', part.text, start);
    });
  });
}

export interface Progress {
  done: number;
  total: number;
}

export function progress(paper: Paper, unconfirmedProblems = unconfirmed(paper, checkPaper(paper))): Record<Section, Progress> {
  const unfinished = new Set(unconfirmedProblems.filter((p) => p.level === 'missing').map((p) => p.ref));
  const count = (...lists: [path: string, length: number][]): Progress => {
    const total = lists.reduce((sum, [, length]) => sum + length, 0);
    const open = lists.reduce((sum, [path, length]) => sum + Array.from({ length }, (_, i) => `${path}.${i}`).filter((ref) => unfinished.has(ref)).length, 0);
    return { done: total - open, total };
  };
  const marks = passageMarks(paper.passages);
  const { writing, reading } = passageCounts(paper, marks);
  const started = paper.passages.some(({ body }) => body.trim());
  const missingMarks = unconfirmedProblems.reduce((sum, p) => sum + (p.missingMarks ?? 0), 0);
  const onkun = paper.onkun.flatMap((q) => [filled(q.jukugo) && filled(q.on), filled(q.kunWord) && filled(q.kun)]);
  return {
    meta: { done: unfinished.has('meta.title') ? 0 : 1, total: 1 },
    yomi: count(['yomi', COUNTS.yomi]),
    kaki: count(['kaki', COUNTS.kaki]),
    goi: count(['goi.items', paper.goi.items.length]),
    yoji: count(['yojiKaki.items', COUNTS.yojiKaki], ['yojiImi.items', COUNTS.yojiImi]),
    jukujikun: count(['jukujikun', paper.jukujikun.length]),
    onkun: { done: onkun.filter(Boolean).length, total: onkun.length },
    tairui: count(['tairui.items', COUNTS.tairui]),
    koji: count(['koji', COUNTS.koji]),
    passages: { done: marks.filter((mark) => filled(mark.answer)).length, total: started ? marks.length + missingMarks : writing + reading },
    hyogai: count(['hyogai', paper.hyogai?.length ?? 0]),
    kyotsu: count(['kyotsu.items', paper.kyotsu?.items.length ?? 0]),
    goji: count(['goji', paper.goji?.length ?? 0]),
  };
}
