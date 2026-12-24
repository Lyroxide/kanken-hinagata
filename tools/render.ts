/**
 * Renders a paper without the browser, with the code the site uses:
 *   node tools/render.ts paper.json out/         question and answer PDFs (JSON or Markdown)
 *   node tools/render.ts --sample out/           the built-in sample (--level jun1: of 準一級)
 *   options: --paper A4|B4 (default B4), --items  also write the drawing list as JSON
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { samples } from '../src/data/samples.ts';
import { openFonts } from '../src/fonts/node.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { checkPaper } from '../src/model/check.ts';
import { parseFile } from '../src/model/file.ts';
import { defaultTitle } from '../src/model/paper.ts';
import type { Level } from '../src/model/paper.ts';
import { renderPdf } from '../src/render/pdf.ts';
import type { PaperSize } from '../src/render/pdf.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sample: { type: 'boolean' }, level: { type: 'string', default: '1' },
    items: { type: 'boolean' }, paper: { type: 'string', default: 'B4' },
  },
});
const input = values.sample ? undefined : positionals.shift();
const [out] = positionals;
if (!out || (!values.sample && !input) || !['A4', 'B4'].includes(values.paper) || !(values.level in samples)) {
  console.error('usage: node tools/render.ts (paper.json | --sample [--level 1|jun1]) OUTDIR [--paper A4|B4] [--items]');
  process.exit(2);
}

const { paper, notices } = input ? parseFile(readFileSync(input, 'utf8')) : { paper: samples[values.level as Level], notices: [] };
const fonts = await openFonts();
const layout = layoutPaper(paper, fonts);
const pages = [...layout.questions, layout.answers];
const problems = checkPaper(paper, fonts);
for (const notice of notices) console.log(`notice: ${notice}`);
for (const { ref, message } of problems) console.log(`check: ${ref}: ${message}`);
const overflow = pages.flatMap((page) => page.overflow);
if (overflow.length) console.log(`small type: ${overflow.join(', ')}`);
if (pages.some((page) => page.clipped?.length) || problems.some((problem) => problem.blocksPrint)) {
  console.error('印刷できない項目があります。入力を修正してから再度出力してください。');
  process.exit(1);
}
await fonts.ensure(pages.flatMap((page) => page.items));

mkdirSync(out, { recursive: true });
const size = values.paper as PaperSize;
const { title, author } = paper.meta;
const base = title || defaultTitle(paper);
const questions = renderPdf(layout.questions, fonts, { paper: size, title: `${base}　試験問題`, author });
const answers = renderPdf([layout.answers], fonts, { paper: size, title: `${base}　標準解答`, author });
writeFileSync(join(out, 'questions.pdf'), questions);
writeFileSync(join(out, 'answers.pdf'), answers);
if (values.items) writeFileSync(join(out, 'items.json'), JSON.stringify(layout, null, 1));
