/**
 * Local print proof: node tools/proof.ts [--paper B4|A4] [--details] [--strict] FOLDER|PAPER ...
 * Search folders for mock-paper Markdown; explicit files may also be editor JSON.
 * Outputs stay in memory. Only --details prints paths and field references, never question text.
 * Fail on broken or clipped pages. --strict also rejects incomplete papers, warnings and substitutions.
 */
import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { openFonts } from '../src/fonts/node.ts';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../src/layout/display.ts';
import type { GlyphSource, Page } from '../src/layout/display.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { checkPaper } from '../src/model/check.ts';
import { parseFile, serialize } from '../src/model/file.ts';
import { renderPdf } from '../src/render/pdf.ts';
import { runOf } from '../src/render/run.ts';
import { renderSvg } from '../src/render/svg.ts';
import { inkBounds } from './ink.ts';
import { paperFiles } from './paper-files.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { paper: { type: 'string', default: 'B4' }, details: { type: 'boolean' }, strict: { type: 'boolean' } },
});
if (!positionals.length || (values.paper !== 'B4' && values.paper !== 'A4')) {
  console.error('usage: node tools/proof.ts [--paper B4|A4] [--details] [--strict] FOLDER|PAPER ...');
  process.exit(2);
}
const paperMm = values.paper === 'A4' ? [297, 210] : [364, 257];
const MAX_GLYPH_OVERLAP_FRACTION = 0.15;

