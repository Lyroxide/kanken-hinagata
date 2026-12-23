import { describe, expect, test } from 'vitest';
import { unzlibSync } from 'fflate';
import { openFonts } from '../src/fonts/node.ts';
import type { FontId, GlyphSource, Item, Page, TextItem } from '../src/layout/display.ts';
import { shapeOf, svgPathOf } from '../src/render/glyf.ts';
import type { PdfOptions } from '../src/render/pdf.ts';
import { renderPdf } from '../src/render/pdf.ts';
import { renderSvg } from '../src/render/svg.ts';

const fonts = await openFonts();

const text = (chars: string[], more: Partial<TextItem> = {}): TextItem => ({
  kind: 'text', font: 'mincho', size: 10, dir: 'v', x: 100, y: 50, chars, advances: chars.map(() => 10), ...more,
});

const horizontal = (font: FontId, chars: string, size: number): TextItem =>
  text([...chars], { font, size, dir: 'h', advances: [...chars].map((char) => fonts.advance(font, char) * size) });

const IVS = '葛\u{e0100}';
const texts: TextItem[] = [
  text([...'「あっ」と、（ー）。']),
  text(['葛', IVS, '𠮟'], { advances: [12.5, 11, 10] }),
  text(['𣵺'], { font: 'fallback' }),
  horizontal('mincho', '10', 11),
  horizontal('mincho', '「、」', 12),
  horizontal('sans', '(30)', 10),
  text([...'NHK'], { sideways: true, advances: [...'NHK'].map((char) => fonts.advance('mincho', char) * 10) }),
  text([...'試験'], { font: 'title', size: 20, sy: 0.7, advances: [14, 14] }),
  text([...'斑蚊'], { size: 20, sx: 0.69, advances: [20, 20] }),
  text([...'白抜'], { font: 'gothic', color: 'white' }),
];
const shapes: Item[] = [
  { kind: 'line', x1: 10, y1: 20, x2: 10, y2: 60, width: 0.9 },
  { kind: 'rect', x: 20, y: 30, w: 40, h: 50, stroke: 0.5, dash: [3, 2] },
  { kind: 'rect', x: 20, y: 30, w: 4, h: 5, fill: 'black' },
  { kind: 'path', d: [['M', 1, 2], ['C', 3, 4, 5, 6, 7, 8], ['L', 9, 10], ['Z']], stroke: 0.5 },
];
const hits: Item[] = [{ kind: 'hit', x: 1, y: 2, w: 3, h: 4, ref: 'yomi.3' }];
const page: Page = { items: [...hits, ...shapes, ...texts], overflow: [] };
await fonts.ensure(page.items);

const options: PdfOptions = { paper: 'B4', title: '第１回 模試', author: '𠮟る人', date: new Date('2026-04-01T09:30:00Z') };

interface PdfObject {
  body: string;
  stream?: Uint8Array;
}

const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

function parsePdf(file: Uint8Array): { objects: Map<string, PdfObject>; trailer: string } {
  const source = latin1(file);
  expect(source.startsWith('%PDF-1.7\n')).toBe(true);
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(source)![1]);
  const [, count] = /^xref\n0 (\d+)\n0000000000 65535 f \n/.exec(source.slice(start))!;
  const rows = [...source.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)];
  expect(rows.length).toBe(Number(count) - 1);
  const objects = new Map<string, PdfObject>();
  rows.forEach((row, i) => {
    const at = Number(row[1]);
    expect(source.slice(at, at + 20)).toMatch(new RegExp(`^${i + 1} 0 obj\n`));
    const body = source.slice(at, source.indexOf('endobj', at)).replace(/^\d+ 0 obj\n/, '');
    const length = /^<< \/Length (\d+) /.exec(body)?.[1];
    const data = source.indexOf('stream\n', at) + 'stream\n'.length;
    const stream = length ? unzlibSync(file.subarray(data, data + Number(length))) : undefined;
    if (length) expect(source.slice(data + Number(length)).startsWith('\nendstream')).toBe(true);
    objects.set(`${i + 1} 0 R`, { body, stream });
  });
  return { objects, trailer: source.slice(source.indexOf('trailer', start)) };
}

