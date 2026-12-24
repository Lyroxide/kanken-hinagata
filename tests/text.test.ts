import { describe, expect, it, test } from 'vitest';
import type { Fonts, Item, LineItem, PathItem, RectItem, TextItem } from '../src/layout/display.ts';
import { SEPARATE } from '../src/layout/cells.ts';
import type { Cell, Line, TextStyle } from '../src/layout/text.ts';
import {
  breakLines, drawLine, glyphsOf, horizontalText, instructionCells, markupCells, missingChars, setLine, splitAtPause,
  textCells, tightBrackets, verticalText, withMark, withRuby,
} from '../src/layout/text.ts';
import { parseMarkup, parseQuestion } from '../src/model/markup.ts';

const fonts: Fonts = {
  resolve: (font, char) => (char.startsWith('鿿') || char.includes('\ufe01') ? null : char === '𠮟' ? 'title' : font),
  advance: (_, char) => (/^[!-~]/.test(char) ? 0.5 : 1),
};
const mincho: TextStyle = { font: 'mincho', size: 10 };
const cellsOf = (text: string, style = mincho) => textCells(text, style, fonts);
const texts = (items: Item[]) => items.filter((i): i is TextItem => i.kind === 'text');
const lines = (items: Item[]) => items.filter((i): i is LineItem => i.kind === 'line');
const paths = (items: Item[]) => items.filter((i): i is PathItem => i.kind === 'path');
const charsOf = (cells: Cell[]) => cells.map((c) => c.glyphs.map((g) => g.char).join(''));
const textOf = (line: Line) => charsOf(line.cells.map((c) => c.cell)).join('');
const tops = (line: Line) => line.cells.map((c) => Number(c.y.toFixed(3)));

test('text that skips the segmenter has one grapheme per character', () => {
  const chars = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code)).filter((char) => SEPARATE.test(char));
  expect(chars.length).toBeGreaterThan(28_000);
  const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
  for (const between of ['', 'あ', '漢', 'a']) {
    const text = chars.join(between);
    expect(Array.from(segmenter.segment(text), ({ segment }) => segment).filter((segment) => segment.length > 1)).toEqual([]);
  }
  for (const joining of ['か\u3099', '葛\u{e0100}', '𠮟', 'ｶﾞ', '\r\n', '가']) expect(SEPARATE.test(joining)).toBe(false);
});

describe('textCells', () => {
  it('sets up to three half-width digits as 縦中横 and longer numbers upright', () => {
    expect(cellsOf('第10回').map((c) => c.shape)).toEqual(['upright', 'tcy', 'upright']);
    expect(charsOf(cellsOf('100'))).toEqual(['100']);
    expect(charsOf(cellsOf('2025年'))).toEqual(['２', '０', '２', '５', '年']);
  });

  it('keeps full-width digits upright one by one', () => {
    expect(charsOf(cellsOf('１０'))).toEqual(['１', '０']);
  });

  it('turns words sideways and sets single letters upright', () => {
    const [word, letter] = [cellsOf("Rock'n"), cellsOf('A')];
    expect(word.map((c) => [c.shape, c.body])).toEqual([['sideways', 30]]);
    expect(letter.map((c) => [c.shape, c.glyphs[0].char])).toEqual([['upright', 'Ａ']]);
  });

  it('normalises half-width kana, punctuation and ASCII brackets', () => {
    expect(charsOf(cellsOf('ｶﾞｷﾞ｡｢ｱ｣(~)?'))).toEqual(['ガ', 'ギ', '。', '「', 'ア', '」', '（', '〜', '）', '？']);
  });

  it('keeps surrogate pairs, variation selectors and compatibility ideographs', () => {
    expect(charsOf(cellsOf('𠀋葛\u{e0100}\ufa19'))).toEqual(['𠀋', '葛\u{e0100}', '\ufa19']);
  });

  it('composes combining dakuten, or draws them on the character', () => {
    expect(charsOf(cellsOf('か\u3099'))).toEqual(['が']);
    const [cell] = cellsOf('あ\u3099');
    expect([cell.glyphs[0].char, cell.voicing?.char]).toEqual(['あ', '゛']);
    expect(texts(drawLine(setLine([cell]), 0, 0))).toHaveLength(2);
  });

  it('replaces what no font has by 〓 and reports it once', () => {
    const cells = cellsOf('鿿と鿿');
    expect(charsOf(cells)).toEqual(['〓', 'と', '〓']);
    expect(missingChars(cells)).toEqual(['鿿']);
    expect(missingChars(withRuby(cellsOf('字'), '鿿', fonts))).toEqual(['鿿']);
  });

  it('drops a variation selector only when the font lacks it', () => {
    expect(charsOf(cellsOf('神\ufe01'))).toEqual(['神']);
  });

  it('drops invisible characters and keeps spaces as blanks', () => {
    expect(cellsOf('あ\u200b　い').map((c) => [c.shape, c.body])).toEqual([['upright', 10], ['space', 10], ['upright', 10]]);
  });
});

