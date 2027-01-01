import data from '../data/kanji.json' with { type: 'json' };
import { parseMarkup } from './markup.ts';
import type { Segment } from './markup.ts';

export type Level = keyof typeof data.levels;
const levels = new Map<string, Level>();
for (const [level, chars] of Object.entries(data.levels)) {
  for (const ch of chars) levels.set(ch, level as Level);
}
const variants = new Map(Object.entries(data.variants));

const ideographs = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}][\ufe00-\ufe0f\u{e0100}-\u{e01ef}]?/gu;

export const kanjiIn = (text: string) => text.matchAll(ideographs);
/** A variation selector belongs to its kanji, so 繋 does not match 繋 with one. */
export const replaceKanji = (text: string, char: string, standard: string) =>
  text.replace(ideographs, (found) => found === char ? standard : found);

export function standardForm(ch: string): string {
  // Kana and nearly every kanji: nothing to normalise.
  if (ch.length === 1 && ch >= '\u3000' && ch <= '\u9fff') return variants.get(ch) ?? ch;
  const nfc = ch.replace(/\p{Variation_Selector}/u, '').normalize('NFC');
  return variants.get(nfc) ?? nfc;
}

const inIkkyuSet = (standard: string) => levels.has(standard);

export function levelOf(ch: string) {
  return levels.get(standardForm(ch));
}

export interface CharacterIssue {
  kind: 'variant' | 'outside' | 'level1';
  char: string;
  standard?: string;
  start: number;
  end: number;
}

export function characterIssues(text: string, hasRuby = false): CharacterIssue[] {
  const issues: CharacterIssue[] = [];
  for (const { 0: char, index: start } of kanjiIn(text)) {
    const base = String.fromCodePoint(char.codePointAt(0)!);
    const standard = standardForm(base);
    const end = start + char.length;
    if (!inIkkyuSet(standard)) {
      if (!hasRuby) issues.push({ kind: 'outside', char, start, end });
    } else if (standard !== base) {
      issues.push({ kind: 'variant', char, standard, start, end });
    }
  }
  return issues;
}

export function level1Kanji(word: string): CharacterIssue[] {
  return Array.from(kanjiIn(word), ({ 0: char, index: start }): CharacterIssue => ({ kind: 'level1', char, start, end: start + char.length }))
    .filter(({ char }) => levelOf(char) === '1');
}

export function partIssues(parts: Segment[], rubyOnceSuffices = false): CharacterIssue[][] {
  const glossedSoFar = new Set<string>();
  return parts.map((part) => {
    const hasRuby = part.kind === 'ruby' && !!part.ruby.trim();
    if (rubyOnceSuffices && hasRuby) for (const { 0: char } of kanjiIn(part.text)) glossedSoFar.add(char);
    return characterIssues(part.text, hasRuby)
      .filter((issue) => issue.kind === 'variant' || !glossedSoFar.has(issue.char));
  });
}

export interface KanjiIssue extends CharacterIssue {
  field: string;
  count: number;
  canRuby: boolean;
  intended?: true;
}

const PROSE = ['text', 'meaning', 'body', 'source', 'first', 'second'];
export const isProse = (field: string) => PROSE.includes(field);

const spellings = (text: string) => new Set(text.split(/[／/（）()]/).map((s) => s.trim()).filter(Boolean)).size;

export function inspectField(text: string, field: string, jun1 = false): KanjiIssue[] {
  const grouped = new Map<string, KanjiIssue>();
  const collect = (issues: CharacterIssue[], name: string, offset: number, canRuby: boolean) => {
    for (const issue of issues) {
      const key = `${name}:${issue.char}:${canRuby && issue.kind === 'outside'}`;
      const existing = grouped.get(key);
      if (existing) existing.count++;
      else grouped.set(key, {
        ...issue, field: name, canRuby, count: 1, start: offset + issue.start, end: offset + issue.end,
      });
    }
  };
  const collectAnswer = (answer: string, name: string) => collect(characterIssues(answer).map((issue) =>
    issue.standard && spellings(replaceKanji(answer, issue.char, issue.standard)) < spellings(answer)
      ? { ...issue, intended: true } : issue), name, 0, false);
  if (isProse(field)) {
    let offset = 0;
    let index = 0;
    const parts = parseMarkup(text);
    const issues = partIssues(parts, jun1);
    parts.forEach((part, i) => {
      collect(issues[i], field, offset, part.kind !== 'mark');
      if (field === 'body' && part.kind === 'mark') collectAnswer(part.answer, `answer.${index++}`);
      offset += part.text.length;
    });
  } else collectAnswer(text, field);
  return [...grouped.values()];
}

export const fieldNames: Record<string, string> = {
  title: '模試の名前', author: '作成者', note: '欄外の注記', date: '検定日', edition: '年度・版',
  text: '問題文', meaning: '意味', body: '本文', source: '出典', answer: '答え', reading: '読み',
  jukugo: '熟語', kunWord: '訓読みの語', on: '音読み', kun: '訓読み', word: '語',
  first: '一つ目の文', second: '二つ目の文', wrong: '誤字', right: '正しい漢字',
};

export const fieldName = (field: string) => field.startsWith('answer.') ? '答え' : fieldNames[field];

export function kanjiMessage(issue: KanjiIssue) {
  const { field, char, standard, canRuby, count } = issue;
  const note = standard ? `「${char}」は異体字です（標準字体「${standard}」）`
    : canRuby ? `配当外漢字「${char}」にふりがな（ルビ）がありません` : `「${char}」は配当外漢字です`;
  return `${fieldName(field)}：${note}${count > 1 ? `（${count}か所）` : ''}`;
}
