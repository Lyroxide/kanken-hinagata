import { expect, test } from 'vitest';
import { markWriting, setMarkAnswer, splitInlineAnswer, toggleMark } from '../src/model/edit.ts';
import type { Edit } from '../src/model/edit.ts';

const parse = (shown: string): [string, number, number] => {
  const [a, b, c] = shown.split('|');
  return c === undefined ? [a + b, a.length, a.length] : [a + b + c, a.length, a.length + b.length];
};
const show = ({ text, start, end }: Edit) =>
  start === end ? `${text.slice(0, start)}|${text.slice(start)}` : `${text.slice(0, start)}|${text.slice(start, end)}|${text.slice(end)}`;
const mark = (shown: string, ...options: [style?: 'kaki' | 'yomi', options?: { single: boolean }]) => show(toggleMark(...parse(shown), ...options));

test('marks the selection in the style its characters suggest', () => {
  expect(mark('窓を|叩|く雨')).toBe('窓を［|叩|］く雨');
  expect(mark('窓を|タタ|く雨')).toBe('窓を【|タタ|】く雨');
  expect(mark('窓を|タタ|く雨', 'yomi')).toBe('窓を［|タタ|］く雨');
  expect(mark('窓を| 叩　|く雨')).toBe('窓を ［|叩|］　く雨');
});

test('a caret alone stands for the word it touches', () => {
  expect(mark('窓を|叩く雨')).toBe('窓を［|叩|］く雨');
  expect(mark('窓をタ|タく雨')).toBe('窓を【|タタ|】く雨');
  expect(mark('ひら|がな')).toBe('ひら|がな');
});

test('takes a mark off again, or changes its style', () => {
  expect(mark('窓を［|叩|］く雨')).toBe('窓を|叩|く雨');
  expect(mark('窓を【タ|タ｜叩】く雨')).toBe('窓を|タタ|く雨');
  expect(mark('窓を|【タタ｜叩】|く雨')).toBe('窓を|タタ|く雨');
  expect(mark('窓を【タ|タ｜叩】く雨', 'kaki')).toBe('窓を|タタ|く雨');
  expect(mark('窓を【タ|タ｜叩】く雨', 'yomi')).toBe('窓を［|タタ|］く雨');
});

test('moves the mark of a field with one question, and only there', () => {
  expect(mark('【アメ｜雨】が窓を|叩|く', undefined, { single: true })).toBe('アメが窓を［|叩|］く');
  expect(mark('|アメ|が窓を［叩］く', 'kaki', { single: true })).toBe('【|アメ|】が窓を叩く');
  expect(mark('【アメ｜雨】が窓を|叩|く')).toBe('【アメ｜雨】が窓を［|叩|］く');
});

test('a selection across marks or furigana replaces them', () => {
  expect(mark('春の|夜［風｜かぜ］|に')).toBe('春の［|夜風|］に');
  expect(mark('春の|〔夜／よ〕風|に')).toBe('春の［|夜風|］に');
});

test('leaves alone what cannot be marked', () => {
  for (const shown of ['一行目|の終\n次|の行', '閉じ|ない［括弧|', '| |']) expect(mark(shown)).toBe(shown);
});

test('turns hiragana into katakana when it becomes a 書き取り', () => {
  expect(mark('窓を|たた|く雨', 'kaki')).toBe('窓を【|タタ|】く雨');
  expect(mark('窓を| たた　|く雨', 'kaki')).toBe('窓を 【|タタ|】　く雨');
  expect(mark('|ｶﾞﾗｽ|の窓', 'kaki')).toBe('【|ガラス|】の窓');
  expect(mark('窓を［た|た｜たた］く雨', 'kaki')).toBe('窓を【|タタ|】く雨');
  expect(mark('【アメ】が窓を|たた|く', 'kaki', { single: true })).toBe('アメが窓を【|タタ|】く');
  expect(mark('窓を|たた|く雨', 'yomi')).toBe('窓を［|たた|］く雨');
  expect(mark('窓を|叩く|雨', 'kaki')).toBe('窓を【|叩く|】雨');
});

test('turns a word into a 書き取り whose answer is the word itself', () => {
  const write = (shown: string, reading: string, options?: { single: boolean }) => show(markWriting(...parse(shown), reading, options));
  expect(write('和宮の|降嫁|を奏請', 'こうか')).toBe('和宮の【|コウカ|｜降嫁】を奏請');
  expect(write('和宮の|降嫁|を奏請', ' ｺｳｶ ')).toBe('和宮の【|コウカ|｜降嫁】を奏請');
  expect(write('|提琴|を弾く', 'ゔぁいおりん')).toBe('【|ヴァイオリン|｜提琴】を弾く');
  expect(write('【アメ｜雨】が窓を|叩|く', 'たた')).toBe('【アメ｜雨】が窓を【|タタ|｜叩】く');
  expect(write('【アメ】が窓を|叩|く', 'たた', { single: true })).toBe('アメが窓を【|タタ|｜叩】く');
  expect(write('春の|［夜｜よる］〔風／かぜ〕|に', 'よかぜ')).toBe('春の【|ヨカゼ|｜夜風】に');
  for (const reading of ['', '降嫁', 'kouka', 'こう か']) expect(write('和宮の|降嫁|を', reading)).toBe('和宮の|降嫁|を');
  expect(write('一行|目\n次|の行', 'め')).toBe('一行|目\n次|の行');
});

test('writes answers into the marks of a passage', () => {
  const text = '【ハル】の［宵｜よい］と〔月／つき〕';
  expect(setMarkAnswer(text, 0, '春')).toBe('【ハル｜春】の［宵｜よい］と〔月／つき〕');
  expect(setMarkAnswer(text, 1, 'よ】い\n／しょう')).toBe('【ハル】の［宵｜よい／しょう］と〔月／つき〕');
  expect(setMarkAnswer(text, 1, '')).toBe('【ハル】の［宵］と〔月／つき〕');
  expect(setMarkAnswer(text, 2, '月')).toBe(text);
});

test('moves an answer typed inside the mark to the answer field', () => {
  expect(splitInlineAnswer({ text: '【ハル｜春】の宵', answer: '' })).toEqual({ text: '【ハル】の宵', answer: '春' });
  expect(splitInlineAnswer({ text: '春の［宵|よい］', answer: '古い答え' })).toEqual({ text: '春の［宵］', answer: 'よい' });
  expect(splitInlineAnswer({ text: '【コク｜国】の宝', answer: '国／國' })).toEqual({ text: '【コク】の宝', answer: '国／國' });
  const untouched = { text: '【ハル】の宵', answer: '春' };
  expect(splitInlineAnswer(untouched)).toBe(untouched);
});