interface Ink {
  group: number | 'rules';
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function addRules(page: Page, ink: Ink[]) {
  const line = (x1: number, y1: number, x2: number, y2: number, width: number) => {
    if (x1 !== x2 && y1 !== y2) return;
    const r = width / 2;
    ink.push({
      group: 'rules', left: Math.min(x1, x2) - r, right: Math.max(x1, x2) + r,
      top: Math.min(y1, y2) - r, bottom: Math.max(y1, y2) + r,
    });
  };
  for (const item of page.items) {
    if (item.kind === 'line') line(item.x1, item.y1, item.x2, item.y2, item.width);
    if (item.kind === 'rect' && item.stroke) {
      const { x, y, w, h, stroke } = item;
      line(x, y, x + w, y, stroke);
      line(x, y + h, x + w, y + h, stroke);
      line(x, y, x, y + h, stroke);
      line(x + w, y, x + w, y + h, stroke);
    }
  }
}

function possibleOverlaps(ink: Ink[]) {
  const positions: string[] = [];
  const area = (box: Ink) => (box.right - box.left) * (box.bottom - box.top);
  ink.sort((a, b) => a.top - b.top);
  for (const [i, a] of ink.entries()) {
    for (let j = i + 1; j < ink.length && ink[j].top < a.bottom; j++) {
      const b = ink[j];
      if (a.group === b.group) continue;
      const x = Math.max(a.left, b.left);
      const w = Math.min(a.right, b.right) - x;
      const h = Math.min(a.bottom, b.bottom) - b.top;
      if (w < 0.15 || h < 0.15 || w * h < 0.35) continue;
      const rule = a.group === 'rules' || b.group === 'rules';
      if (!rule && w * h <= MAX_GLYPH_OVERLAP_FRACTION * Math.min(area(a), area(b))) continue;
      positions.push((rule ? 'rule@' : '') + Math.round(x) + ',' + Math.round(b.top));
    }
  }
  return positions;
}

function checkInk(page: Page, fonts: GlyphSource) {
  const ink: Ink[] = [];
  let fallback = 0;
  let substitutes = 0;
  for (const [runIndex, item] of page.items.entries()) {
    if (item.kind !== 'text') continue;
    const run = runOf(item, fonts);
    if (run.glyphs.length !== item.chars.length || item.advances.length !== item.chars.length) throw new Error('incomplete run');
    for (const glyph of run.glyphs) {
      const bounds = inkBounds(run, glyph);
      if (!bounds) continue;
      if (item.font === 'fallback') fallback++;
      if (glyph.char === '〓') substitutes++;
      const box = { group: runIndex, ...bounds };
      if (!(box.left >= 0 && box.right <= PAGE_WIDTH && box.top >= 0 && box.bottom <= PAGE_HEIGHT)) throw new Error('ink outside page');
      ink.push(box);
    }
  }
  const glyphs = ink.length;
  if (!glyphs) throw new Error('empty page');
  addRules(page, ink);
  return { glyphs, fallback, substitutes, overlaps: possibleOverlaps(ink) };
}

const totals = {
  checked: 0, skipped: 0, failed: 0, pdfs: 0, previews: 0, glyphs: 0, fallback: 0, substitutes: 0,
  importNotices: 0, missing: 0, warnings: 0, blocked: 0, papersWithOverflow: 0, papersWithClipping: 0, possibleOverlaps: 0,
};
const overflows: Record<string, number> = {};
const report = (file: string, details: unknown) => {
  if (values.details) console.log(JSON.stringify({ file: relative(process.cwd(), file), details }));
};
const { files, failed, read } = paperFiles(positionals);
for (const path of failed) report(path, 'Could not read input');
totals.failed = failed.length;

const fonts = await openFonts();
for (const file of files) {
  let step = 'import';
  try {
    const source = read(file);
    if (source === null) {
      totals.skipped++;
      continue;
    }
    const { paper, notices } = parseFile(source);
    const json = serialize(paper);
    step = 'JSON round trip';
    if (serialize(parseFile(json).paper) !== json) throw new Error(step);
    step = 'layout';
    const problems = checkPaper(paper, fonts);
    const blocked = problems.filter((p) => p.blocksPrint).map((p) => p.ref);
    totals.blocked += blocked.length;
    const warnings = problems.filter((p) => p.level === 'warning').map((p) => p.ref);
    const missing = problems.length - warnings.length;
    const { questions, answers } = layoutPaper(paper, fonts);
    const pages = [...questions, answers];
    step = 'fonts';
    await fonts.ensure(pages.flatMap((page) => page.items));
    const overflow: string[] = [];
    const clipped: string[] = [];
    const overlaps: string[] = [];
    for (const [i, page] of pages.entries()) {
      const name = ['Q1', 'Q2', 'A'][i];
      for (const ref of page.clipped ?? []) clipped.push(name + ':' + ref);
      for (const ref of page.overflow) {
        const key = name + ':' + ref.split('.')[0];
        overflows[key] = (overflows[key] ?? 0) + 1;
        overflow.push(name + ':' + ref);
      }
      step = name + ' glyph geometry';
      const ink = checkInk(page, fonts);
      for (const point of ink.overlaps) overlaps.push(name + ':' + point);
      step = name + ' preview';
      const svg = renderSvg(page, fonts, name);
      if (!svg.includes('<use ') || /NaN|Infinity|undefined/.test(svg)) throw new Error(step);
      totals.glyphs += ink.glyphs;
      totals.fallback += ink.fallback;
      totals.substitutes += ink.substitutes;
      totals.previews++;
    }
    const base = paper.meta.title || '漢検一級模試';
    for (const group of [questions, [answers]]) {
      step = group === questions ? 'question PDF' : 'answer PDF';
      const title = base + (group === questions ? '　試験問題' : '　標準解答');
      const bytes = renderPdf(group, fonts, { paper: values.paper, title, author: paper.meta.author });
      const pdf = Buffer.from(bytes).toString('latin1');
      if (!pdf.endsWith('%%EOF\n') || pdf.match(/\/Type \/Page\b/g)?.length !== group.length) throw new Error(step);
      const boxes = [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
      if (boxes.length !== group.length || !boxes.every((box) =>
        paperMm.every((mm, axis) => Math.abs(Number(box[axis + 1]) * 25.4 / 72 - mm) < 0.01))) throw new Error('wrong print dimensions');
      totals.pdfs++;
    }
    totals.checked++;
    totals.importNotices += notices.length;
    totals.missing += missing;
    totals.warnings += warnings.length;
    if (overflow.length) totals.papersWithOverflow++;
    if (clipped.length) totals.papersWithClipping++;
    totals.possibleOverlaps += overlaps.length;
    report(file, { notices: notices.length, missing, warnings, blocked, overflow, clipped, overlaps });
  } catch (error) {
    totals.failed++;
    report(file, { failed: step, error: error instanceof Error ? error.name : 'unknown' });
  }
}
console.log(JSON.stringify({ size: values.paper, ...totals, overflows }, null, 2));
if (!totals.checked || totals.failed || totals.blocked || totals.papersWithClipping || (values.strict &&
  (totals.missing || totals.warnings || totals.papersWithOverflow || totals.substitutes || totals.possibleOverlaps))) process.exitCode = 1;
