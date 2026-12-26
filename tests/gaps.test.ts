import { expect, test } from 'vitest';
import { checkPaper } from '../src/model/check.ts';
import { setConfirmed, unconfirmed } from '../src/model/confirm.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Paper } from '../src/model/paper.ts';
import { gapsOf, nextGap } from '../src/ui/gaps.ts';
import type { Field } from '../src/ui/gaps.ts';
import { firstPosition, locate, questionsAt } from '../src/ui/sections.ts';
import { referencePaper } from './reference.ts';

const gapsIn = (paper: Paper) => gapsOf(paper, unconfirmed(paper, checkPaper(paper)));
const shown = (gaps: Field[]) => gaps.map(({ ref, field }) => `${ref} ${field}`);
const complete = () => {
  const paper = structuredClone(referencePaper);
  const count = { kaki: 10, yomi: 10 };
  paper.passages = [{ body: '【スミ｜隅】'.repeat(count.kaki) + '［梅｜うめ］'.repeat(count.yomi), source: '某「庭の記」' }];
  return paper;
};

test('a complete paper has no gaps', () => {
  expect(shown(gapsIn(complete()))).toEqual([]);
  expect(nextGap(complete(), [], { section: 'yomi', tab: 0 }, null)).toBeUndefined();
});

test('only the empty fields of a question are gaps, in the order of the page', () => {
  const paper = complete();
  paper.passages[0].body += '【カゼ｜】';
  paper.tairui.items[7].reading = ' ';
  paper.goi.dummies = ['', 'あき', ''];
  paper.yomi[24] = { text: '', answer: '' };
  paper.yomi[2].answer = '';
  paper.meta.title = '';
  expect(shown(gapsIn(paper))).toEqual(['meta.title title', 'yomi.2 answer', 'yomi.24 text', 'yomi.24 answer',
    'goi.dummies.0 reading', 'goi.dummies.2 reading', 'tairui.items.7 reading', 'passages.0 answer.20']);
});

test('a sentence without its mark or blank is a gap too', () => {
  const paper = complete();
  paper.yomi[0].text = '朝の湖水。';
  paper.passages.push({ body: '本文。', source: '某「冬の記」' });
  paper.passages[0].body = '【スミ｜】';
  expect(shown(gapsIn(paper))).toEqual(['yomi.0 text', 'passages.0 answer.0']);
  paper.passages[0].body = '【スミ｜隅】';
  expect(shown(gapsIn(paper))).toEqual(['yomi.0 text', 'passages.1 body']);
  for (const problem of checkPaper(paper)) if (problem.missingMarks) setConfirmed(paper, problem, true);
  expect(shown(gapsIn(paper))).toEqual(['yomi.0 text']);
  const jun1 = emptyPaper('jun1');
  jun1.kyotsu.items[0] = { first: '庭に（　）が咲く。', second: '花見。', answer: '花', reading: 'か' };
  expect(shown(gapsIn(jun1)).filter((gap) => gap.startsWith('kyotsu.items.0'))).toEqual(['kyotsu.items.0 second']);
});

test('the next gap is after the field in use, skips what is filled in and starts over at the end', () => {
  const paper = complete();
  paper.yomi[2] = { text: '', answer: '' };
  paper.kaki[18].answer = '';
  const next = (section: 'yomi' | 'kaki' | 'koji', tab: number, ref?: string, field?: string) => {
    const gap = nextGap(paper, gapsIn(paper), { section, tab }, ref ? { ref, field } : null);
    return gap && `${gap.ref} ${gap.field}`;
  };
  expect(next('yomi', 0)).toBe('yomi.2 text');
  expect(next('yomi', 0, 'yomi.2', 'text')).toBe('yomi.2 answer');
  expect(next('yomi', 0, 'yomi.2', 'answer')).toBe('kaki.18 answer');
  expect(next('yomi', 0, 'yomi.2')).toBe('yomi.2 text');
  expect(next('yomi', 1)).toBe('kaki.18 answer');
  expect(next('kaki', 1, 'kaki.18', 'answer')).toBe('yomi.2 text');
  expect(next('koji', 0)).toBe('yomi.2 text');
});

test('answers come before the marks a passage still needs', () => {
  const paper = complete();
  paper.passages[0].body = '【スミ｜】に［梅｜うめ］が咲く。';
  paper.yomi[2].answer = '';
  const next = (field: string) => {
    const gap = nextGap(paper, gapsIn(paper), { section: 'passages', tab: 0 }, { ref: 'passages.0', field });
    return `${gap!.ref} ${gap!.field}`;
  };
  expect(next('body')).toBe('passages.0 answer.0');
  paper.passages[0].body = '【スミ｜隅】に［梅｜うめ］が咲く。';
  expect(next('answer.0')).toBe('passages.0 body');
  expect(next('body')).toBe('yomi.2 answer');
});

test('every unfinished question can be reached, and nothing else', () => {
  let seed = 5;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const question = (ref: string) => ref.replace(/\.dummies\..*/, '');
  for (let round = 0; round < 60; round++) {
    const paper = complete();
    if (next(2)) paper.passages = [{ body: '【スミ｜】の［梅｜うめ］。', source: '' }, { body: '', source: '' }];
    for (const list of [paper.yomi, paper.kaki, paper.koji]) for (const q of list) {
      if (!next(6)) q.answer = '';
      if (!next(6)) q.text = '';
    }
    for (const q of [...paper.onkun, ...paper.goi.items, ...paper.yojiImi.items] as unknown as Record<string, string>[]) {
      for (const key of Object.keys(q)) if (key !== 'half' && !next(6)) q[key] = '';
    }
    if (next(2)) paper.goi.dummies = ['', '', ''];
    const missing = checkPaper(paper).filter((p) => p.level === 'missing' && !p.missingMarks);
    const gaps = gapsIn(paper);
    const passages = (ref: string) => ref.startsWith('passages');
    expect(new Set(gaps.map(({ ref }) => question(ref)).filter((ref) => !passages(ref))))
      .toEqual(new Set(missing.map(({ ref }) => question(ref)).filter((ref) => !passages(ref))));
    if (!gaps.length) continue;
    const visited: Field[] = [];
    let position = firstPosition(paper);
    for (let at: Field | undefined; visited.length < gaps.length;) {
      at = nextGap(paper, gaps, position, at ?? null)!;
      position = locate(at.ref, paper);
      visited.push(at);
    }
    expect(new Set(shown(visited))).toEqual(new Set(shown(gaps)));
  }
});

test('the questions of a tab', () => {
  const paper = emptyPaper();
  expect(questionsAt({ section: 'yomi', tab: 1 }, paper)).toEqual(Array.from({ length: 10 }, (_, i) => `yomi.${20 + i}`));
  expect(questionsAt({ section: 'kaki', tab: 1 }, paper)).toEqual(['kaki.18', 'kaki.19']);
  expect(questionsAt({ section: 'yoji', tab: 1 }, paper)).toHaveLength(5);
  expect(questionsAt({ section: 'kaki', tab: 0 }, emptyPaper('jun1'))).toHaveLength(20);
  expect(questionsAt({ section: 'meta', tab: 0 }, paper)).toEqual([]);
});
