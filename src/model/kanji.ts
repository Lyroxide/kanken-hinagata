import data from '../data/kanji.json' with { type: 'json' };
import { parseMarkup } from './markup.ts';

export type Level = keyof typeof data.levels;
const levels = new Map<string, Level>();
for (const [level, chars] of Object.entries(data.levels)) {
  for (const ch of chars) levels.set(ch, level as Level);
}
const variants = new Map(Object.entries(data.variants));

const ideographs = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}][\ufe00-\ufe0f\u{e0100}-\u{e01ef}]?/gu;

export const kanjiIn = (text: string) => text.matchAll(ideographs);

export function standardForm(ch: string): string {
  const nfc = ch.replace(/\p{Variation_Selector}/u, '').normalize('NFC');
  return variants.get(nfc) ?? nfc;
}

export function levelOf(ch: string) {
  return levels.get(standardForm(ch));
}

export interface CharacterIssue {
  kind: 'variant' | 'outside';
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
    if (!levels.has(standard)) {
      if (!hasRuby) issues.push({ kind: 'outside', char, start, end });
    } else if (standard !== base) {
      issues.push({ kind: 'variant', char, standard, start, end });
    }
  }
  return issues;
}

export interface KanjiIssue extends CharacterIssue {
  field: string;
  count: number;
  canRuby: boolean;
}

export function inspectField(text: string, field: string): KanjiIssue[] {
  const grouped = new Map<string, KanjiIssue>();
  const collect = (value: string, name: string, offset: number, canRuby: boolean, ruby = false) => {
    for (const issue of characterIssues(value, ruby)) {
      const key = `${name}:${issue.char}:${canRuby}`;
      const existing = grouped.get(key);
      if (existing) existing.count++;
      else grouped.set(key, {
        ...issue, field: name, canRuby, count: 1, start: offset + issue.start, end: offset + issue.end,
      });
    }
  };
  if (['text', 'meaning', 'body', 'source'].includes(field)) {
    let offset = 0;
    let index = 0;
    for (const part of parseMarkup(text)) {
      const hasRuby = part.kind === 'ruby' && !!part.ruby.trim();
      collect(part.text, field, offset, part.kind !== 'mark', hasRuby);
      if (field === 'body' && part.kind === 'mark') collect(part.answer, `answer.${index++}`, 0, false);
      offset += part.text.length;
    }
  } else collect(text, field, 0, false);
  return [...grouped.values()];
}

export const fieldNames: Record<string, string> = {
  title: '模試の名前', author: '作成者', note: '欄外の注記', date: '検定日', edition: '年度・版',
  text: '問題文', meaning: '意味', body: '本文', source: '出典', answer: '答え', reading: '読み',
  jukugo: '熟語', kunWord: '訓読みの語', on: '音読み', kun: '訓読み', word: '語',
};

export function kanjiMessage(issue: KanjiIssue) {
  const { field, char, standard, canRuby, count } = issue;
  const where = field.startsWith('answer.') ? '答え' : fieldNames[field];
  const note = standard ? `「${char}」は異体字です（標準字体「${standard}」）`
    : canRuby ? `配当外漢字「${char}」にふりがな（ルビ）がありません` : `「${char}」は配当外漢字です`;
  return `${where}：${note}${count > 1 ? `（${count}か所）` : ''}`;
}