describe('setLine', () => {
  const sentence = '朝霧の晴れた後に、湖畔の道を歩いた。';
  const style: TextStyle = { font: 'mincho', size: 11.03 };
  const pitch = 11.183 / 11.03;

  it('uses the natural pitch when there is room; a final 。 needs only its half', () => {
    const line = setLine(cellsOf(sentence, style), { pitch, height: 17 * 11.183 + 5.52 });
    expect(line.cells[17].y).toBeCloseTo(17 * 11.183, 2);
    expect(line.end).toBeCloseTo(17 * 11.183 + 5.515, 2);
    expect(line.sy).toBe(1);
  });

  it('narrows punctuation first, as the reference does in ㈠ 10', () => {
    const line = setLine(cellsOf(sentence, style), { pitch, height: 190.1 });
    expect(line.cells[8].y).toBeCloseTo(8 * 11.183, 2);
    expect(line.cells[9].y - line.cells[8].y).toBeCloseTo(5.52, 0);
    expect(line.cells[17].y).toBeCloseTo(184.47, 0);
    expect([line.sy, line.overflow]).toEqual([1, false]);
  });

  it('then tightens the pitch to fill the height exactly', () => {
    const line = setLine(cellsOf('一二三四五。'), { pitch: 1.2, height: 57 });
    expect(line.cells[1].y).toBeCloseTo((57 - 5) / 5);
    expect(line.end).toBeCloseTo(57);
    expect(line.sy).toBe(1);
  });

  it('then flattens, and reports overflow below the floor', () => {
    const flat = setLine(cellsOf('一二三四五'), { height: 40 });
    expect([flat.sy, flat.end, flat.overflow]).toEqual([0.8, 40, false]);
    const over = setLine(cellsOf('一二三四五'), { height: 30 });
    expect([over.sy, over.end, over.overflow]).toEqual([0.7, 35, true]);
    expect(setLine(cellsOf('一二三四五'), { height: 30, minSy: 0.5 }).overflow).toBe(false);
  });

  it('centres, aligns to the bottom and spreads', () => {
    const cells = cellsOf('三輪車');
    expect(tops(setLine(cells, { height: 50, align: 'center' }))).toEqual([10, 20, 30]);
    expect(tops(setLine(cells, { height: 50, align: 'end' }))).toEqual([20, 30, 40]);
    expect(tops(setLine(cells, { height: 50, align: 'spread' }))).toEqual([0, 20, 40]);
    expect(tops(setLine(cellsOf('橋'), { height: 50, align: 'spread' }))).toEqual([20]);
    expect(setLine(cellsOf('たまごやきき'), { height: 48, align: 'spread' }).sy).toBeCloseTo(0.8);
  });

  it('centres what is left after narrowing punctuation', () => {
    expect(tops(setLine(cellsOf('一、二、三'), { height: 46, align: 'center' }))).toEqual([3, 13, 18, 28, 33]);
  });

  it('leaves one half-width blank between a closing and an opening bracket, none between two of a kind', () => {
    const line = setLine(cellsOf('本」（朝「『字』」。'));
    const [, close, open, next] = line.cells.map((c) => c.y);
    expect([close, open, next]).toEqual([10, 20, 25]);
    expect(line.end).toBe(10 + 15 + 10 + 5 + 5 + 5 + 10 + 5 + 5 + 5);
  });

  it('handles an empty column', () => {
    expect(setLine([], { height: 50, align: 'spread' })).toEqual({ cells: [], end: 0, sy: 1, overflow: false });
  });
});