function open(pages: Page[], source: GlyphSource = fonts, more: Partial<PdfOptions> = {}) {
  const { objects, trailer } = parsePdf(renderPdf(pages, source, { ...options, ...more }));
  const find = (key: string, body: string) => objects.get(new RegExp(`/${key} \\[?(\\d+ 0 R)`).exec(body)![1])!;
  const catalog = find('Root', trailer).body;
  const kids = [...find('Pages', catalog).body.matchAll(/(\d+ 0 R)(?= |\])/g)].map(([ref]) => objects.get(ref)!.body);
  const fontOf = new Map(
    [...find('Resources', kids[0]).body.matchAll(/\/(\w+[HV]) (\d+ 0 R)/g)].map(([, name, ref]) => {
      const { body } = objects.get(ref)!;
      const descendant = find('DescendantFonts', body).body;
      const cmap = latin1(find('ToUnicode', body).stream!);
      const chars = new Map([...cmap.matchAll(/^<(\w{4})> <(\w+)>$/gm)].slice(1).map(([, code, utf16]) => [code, fromUtf16(utf16)]));
      return [name, { body, descendant, chars, program: find('FontFile2', find('FontDescriptor', descendant).body).stream! }];
    }),
  );
  const contents = kids.map((kid) => latin1(find('Contents', kid).stream!));
  return { catalog, information: find('Info', trailer).body, kids, fontOf, contents };
}

const fromUtf16 = (hex: string) => String.fromCharCode(...hex.match(/.{4}/g)!.map((unit) => parseInt(unit, 16)));

function parseTrueType(file: Uint8Array) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const table = new Map(
    Array.from({ length: view.getUint16(4) }, (_, i) => 12 + 16 * i).map((at) => [
      latin1(file.subarray(at, at + 4)), { at: view.getUint32(at + 8), length: view.getUint32(at + 12) },
    ]),
  );
  const count = view.getUint16(table.get('maxp')!.at + 4);
  const loca = (i: number) => view.getUint32(table.get('loca')!.at + 4 * i);
  const glyf = table.get('glyf')!.at;
  return { table, count, outline: (i: number) => file.subarray(glyf + loca(i), glyf + loca(i + 1)) };
}

function shownText(content: string, fontOf: ReturnType<typeof open>['fontOf']) {
  let font = '';
  return content.split('\n').flatMap((line) => {
    font = /^\/(\w+) [\d.]+ Tf$/.exec(line)?.[1] ?? font;
    if (!/ T[jJ]$/.test(line)) return [];
    const { chars, descendant } = fontOf.get(font)!;
    const widths = new Map<number, number>();
    for (const [, first, list] of (/\/W \[(.*?\])\]/.exec(descendant)?.[1] ?? '').matchAll(/(\d+) \[([\d ]+)\]/g)) {
      list.split(' ').forEach((width, i) => widths.set(Number(first) + i, Number(width)));
    }
    const glyphs: { char: string; at: number }[] = [];
    let pen = 0;
    for (const [, codes, move] of line.matchAll(/<(\w+)>|(-?\d+)/g)) {
      if (move) pen += font.endsWith('V') ? Number(move) : -Number(move);
      for (const code of codes?.match(/.{4}/g) ?? []) {
        glyphs.push({ char: chars.get(code)!, at: pen });
        pen += font.endsWith('V') ? 1000 : (widths.get(parseInt(code, 16)) ?? 1000);
      }
    }
    return [{ font, glyphs }];
  });
}

