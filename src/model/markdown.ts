import { graphemes, yojiHalf } from './choices.ts';
import { setMarkAnswer, splitInlineAnswer, splitInlineCorrection } from './edit.ts';
import { alternatives, parseMarkup } from './markup.ts';
import { COUNTS, emptyPaper, isJun1, levelNames } from './paper.ts';
import type { Level, Paper, Passage, Question } from './paper.ts';

export interface Imported {
  paper: Paper;
  notices: string[];
}

export const MAX_PASSAGES = 6;

const PASSAGES = '文章題';
type SectionName = '音読み' | '訓読み' | '書き取り' | '語選択' | '四字熟語' | '四字熟語の意味' | '熟字訓' | '音訓' | '対義語' | '類義語' | '故事成語'
  | '表外の読み' | '共通の漢字' | '誤字訂正';
const SECTIONS: Record<Level, SectionName[]> = {
  1: ['音読み', '訓読み', '書き取り', '語選択', '四字熟語', '四字熟語の意味', '熟字訓', '音訓', '対義語', '類義語', '故事成語'],
  jun1: ['音読み', '訓読み', '表外の読み', '音訓', '共通の漢字', '書き取り', '誤字訂正', '四字熟語', '四字熟語の意味', '対義語', '類義語', '故事成語'],
};
const ONLY_JUN1 = SECTIONS.jun1.filter((name) => !SECTIONS[1].includes(name));
const SENTENCES: SectionName[] = ['音読み', '訓読み', '書き取り', '故事成語', '表外の読み', '誤字訂正'];
const ALIASES: Record<string, SectionName> = {
  '熟字訓・当て字': '熟字訓',
  '当て字・熟字訓': '熟字訓',
  '故事・成語・諺': '故事成語',
  '表外読み': '表外の読み',
  '共通漢字': '共通の漢字',
};

const toSection = (heading: string): SectionName | undefined =>
  [...SECTIONS[1], ...ONLY_JUN1].find((name) => name === heading) ?? ALIASES[heading];

const documentLevel = ({ title, sections }: Document): Level =>
  /準\s*[一1１]\s*級/.test(title) || ONLY_JUN1.some((name) => sections.has(name)) ? 'jun1' : '1';

/** Dictionary files also use headings like 訓読み. Require a question, not just the heading. */
export function isMarkdownPaper(text: string): boolean {
  const doc = readDocument(text, []);
  for (const { title, lines } of doc.passages) {
    if (!lines.length) continue;
    if (!doc.passagesOnly || (title && parseMarkup(lines.join('\n')).some((s) => s.kind === 'mark' && s.answer))) return true;
  }
  for (const [section, lines] of doc.sections) {
    const sentence = SENTENCES.includes(section);
    if (lines.some((line) => !line.startsWith('|') &&
      (sentence ? parseMarkup(line).some((s) => s.kind === 'mark') : takeWord(line)))) return true;
  }
  return false;
}

