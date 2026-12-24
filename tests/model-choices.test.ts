import { expect, test } from 'vitest';
import { referencePaper } from './reference.ts';
import { answerSheet, passageMarks } from '../src/model/answers.ts';
import { boxChoices, choiceKey, graphemes, remapChoices, shuffleChoices, splitYoji, yojiBlank } from '../src/model/choices.ts';
import { parseFile, serialize } from '../src/model/file.ts';
import { choiceBoxes, emptyPaper } from '../src/model/paper.ts';
import type { ChoiceBox, Paper } from '../src/model/paper.ts';

const wordsOf = (paper: Paper, name: ChoiceBox) => boxChoices(paper, name).map((c) => c.word);

const goiBox = (readings: string[], dummies: string[] = []) => {
  const paper = emptyPaper();
  readings.forEach((reading, i) => (paper.goi.items[i].reading = reading));
  paper.goi.dummies = dummies;
  return wordsOf(paper, 'goi');
};

test('a box is in 五十音順, where voicing and small kana only break ties', () => {
  expect(goiBox(['はんえん', 'ばいしん', 'らんか', 'あんご'], ['いい'])).toEqual(['あんご', 'いい', 'ばいしん', 'はんえん', 'らんか']);
  expect(goiBox(['ぱす', 'はずれ', 'ばす', 'はす'])).toEqual(['はす', 'ばす', 'ぱす', 'はずれ']);
  expect(goiBox(['しようか', 'じょう', 'しよう', 'しょう'])).toEqual(['しょう', 'しよう', 'じょう', 'しようか']);
  expect(goiBox(['こか', 'こーひー', 'こう'])).toEqual(['こう', 'こーひー', 'こか']);
});

test('a box drops blanks and duplicates and prints the first of several readings', () => {
  expect(goiBox(['  ', 'りんご ', 'さくら／おうか'], ['りんご', '', 'さくら'])).toEqual(['さくら', 'りんご']);
  const paper = emptyPaper();
  paper.yojiKaki.items[0].reading = 'せいふう';
  paper.yojiKaki.dummies = ['あんうん'];
  paper.tairui.items[9].reading = 'げんしゅく';
  expect(wordsOf(paper, 'yojiKaki')).toEqual(['あんうん', 'せいふう']);
  expect(wordsOf(paper, 'tairui')).toEqual(['げんしゅく']);
});

test('distinct paired answer words contribute both choices, not just the first', () => {
  const paper = emptyPaper();
  paper.goi.items[0] = { meaning: '研ぎ磨く', answer: '研磨／砥礪', reading: 'けんま／しれい' };
  expect(wordsOf(paper, 'goi')).toEqual(['けんま', 'しれい']);
  expect(answerSheet(paper).goi[0]).toEqual(['研磨', '砥礪']);
});

test('the box of 四字熟語 keeps its order until the seed or the words change', () => {
  const paper = emptyPaper();
  const words = ['春風駘蕩', '一望千里', '雲散霧消', '山紫水明', '花鳥風月'];
  words.forEach((word, i) => (paper.yojiImi.items[i].word = word));
  paper.yojiImi.dummies = [{ word: '百花繚乱', half: 'last' }, { word: '', half: 'first' }, { word: '深山幽谷／深山幽壑', half: 'first' }];
  const order = () => wordsOf(paper, 'yojiImi');
  const before = order();
  expect([...before].sort()).toEqual([...words, '百花繚乱', '深山幽谷'].sort());
  expect(boxChoices(paper, 'yojiImi').find((c) => c.word === '百花繚乱')).toEqual({ word: '百花繚乱', half: 'last', ref: 'yojiImi.dummies.0' });

  paper.yojiImi.items[0].meaning = '穏やかな春の様子';
  paper.yojiImi.items[1].half = 'last';
  paper.yojiImi.items.reverse();
  expect(order()).toEqual(before);

  paper.yojiImi.items[2].word = '晴耕雨読';
  expect(order().filter((w) => w !== '晴耕雨読')).toEqual(before.filter((w) => w !== '雲散霧消'));

  const orders = Array.from({ length: 20 }, (_, seed) => {
    paper.yojiImi.seed = seed;
    return order().join();
  });
  expect(new Set(orders).size).toBeGreaterThan(15);
});

