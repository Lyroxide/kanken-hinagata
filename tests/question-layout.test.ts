import { describe, expect, it } from 'vitest';
import { openFonts } from '../src/fonts/node.ts';
import type { Page, TextItem } from '../src/layout/display.ts';
import { layoutQuestionPage1 } from '../src/layout/question-page-1.ts';
import { layoutQuestionPage2 } from '../src/layout/question-page-2.ts';
import { emptyPaper } from '../src/model/paper.ts';

const fonts = await openFonts();
const runs = (page: Page) => page.items.filter((item) => item.kind === 'text');
const texts = (items: TextItem[]) => items.flatMap((t) => t.chars).join('');
const hits = (page: Page) => page.items.filter((item) => item.kind === 'hit');
const bottom = (t: TextItem) => t.y + t.advances.reduce((a, b) => a + b, 0);

function article(body: string) {
  const paper = emptyPaper();
  paper.passages = [{ body, source: '出典' }];
  const page = layoutQuestionPage2(paper, fonts);
  const inside = runs(page).filter((t) => t.x > 40 && t.x < 472);
  return { page, inside };
}

describe('fixed question bands', () => {
  const braces = (page: Page) => page.items.filter((item) => item.kind === 'path').filter((p) => p.stroke === 0.58);

  it.each([2, 3, 4, 5])('draws one centred brace over %i consecutive homophones, stopping before 国字', (n) => {
    const paper = emptyPaper();
    const first = 18 - n;
    paper.kaki.slice(first).forEach((q, i) => q.text = i ? 'そのコウカ。' : '【コウカ】の例。');
    const page = layoutQuestionPage1(paper, fonts);
    const paths = braces(page);
    expect(paths).toHaveLength(1);
    const left = 842 - 17 * 36.365 - 4.8;
    const right = 842 - first * 36.365 + 6.5;
    const { d } = paths[0];
    expect(d[0][1]).toBeCloseTo(left);
    expect(d[3][5]).toBeCloseTo((left + right) / 2);
    expect(d.at(-1)![5]).toBeCloseTo(right);
  });

  it('separates groups, ignores ambiguous marks and spans every column of a wrapped homophone', () => {
    const paper = emptyPaper();
    const prompts = ['【ｶｲ】', '【カイ】も【カイ】も', 'コウカ', '【コウカ】' + '長'.repeat(31), '【コウカ】【カイ】',
      '【コウカ】', '', 'コウカ', '【候】', '【候】'];
    prompts.forEach((text, i) => paper.kaki[i].text = text);
    const page = layoutQuestionPage1(paper, fonts);
    const paths = braces(page);
    expect(paths).toHaveLength(2);
    const last = hits(page).find((h) => h.ref === 'kaki.3')!;
    expect(last.w).toBeGreaterThan(30);
    expect(paths[1].d[0][1]).toBeCloseTo(last.x + 15 - 4.8);
  });

  it('keeps adjacent furigana legible and terminal readings clear of section rules', () => {
    const paper = emptyPaper();
    paper.goi.items[2].meaning = '〔大／おお〕〔志／こころざし〕〔有／あ〕る者のこと。';
    paper.kaki[0].text = '辛い【ジダイ】にも忘れることのなかった〔志／こころざし〕';
    paper.kaki[1].text = '〔志／こころざし〕【タカ】く。';
    const page = layoutQuestionPage1(paper, fonts);
    const readings = runs(page).filter((r) => r.chars.join('') === 'こころざし');
    expect(readings).toHaveLength(3);
    for (const run of readings) {
      expect(run.size * (run.sy ?? 1)).toBeGreaterThan(4.5);
      if (run.y < 470) expect(bottom(run)).toBeLessThan(468);
    }
    expect(page.overflow).toEqual([]);
  });

  it('wraps a long prompt around a whole marked word without moving the other band', () => {
    const paper = emptyPaper();
    const blank = layoutQuestionPage1(paper, fonts);
    paper.yomi[0].text = '前'.repeat(15) + '［春夏秋冬］' + '後'.repeat(14);
    const page = layoutQuestionPage1(paper, fonts);
    expect(page.overflow).toEqual([]);
    const area = hits(page).find((h) => h.ref === 'yomi.0')!;
    const prompt = runs(page).filter((r) => r.dir === 'v' && r.x >= area.x && r.x <= area.x + area.w
      && r.y >= area.y && r.y <= area.y + area.h);
    expect(prompt).toHaveLength(2);
    expect(texts(prompt)).toBe(paper.yomi[0].text.replace(/[［］]/g, ''));
    expect(prompt.some((r) => r.chars.join('').includes('春夏秋冬'))).toBe(true);
    for (const r of prompt) {
      expect(bottom(r)).toBeLessThan(251);
    }
    const kun = (p: Page) => hits(p).find((h) => h.ref === 'yomi.20');
    expect(kun(page)).toEqual(kun(blank));
  });

  it('prints long proverbs and alternative readings without shrinking them into a single column', () => {
    const paper = emptyPaper();
    paper.koji[0].text = '東'.repeat(16) + '【セイヨウ】' + '南'.repeat(25);
    paper.onkun[0].jukugo = '冬至／夏至';
    const page = layoutQuestionPage2(paper, fonts);
    expect(page.overflow).toEqual([]);
    const all = texts(runs(page));
    expect(all).toContain('東'.repeat(16) + 'セイヨウ' + '南'.repeat(25));
    expect(all).toContain('冬至夏至');
  });
});