export function importMarkdown(text: string): Imported {
  const notices: string[] = [];
  const doc = readDocument(text, notices);
  const level = documentLevel(doc);
  const paper = emptyPaper(level);
  const unsure: string[] = [];

  const clean = (answer: string, where: string): string => {
    if (/[?？]\s*(?:$|[／/])/.test(answer)) unsure.push(where);
    return alternatives(answer.replace(/[?？]+\s*(?=$|[／/])/g, '')).join('／');
  };

  const fill = <T>(name: SectionName, slots: T[], from: number, count: number, read: (line: string, index: number, where: string) => T | null) => {
    const lines = doc.sections.get(name);
    if (!lines) return;
    lines.slice(0, count).forEach((line, i) => {
      const where = `${name}の${i + 1}`;
      const slot = read(line, from + i, where);
      if (slot) slots[from + i] = slot;
      else notices.push(`${where}を読み取れませんでした：${line}`);
    });
    if (lines.length > count) notices.push(`${name}は${count}問までなので、${count + 1}問目から後の${lines.length - count}問を省きました。`);
    if (lines.length < count) notices.push(`${name}が${lines.length}問しかありません（本番は${count}問）。残りは空欄です。`);
  };

  const sentence = (line: string, _: number, where: string): Question | null => {
    const { text, answer } = splitInlineAnswer({ text: line.split('→')[0].trim(), answer: '' });
    if (!parseMarkup(text).some((s) => s.kind === 'mark')) return null;
    return { text, answer: clean(answer, where) };
  };

  const halfReading = (word: string, reading: string, half: 'first' | 'last', where: string): string => {
    const halves = alternatives(reading).map((full) => splitYojiReading(word, full)?.[half === 'first' ? 0 : 1]);
    if (halves.every((h) => h !== undefined)) return [...new Set(halves)].join('／');
    notices.push(`${where}「${word}」の読みを前後に分けられませんでした。${half === 'first' ? '前' : '後ろ'}の二字の読みを入力してください（全体の読み：${reading}）。`);
    return '';
  };

  paper.meta.title = doc.title;
  fill('音読み', paper.yomi, 0, 20, sentence);
  fill('訓読み', paper.yomi, 20, 10, sentence);

  const writing = doc.sections.get('書き取り')?.length ?? 0;
  const kokujiFrom = 18;
  const withoutKokuji = level === '1' && writing <= kokujiFrom;
  fill('書き取り', paper.kaki, 0, withoutKokuji ? kokujiFrom : COUNTS.kaki, sentence);
  if (writing && withoutKokuji) notices.push('書き取りの19と20（国字）は元のデータに含まれないため、空欄です。');

  if (isJun1(paper)) {
    fill('表外の読み', paper.hyogai, 0, COUNTS.hyogai, sentence);
    fill('共通の漢字', paper.kyotsu.items, 0, COUNTS.kyotsu, (line, _, where) => {
      const entry = takeWord(line);
      const [first, second, ...more] = entry ? afterColon(entry.rest).split('／').map((part) => part.trim()) : [];
      if (!entry || !first || !second || more.length) return null;
      return { first, second, answer: clean(entry.word, where), reading: clean(entry.reading, where) };
    });
    fill('誤字訂正', paper.goji, 0, COUNTS.goji, (line, _, where) => {
      const { text, wrong, right } = splitInlineCorrection({ text: line.split('→')[0].trim(), wrong: '', right: '' });
      return wrong ? { text, wrong, right: clean(right, where) } : null;
    });
  } else fill('語選択', paper.goi.items, 0, COUNTS.goi, (line, _, where) => {
    const entry = takeWord(line);
    return entry && { meaning: afterColon(entry.rest), answer: clean(entry.word, where), reading: clean(entry.reading, where) };
  });

  fill('四字熟語', paper.yojiKaki.items, 0, COUNTS.yojiKaki, (line, i, where) => {
    const entry = takeWord(line);
    if (!entry) return null;
    const word = clean(entry.word, where);
    return { word, reading: halfReading(word, clean(entry.reading, where), yojiHalf(i), where) };
  });

  fill('四字熟語の意味', paper.yojiImi.items, 0, COUNTS.yojiImi, (line, _, where) => {
    const entry = takeWord(line);
    if (!entry) return null;
    const word = clean(entry.word, where);
    return { meaning: afterColon(entry.rest), word, half: 'last', reading: halfReading(word, clean(entry.reading, where), 'last', where) };
  });
  if (doc.sections.has('四字熟語の意味')) {
    notices.push('四字熟語の問2は、どちらの二字の読みを問うのかが元のデータにないため、すべて後ろの二字にしました。');
  }
  const boxed = level === '1' ? '語選択' : '共通の漢字';
  if (doc.sections.has(boxed) || doc.sections.has('四字熟語の意味')) {
    notices.push(boxed + 'と四字熟語の問2の、答えにならない選択肢（ダミー）は元のデータにないため、空欄です。');
  }

  if (level === '1') fill('熟字訓', paper.jukujikun, 0, COUNTS.jukujikun, (line, _, where) => {
    const entry = takeWord(line);
    return entry && { word: clean(entry.word, where), reading: clean(entry.reading, where) };
  });

  fill('音訓', paper.onkun, 0, COUNTS.onkun, (line, _, where) => {
    const jukugo = takeWord(line);
    const kun = jukugo && takeWord(jukugo.rest.replace(/^[、,，]/, ''));
    if (!kun) return null;
    const kunWord = clean(kun.word, where);
    const stems = alternatives(clean(kun.reading, where)).map((reading) => withoutOkurigana(kunWord, reading));
    return { jukugo: clean(jukugo.word, where), on: clean(jukugo.reading, where), kunWord, kun: [...new Set(stems)].join('／') };
  });

  const pair = (line: string, _: number, where: string) => {
    const [, word, rest] = line.match(/^([^（(、,，]+)(?:[（(][^）)]*[）)])?\s*[、,，](.*)$/) ?? [];
    const answer = rest ? takeWord(rest) : null;
    return answer && { word: clean(word, where), answer: clean(answer.word, where), reading: clean(answer.reading, where) };
  };
  fill('対義語', paper.tairui.items, 0, 5, pair);
  fill('類義語', paper.tairui.items, 5, 5, pair);
  fill('故事成語', paper.koji, 0, COUNTS.koji, sentence);

  let writingNumber = 0;
  const passages = doc.passages.map(({ title, source, lines }, i): Passage => {
    const where = `文章題「${title}」`;
    if (!source) notices.push(`${where}に出典がありません。`);
    if (i >= MAX_PASSAGES) notices.push(`${where}は入りきらないので省きました（文章は${MAX_PASSAGES}つまでです）。`);
    const text = lines.join('\n');
    const body = parseMarkup(text).map((span, index, spans) => {
      const token = text.slice(span.start, span.end);
      if (span.kind !== 'mark') return token;
      if (span.style === 'kaki') {
        writingNumber++;
        const prev = spans[index - 1];
        if (prev?.kind === 'ruby' && prev.ruby.normalize('NFKC').match(/^[ぁ-ゖァ-ヺー]+(\d+)$/)?.[1] === String(writingNumber)) {
          notices.push(`${where}：「${prev.text}」のルビの末尾に次の設問番号「${writingNumber}」があります。原文を確認してください。`);
        }
      }
      return setMarkAnswer(token, 0, clean(span.answer, `${where}の「${span.text}」`));
    }).join('');
    return { body, source };
  });
  if (passages.length) paper.passages = passages.slice(0, MAX_PASSAGES);

  const foreign = [...doc.sections.keys()].filter((name) => !SECTIONS[level].includes(name));
  if (foreign.length) notices.push(`${levelNames[level]}にない大問は取り込めないので飛ばしました：${foreign.join('、')}`);
  const missing = [...SECTIONS[level].filter((name) => !doc.sections.has(name)), ...(passages.length ? [] : [PASSAGES])];
  if (missing.length) notices.push(`元のデータにない大問は空欄です：${missing.join('、')}`);
  if (unsure.length) notices.push(`元のデータで答えに「？」が付いていました。確かめてください：${[...new Set(unsure)].join('、')}`);
  return { paper, notices };
}

