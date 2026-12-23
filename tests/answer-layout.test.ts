import { describe, expect, it } from 'vitest';
import { openFonts } from '../src/fonts/node.ts';
import { layoutAnswerPage } from '../src/layout/answer-page.ts';
import type { Page } from '../src/layout/display.ts';
import { emptyPaper } from '../src/model/paper.ts';

const fonts = await openFonts();
const hits = (page: Page) => page.items.filter((item) => item.kind === 'hit');
const runs = (page: Page) => page.items.filter((item) => item.kind === 'text');

it('keeps the eleven grids at their measured B4 trim positions', () => {
  const key = layoutAnswerPage(emptyPaper(), fonts);
  const grids = key.items.filter((item) => item.kind === 'rect').filter((rect) => rect.w > 100)
    .map(({ x, y, w, h }) => [x, y, x + w, h]);
  const expected = [
    [146.01, 19.40, 883.14], [146.03, 138.04, 883.20],
    [698.90, 256.52, 883.20], [268.92, 256.59, 637.50], [121.76, 256.58, 244.61],
    [514.67, 375.10, 883.23], [244.35, 375.11, 490.06],
    [514.60, 493.62, 883.20], [121.50, 493.58, 490.06],
    [490.00, 612.05, 858.60], [219.78, 612.05, 465.49],
  ];
  expect(grids).toHaveLength(expected.length);
  for (const [left, top, right] of expected) {
    expect(grids).toContainEqual([left, top, right, 95.39].map((pt) => expect.closeTo(pt, 0)));
  }
});

function cell(page: Page, ref: string, minSide = 0) {
  const { x, y, w, h } = hits(page).find((item) => item.ref === ref)!;
  const text = runs(page).filter((r) => r.dir === 'v' && r.x > x && r.x < x + w && r.y > y && r.y < y + h);
  for (const r of text) {
    const width = r.size * (r.sx ?? 1);
    expect(width).toBeGreaterThan(minSide);
    expect(r.x - width / 2).toBeGreaterThan(x);
    expect(r.x + width / 2).toBeLessThan(x + w);
    expect(r.size * (r.sy ?? 1)).toBeGreaterThan(minSide);
    expect(r.y + r.advances.reduce((a, b) => a + b, 0)).toBeLessThan(y + h);
  }
  return text.flatMap((r) => r.chars).join('');
}

describe('printed answer alternatives', () => {
  it('shares both halves only if every resulting spelling is accepted', () => {
    const paper = emptyPaper();
    paper.kaki[0].answer = '東海／西海／東風／西風';
    paper.kaki[1].answer = '東海／西海／東風';
    const page = layoutAnswerPage(paper, fonts);
    expect(cell(page, 'kaki.0')).toBe('東西海風');
    expect(cell(page, 'kaki.1')).toBe('東海西海東風');
  });

  it('keeps many alternatives in order, in their original cells', () => {
    const paper = emptyPaper();
    const kanji = '春風／夏雲／秋雨／冬雪／東山／西海／南天';
    const kana = 'あさ／ひる／ゆう／よる';
    paper.kaki[0].answer = kanji;
    paper.yomi[0].answer = kana;
    const page = layoutAnswerPage(paper, fonts);
    expect(page.overflow).toEqual([]);
    for (const [ref, list] of [['kaki.0', kanji], ['yomi.0', kana]]) {
      const printed = cell(page, ref);
      expect(printed).toContain('・');
      expect(printed.replaceAll('・', '')).toBe(list.replaceAll('／', ''));
    }
  });

  it('keeps dense readings above 6 pt and complex kanji above 7 pt even at A4 size', () => {
    const paper = emptyPaper();
    const a4 = 841.89 / 1031.81;
    paper.onkun[1].on = 'さくらこ／ふじいろ／はるがすみ／なつぞらに';
    paper.yomi[0].answer = 'ひるさがり／みずたまり／はるのあめ';
    paper.kaki[0].answer = '春夏秋冬／四季折々／花鳥風月／雪月風花';
    const page = layoutAnswerPage(paper, fonts);
    expect(page.overflow).toEqual([]);
    expect(cell(page, 'onkun.1', 6 / a4).replaceAll('・', '')).toBe(paper.onkun[1].on.replaceAll('／', ''));
    expect(cell(page, 'yomi.0', 6 / a4)).toContain('みずたまり');
    expect(cell(page, 'kaki.0', 7 / a4)).toContain('四季折々');
  });

  it('warns before long readings shrink below the print limit', () => {
    const paper = emptyPaper();
    paper.yomi[0].answer = 'あ'.repeat(11);
    const page = layoutAnswerPage(paper, fonts);
    expect(page.overflow).toEqual(['yomi.0']);
    expect(page.clipped).toBeUndefined();
    expect(cell(page, 'yomi.0')).toBe(paper.yomi[0].answer);
  });

  it('warns on extreme lists without losing or mirroring any characters', () => {
    const paper = emptyPaper();
    const words = Array.from({ length: 50 }, (_, i) => '春' + String.fromCodePoint(0x4e00 + i));
    paper.kaki[0].answer = words.join('／');
    const page = layoutAnswerPage(paper, fonts);
    expect(page.overflow).toEqual(['kaki.0']);
    expect(page.clipped).toBeUndefined();
    expect(cell(page, 'kaki.0').replaceAll('・', '')).toBe(words.join(''));
  });
});

describe('passage answers', () => {
  it('fits extra prompts with matching scores, labels and links to the correct passage', () => {
    const paper = emptyPaper();
    paper.passages[0].body = '【カ｜課】［日｜ひ］'.repeat(10);
    paper.passages[1].body = '【キ｜木】'.repeat(8) + '［火｜か］'.repeat(2);
    const page = layoutAnswerPage(paper, fonts);
    expect(page.overflow).toEqual([]);
    const cells = hits(page).filter((h) => h.ref.startsWith('passages.'));
    expect(cells).toHaveLength(30);
    expect(cells.filter((h) => h.ref === 'passages.1')).toHaveLength(10);
    expect(cells.at(-1)!.x).toBeGreaterThan(121);
    const labels = runs(page).filter((r) => r.dir === 'h' && r.y >= cells[0].y).map((r) => r.chars.join(''));
    expect(labels).toEqual(expect.arrayContaining(['18', 'シ', '2×18', '1×12', '48']));
  });

  it('reports the specific passage whose marks no longer fit', () => {
    const paper = emptyPaper();
    paper.passages[0].body = '【カ｜課】［日｜ひ］'.repeat(20);
    paper.passages[1].body = '【キ｜木】';
    paper.passages[2].body = '【カ｜課】［火｜か］';
    const page = layoutAnswerPage(paper, fonts);
    expect(page.clipped).toEqual(['passages.1', 'passages.2']);
    expect(page.overflow).toEqual(page.clipped);
  });
});