describe('breakLines', () => {
  const broken = (text: string, em: number, options = {}) => breakLines(cellsOf(text), em * 10, options).map(textOf);

  it('fills columns on the grid and indents the first line', () => {
    const result = breakLines(cellsOf('一二三四五六七八九'), 40, { indent: 10 });
    expect(result.map(textOf)).toEqual(['一二三', '四五六七', '八九']);
    expect(tops(result[0])).toEqual([10, 20, 30]);
  });

  it('hangs 。 and 、 below the column', () => {
    const [first, second] = breakLines(cellsOf('一二三四。五六'), 40);
    expect([textOf(first), textOf(second)]).toEqual(['一二三四。', '五六']);
    expect(tops(first)).toEqual([0, 10, 20, 30, 40]);
    expect(first.overflow).toBe(false);
  });

  it('pulls a bracket in by narrowing punctuation', () => {
    const [first, second] = breakLines(cellsOf('一、二、三四」五'), 60);
    expect([textOf(first), textOf(second)]).toEqual(['一、二、三四」', '五']);
    expect(first.end).toBeCloseTo(60);
  });

  it('otherwise moves the break up and justifies', () => {
    const [first, second] = breakLines(cellsOf('一二三四五」六'), 50);
    expect([textOf(first), textOf(second)]).toEqual(['一二三四', '五」六']);
    expect(first.cells[1].y).toBeCloseTo(40 / 3);
    expect(first.end).toBeCloseTo(50);
  });

  it('never ends a line with an opening bracket, but lets small kana begin one', () => {
    expect(broken('一二三「四五', 4)).toEqual(['一二三', '「四五']);
    expect(broken('一二三四った', 4)).toEqual(['一二三四', 'った']);
  });

  it('keeps ruby groups, numbers and words whole', () => {
    const ruby = [...cellsOf('一二三'), ...withRuby(cellsOf('漢字'), 'かんじ', fonts), ...cellsOf('四')];
    expect(breakLines(ruby, 40).map(textOf)).toEqual(['一二三', '漢字四']);
    expect(broken('一二三10四', 3)).toEqual(['一二三', '10四']);
    expect(broken('一二Tokyo四', 4)).toEqual(['一二', 'Tokyo四']);
  });

  it('keeps every character exactly once', () => {
    const text = '「一二、三。」「四五」（六）・七八……九、十。一二三」」」」四';
    for (let em = 2; em < 14; em += 1) expect(broken(text, em).join('')).toBe(text);
  });
});

it('splitAtPause cuts after the 、 nearest the middle', () => {
  expect(splitAtPause(cellsOf('一、二三四、五六七。'))?.map((c) => charsOf(c).join(''))).toEqual(['一、二三四、', '五六七。']);
  expect(splitAtPause(cellsOf('一二三。'))).toBeNull();
});

