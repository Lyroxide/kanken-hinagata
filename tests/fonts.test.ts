import { describe, expect, test } from 'vitest';
import { deflateSync, inflateSync } from 'fflate';
import { referencePaper } from './reference.ts';
import { layoutPaper } from '../src/layout/index.ts';
import type { FontId, TextItem } from '../src/layout/display.ts';
import { fileLoader, openFonts } from '../src/fonts/node.ts';
import { FontLoadError, FontStore } from '../src/fonts/store.ts';
import type { FontLoader } from '../src/fonts/store.ts';

const store = await openFonts();

function text(font: FontId, ...chars: string[]): TextItem {
  return { kind: 'text', font, size: 10, dir: 'v', x: 0, y: 0, chars, advances: chars.map(() => 10) };
}

function countPoints(outline: Uint8Array): number {
  const view = new DataView(outline.buffer, outline.byteOffset, outline.byteLength);
  const contours = view.getInt16(0);
  const points = view.getUint16(10 + 2 * (contours - 1)) + 1;
  let at = 10 + 2 * contours;
  expect(view.getUint16(at)).toBe(0);
  at += 2;
  let coordinateBytes = 0;
  for (let seen = 0; seen < points; ) {
    const flag = outline[at++];
    const times = flag & 8 ? outline[at++] + 1 : 1;
    seen += times;
    const x = flag & 2 ? 1 : flag & 16 ? 0 : 2;
    const y = flag & 4 ? 1 : flag & 32 ? 0 : 2;
    coordinateBytes += times * (x + y);
  }
  expect(outline.length - at - coordinateBytes).toBeGreaterThanOrEqual(0);
  expect(outline.length - at - coordinateBytes).toBeLessThanOrEqual(1);
  return points;
}

describe('packs', () => {
  test('init is enough for the fixed text of the paper', () => {
    const fixed = [
      ...'一二三四五六七八九十問１２３〜音読み訓漢字国ひらがなカタカナで記せ。次の傍線部分答えること、意味を的確に表す語後から選び',
      ...'四字熟語適切入解説だけ当て字その語義ふさわしい送りに注対義語類中一度使う故事成諺文章波直し検定日年月氏名級〔不許複製〕',
      ...'解答用紙書き取り欄を間違えないよう設問番号を確認してください。現代仮名遣いによる別紙（）「」・…―0123456789 ㈠㈡㈢㈣㈤㈥㈦㈧㈨㈩①⑳㉑㊿',
    ];
    for (const font of ['mincho', 'gothic'] as const) {
      expect(fixed.filter((char) => store.glyph(store.resolve(font, char)!, char, true) === undefined), font).toEqual([]);
    }
    expect(store.ready([text('title', ...'第１回模試試験問題標準解答')])).toBe(true);
    expect(store.ready([text('sans', ...'(30) 1×30')])).toBe(true);
  });

  test('characters come from the font itself, then mincho, then fallback', () => {
    expect(store.resolve('gothic', 'あ')).toBe('gothic');
    expect(store.resolve('sans', '3')).toBe('sans');
    expect(store.resolve('sans', '三')).toBe('mincho');
    expect(store.resolve('title', '覓')).toBe('title');
    expect(store.resolve('mincho', '覓')).toBe('mincho');
    expect(store.resolve('gothic', '𡾆')).toBe('fallback');
    expect(store.resolve('mincho', '𣵺')).toBe('fallback');
    expect(store.resolve('mincho', '\u{e000}')).toBeNull();
  });

  test('digits have the widths of the exam', () => {
    for (const digit of '0123456789') {
      expect(store.advance('mincho', digit)).toBe(0.537);
      expect(store.advance('sans', digit)).toBe(0.555);
      expect(store.advance('gothic', digit)).toBe(0.5);
    }
    expect(store.advance('mincho', '１')).toBe(1);
    expect(store.advance('mincho', '鬱')).toBe(1);
    expect(store.advance('mincho', '𣵺')).toBe(1);
  });

  test('vertical forms differ from the horizontal ones where writing mode matters', async () => {
    const chars = [...'、。「」（）ー〜…―ッ'];
    for (const font of ['mincho', 'gothic', 'title'] as const) {
      await store.ensure([text(font, ...chars)]);
      for (const char of chars) {
        expect(store.glyph(font, char, true)!.outline, `${font} ${char}`).not.toEqual(store.glyph(font, char, false)!.outline);
      }
    }
    expect(store.glyph('mincho', '漢', true)).toBe(store.glyph('mincho', '漢', false));
  });

  test('outlines are complete glyf entries, spaces are empty', async () => {
    const items = [text('mincho', '覓', '葛', '鬱'), text('fallback', '𡾆', '𣵺'), text('title', '験', 'あ'), text('gothic', '鬱')];
    await store.ensure(items);
    for (const item of items) {
      for (const char of item.chars) {
        const glyph = store.glyph(item.font, char, true)!;
        expect(glyph.advance).toBe(1000);
        expect(countPoints(glyph.outline), char).toBeGreaterThan(8);
      }
    }
    expect(store.glyph('mincho', '　', true)!.outline.length).toBe(0);
    expect(store.glyph('gothic', '𣵺', true)).toBeUndefined();
  });

  test('variation sequences use their own glyph only when it differs from the base', async () => {
    const [base, own, standard, unknown] = ['葛', '葛\u{e0100}', '葛\u{e0101}', '葛\u{e01ef}'];
    await store.ensure([text('mincho', base, own, standard, unknown)]);
    const outline = (char: string) => store.glyph('mincho', char, true)!.outline;
    expect(outline(own)).not.toEqual(outline(base));
    expect(outline(standard)).toEqual(outline(base));
    expect(outline(unknown)).toEqual(outline(base));
    expect(store.supportsVariant(own)).toBe(true);
    expect(store.supportsVariant(standard)).toBe(true);
    expect(store.supportsVariant(unknown)).toBe(false);
    expect(store.resolve('title', own)).toBe('mincho');
    expect(store.resolve('mincho', unknown)).toBe('mincho');
    expect(store.resolve('fallback', '𣵺\u{e0100}')).toBe('fallback');
  });
});