describe('PDF', () => {
  test('is a well-formed file with a page per Page', () => {
    const { catalog, kids } = open([page, page]);
    expect(kids.length).toBe(2);
    for (const kid of kids) expect(kid).toContain('/MediaBox [0 0 1031.81 728.5]');
    expect(catalog).toContain('/Lang (ja-JP)');
    expect(catalog).not.toContain('PrintScaling');
  });

  test('A4 reduces the page to fit and centres it', () => {
    const { kids, contents } = open([page], fonts, { paper: 'A4' });
    expect(kids[0]).toContain('/MediaBox [0 0 841.89 595.276]');
    const [scale, , , , left, bottom] = contents[0].split(' ').map(Number);
    expect(scale * 1031.81 + 2 * left).toBeCloseTo(841.89, 1);
    expect(scale * 728.5 + 2 * bottom).toBeCloseTo(595.276, 1);
    expect(Math.min(left, bottom)).toBeCloseTo(0, 5);
    expect(open([page]).contents[0]).not.toContain(' cm');
  });

  test('carries title, author and date, and is otherwise reproducible', () => {
    const { information } = open([page]);
    const field = (name: string) => fromUtf16(new RegExp(`/${name} <FEFF(\\w+)>`).exec(information)![1]);
    expect(field('Title')).toBe(options.title);
    expect(field('Author')).toBe(options.author);
    expect(field('Producer')).toBe('漢検一級模試メーカー');
    expect(information).toContain('/CreationDate (D:20260401093000Z)');
    expect(renderPdf([page], fonts, options)).toEqual(renderPdf([page], fonts, options));
    expect(open([page], fonts, { author: '' }).information).not.toContain('/Author');
  });

  test('all text can be read back in order and stands where the layout put it', () => {
    const { contents, fontOf } = open([page]);
    const runs = shownText(contents[0], fontOf);
    expect(runs.map((run) => run.glyphs.map(({ char }) => char))).toEqual(texts.map((item) => item.chars));
    runs.forEach(({ font, glyphs }, i) => {
      const item = texts[i];
      const upright = item.dir === 'v' && !item.sideways;
      expect(font).toBe(item.font + (upright ? 'V' : 'H'));
      const em = item.size * ((item.dir === 'v' ? item.sy : item.sx) ?? 1);
      let distance = 0;
      glyphs.forEach(({ at }, k) => {
        expect(Math.abs(at - (distance / em) * 1000)).toBeLessThanOrEqual(0.5);
        distance += item.advances[k];
      });
    });
  });

  test('solid lines need one string, uneven ones are adjusted', () => {
    const { contents } = open([page]);
    expect(contents[0]).toMatch(/^1 0 0 1 100 678\.5 Tm\n<\w{40}> Tj$/m);
    expect(contents[0]).toMatch(/^1 0 0 1 100 678\.5 Tm\n\[<\w{4}>250<\w{4}>100<\w{4}>\] TJ$/m);
  });

  test('scaled and sideways text is set by the text matrix', () => {
    const { contents } = open([page]);
    expect(contents[0]).toMatch(/^0\.69 0 0 1 100 678\.5 Tm$/m);
    expect(contents[0]).toMatch(/^1 0 0 0\.7 100 678\.5 Tm$/m);
    expect(contents[0]).toMatch(/^0 -1 1 0 96\.2 678\.5 Tm$/m);
  });

  test('white text and shapes', () => {
    const { contents } = open([page]);
    expect(contents[0]).toMatch(/\n1 g\n.*Tf\n.*Tm\n.*Tj\nET$/);
    expect(contents[0]).toContain('0.9 w [] 0 d\n10 708.5 m 10 668.5 l S\n0.5 w [3 2] 0 d\n20 698.5 40 -50 re S\n20 698.5 4 -5 re f\n');
    expect(contents[0]).toContain('0.5 w [] 0 d\n1 726.5 m 3 724.5 5 722.5 7 720.5 c 9 718.5 l h S\n');
  });

  test('each font is embedded once with only the glyphs in use', () => {
    const { fontOf } = open([page]);
    expect([...fontOf.keys()].sort()).toEqual(['fallbackV', 'gothicV', 'minchoH', 'minchoV', 'sansH', 'titleV']);
    expect(fontOf.get('minchoH')!.descendant).toBe(fontOf.get('minchoV')!.descendant);
    expect(fontOf.get('minchoH')!.body).toContain('/Identity-H');
    expect(fontOf.get('minchoV')!.body).toContain('/Identity-V');
    for (const [name, { program, chars, descendant }] of fontOf) {
      const font = name.slice(0, -1) as FontId;
      const { table, count, outline } = parseTrueType(program);
      expect([...table.keys()]).toEqual(['glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp']);
      expect(count, name).toBe(chars.size + 1);
      expect(outline(0).length).toBe(0);
      expect(descendant).toContain('/CIDToGIDMap /Identity');
      expect(descendant).toContain('/DW2 [880 -1000]');
      const used = new Set(texts.filter((item) => item.font === font).flatMap((item) => item.chars));
      expect(new Set(chars.values())).toEqual(used);
      for (const [code, char] of chars) {
        const embedded = outline(parseInt(code, 16));
        const forms = [true, false].map((vertical) => fonts.glyph(font, char, vertical)!.outline);
        expect(forms.some((form) => form.every((byte, i) => byte === embedded[i])), `${name} ${char}`).toBe(true);
      }
    }
    const brackets = [...fontOf.get('minchoV')!.chars.values()].filter((char) => char === '「');
    expect(brackets.length).toBe(2);
  });

  test('a missing font chunk cannot produce a PDF with silently blank glyphs', () => {
    const lacking: GlyphSource = { glyph: (font, char, vertical) => (char === 'い' ? undefined : fonts.glyph(font, char, vertical)) };
    expect(() => open([{ items: [text([...'あいう'])], overflow: [] }], lacking)).toThrow('mincho');
    expect(() => open([{ items: [text(['い'])], overflow: [] }], lacking)).toThrow('mincho');
    expect(() => open([{ items: [text(['い'])], overflow: [] }], {
      glyph: () => ({ advance: 1000, outline: new Uint8Array() }),
    })).toThrow('mincho');
    expect(open([{ items: [], overflow: [] }]).kids.length).toBe(1);
  });
});

