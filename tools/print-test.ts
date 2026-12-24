import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sampleJun1Paper } from '../src/data/sample-jun1.ts';
import { samplePaper } from '../src/data/sample.ts';
import { openFonts } from '../src/fonts/node.ts';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../src/layout/display.ts';
import type { Page } from '../src/layout/display.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { checkPaper } from '../src/model/check.ts';
import { parseFile } from '../src/model/file.ts';
import type { Paper } from '../src/model/paper.ts';
import { renderPdf } from '../src/render/pdf.ts';
import type { PaperSize } from '../src/render/pdf.ts';
import { runOf } from '../src/render/run.ts';
import { inkBounds } from './ink.ts';
import { paperFiles } from './paper-files.ts';

const fonts = await openFonts();
const dir = mkdtempSync(join(tmpdir(), 'moshi-print-'));

function poppler(tool: string, ...args: string[]) {
  return execFileSync(tool, args, { maxBuffer: 12_000_000, timeout: 30_000 });
}

function checkPdf(file: string, pages: Page[]) {
  const faces = poppler('pdffonts', file).toString().trim().split('\n').slice(2);
  assert(faces.length > 0);
  for (const face of faces) assert.match(face, /CID TrueType\s+Identity-[VH]\s+yes\s+yes\s+yes\s+/);
  assert.equal(poppler('pdfimages', '-list', file).toString().trim().split('\n').length, 2, 'Raster image in print PDF');
  const expected = pages.flatMap((page) => page.items.flatMap((i) => i.kind === 'text' ? i.chars : [])).join('');
  const extracted = poppler('pdftotext', '-raw', '-enc', 'UTF-8', file, '-').toString();
  const letters = (s: string) => Array.from(s.replace(/\s/g, '')).sort().join('');
  assert(!extracted.includes('〓') && letters(expected) === letters(extracted), 'PDF text did not round-trip');
}

function checkRaster(file: string, page: Page, num: number, size: PaperSize, dpi: number) {
  const pbm = poppler('pdftoppm', '-f', String(num), '-singlefile', '-mono', '-r', String(dpi), file);
  const header = /^P4\s+(\d+) (\d+)\n/.exec(pbm.toString('ascii', 0, 40));
  assert(header);
  const width = Number(header[1]);
  const height = Number(header[2]);
  const bitmap = pbm.subarray(header[0].length);
  const stride = Math.ceil(width / 8);
  assert.equal(bitmap.length, stride * height);
  const [mmX, mmY] = size === 'B4' ? [364, 257] : [297, 210];
  assert(Math.abs(width * 25.4 / dpi - mmX) < 0.1 && Math.abs(height * 25.4 / dpi - mmY) < 0.1);
  const paperX = mmX * dpi / 25.4;
  const paperY = mmY * dpi / 25.4;
  const scale = Math.min(paperX / PAGE_WIDTH, paperY / PAGE_HEIGHT);
  const dx = (paperX - PAGE_WIDTH * scale) / 2;
  const dy = (paperY - PAGE_HEIGHT * scale) / 2;
  let checked = 0;
  for (const item of page.items) {
    if (item.kind !== 'text') continue;
    const run = runOf(item, fonts);
    for (const glyph of run.glyphs) {
      const box = inkBounds(run, glyph);
      if (!box) continue;
      const left = Math.floor(box.left * scale + dx);
      const top = Math.floor(box.top * scale + dy);
      const right = Math.ceil(box.right * scale + dx);
      const bottom = Math.ceil(box.bottom * scale + dy);
      const margin = dpi * 2.5 / 25.4;
      assert(Math.min(left, top, width - right, height - bottom) >= margin, 'Ink near edge');
      let ink = 0;
      const reverse = item.color === 'white';
      // A hairline (e.g. full-width minus) can snap to the preceding pixel at 300 dpi.
      const padX = right - left <= 3 ? 1 : 0;
      const padY = bottom - top <= 3 ? 1 : 0;
      for (let y = top - padY; y < bottom + padY; y++) {
        for (let x = left - padX; x < right + padX; x++) {
          const black = !!(bitmap[y * stride + (x >> 3)] & (128 >> (x & 7)));
          if (black !== reverse) ink++;
        }
      }
      assert(ink > 0, `${size} ${dpi}dpi p.${num}: missing ink for ${glyph.char} at (${left}, ${top})`);
      checked++;
    }
  }
  return checked;
}

let checked = 0;
let inked = 0;
async function test(paper: Paper) {
  const { questions, answers } = layoutPaper(paper, fonts);
  const pages = [...questions, answers];
  assert(!pages.some((p) => p.clipped?.length), 'Clipped content');
  assert(!checkPaper(paper, fonts).some((p) => p.blocksPrint), 'Unprintable input');
  await fonts.ensure(pages.flatMap((p) => p.items));
  for (const size of ['B4', 'A4'] as const) {
    for (const group of [questions, [answers]]) {
      const file = join(dir, 'proof.pdf');
      writeFileSync(file, renderPdf(group, fonts, { paper: size, title: paper.meta.title }));
      checkPdf(file, group);
      for (const dpi of [300, 600]) {
        group.forEach((page, i) => { inked += checkRaster(file, page, i + 1, size, dpi); });
      }
    }
  }
  if (++checked % 25 === 0) console.log('Checked', checked, 'papers.');
}

try {
  const args = process.argv.slice(2);
  if (args.length) {
    const { files, failed, read } = paperFiles(args);
    assert.deepEqual(failed, [], 'One or more proof inputs could not be opened');
    for (const file of files) {
      const source = read(file);
      if (source === null) continue;
      try {
        await test(parseFile(source).paper);
      } catch (cause) {
        throw new Error('Print proof failed: ' + file, { cause });
      }
    }
    assert(checked, 'No mock papers found');
  } else {
    await test(samplePaper);
    const rare = structuredClone(samplePaper);
    rare.yomi[0].text = '〔葛\u{e0100}／くず〕・［鬱］・𣵺・𠮟・國。';
    rare.kaki[0].answer = '鬱／𣵺／葛\u{e0100}／鬮';
    rare.goi.items[2].meaning = '〔大／おお〕〔志／こころざし〕〔有／あ〕る者のこと。';
    rare.passages[0].source = '〔髙／たか〕橋「文字」';
    await test(rare);
    await test(sampleJun1Paper);
    const jun1 = structuredClone(sampleJun1Paper);
    jun1.kaki[0].answer = '尋（訊）／葛\u{e0100}';
    jun1.goji![0] = { text: '〔髙／たか〕い𣵺と國の文。', wrong: '國', right: '国／𣵺' };
    await test(jun1);
  }
  console.log(checked, 'papers, B4 and A4, 2 + 1 pages; embedded TrueType, Unicode, no images;',
    inked, 'glyph checks at 300/600 dpi.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
