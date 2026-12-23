import { describe, expect, it } from 'vitest';
import { referencePaper } from './reference.ts';
import { openFonts } from '../src/fonts/node.ts';
import { choiceBox } from '../src/layout/choice-box.ts';
import type { Page } from '../src/layout/display.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { Sheet } from '../src/layout/sheet.ts';
import { breakLines, textCells } from '../src/layout/text.ts';
import { boxChoices, choiceKey } from '../src/model/choices.ts';
import { choiceBoxes, emptyPaper } from '../src/model/paper.ts';
import { renderPdf } from '../src/render/pdf.ts';
import { renderSvg } from '../src/render/svg.ts';

const fonts = await openFonts();
const sample = layoutPaper(referencePaper, fonts);
const pages = [...sample.questions, sample.answers];
const runs = (page: Page) => page.items.filter((item) => item.kind === 'text');
const text = (page: Page) => runs(page).flatMap((run) => run.chars).join('');
const hits = (page: Page) => page.items.filter((item) => item.kind === 'hit');

describe('the three printable pages', () => {
  it('has a complete, legible sample and every grid cell is linked to its editor', () => {
    for (const page of pages) {
      expect(page.overflow).toEqual([]);
      expect(text(page)).not.toContain('〓');
      expect(text(page).length).toBeGreaterThan(400);
    }
    expect(hits(sample.answers).filter((hit) => !hit.ref.startsWith('meta.'))).toHaveLength(130);
    expect(hits(sample.questions[0]).map((hit) => hit.ref)).toContain('yojiImi.dummies.2');
    expect(hits(sample.questions[1]).map((hit) => hit.ref)).toContain('passages.1');
    expect(hits(sample.answers).filter((hit) => hit.ref === 'onkun.4')).toHaveLength(2);
  });

  it('embeds only prompts on question pages, including the blanked halves and inline answers', () => {
    const [one, two] = sample.questions.map(text);
    expect(one).toContain('憂憫');
    expect(one).toContain('憤激');
    expect(one).not.toContain('慷慨');
    expect(two).toContain('ジュンリ');
    expect(two).not.toContain('循吏');
    expect(text(sample.answers)).toContain('慷慨');
    expect(text(sample.answers)).toContain('循吏');
    expect(one + two).not.toMatch(/[｜［］]/);
  });

  it('draws braces over repeated readings and numbers passage marks across articles', () => {
    const [one, two] = sample.questions;
    expect(one.items.filter((item) => item.kind === 'path' && item.stroke === 0.58)).toHaveLength(1);
    const labels = runs(two).filter((r) => r.x < 470 && r.dir === 'h' && r.size < 8).map((r) => r.chars.join(''));
    expect(labels.filter((s) => /^[0-9]/.test(s))).toEqual('1 2 3 4 5 6 7 8 9 10'.split(' '));
    expect(labels.filter((s) => /^[ア-コ]/.test(s)).join('')).toBe('アイウエオカキクケコ');
  });

  it('keeps a blank draft printable and the same size as the finished key', () => {
    const blank = layoutPaper(emptyPaper(), fonts);
    expect(hits(blank.answers).filter((h) => !h.ref.startsWith('meta.'))).toHaveLength(130);
    for (const page of [...blank.questions, blank.answers]) expect(page.overflow).toEqual([]);
  });

  it('prints the arranged choices down columns from the right, with the original hits and identical key', () => {
    const paper = structuredClone(referencePaper);
    for (const name of choiceBoxes) paper[name].order = boxChoices(paper, name).map(choiceKey).reverse();
    const { questions, answers } = layoutPaper(paper, fonts);
    expect(answers).toEqual(sample.answers);
    for (const name of choiceBoxes) {
      const page = questions[name === 'tairui' ? 1 : 0];
      const expected = boxChoices(referencePaper, name).reverse();
      const preview = new Sheet(fonts);
      choiceBox(preview, name, expected);
      const frame = preview.page.items.find((i) => i.kind === 'rect')!;
      const inside = (p: { x: number; y: number }) =>
        p.x >= frame.x && p.x < frame.x + frame.w && p.y >= frame.y && p.y < frame.y + frame.h;
      const printed = runs(page).filter(inside).sort((a, b) => b.x - a.x || a.y - b.y)
        .flatMap((r) => r.chars).join('').replaceAll('・', '');
      expect(printed).toBe(expected.map((c) => c.word).join(''));
      expect(hits(page).filter(inside).map((hit) => hit.ref)).toEqual(expected.map((c) => c.ref));
    }
  });

  it('produces the two PDFs and vector previews with the real fonts', async () => {
    await fonts.ensure(pages.flatMap((page) => page.items));
    for (const page of pages) {
      const svg = renderSvg(page, fonts, 'proof');
      expect(svg).toContain('class="hit"');
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
    for (const paper of ['A4', 'B4'] as const) {
      for (const group of [sample.questions, [sample.answers]]) {
        const bytes = renderPdf(group, fonts, { paper, title: '模試' });
        const pdf = new TextDecoder('latin1').decode(bytes);
        expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(group.length);
        expect(pdf).toContain(paper === 'B4' ? '1031.81 728.5' : '841.89 595.276');
        expect(pdf).toContain('/FontFile2');
      }
    }
  });
});

describe('layout when editing', () => {
  it('fits long single sentences in the band and reports oversized answers and passages', () => {
    const paper = emptyPaper();
    paper.yomi[0] = { text: '［長］' + '文'.repeat(80), answer: 'なが'.repeat(40) };
    paper.passages = [{ body: '本文'.repeat(2000), source: '著者' }];
    const { questions: [one, two], answers } = layoutPaper(paper, fonts);
    expect(one.overflow).toContain('yomi.0');
    expect(two.overflow).toContain('passages.0');
    expect(answers.overflow).toContain('yomi.0');
    const sentence = runs(one).find((run) => run.chars.includes('文'))!;
    expect(sentence.y + sentence.advances.reduce((a, b) => a + b)).toBeLessThan(252);
  });

  it('does not hang punctuation or start a column with small kana inside the passage frame', () => {
    const columns = (value: string) => breakLines(textCells(value, { font: 'mincho', size: 10 }, fonts), 40, { strict: true });
    expect(columns('一二三四。五')[0].cells).toHaveLength(3);
    expect(columns('一二三四っ五')[0].cells).toHaveLength(3);
    expect(columns('一、二三。五')[0].end).toBeCloseTo(40);
  });

  it('shares the common character in variant spellings, except an iteration mark', () => {
    const paper = emptyPaper();
    paper.kaki[0].answer = '報賽／報祭';
    paper.kaki[1].answer = '嘖嘖／嘖々';
    const answers = text(layoutPaper(paper, fonts).answers);
    expect(answers.match(/報/g)).toHaveLength(1);
    expect(answers).toContain('賽祭');
    expect(answers).toContain('嘖嘖嘖々');
  });
});