test('the place of a word in the box says nothing about its being an answer', () => {
  const paper = emptyPaper();
  let answersFirst = 0;
  for (let seed = 0; seed < 400; seed++) {
    paper.yojiImi.seed = seed;
    paper.yojiImi.items[0].word = '花鳥風月';
    paper.yojiImi.dummies[0].word = '山紫水明';
    if (boxChoices(paper, 'yojiImi')[0].ref === 'yojiImi.items.0') answersFirst++;
  }
  expect(answersFirst).toBeGreaterThan(150);
  expect(answersFirst).toBeLessThan(250);
});

test.each(choiceBoxes)('%s: reroll, reorder, save and reset never reorder the answer key or other boxes', (name) => {
  const paper = structuredClone(referencePaper);
  const original = boxChoices(paper, name);
  const all = original.map(choiceKey).sort();
  for (let i = 0; i < 25; i++) {
    const choices = boxChoices(paper, name);
    paper[name].order = shuffleChoices(choices);
    const next = boxChoices(paper, name);
    expect(next).not.toEqual(choices);
    expect(next.map(choiceKey).sort()).toEqual(all);
  }
  const reversed = [...original].reverse();
  paper[name].order = reversed.map(choiceKey);
  const { paper: copy, notices } = parseFile(serialize(paper));
  expect(notices).toEqual([]);
  expect(copy).toEqual(paper);
  expect(boxChoices(copy, name)).toEqual(reversed);
  expect(answerSheet(copy)).toEqual(answerSheet(referencePaper));
  for (const other of choiceBoxes) {
    if (other !== name) expect(boxChoices(copy, other)).toEqual(boxChoices(referencePaper, other));
  }
  delete copy[name].order;
  expect(boxChoices(copy, name)).toEqual(original);
});

test('paired readings retain their own slot through editing, clearing, moving rows and removing distractors', () => {
  const paper = emptyPaper();
  const { goi } = paper;
  goi.items[0] = { meaning: '研ぎ磨く', answer: '研磨／砥礪', reading: 'けんま／しれい' };
  expect(shuffleChoices(boxChoices(paper, 'goi'))).toEqual(['goi.items.0:1', 'goi.items.0']);
  goi.dummies.push('あ', 'い');
  goi.order = ['goi.items.0:1', 'goi.dummies.4', 'goi.items.0', 'goi.dummies.3'];
  expect(wordsOf(paper, 'goi')).toEqual(['しれい', 'い', 'けんま', 'あ']);
  goi.items[0].reading = '';
  expect(wordsOf(paper, 'goi')).toEqual(['い', 'あ']);
  goi.items[0].reading = 'けんま／とれい';
  [goi.items[2], goi.items[0]] = [goi.items[0], goi.items[2]];
  remapChoices(paper, 'goi', 'items', (i) => i === 0 ? 2 : i === 2 ? 0 : i);
  goi.dummies.splice(3, 1);
  remapChoices(paper, 'goi', 'dummies', (i) => i === 3 ? -1 : i > 3 ? i - 1 : i);
  goi.dummies.push('え', 'い', 'う');
  const copy = parseFile(serialize(paper)).paper;
  expect(wordsOf(copy, 'goi')).toEqual(['とれい', 'い', 'けんま', 'う', 'え']);
  expect(boxChoices(copy, 'goi')[0].ref).toBe('goi.items.2');
});

test('an invalid saved order cannot inject stale text, duplicate an entry or drop live choices', () => {
  const paper = emptyPaper();
  paper.goi.dummies = ['あ', 'い', 'う'];
  const wrong = ['goi.dummies.1', 'goi.dummies.1', 'goi.items.0', 2, 'yojiKaki.items.0', 'goi.items.5', '不正'];
  const restored = parseFile(JSON.stringify({ ...paper, goi: { ...paper.goi, order: wrong } }));
  expect(restored.notices).toHaveLength(1);
  expect(restored.paper.goi.order).toEqual(['goi.dummies.1', 'goi.items.0']);
  expect(wordsOf(restored.paper, 'goi')).toEqual(['い', 'あ', 'う']);
});

