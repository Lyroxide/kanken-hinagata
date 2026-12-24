import { expect, test } from 'vitest';
import { changedRefs } from '../src/model/changes.ts';
import { homophones } from '../src/model/homophones.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Paper } from '../src/model/paper.ts';
import { searchPaper } from '../src/model/search.ts';
import { referencePaper } from './reference.ts';

const found = (paper: Paper, query: string) =>
  searchPaper(paper, query).map((hit) => `${hit.ref} ${hit.field} ${hit.text.slice(hit.start, hit.end)}${hit.ruby ? `（${hit.ruby}）` : ''}`);

test('finds words in every kind of field, without the markup', () => {
  const paper = emptyPaper();
  paper.meta.title = '春の模試';
  paper.yomi[0] = { text: '［春］の〔宵／よい〕。', answer: 'はる' };
  paper.goi.items[1].answer = '春宵';
  paper.goi.dummies[0] = 'しゅんしょう';
  paper.yojiImi.dummies[0] = { word: '春風駘蕩', half: 'last' };
  paper.passages[0] = { body: '春の【ヨイ｜宵】。\n春、春。', source: '某「春」' };
  expect(found(paper, '春')).toEqual([
    'meta.title title 春', 'yomi.0 text 春', 'goi.items.1 answer 春', 'yojiImi.dummies.0 word 春',
    'passages.0 source 春', 'passages.0 body 春', 'passages.0 body 春', 'passages.0 body 春',
  ]);
  expect(found(paper, '春の宵')).toEqual(['yomi.0 text 春の宵']);
  expect(found(paper, 'よい')).toEqual(['yomi.0 text 宵（よい）', 'passages.0 body ヨイ']);
  expect(found(paper, '宵')).toEqual(['yomi.0 text 宵', 'goi.items.1 answer 宵', 'passages.0 answer.0 宵']);
  for (const nothing of ['', ' 　', 'last', '［', '夏']) expect(found(paper, nothing), nothing).toEqual([]);
});

test('older forms, kana, width and spaces make no difference', () => {
  const paper = emptyPaper();
  paper.yomi[0].text = '國の 鷗が２羽。';
  paper.yomi[1].text = '葛\u{e0100}とカ\u3099ス。';
  expect(found(paper, '国')).toEqual(['yomi.0 text 國']);
  expect(found(paper, '国の鴎')).toEqual(['yomi.0 text 國の 鷗']);
  expect(found(paper, '2羽')).toEqual(['yomi.0 text ２羽']);
  expect(found(paper, '葛と')).toEqual(['yomi.1 text 葛\u{e0100}と']);
  expect(found(paper, 'がす')).toEqual(['yomi.1 text カ\u3099ス']);
});

test('names the fields that differ', () => {
  const change = (edit: (paper: Paper) => void) => {
    const paper = structuredClone(referencePaper);
    edit(paper);
    return changedRefs(referencePaper, paper);
  };
  expect(change(() => {})).toEqual([]);
  expect(change((p) => { p.confirmed = ['yomi.0 あ']; })).toEqual([]);
  expect(change((p) => { p.meta.author = '某'; p.yomi[3].answer = 'あ'; p.goi.items[2].reading = 'い'; }))
    .toEqual(['meta.author', 'yomi.3', 'goi.items.2']);
  expect(change((p) => { p.goi.order = ['い', 'あ']; })).toEqual(['goi.order']);
  expect(change((p) => { p.passages.push({ body: 'あ', source: '' }); })).toEqual([`passages.${referencePaper.passages.length}`]);
  expect(change((p) => { p.passages.pop(); })).toEqual([`passages.${referencePaper.passages.length - 2}`]);
  expect(change((p) => { p.goi.dummies = []; })).toEqual(['goi.dummies.0']);
});

test('同音 runs', () => {
  const ask = (...marks: string[]) => homophones(marks.map((mark) => mark && `庭の【${mark}】。`));
  expect(ask('ハナ', 'ハナ', 'ハナ', 'カゼ', 'ウミ', 'ウミ')).toEqual([{ start: 0, end: 2 }, { start: 4, end: 5 }]);
  expect(ask('ハナ', 'カゼ', 'ハナ')).toEqual([]);
  expect(ask('', '', 'はな', 'はな')).toEqual([]);
});
