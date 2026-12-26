import { alternatives, parseQuestion } from './markup.ts';
import { wordKey } from './overlaps.ts';
import type { Overlap, Place, SavedPlace } from './overlaps.ts';
import type { Paper } from './paper.ts';

type QuestionIndex = Map<string, SavedPlace[]>;

function* questions(paper: Paper) {
  for (const [section, title] of [['yomi', '読み'], ['kaki', '書き取り']] as const) {
    for (const [i, { text, answer }] of paper[section].entries()) {
      if (!text || !answer) continue;
      const parts = parseQuestion(text, section);
      const marks = parts.filter((part) => part.kind === 'mark');
      if (marks.length !== 1) continue;
      const [mark] = marks;
      const target = wordKey(mark.text);
      if (!target) continue;
      const pairs = new Map<string, string>();
      for (const option of alternatives(answer)) {
        const solution = wordKey(option);
        if (!solution) continue;
        const key = JSON.stringify([section, target, solution]);
        const [word, reading] = section === 'yomi' ? [mark.text, option] : [option, mark.text];
        if (!pairs.has(key)) pairs.set(key, `${word}（${reading}）`);
      }
      if (!pairs.size) continue;
      const start = parts.slice(0, parts.indexOf(mark)).reduce((n, part) => n + part.text.length, 0);
      const place: Place = {
        ref: `${section}.${i}`, field: 'text', label: `${title} ${i + 1}番`, start, end: start + mark.text.length,
      };
      yield { place, pairs };
    }
  }
}

export function indexSavedQuestions(papers: Iterable<Paper>): QuestionIndex {
  const index: QuestionIndex = new Map();
  for (const paper of papers) {
    const title = paper.meta.title.trim() || '無題の模試';
    for (const { place, pairs } of questions(paper)) {
      const source = { ...place, paper, label: `${title}・${place.label}` };
      for (const key of pairs.keys()) {
        const entries = index.get(key) ?? [];
        entries.push(source);
        index.set(key, entries);
      }
    }
  }
  return index;
}

export function savedOverlaps(paper: Paper, index: QuestionIndex): Overlap[] {
  const results: Overlap[] = [];
  if (!index.size) return results;
  for (const { place, pairs } of questions(paper)) {
    const saved = new Set<SavedPlace>();
    const matches: string[] = [];
    for (const [key, pair] of pairs) {
      const sources = index.get(key);
      if (!sources) continue;
      matches.push(pair);
      for (const source of sources) saved.add(source);
    }
    if (saved.size) results.push({
      kind: 'saved', message: `「${matches.join('」「')}」は別の模試でも出題されています`,
      places: [place], mentions: [], saved: [...saved],
    });
  }
  return results;
}