interface Document {
  title: string;
  passagesOnly: boolean;
  sections: Map<SectionName, string[]>;
  passages: { title: string; source: string; lines: string[] }[];
}

function readDocument(text: string, notices: string[]): Document {
  const lines = text.split(/\r\n?|\n/).map((line) => line.replace(/^\uFEFF/, '').trim());
  const passagesOnly = !lines.some((line) => line.startsWith('## '));
  const doc: Document = { title: '', passagesOnly, sections: new Map(), passages: [] };
  const passageHeading = passagesOnly ? '# ' : '### ';
  let inPassages = passagesOnly;
  let section: string[] | null = null;
  for (const line of lines) {
    if (!line || line.startsWith('```')) continue;
    if (line.startsWith('## ')) {
      const heading = line.slice(3).trim();
      const name = toSection(heading);
      inPassages = heading === PASSAGES;
      section = null;
      if (name) {
        section = doc.sections.get(name) ?? [];
        doc.sections.set(name, section);
      } else if (!inPassages) notices.push(`「${heading}」という大問は取り込めないので飛ばしました。`);
    } else if (inPassages && line.startsWith(passageHeading)) {
      doc.passages.push({ title: line.slice(passageHeading.length).trim(), source: '', lines: [] });
    } else if (line.startsWith('# ')) {
      doc.title ||= line.slice(2).trim();
    } else if (inPassages) {
      const passage = doc.passages.at(-1);
      const credit = line.match(/^(出典|作成)[:：]\s*(.*)$/);
      if (!passage) doc.passages.push({ title: '', source: '', lines: [line] });
      else if (!credit || passage.lines.length) passage.lines.push(line);
      else if (credit[1] === '出典') passage.source = credit[2];
    } else section?.push(line);
  }
  return doc;
}