describe('passage print layout', () => {
  it('keeps the ordinary 54-em grid and reserves clearance for labels after furigana and other marks', () => {
    const { inside, page } = article('〔朝／あさ〕［日］［月］' + '文'.repeat(60));
    const columns = hits(page).filter((h) => h.ref === 'passages.0');
    expect(columns).toHaveLength(2);
    const body = inside.filter((t) => t.chars.includes('文'));
    expect(body[0].size).toBeCloseTo(10.544);
    expect(body[0].x - body[1].x).toBeCloseTo(398.2 / 19);
    const ruby = inside.find((t) => t.chars.includes('あ'))!;
    const labels = inside.filter((t) => t.dir === 'h' && t.font === 'mincho');
    expect(texts(labels)).toBe('アイ');
    expect(bottom(ruby)).toBeLessThan(labels[0].y - 0.8 * labels[0].size);
    expect(labels[1].y - labels[0].y).toBeGreaterThan(1.6 * body[0].size);
  });

  it('numbers the extra prompts and adjusts the score in a nonstandard import', () => {
    const { inside, page } = article('【カ】を'.repeat(13) + '［木］の'.repeat(12));
    const labels = inside.filter((t) => t.dir === 'h' && t.font === 'mincho');
    expect(texts(labels)).toBe('12345678910111213アイウエオカキクケコサシ');
    const heading = texts(runs(page).filter((t) => Math.abs(t.x - 492) < 12));
    expect(heading).toContain('1〜13');
    expect(heading).toContain('ア〜シ');
    expect(heading).toContain('(38)');
  });

  it('reflows dense paragraphs, preserving every glyph and warning about small type rather than clipping', () => {
    const body = Array.from({ length: 40 }, () => '文'.repeat(85)).join('\n');
    const { inside, page } = article(body + '〔末／すえ〕');
    expect(page.overflow).toEqual(['passages.0']);
    expect(page.clipped).toBeUndefined();
    expect(texts(inside).match(/文/g)).toHaveLength(3400);
    expect(texts(inside)).toContain('出典');
    expect(inside.find((r) => r.chars.includes('文'))!.size).toBeGreaterThan(5.9);
    expect(inside.find((r) => r.chars.includes('す'))!.size).toBeGreaterThan(3.4);
  });

  it('distinguishes content beyond the safety limit from small but complete type', () => {
    const { page } = article('漢'.repeat(7000));
    expect(page.overflow).toEqual(['passages.0']);
    expect(page.clipped).toEqual(['passages.0']);
  });
});
