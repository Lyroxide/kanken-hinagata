import { describe, expect, it } from 'vitest';
import { editInline, inlineText, markText, rubyText, writingText } from '../src/model/inline.ts';

describe('editing without markup', () => {
  const source = '〔星／ほし〕を［仰｜あお］ぎ【ミ｜見】る。';
  it('marks a selection using plain offsets and preserves unrelated answers', () => {
    expect(inlineText(source).text).toBe('星を仰ぎミる。');
    expect(markText(source, { start: 2, end: 3 }, 'yomi', false)).toBe('〔星／ほし〕を仰ぎ【ミ｜見】る。');
    expect(markText('［秋］の夕暮', { start: 2, end: 4 }, 'yomi', true)).toBe('秋の［夕暮］');
    expect(markText('［秋］の夕暮', { start: 2, end: 4 }, 'yomi', false)).toBe('［秋］の［夕暮］');
  });
  it('replaces a selected word by its reading and keeps the word as the answer', () => {
    expect(writingText('〔星／ほし〕と和宮の降嫁。', { start: 5, end: 7 }, 'こうか', false)).toBe('〔星／ほし〕と和宮の【コウカ｜降嫁】。');
    expect(writingText(source, { start: 2, end: 3 }, 'あお', false)).toBe('〔星／ほし〕を【アオ｜仰】ぎ【ミ｜見】る。');
  });
  it('can edit and remove ruby and add it after another annotation', () => {
    expect(rubyText(source, { start: 0, end: 1 }, 'せい')).toBe('〔星／せい〕を［仰｜あお］ぎ【ミ｜見】る。');
    expect(rubyText(source, { start: 0, end: 1 }, '')).toBe('星を［仰｜あお］ぎ【ミ｜見】る。');
    expect(rubyText('［秋］空', { start: 1, end: 2 }, 'ぞら')).toBe('［秋］〔空／ぞら〕');
  });
  it('uses the same visible range for adding, revising and replacing a multi-character ruby with a mark', () => {
    const range = { start: 2, end: 4 };
    const original = '［春｜はる］の夜風に';
    const added = rubyText(original, range, 'よるかぜ');
    expect(added).toBe('［春｜はる］の〔夜風／よるかぜ〕に');
    const revised = rubyText(added, range, 'よかぜ');
    expect(revised).toBe('［春｜はる］の〔夜風／よかぜ〕に');
    expect(rubyText(revised, range, '')).toBe(original);
    expect(markText(revised, range, 'yomi', false)).toBe('［春｜はる］の［夜風］に');
    expect(markText(revised, range, 'yomi', true)).toBe('春の［夜風］に');
  });
  it('keeps inserts at a mark boundary outside and replacements within a mark inside it', () => {
    expect(editInline(source, '星をまた仰ぎミる。', 4)).toBe('〔星／ほし〕をまた［仰｜あお］ぎ【ミ｜見】る。');
    expect(editInline(source, '星を仰ぎミせる。', 6)).toBe('〔星／ほし〕を［仰｜あお］ぎ【ミ｜見】せる。');
    expect(editInline('［木木｜きぎ］が', '木々が', 2)).toBe('［木々｜きぎ］が');
    expect(editInline('［木］木', '木', 0)).toBe('木');
    expect(editInline('［木］木', '木', 1)).toBe('［木］');
    expect(editInline(source, '駅を出る。', 5)).toBe('駅を出る。');
  });
  it('deletes crossed annotations without leaving a dangling answer', () => {
    expect(editInline(source, '星をる。', 2)).toBe('〔星／ほし〕をる。');
    expect(editInline('［星空］の【ギンガ｜銀河】へ', '星ガへ', 1)).toBe('［星］【ガ｜銀河】へ');
    expect(editInline('［驟雨］に', '雨に', 0)).toBe('［雨］に');
  });
});