describe('drawLine', () => {
  it('merges glyphs of one font into one item and splits at a fallback', () => {
    const items = texts(drawLine(setLine(cellsOf('一二𠮟三'), { pitch: 1.1 }), 100, 50));
    expect(items.map((i) => [i.font, i.chars.join(''), i.x, i.y])).toEqual([
      ['mincho', '一二', 100, 50], ['title', '𠮟', 100, 72], ['mincho', '三', 100, 83],
    ]);
    expect(items[0].advances).toEqual([11, 10]);
  });

  it('moves an opening bracket up into its half', () => {
    const [item] = texts(verticalText('一「二', mincho, fonts, 0, 0));
    expect([item.y, ...item.advances]).toEqual([0, 10, 10, 10]);
    const [tight] = texts(drawLine(setLine(tightBrackets(cellsOf('（二）'))), 0, 0));
    expect([tight.y, ...tight.advances]).toEqual([-5, 10, 10, 10]);
  });

  it('centres 縦中横 in its cell and narrows three digits', () => {
    const [two] = texts(verticalText('10', mincho, fonts, 100, 0));
    expect([two.dir, two.x, two.y, two.advances, two.sx]).toEqual(['h', 95, 8.7, [5, 5], undefined]);
    const [three] = texts(verticalText('100', mincho, fonts, 100, 0));
    expect(three.x).toBeCloseTo(100 - 5.75);
    expect(three.sx).toBeCloseTo(11.5 / 15);
  });

  it('flattens everything but sideways words, which shrink', () => {
    const line = setLine([...cellsOf('一10'), ...cellsOf('AB')], { height: 24 });
    const [upright, tcy, word] = texts(drawLine(line, 0, 0));
    expect([upright.sy, tcy.sy, word.sy, word.size, word.y]).toEqual([0.8, 0.8, undefined, 8, 16]);
    expect(word.sideways).toBe(true);
  });

  it('draws the side line over the em boxes of the mark, 書き取り in gothic', () => {
    const items = drawLine(setLine(markupCells(parseQuestion('朝のサンポ道', 'kaki'), mincho, fonts), { pitch: 1.1 }), 100, 0);
    expect(texts(items).map((i) => [i.font, i.chars.join('')])).toEqual([['mincho', '朝の'], ['gothic', 'サンポ'], ['mincho', '道']]);
    expect(lines(items)).toEqual([{ kind: 'line', x1: 107, y1: 22, x2: 107, y2: 54, width: 1 }]);
  });

  it('draws the reference wave: 8 half waves of 1.13 pt for one glyph of 10.544 pt', () => {
    const style: TextStyle = { font: 'mincho', size: 10.544 };
    const cells = markupCells(parseMarkup('［杜｜もり］'), style, fonts, { wavy: true, label: () => 'ウ' });
    const items = drawLine(setLine(cells), 0, 0);
    const [{ d, stroke }] = paths(items);
    expect(stroke).toBe(0.5);
    expect(d).toHaveLength(9);
    const [start, first] = d as [['M', number, number], ['C', number, number, number, number, number, number]];
    expect(start[1] - first[5]).toBeCloseTo(1.13);
    expect(first[6] - start[2]).toBeCloseTo(1.243, 2);
    const label = texts(items).find((i) => i.dir === 'h')!;
    expect(label.size).toBeCloseTo(5.963, 2);
    expect(label.y).toBeCloseTo(-0.8);
  });

  it('continues a mark over a line break without repeating its label', () => {
    const cells = markupCells(parseMarkup('一二【ホドウ｜歩道】を'), mincho, fonts, { label: () => '4' });
    const [first, second] = breakLines(cells, 30).map((line) => drawLine(line, 0, 0));
    expect(lines(first).map((l) => [l.y1, l.y2])).toEqual([[20, 30]]);
    expect(lines(second).map((l) => [l.y1, l.y2])).toEqual([[0, 20]]);
    expect(texts(first).filter((i) => i.dir === 'h')).toHaveLength(1);
    expect(texts(second).filter((i) => i.dir === 'h')).toHaveLength(0);
  });

  it('separates adjacent marks', () => {
    const cells = [...withMark(cellsOf('一二'), 'straight'), ...withMark(cellsOf('三'), 'straight')];
    expect(lines(drawLine(setLine(cells), 0, 0)).map((l) => [l.y1, l.y2])).toEqual([[0, 20], [20, 30]]);
  });

  const rubyOf = (before: string, base: string, ruby: string, after: string) => {
    const cells = [...cellsOf(before), ...withRuby(cellsOf(base), ruby, fonts), ...cellsOf(after)];
    return texts(drawLine(setLine(cells), 0, 0)).filter((i) => i.size === 5);
  };

  it('sets furigana solid, spread or flattened beside its base', () => {
    const [solid] = rubyOf('', '洋洋', 'ようよう', 'たり');
    expect([solid.x, solid.y, ...solid.advances]).toEqual([7.5, 0, 5, 5, 5, 5]);
    const [spread] = rubyOf('み', '木目', 'もめ', '調');
    expect([spread.y, spread.advances[0]]).toEqual([12.5, 10]);
    const [flat] = rubyOf('、', '桜', 'さくら', 'の');
    expect([flat.y, flat.sy]).toEqual([8.25, 0.9]);
  });

  it('lets long furigana run over kana but hardly over kanji', () => {
    const [free] = rubyOf('の', '鶯', 'うぐいすや', 'に');
    expect(free.sy).toBeCloseTo(18 / 25);
    expect(free.y).toBeCloseTo(6);
    const [tight] = rubyOf('一', '鶯', 'うぐいすや', '二');
    expect(tight.sy).toBeCloseTo(12.5 / 25);
    expect(tight.y).toBeCloseTo(8.75);
  });

  it('moves the side line outside the furigana', () => {
    const items = drawLine(setLine(withMark(withRuby(cellsOf('漢'), 'かん', fonts), 'straight')), 0, 0);
    expect(lines(items)[0].x1).toBe(12);
  });

  it('draws a dash as one rule', () => {
    const items = drawLine(setLine(cellsOf('点――二')), 0, 0);
    expect(lines(items).map((l) => [l.y1, l.y2])).toEqual([[10.5, 29.5]]);
  });
});