describe('SVG', () => {
  const svg = renderSvg(page, fonts, 'q1-');
  const attributes = (pattern: RegExp) => [...svg.matchAll(pattern)].map(([, value]) => value);

  test('defines each outline once and places all glyphs', () => {
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 1031.81 728.5"><defs>.*<\/svg>$/);
    const ids = attributes(/<path id="([^"]+)"/g);
    const uses = attributes(/<use href="#([^"]+)"/g);
    expect(uses.length).toBe(texts.flatMap((item) => item.chars).length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(uses)).toEqual(new Set(ids));
    expect(ids.every((id) => id.startsWith('q1-'))).toBe(true);
  });

  test('upright glyphs are centred on the column and hang from its top', () => {
    const one = renderSvg({ items: [text([...'漢字'], { sx: 0.5 })], overflow: [] }, fonts, 'a');
    expect(one).toContain('<g transform="matrix(0.005 0 0 0.01 100 50)"><use href="#a0" x="-500" y="880"/><use href="#a1" x="-500" y="1880"/></g>');
  });

  test('sideways glyphs are turned clockwise', () => {
    const one = renderSvg({ items: [text(['N', 'H'], { sideways: true })], overflow: [] }, fonts, 'a');
    expect(one).toContain('<g transform="matrix(0 0.01 -0.01 0 96.2 50)"><use href="#a0" x="0" y="0"/><use href="#a1" x="1000" y="0"/></g>');
  });

  test('shapes and colours', () => {
    expect(svg).toContain('<path d="M10 20L10 60" fill="none" stroke="#000" stroke-width="0.9" stroke-miterlimit="10"/>');
    expect(svg).toContain('<rect x="20" y="30" width="4" height="5" fill="black"/>');
    expect(svg).toContain('stroke-dasharray="3 2"');
    expect(svg).toContain('<path d="M1 2C3 4 5 6 7 8L9 10Z" fill="none"');
    expect(svg.match(/<g [^>]*fill="#fff">/g)?.length).toBe(1);
  });

  test('editor fields are transparent areas above the drawing', () => {
    const at = svg.indexOf('<rect class="hit" data-ref="yomi.3" x="1" y="2" width="3" height="4" fill="transparent"/>');
    expect(at).toBeGreaterThan(svg.lastIndexOf('</g>'));
    const odd = renderSvg({ items: [{ kind: 'hit', x: 0, y: 0, w: 1, h: 1, ref: 'a"<&' }], overflow: [] }, fonts, '');
    expect(odd).toContain('data-ref="a&quot;&lt;&amp;"');
  });

  test('glyphs that are missing leave their place empty', () => {
    const none: GlyphSource = { glyph: () => undefined };
    expect(renderSvg({ items: texts, overflow: [] }, none, 'a')).not.toContain('<use');
  });
});

describe('outlines', () => {
  test('implied points and contours without a point on the curve', () => {
    const header = [0, 1, 0, 0, 0, 0, 0, 10, 0, 10];
    const round = new Uint8Array([...header, 0, 3, 0, 0, 0b110110, 0b110010, 0b110100, 0b100010, 0, 10, 10, 0, 10]);
    expect(shapeOf(round)).toEqual({ contours: 1, points: 4, xMin: 0, yMin: 0, xMax: 10, yMax: 10 });
    expect(svgPathOf(round)).toBe('M0 -5q0 5 5 5q5 0 5 -5q0 -5 -5 -5q-5 0 -5 5z');
    expect(shapeOf(new Uint8Array(0))).toBeUndefined();
    expect(svgPathOf(new Uint8Array(0))).toBe('');
  });

  test('decoded glyphs fill the box their entry declares', async () => {
    const chars = ['鬱', 'あ', '葛', IVS];
    await fonts.ensure([text(chars)]);
    for (const char of chars) {
      const { outline } = fonts.glyph('mincho', char, true)!;
      const { contours, xMin, xMax, yMin, yMax } = shapeOf(outline)!;
      const path = svgPathOf(outline);
      expect(path.match(/M/g)?.length).toBe(contours);
      const extent = { x: [Infinity, -Infinity], y: [Infinity, -Infinity] };
      let pen = [0, 0];
      for (const [, command, list] of path.matchAll(/([Mlq])([^Mlqz]+)/g)) {
        const to = list.split(' ').slice(-2).map(Number);
        pen = command === 'M' ? to : [pen[0] + to[0], pen[1] + to[1]];
        extent.x = [Math.min(extent.x[0], pen[0]), Math.max(extent.x[1], pen[0])];
        extent.y = [Math.min(extent.y[0], -pen[1]), Math.max(extent.y[1], -pen[1])];
      }
      for (const [found, declared] of [...extent.x, ...extent.y].map((value, i) => [value, [xMin, xMax, yMin, yMax][i]])) {
        expect(Math.abs(found - declared), char).toBeLessThanOrEqual(8);
      }
    }
  });
});
