import { expect, test } from 'vitest';
import { samplePaper as sitePaper } from '../src/data/sample.ts';
import { referencePaper as paper } from './reference.ts';
import { openFonts } from '../src/fonts/node.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { checkPaper, progress } from '../src/model/check.ts';
import { yojiBlank } from '../src/model/choices.ts';
import { parseFile, serialize } from '../src/model/file.ts';
import { levelOf, standardForm } from '../src/model/kanji.ts';
import { parseMarkup } from '../src/model/markup.ts';

test('the editable sample.ts round-trips as a draft and can be printed', async () => {
  expect(parseFile(serialize(sitePaper))).toEqual({ paper: sitePaper, notices: [] });
  const fonts = await openFonts();
  expect(checkPaper(sitePaper, fonts).filter((p) => p.blocksPrint)).toEqual([]);
  const { questions, answers } = layoutPaper(sitePaper, fonts);
  expect([...questions, answers].flatMap((p) => p.clipped ?? [])).toEqual([]);
});

test('the reference paper has all 130 entries and two balanced excerpts at full size', async () => {
  const fonts = await openFonts();
  expect(checkPaper(paper, fonts)).toEqual([]);
  const counts = Object.entries(progress(paper)).filter(([key]) => key !== 'meta');
  expect(counts.reduce((sum, [, { done }]) => sum + done, 0)).toBe(130);
  const homophones = paper.kaki.slice(14, 18);
  expect(homophones.every(({ text }) => text.includes('【コウカ】'))).toBe(true);
  expect(homophones.map(({ answer }) => answer)).toEqual(['篝火', '降嫁', '高廈', '紅霞']);
  expect(paper.jukujikun.filter(({ reading }) => /[ァ-ヺ]/.test(reading))).toEqual([
    { word: '摩洛哥', reading: 'モロッコ' },
  ]);
  expect(paper.passages.map((p) => p.source)).toEqual(['徳富蘇峰「吉田松陰」', '諸葛亮「前出師表」']);
  for (const { body } of paper.passages) {
    const marks = parseMarkup(body).filter((s) => s.kind === 'mark');
    for (const style of ['yomi', 'kaki']) expect(marks.filter((m) => m.style === style)).toHaveLength(5);
  }
  expect(layoutPaper(paper, fonts).questions[1].passageSize).toBeCloseTo(10.544);
});

test('no other question, distractor, instruction or unmarked text gives away a tested kanji', async () => {
  const kanji = (s: string) => (s.match(/\p{Script=Han}/gu) ?? []).map(standardForm);
  const targets = new Map<string, { word: string; visible: number }>();
  function register(word: string, visible: number) {
    for (const ch of new Set(kanji(word))) {
      expect(targets.has(ch), `Repeated ${ch} in ${targets.get(ch)?.word} and ${word}`).toBe(false);
      targets.set(ch, { word, visible });
    }
  }
  for (const q of paper.yomi) {
    const target = parseMarkup(q.text).find((s) => s.kind === 'mark')!.text;
    expect(kanji(target).some((ch) => levelOf(ch) === '1'), target).toBe(true);
    register(target, 1);
  }
  for (const q of [...paper.kaki, ...paper.goi.items, ...paper.koji]) register(q.answer, 0);
  paper.yojiKaki.items.forEach((q, i) => {
    const { shown, answers } = yojiBlank(q, i);
    register(shown, 1);
    register(answers.join(''), 0);
  });
  for (const q of [...paper.yojiImi.items, ...paper.yojiImi.dummies, ...paper.jukujikun]) register(q.word, 1);
  for (const { jukugo, kunWord } of paper.onkun) {
    const shared = kanji(kunWord);
    expect(shared).toHaveLength(1);
    expect(jukugo).toContain(shared[0]);
    register(shared[0], 2);
    register(jukugo.replace(shared[0], ''), 1);
  }
  for (const { word, answer } of paper.tairui.items) {
    register(word, 1);
    register(answer, 0);
  }
  for (const { body } of paper.passages) {
    for (const s of parseMarkup(body)) {
      if (s.kind !== 'mark') continue;
      if (s.style === 'yomi') register(s.text, 1);
      else register(s.answer, 0);
    }
  }
  const pages = layoutPaper(paper, await openFonts()).questions;
  const seen = new Map<string, number>();
  for (const { items } of pages) for (const item of items) {
    if (item.kind !== 'text') continue;
    for (const ch of kanji(item.chars.join(''))) seen.set(ch, (seen.get(ch) ?? 0) + 1);
  }
  for (const [ch, { word, visible }] of targets) {
    expect(seen.get(ch) ?? 0, `${word}: ${ch} on the question paper`).toBe(visible);
  }
});