function takeWord(line: string): { word: string; reading: string; rest: string } | null {
  const m = line.match(/^\s*([^（(]+)[（(]([^）)]*)[）)]\s*(.*)$/);
  return m && { word: m[1], reading: m[2], rest: m[3] };
}

const afterColon = (rest: string) => rest.replace(/^[：:]\s*/, '');

function withoutOkurigana(word: string, reading: string): string {
  if (reading.includes('・')) return reading.slice(0, reading.indexOf('・'));
  const okurigana = word.match(/[ぁ-ゖ]+$/)?.[0];
  return okurigana && reading.length > okurigana.length && reading.endsWith(okurigana) ? reading.slice(0, -okurigana.length) : reading;
}

const A = 'あかがさざただなはばぱまやらわゃ';
const I = 'いきぎしじちぢにひびぴみり';
const U = 'うくぐすずつづぬふぶぷむゆるゅ';
const E = 'えけげせぜてでねへべぺめれ';
const O = 'おこごそぞとどのほぼぽもよろをょ';
const ANY = A + I + U + E + O;
const ENDINGS: Record<string, string> = {
  い: `${A}${E}すずつづるゆ`,
  う: U + O,
  き: I + E,
  く: A + I + U + O,
  ち: 'はばだいきしじにりちせけえれぶ',
  つ: 'あかがさざただなはばぱまらいきぎしじちひびぴみりうくぐふぶぷゅえけげせぜてでねへべぺめれおこごそとどぼほぽも',
  っ: ANY,
  ん: ANY,
};
const SPLIT_ENDING_PENALTY: Record<string, number> = { い: 5, う: 5, つ: 5, ち: 3, き: 2 };
const KANJI_READ_AS_U = '雨羽宇迂烏嫗紆盂禹';
const STANDALONE_U = { bonus: 6, penalty: 6 };
const INCONSISTENT_READING_PENALTY = 20;

const canEnd = (open: string, kana: string) => /^.[ゃゅょ]?$/.test(open) && open !== kana && !!ENDINGS[kana]?.includes(open.at(-1)!);

function cuts(reading: string, parts: number): string[][] {
  if (!parts) return reading ? [] : [[]];
  const open = reading.match(/^[^ぁぃぅぇぉっゃゅょゎんー][ゃゅょ]?/)?.[0];
  if (!open) return [];
  const closed = canEnd(open, reading[open.length]) ? [reading.slice(0, open.length + 1)] : [];
  return [...closed, open].flatMap((head) => cuts(reading.slice(head.length), parts - 1).map((rest) => [head, ...rest]));
}

const underlying = (reading: string) => reading[0].normalize('NFD')[0] + reading.slice(1).replace(/[きくちつ]$/, 'っ');

function readingPenalty(parts: string[], kanji: string[]): number {
  let penalty = 0;
  for (const [i, part] of parts.entries()) {
    if (i && canEnd(parts[i - 1], part[0])) penalty += SPLIT_ENDING_PENALTY[part[0]] ?? 0;
    if (part === 'う') penalty += KANJI_READ_AS_U.includes(kanji[i]) ? -STANDALONE_U.bonus : STANDALONE_U.penalty;
    const first = kanji.indexOf(kanji[i]);
    if (first !== i && underlying(parts[first]) !== underlying(part)) penalty += INCONSISTENT_READING_PENALTY;
  }
  return penalty;
}

export function splitYojiReading(word: string, reading: string): [string, string] | null {
  const chars = graphemes(alternatives(word)[0] ?? '');
  const kanji = chars.map((c, i) => (c === '々' && i ? chars[i - 1] : c));
  if (kanji.length !== 4) return null;
  if (kanji[2] === '之') {
    const no = reading.indexOf('の', 2);
    if (no > 0) return [reading.slice(0, no), reading.slice(no)];
  }
  const ranked = cuts(reading, 4).map((cut) => ({ cut, penalty: readingPenalty(cut, kanji) }));
  if (ranked.length) {
    const { cut } = ranked.reduce((best, next) => (next.penalty < best.penalty ? next : best));
    return [cut[0] + cut[1], cut[2] + cut[3]];
  }
  const halves = reading.split('の');
  return halves.length === 2 && halves.every((half) => half.length > 1) ? [halves[0], halves[1]] : null;
}