test('moving a ranked homophone past its twin does not send their shared reading to the end', () => {
  const paper = emptyPaper();
  const { items } = paper.yojiKaki;
  items[1].reading = items[3].reading = 'なんこう';
  items[2].reading = 'あき';
  paper.yojiKaki.order = ['yojiKaki.items.1', 'yojiKaki.items.2'];
  remapChoices(paper, 'yojiKaki', 'items', (i) => i === 1 ? 3 : i === 3 ? 1 : i);
  expect(wordsOf(paper, 'yojiKaki')).toEqual(['なんこう', 'あき']);
  expect(boxChoices(paper, 'yojiKaki')[0].ref).toBe('yojiKaki.items.3');
});

test('a 四字熟語 is halved by visible characters', () => {
  expect(splitYoji('春風駘蕩')).toEqual(['春風', '駘蕩']);
  expect(splitYoji('𠮟咤激励')).toEqual(['𠮟咤', '激励']);
  expect(splitYoji('葛\u{E0100}藤辻\u{E0101}褄')).toEqual(['葛\u{E0100}藤', '辻\u{E0101}褄']);
  expect(splitYoji('春')).toEqual(['春', '']);
  expect(graphemes('辻\u{E0100}か\u3099')).toHaveLength(2);
});

test('問1 blanks the first half in questions 1–5 and the last in 6–10', () => {
  const item = { word: '深山幽谷／深山幽壑', reading: '' };
  expect(yojiBlank(item, 4)).toEqual({ shown: '幽谷', answers: ['深山'] });
  expect(yojiBlank(item, 5)).toEqual({ shown: '深山', answers: ['幽谷', '幽壑'] });
  expect(yojiBlank({ word: '', reading: '' }, 0)).toEqual({ shown: '', answers: [] });
});

test('passage marks are numbered per kind through all passages', () => {
  const body = 'まず【ハジ｜始】めに\n［漸｜ようや］く【オワ】る。';
  const marks = passageMarks([{ body, source: '' }, { body: '［朝｜あした］の〔露／つゆ〕、【ユウ｜夕】べの風。', source: '' }]);
  expect(marks.map((m) => [m.passage, m.style, m.number, m.text, m.answer])).toEqual([
    [0, 'kaki', 1, 'ハジ', '始'],
    [0, 'yomi', 1, '漸', 'ようや'],
    [0, 'kaki', 2, 'オワ', ''],
    [1, 'yomi', 2, '朝', 'あした'],
    [1, 'kaki', 3, 'ユウ', '夕'],
  ]);
  expect(body.slice(marks[1].start, marks[1].end)).toBe('［漸｜ようや］');
});

test('the answer sheet has a cell for every question, with its alternatives', () => {
  const paper = emptyPaper();
  paper.yomi[29].answer = 'おもむろ / しずか';
  paper.yojiKaki.items[0].word = '春風駘蕩';
  paper.yojiImi.items[1].reading = 'ゆうこく';
  paper.onkun[1] = { jukugo: '清流', on: 'せいりゅう', kunWord: '清い', kun: 'きよ' };
  paper.passages = [{ body: '【カゼ｜風／颪】と［雨｜あめ］', source: '' }];
  const sheet = answerSheet(paper);
  const { goji, ...grids } = sheet;
  expect(goji).toEqual({ wrong: [], right: [] });
  expect(Object.fromEntries(Object.entries(grids).map(([name, answers]) => [name, answers.length]))).toEqual({
    yomi: 30, kaki: 20, goi: 5, yojiKaki: 10, yojiImi: 5, jukujikun: 10, onkun: 10, tairui: 10, koji: 10, passageKaki: 1, passageYomi: 1,
    hyogai: 0, kyotsu: 0,
  });
  expect(sheet.yomi[29]).toEqual(['おもむろ', 'しずか']);
  expect(sheet.yomi[0]).toEqual([]);
  expect(sheet.yojiKaki[0]).toEqual(['春風']);
  expect(sheet.yojiImi[1]).toEqual(['ゆうこく']);
  expect(sheet.onkun.slice(2, 4)).toEqual([['せいりゅう'], ['きよ']]);
  expect(sheet.passageKaki).toEqual([['風', '颪']]);
});
