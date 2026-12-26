import { splitInlineAnswer, splitInlineCorrection } from './edit.ts';
import { choiceBoxesOf, COUNTS, defaultTitle, emptyPaper, isJun1, MAX_PASSAGES } from './paper.ts';
import type { Paper, YojiChoice } from './paper.ts';
import { questionRefs } from './table.ts';

export const MAX_DUMMIES = 10;

export interface Imported {
  paper: Paper;
  notices: string[];
}

export const serialize = (paper: Paper): string => `${JSON.stringify(paper, null, 2)}\n`;

export function parseFile(text: string): Imported {
  const source = text.replace(/^\uFEFF/, '').trim();
  if (source.startsWith('{')) return fromJson(source);
  throw new Error(source ? 'このファイルは模試のデータではないようです。このサイトで保存したファイルを選んでください。' : 'ファイルの中身が空です。');
}

function fromJson(source: string): Imported {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    throw new Error('ファイルが壊れているようで、読み込めませんでした。');
  }
  if (!Object.keys(emptyPaper()).some((key) => key !== 'version' && isRecord(raw) && key in raw)) {
    throw new Error('このファイルは模試のデータではないようです。このサイトで保存したファイルを選んでください。');
  }
  return normalise(raw as Record<string, unknown>);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function normalise(raw: Record<string, unknown>): Imported {
  let lost = false;
  const fit = <T>(blank: T, value: unknown): T => {
    if (value === undefined || value === null) return blank;
    if (Array.isArray(blank)) {
      if (!Array.isArray(value) || value.length > blank.length) lost = true;
      return blank.map((b, i) => fit(b, Array.isArray(value) ? value[i] : undefined)) as T;
    }
    if (isRecord(blank)) {
      if (!isRecord(value)) lost = true;
      return Object.fromEntries(Object.entries(blank).map(([k, b]) => [k, fit(b, isRecord(value) ? value[k] : undefined)])) as T;
    }
    if (typeof value === typeof blank) return value as T;
    lost = true;
    return blank;
  };

  const list = <T>(make: () => T, value: unknown, min: number, max: number): T[] =>
    Array.from({ length: Math.min(max, Math.max(min, Array.isArray(value) ? value.length : 0)) }, make);
  const dummiesOf = (key: string) => (isRecord(raw[key]) ? raw[key].dummies : undefined);

  const level = raw.level === 'jun1' ? 'jun1' : '1';
  if (raw.level !== undefined && raw.level !== level) lost = true;
  const blank = emptyPaper(level);
  if (isJun1(blank)) blank.kyotsu.dummies = list(() => '', dummiesOf('kyotsu'), COUNTS.kyotsuDummies, MAX_DUMMIES);
  else blank.goi.dummies = list(() => '', dummiesOf('goi'), COUNTS.goiDummies, MAX_DUMMIES);
  blank.yojiKaki.dummies = list(() => '', dummiesOf('yojiKaki'), 0, MAX_DUMMIES);
  blank.tairui.dummies = list(() => '', dummiesOf('tairui'), 0, MAX_DUMMIES);
  blank.yojiImi.dummies = list((): YojiChoice => ({ word: '', half: 'first' }), dummiesOf('yojiImi'), COUNTS.yojiImiDummies, MAX_DUMMIES);
  blank.passages = list(() => ({ body: '', source: '' }), raw.passages, Array.isArray(raw.passages) ? 1 : blank.passages.length, MAX_PASSAGES);

  const paper = fit(blank, { ...raw, version: 1 });
  for (const name of choiceBoxesOf(paper)) {
    const order = isRecord(raw[name]) ? raw[name].order : undefined;
    if (order === undefined) continue;
    const keep = new Set<string>();
    if (Array.isArray(order)) for (const key of order) {
      const match = typeof key === 'string' && key.match(/^(\w+)\.(items|dummies)\.(\d+)(?::\d+)?$/);
      if (!match || match[1] !== name) continue;
      const list = match[2] === 'items' ? paper[name]!.items : paper[name]!.dummies;
      if (Number(match[3]) < list.length) keep.add(key);
    }
    if (!Array.isArray(order) || order.length !== keep.size) lost = true;
    if (keep.size) paper[name]!.order = [...keep];
  }
  if (raw.confirmed !== undefined) {
    const entries = Array.isArray(raw.confirmed) ? raw.confirmed : [];
    const keep = [...new Set(entries.filter((key) => typeof key === 'string'))];
    if (!Array.isArray(raw.confirmed) || keep.length !== entries.length) lost = true;
    if (keep.length) paper.confirmed = keep;
  }
  if (raw.flagged !== undefined) {
    const entries = Array.isArray(raw.flagged) ? raw.flagged : [];
    const known = new Set(questionRefs(paper));
    const keep = [...new Set<string>(entries)].filter((ref) => known.has(ref));
    if (!Array.isArray(raw.flagged) || keep.length !== entries.length) lost = true;
    if (keep.length) paper.flagged = keep;
  }
  // Native textareas use LF offsets even for a file written on Windows.
  for (const passage of paper.passages) {
    passage.body = passage.body.replace(/\r\n?/g, '\n');
    passage.source = passage.source.replace(/\r\n?/g, '\n');
  }
  for (const q of [...paper.goi.items, ...paper.yojiImi.items]) q.meaning = q.meaning.replace(/\r\n?/g, '\n');
  if (isJun1(paper)) paper.goji = paper.goji.map((q) => splitInlineCorrection({ ...q, text: q.text.replace(/\r\n?/g, '\n') }));
  for (const q of paper.kyotsu?.items ?? []) {
    q.first = q.first.replace(/\r\n?/g, '\n');
    q.second = q.second.replace(/\r\n?/g, '\n');
  }
  const notices = lost ? ['ファイルに読み取れない部分があったため、その欄は空欄にしました。'] : [];
  let conflicts = 0;
  for (const group of [paper.yomi, paper.hyogai ?? [], paper.kaki, paper.koji]) {
    for (const q of group) {
      q.text = q.text.replace(/\r\n?/g, '\n');
      const flat = splitInlineAnswer(q);
      if (q.answer.trim() && flat.answer !== q.answer) conflicts++;
      q.text = flat.text;
      if (!q.answer.trim()) q.answer = flat.answer;
    }
  }
  if (conflicts) notices.push(`問題文と解答欄の答えが異なる${conflicts}問は、解答欄を優先しました。`);
  for (const choice of [...paper.yojiImi.items, ...paper.yojiImi.dummies]) if (choice.half !== 'last') choice.half = 'first';
  return { paper, notices };
}

const FULL_WIDTH: Record<string, string> = { '\\': '＼', '/': '／', ':': '：', '*': '＊', '?': '？', '"': '”', '<': '＜', '>': '＞', '|': '｜' };

function fileTitle(paper: Paper): string {
  const name = paper.meta.title
    .replace(/[\\/:*?"<>|]/g, (c) => FULL_WIDTH[c])
    .replace(/(?<![!-~])\s+|\s+(?![!-~])/g, '')
    .replace(/\p{Cc}/gu, '')
    .replace(/^\.+|\.+$/g, '');
  return [...name].slice(0, 60).join('') || defaultTitle(paper);
}

export const pdfName = (paper: Paper, kind: 'questions' | 'answers'): string =>
  `${fileTitle(paper)}　${kind === 'questions' ? '問題' : '標準解答'}.pdf`;

export const saveName = (paper: Paper): string => `${fileTitle(paper)}.json`;