describe('loading', () => {
  function recording(load: FontLoader): { paths: string[]; load: FontLoader } {
    const paths: string[] = [];
    return { paths, load: (path) => (paths.push(path), load(path)) };
  }

  test('init loads the indexes and first chunks, but no fallback glyphs', async () => {
    const { paths, load } = recording(fileLoader());
    await new FontStore(load).init();
    expect(paths.filter((path) => path.endsWith('index.json')).length).toBe(5);
    expect(paths.filter((path) => path.endsWith('.bin')).sort()).toEqual(['gothic/0.bin', 'mincho/0.bin', 'sans/0.bin', 'title/0.bin']);
  });

  test('each chunk is fetched once, also by concurrent calls', async () => {
    const { paths, load } = recording(fileLoader());
    const fresh = new FontStore(load);
    await fresh.init();
    paths.length = 0;
    const items = [text('mincho', '覓', '覓'), text('mincho', '覓')];
    expect(fresh.ready(items)).toBe(false);
    expect(fresh.glyph('mincho', '覓', true)).toBeUndefined();
    await Promise.all([fresh.ensure(items), fresh.ensure(items)]);
    await fresh.ensure(items);
    expect(paths.length).toBe(1);
    expect(fresh.ready(items)).toBe(true);
  });

  test('the reference paper needs just one more chunk beyond the fixed form', async () => {
    const { paths, load } = recording(fileLoader());
    const fresh = new FontStore(load);
    await fresh.init();
    paths.length = 0;
    const { questions, answers } = layoutPaper(referencePaper, fresh);
    const items = [...questions, answers].flatMap((page) => page.items);
    await fresh.ensure(items);
    expect(fresh.ready(items)).toBe(true);
    expect(paths).toEqual(['mincho/1.bin']);
  });

  test('comparison glyphs outside the paper load once, including fallback characters', async () => {
    const { paths, load } = recording(fileLoader());
    const fresh = new FontStore(load);
    await fresh.init();
    paths.length = 0;
    const [standard, repeated, rare, absent] = await Promise.all(
      ['鷗', '鷗', '𣵺', '\ue000'].map((ch) => fresh.loadGlyph('mincho', ch)),
    );
    expect(standard!.outline.length).toBeGreaterThan(0);
    expect(repeated).toBe(standard);
    expect(rare).toBe(fresh.glyph('fallback', '𣵺', false));
    expect(rare!.outline.length).toBeGreaterThan(0);
    expect(absent).toBeUndefined();
    expect(paths).toHaveLength(2);
  });

  test('a failed file is reported by name and fetched again on the next call', async () => {
    let online = false;
    const disk = fileLoader();
    const fresh = new FontStore((path) => (online ? disk(path) : Promise.reject(new Error('offline'))));
    await expect(fresh.init()).rejects.toThrow(FontLoadError);
    online = true;
    await fresh.init();
    online = false;
    await expect(fresh.ensure([text('mincho', '覓')])).rejects.toThrow(/mincho\/\d+\.bin.*offline/);
    expect(fresh.ready([text('mincho', '覓')])).toBe(false);
    online = true;
    await fresh.ensure([text('mincho', '覓')]);
    expect(fresh.glyph('mincho', '覓', true)!.outline.length).toBeGreaterThan(0);
  });

  test('a chunk that does not belong to the index is refused', async () => {
    const disk = fileLoader();
    const empty = deflateSync(new Uint8Array(2));
    const fresh = new FontStore((path) => (path === 'mincho/0.bin' ? Promise.resolve(empty) : disk(path)));
    await expect(fresh.init()).rejects.toThrow('mincho/0.bin');
  });

  test('a truncated outline cannot be marked as ready to print', async () => {
    const disk = fileLoader();
    const fresh = new FontStore(async (path) => {
      const data = await disk(path);
      return path === 'sans/0.bin' ? deflateSync(inflateSync(data).subarray(0, -1)) : data;
    });
    await expect(fresh.init()).rejects.toThrow('sans/0.bin');
    expect(fresh.ready([text('sans', '1')])).toBe(false);
  });
});