it('builds instructions with emphasis, frames and tight brackets', () => {
  const cells = instructionCells('の（1〜10）を後の□、*漢字*で[問１]', mincho, fonts);
  const line = setLine(cells);
  const items = drawLine(line, 0, 0);
  const frames = items.filter((i): i is RectItem => i.kind === 'rect');
  expect(line.cells[6].y).toBe(50);
  expect(frames.map((r) => [r.x, r.y, r.w, r.h].map((v) => Number(v.toFixed(2))))).toEqual([
    [-4.85, 79.65, 9.7, 20.7], [-5.5, 139.65, 11, 20.7],
  ]);
  expect(texts(items).filter((i) => i.font === 'gothic').map((i) => i.chars.join(''))).toEqual(['漢字', '問１']);
});

describe('horizontalText', () => {
  const sans: TextStyle = { font: 'sans', size: 10 };

  it('aligns and narrows', () => {
    expect(horizontalText('(30)', sans, fonts, 100, 20, { align: 'center' })).toEqual([
      { kind: 'text', font: 'sans', size: 10, dir: 'h', x: 90, y: 20, chars: ['(', '3', '0', ')'], advances: [5, 5, 5, 5] },
    ]);
    expect(horizontalText('(30)', sans, fonts, 100, 20, { align: 'right' })[0].x).toBe(80);
    const [narrow] = horizontalText('(30)', sans, fonts, 100, 20, { align: 'center', maxWidth: 10 });
    expect([narrow.x, narrow.sx, narrow.advances[0]]).toEqual([95, 0.5, 2.5]);
  });

  it('is empty for empty text', () => {
    expect(horizontalText('', sans, fonts, 0, 0)).toEqual([]);
    expect(glyphsOf('', 'sans', fonts)).toEqual([]);
  });
});
