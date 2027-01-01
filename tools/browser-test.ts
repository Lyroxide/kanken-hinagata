import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { chromium, firefox, webkit } from 'playwright-core';
import type { BrowserContextOptions, Locator, Page } from 'playwright-core';
import { preview } from 'vite';
import { sampleJun1Paper } from '../src/data/sample-jun1.ts';
import { samplePaper as sitePaper } from '../src/data/sample.ts';
import { referencePaper } from '../tests/reference.ts';
import { answerSheet } from '../src/model/answers.ts';
import { boxChoices, yojiBlank } from '../src/model/choices.ts';
import { parseFile, saveName, serialize } from '../src/model/file.ts';
import { choiceBoxes, emptyPaper } from '../src/model/paper.ts';
import type { ChoiceBox, Paper } from '../src/model/paper.ts';

const output = process.env.PROOF_DIR;
if (output) mkdirSync(output, { recursive: true });
const engine = process.env.E2E_ENGINE ?? 'chromium';
assert(engine === 'chromium' || engine === 'firefox' || engine === 'webkit');
const executablePath = engine !== 'chromium' ? undefined :
  process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
const server = await preview({ base: '/moshi/', preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const url = server.resolvedUrls!.local[0];
const failures: string[] = [];

function track(p: Page) {
  p.setDefaultTimeout(12_000);
  p.on('pageerror', (e) => failures.push(e.message));
  p.on('response', (r) => {
    if (r.status() >= 400 || r.url().startsWith('http') && !r.url().startsWith(url)) failures.push(`${r.status()} ${r.url()}`);
  });
}

async function ready(p: Page) {
  await p.locator('.viewport[aria-busy="false"] .paper img').waitFor({ state: 'attached' });
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (image) => image.decode()));
  });
}

async function screenshot(p: Page, name: string) {
  if (output) await p.screenshot({ path: join(output, name + '.png') });
}

async function download(p: Page, button: Locator) {
  const getting = p.waitForEvent('download');
  await button.click();
  const result = await getting;
  const data = readFileSync(await result.path());
  return { name: result.suggestedFilename(), data };
}

function checkPdf(bytes: Uint8Array, count: number, size: 'A4' | 'B4') {
  const text = Buffer.from(bytes).toString('latin1');
  assert(text.startsWith('%PDF-1.7'));
  assert.equal(text.match(/\/Type \/Page\b/g)?.length, count);
  assert(text.includes(size === 'B4' ? '1031.81 728.5' : '841.89 595.276'));
  assert(text.includes('/FontFile2'));
  assert(!/NaN|Infinity/.test(text));
}

async function checkGuide(p: Page) {
  const button = p.getByRole('button', { name: '使い方', exact: true });
  await button.click();
  const guide = p.getByRole('dialog', { name: '使い方' });
  await guide.getByText('保存・再開・別端末への引き継ぎ', { exact: true }).click();
  await guide.getByText(/バックアップや別の端末への引き継ぎ/).waitFor();
  assert.equal(await guide.getByRole('link', { name: 'らいろしぃ' }).getAttribute('href'), 'https://x.com/lyro_kanji');
  assert.equal(await guide.getByRole('link', { name: /うどん模試/ }).getAttribute('href'), 'https://note.com/umiushi_udon/n/n10d6401b8050');
  assert(await guide.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.keyboard.press('Escape');
  await guide.waitFor({ state: 'detached' });
}

async function hoverAnswer(entry: Locator) {
  const p = entry.page();
  if (!await p.evaluate(() => matchMedia('(hover: hover)').matches)) return;
  await entry.locator('input').hover();
  const add = entry.getByRole('button', { name: '別解を追加' });
  await add.hover();
  assert.equal(await add.getAttribute('data-tip'), '別解を追加');
  await p.waitForFunction(() => {
    const tip = getComputedStyle(document.querySelector('.add-answer:hover')!, '::after');
    return tip.visibility === 'visible' && tip.opacity === '1';
  });
  assert(await p.locator('.form-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth), 'Answer tooltip overflows the editor');
}

async function checkContrast(p: Page, dark: boolean) {
  await hoverAnswer(p.locator('.answer-entry').first());
  const samples = await p.evaluate(() => {
    const luminance = (color: string) => {
      const [r, g, b] = color.match(/\d+/g)!.map((value) => Number(value) / 255)
        .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = (selector: string, pseudo?: string) => getComputedStyle(document.querySelector(selector)!, pseudo);
    if (style('.form-scroll').backgroundColor !== style('.editor').backgroundColor) {
      throw new Error('The question list must paint its own editor background for composited scrolling');
    }
    return [['.mirror', '.form-scroll'], ['.points', '.editor'], ['.field'], ['.section-link[aria-current]'],
      ['.export-button'], ['.print-type', '.preview'], ['.add-answer', '.add-answer', '::after']].map(([text, surface = text, pseudo]) => {
      const ink = luminance(style(text, pseudo).color);
      const paper = luminance(style(surface, pseudo).backgroundColor);
      const ratio = (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05);
      return { text: text + (pseudo ?? ''), ink, paper, ratio };
    });
  });
  await p.mouse.move(0, 0);
  for (const { text, ink, paper, ratio } of samples) {
    assert(ratio >= 4.5, `${text} contrast: ${ratio.toFixed(2)}:1`);
    if (text === '.mirror') assert.equal(ink > paper, dark, 'Editor theme');
  }
}

async function appearance(p: Page) {
  track(p);
  const pdfCreationTime = new Date('2026-01-01T00:00:00Z');
  await p.clock.setFixedTime(pdfCreationTime);
  await p.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await p.goto(url);
  await ready(p);
  const toggle = p.getByRole('button', { name: 'ダークモード' });
  const proof = async (dark: boolean) => {
    const png = await p.locator('.paper').screenshot();
    const { light, shade } = await p.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
      let light = 0;
      let shade = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 180) light++;
        if (pixels[i] < 80) shade++;
      }
      return { light, shade };
    }, png.toString('base64'));
    assert(light > 1000 && shade > 1000 && (shade > light) === dark, `Wrong preview ink or paper: ${light} light, ${shade} dark`);
  };
  const exportPdfs = async () => {
    await p.locator('.export-button').click();
    const { data } = await download(p, p.locator('.export .primary'));
    await p.keyboard.press('Escape');
    return unzipSync(data);
  };
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.getByRole('button', { name: 'ダークモード', pressed: true }).waitFor();
  await checkContrast(p, true);
  await proof(true);
  await screenshot(p, 'dark');
  const darkFiles = await exportPdfs();
  await p.emulateMedia({ media: 'print' });
  await proof(false);
  await p.emulateMedia({ media: 'screen' });
  await toggle.click();
  await p.reload();
  await ready(p);
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  await checkContrast(p, false);
  await proof(false);
  const lightFiles = await exportPdfs();
  assert.equal(Object.keys(darkFiles).length, 2);
  for (const [name, data] of Object.entries(darkFiles)) {
    assert(Buffer.from(data).equals(lightFiles[name]), `Theme changed the exported PDF: ${name}`);
  }
  await toggle.click();
  await p.locator('.section-link').nth(5).click();
  await p.setViewportSize({ width: 1152, height: 720 });
  await hoverAnswer(p.locator('[data-field="onkun.0"] .answer-entry').last());
  await screenshot(p, 'dark-answer-tip');
  await p.close();
  console.log('System theme, stored override, text and tooltip contrast, screen and print ink, and byte-identical PDF exports passed.');
}

async function publishedSample(p: Page) {
  track(p);
  const saved = async () => {
    await p.locator('.files-button').click();
    const { data } = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
    return JSON.parse(data.toString());
  };
  await p.goto(url);
  await ready(p);
  await checkGuide(p);
  assert.deepEqual(await saved(), sitePaper);
  await screenshot(p, 'site-sample');
  await p.getByRole('button', { name: 'PDF出力', exact: true }).click();
  const exports = p.locator('.export-options button');
  for (const i of [0, 1]) {
    const { name, data } = await download(p, exports.nth(i));
    checkPdf(data, 2 - i, 'B4');
    if (output) writeFileSync(join(output, i ? 'answers.pdf' : 'questions.pdf'), data);
    console.log(name, data.length, 'bytes');
  }
  await p.keyboard.press('Escape');
  await p.locator('.document-title').click();
  const title = sitePaper.meta.title + '（自分用）';
  await p.locator('[name=title]').fill(title);
  await p.reload();
  await ready(p);
  assert.equal((await saved()).meta.title, title);
  await p.locator('.files-button').click();
  await p.getByRole('button', { name: '見本から作成', exact: true }).click();
  await ready(p);
  assert.deepEqual(await saved(), sitePaper);
  await p.locator('.files-button').click();
  assert.equal(await p.locator('.draft').count(), 2);
  await p.locator('.draft').filter({ hasText: title }).locator('button').first().click();
  assert.equal((await saved()).meta.title, title);
  await p.close();
  console.log('Published sample, repeat creation and preserving the edited draft passed.');
}

async function editorialChecks(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const open = async () => {
    await p.locator('.check-button').click();
    await p.locator('dialog.review[open]').waitFor();
  };
  const review = p.locator('.review-items');
  const moveTo = (label: string) => review.getByRole('region', { name: label, exact: true }).getByRole('button', { name: '移動' });
  const first = p.locator('[data-field="yomi.0"]');
  const comparison = p.getByRole('region', { name: '問題の比較' });
  const move = comparison.getByRole('button', { name: '移動', exact: true });
  await openReferenceDraft(p);
  await ready(p);
  assert.equal(await p.locator('.overlap-warning').count(), 0);
  await first.locator('textarea').fill('');
  await first.locator('textarea').fill('〔宿／やど〕で［篝火］を焚く。');
  await first.locator('input').fill('かがりび');
  await ready(p);
  const inline = first.locator('.overlap-warning[data-kind="clue"]');
  assert.match(await inline.innerText(), /答え「篝火」/);
  assert.deepEqual(await inline.locator('.related-fields button').allTextContents(), ['書き取り 15番 答え']);
  assert.equal(await p.locator('.section-link .warning').count(), 2);
  await screenshot(p, 'live-clue');
  await inline.locator('.compare-trigger').click();
  assert.equal(await comparison.locator('mark').innerText(), '篝火');
  assert.match(await comparison.innerText(), /書き取り 15番/);
  const editor = (await p.locator('.editor').boundingBox())!;
  assert((await comparison.boundingBox())!.x >= editor.x + editor.width);
  await first.locator('input').click();
  assert(await comparison.isVisible());
  await screenshot(p, 'compare-clue');
  await p.keyboard.press('Escape');
  assert.equal(await comparison.count(), 0);
  assert(await first.locator('input').evaluate((el) => el === document.activeElement));
  await inline.getByRole('button', { name: /書き取り 15番/ }).click();
  await move.click();
  await selected(p, 'answer', '篝火');
  await p.locator('[data-field="kaki.14"] .related-fields button').filter({ hasText: '読み 1番' }).click();
  assert.match(await comparison.innerText(), /宿で篝火を焚く。/);
  await comparison.getByRole('button', { name: '比較を閉じる' }).click();
  assert.equal(await comparison.count(), 0);
  await p.locator('[data-field="kaki.14"] .compare-trigger').click();
  assert.match(await comparison.innerText(), /読み 1番/);
  await move.click();
  await selected(p, 'text', '篝火');
  await open();
  await button('ヒント 1').click();
  const heading = review.getByRole('button', { name: /答え「篝火」.*2か所/ });
  assert.equal(await heading.getAttribute('aria-expanded'), 'false');
  await heading.click();
  assert.equal(await comparison.count(), 0);
  assert.deepEqual(await review.locator('mark').allTextContents(), ['篝火', '篝火']);
  await heading.click();
  assert.equal(await review.locator('mark').count(), 0);
  await heading.press('Enter');
  await moveTo('書き取り 15番 答え').click();
  await selected(p, 'answer', '篝火');
  await button('元に戻す').click();
  await button('元に戻す').click();
  await ready(p);
  assert.equal(await p.locator('.overlap-warning').count(), 0);

  const upload = async (paper: typeof referencePaper) => {
    await p.locator('input[type=file]').setInputFiles({ name: 'editorial.json', mimeType: 'application/json',
      buffer: Buffer.from(serialize(paper)) });
    await p.waitForFunction((title) => document.querySelector('.document-title span')?.textContent === title, paper.meta.title);
    await ready(p);
  };
  const many = structuredClone(referencePaper);
  many.meta.title = '複数のヒント';
  ['［憂］い。', '［憫］れむ。', '［憂慮］した。', '［憂憫］する。'].forEach((text, i) => many.yomi[i].text = text);
  many.yomi[4].text = '［循吏］を任じる。';
  many.kaki[14].answer = '憂憫';
  await upload(many);
  await open();
  const group = review.locator('.review-conflict').filter({ hasText: '答え「憂憫」' });
  await group.getByRole('button', { name: /5か所/ }).click();
  assert.deepEqual(await group.locator('mark').allTextContents(), ['憂憫', '憂憫', '憂', '憂', '憫']);
  assert.equal(await group.getByRole('button', { name: '移動' }).count(), 5);
  assert.equal(await group.locator('.conflict-elsewhere').count(), 1);
  const confirmAnswer = group.getByRole('region', { name: '書き取り 15番 答え' }).getByRole('button', { name: '確認済みにする' });
  assert.equal(await group.getByRole('button', { name: /確認済み/ }).count(), 1);
  await screenshot(p, 'review-many');
  await moveTo('読み 2番').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const scroll = await review.evaluate((el) => el.scrollTop);
  assert(scroll > 0);
  await moveTo('読み 2番').click();
  await selected(p, 'text', '憫');
  await p.locator('.steps-list').click();
  await moveTo('読み 2番').waitFor();
  assert.equal(await review.evaluate((el) => el.scrollTop), scroll);
  const clueRows = p.locator(['yomi.0', 'yomi.1', 'yomi.2', 'yomi.3'].map((ref) => `[data-field="${ref}"] [data-kind=clue]`).join());
  assert.equal(await clueRows.count(), 4);
  assert.equal(await clueRows.locator('.confirm-issue').count(), 0);
  await confirmAnswer.click();
  assert.equal(await group.count(), 0);
  assert.equal(await clueRows.count(), 0);
  await p.locator('.review-count button').filter({ hasText: '確認済み' }).click();
  await group.getByRole('button', { name: '戻す', exact: true }).click();
  assert.equal(await clueRows.count(), 4);
  await p.keyboard.press('Escape');
  await screenshot(p, 'clue-rows');
  await clueRows.first().getByRole('button', { name: '書き取り 15番 答え' }).click();
  await move.click();
  await selected(p, 'answer', '憂憫');
  const asked = p.locator('[data-field="kaki.14"] [data-kind=clue]').filter({ hasText: '答え「憂憫」' });
  await screenshot(p, 'clue-question');
  await asked.getByRole('button', { name: '確認済みにする' }).click();
  await asked.waitFor({ state: 'detached' });
  await p.locator('.section-link').first().click();
  await first.waitFor();
  assert.equal(await clueRows.count(), 0);
  await button('元に戻す').click();
  await p.locator('.section-link').first().click();
  await first.waitFor();
  const fifth = p.locator('[data-field="yomi.4"]');
  await fifth.locator('.compare-trigger').filter({ hasText: '答え「循吏」' }).click();
  assert.deepEqual(await comparison.locator('mark').allTextContents(), ['ジュンリ', '循吏']);
  await fifth.locator('input').fill('じゅんり');
  assert(await comparison.isVisible());
  await fifth.locator('textarea').fill('');
  assert.equal(await comparison.count(), 0);
  const changed = structuredClone(referencePaper);
  changed.yomi[1] = { ...changed.yomi[0] };
  changed.passages[1].body += '〔宿／やど〕には篝火。';
  await upload(changed);
  await button('PDF出力').click();
  assert.match(await p.locator('.review-message').innerText(), /重複・答えのヒント/);
  checkPdf((await download(p, p.locator('.export-options button').first())).data, 2, 'B4');
  await p.locator('.review-message').click();
  await screenshot(p, 'review-overlaps');
  await p.locator('.review-count button').filter({ hasText: '重複' }).click();
  assert.equal(await review.locator('[data-kind=clue]').count(), 0);
  await review.locator('[data-kind=question] .conflict-heading').click();
  assert.deepEqual(await review.locator('h3').allTextContents(), ['読み 1番', '読み 2番']);
  await screenshot(p, 'compare-duplicate');
  await moveTo('読み 2番').click();
  await selected(p, 'text', '朕、百姓を憂憫して早暮忘れず。');
  const duplicate = p.locator('[data-field="yomi.1"] [data-kind=question]');
  assert.deepEqual(await duplicate.locator('.related-fields button').allTextContents(), ['読み 1番']);
  await duplicate.locator('.compare-trigger').click();
  assert.equal(await comparison.locator('h3').innerText(), '読み 1番');
  await p.keyboard.press('Escape');
  await p.setViewportSize({ width: 320, height: 568 });
  await button('大問').click();
  await open();
  await button('ヒント 1').click();
  await screenshot(p, 'mobile-overlaps');
  assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await heading.click();
  assert.match(await review.innerText(), /宿には篝火。/);
  assert(await review.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
  await screenshot(p, 'mobile-comparison');
  await moveTo('文章B').click();
  await selected(p, 'body', '篝火');
  await screenshot(p, 'mobile-selected');
  assert(await p.locator('.form-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator('.files-button').click();
  const result = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
  assert.deepEqual(JSON.parse(result.data.toString()), changed);
  await p.close();
  console.log('Live duplicate and clue checks, exact links, mobile passage scroll and nonblocking PDF/JSON passed.');
}

async function savedQuestions(p: Page) {
  track(p);
  const paper = emptyPaper();
  paper.meta.title = '第1回';
  paper.yomi[0] = { text: '［今日］は晴れ。', answer: 'きょう' };
  await openReferenceDraft(p, paper);
  await ready(p);
  const warning = p.locator('[data-field="yomi.0"] [data-kind=saved]');
  assert.equal(await warning.count(), 0);
  await p.locator('.files-button').click();
  await p.getByRole('button', { name: 'この模試を複製' }).click();
  await warning.waitFor();
  const row = p.locator('[data-field="yomi.0"]');
  await row.locator('input').fill('こんにち');
  await warning.waitFor({ state: 'detached' });
  await row.locator('textarea').fill('もう［今日］だ。');
  await row.locator('input').fill('きょう');
  await warning.getByRole('button', { name: '第1回・読み 1番' }).click();
  const comparison = p.getByRole('region', { name: '問題の比較' });
  assert.match(await comparison.innerText(), /今日は晴れ。/);
  assert.equal(await comparison.getByRole('button', { name: '移動' }).count(), 0);
  await p.keyboard.press('Escape');
  await p.locator('.check-button').click();
  await p.getByRole('button', { name: '重複 1' }).click();
  const conflict = p.locator('.review-conflict[data-kind=saved]');
  await conflict.locator('.conflict-heading').click();
  assert.deepEqual(await conflict.locator('mark').allTextContents(), ['今日', '今日']);
  await conflict.getByRole('button', { name: '移動' }).click();
  await selected(p, 'text', '今日', 2);
  await warning.locator('.confirm-issue').click();
  await warning.waitFor({ state: 'detached' });
  await p.getByRole('button', { name: '元に戻す', exact: true }).click();
  await warning.waitFor();
  const other = await p.context().newPage();
  track(other);
  await other.goto(url);
  await other.locator('.files-button').click();
  await other.locator('.draft button[title="第1回"]').click();
  await other.locator('[data-field="yomi.0"] input').fill('こんにち');
  await warning.waitFor({ state: 'detached' });
  await other.locator('[data-field="yomi.0"] input').fill('きょう');
  await warning.waitFor();
  await other.close();
  await p.locator('.files-button').click();
  await p.locator('.draft').filter({ has: p.locator('button[title="第1回"]') }).getByRole('button', { name: '模試を削除' }).click();
  await p.getByRole('button', { name: '削除', exact: true }).click();
  await warning.waitFor({ state: 'detached' });
  console.log('Saved question comparisons, confirmation, other-tab edits and deletion passed.');
}

async function openReferenceDraft(p: Page, paper: Paper = referencePaper) {
  await p.addInitScript((paper) => {
    const base = 'moshi-v1:/moshi/:';
    if (!localStorage.getItem(base + 'current')) {
      localStorage.setItem(base + 'draft:fixture', JSON.stringify(paper));
      localStorage.setItem(base + 'current', 'fixture');
    }
  }, paper);
  await p.goto(url);
}

async function selected(p: Page, name: string, text: string, start?: number) {
  await p.waitForFunction(({ name, text, start }) => {
    const el = document.activeElement;
    return (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.name === name &&
      (start === undefined || el.selectionStart === start) && el.value.slice(el.selectionStart!, el.selectionEnd!) === text;
  }, { name, text, start });
}

async function saved(p: Page) {
  await p.locator('.files-button').click();
  const { data } = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
  return parseFile(data.toString()).paper;
}

async function fakeClipboard(p: Page) {
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (value: string) => { document.body.dataset.copied = value; },
    } });
  });
}

async function paste(field: Locator, text: string) {
  return field.evaluate((el, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    // Firefox gives constructed ClipboardEvents an empty transfer even when clipboardData is supplied.
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    if (!event.clipboardData?.getData('text/plain')) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    if (el.dispatchEvent(event)) throw new Error('Paste was not handled');
  }, text);
}

async function desktop(p: Page) {
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const row = p.getByRole('group', { name: '1番', exact: true });
  const prompt = row.locator('textarea');
  const answer = row.locator('input');
  const file = p.locator('input[type=file]');
  track(p);
  await openReferenceDraft(p);
  await ready(p);
  assert.equal(await prompt.inputValue(), '朕、百姓を憂憫して早暮忘れず。');
  await screenshot(p, 'desktop');
  const pageImage = p.locator('.paper img');
  const ink = await p.locator('.miniature img').evaluateAll((images) => images.map((img) => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 565;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img as HTMLImageElement, 0, 0, 800, 565);
    const data = ctx.getImageData(0, 0, 800, 565).data;
    let black = 0;
    for (let i = 0; i < data.length; i += 4) black += data[i + 3] * (255 - data[i]) / (255 * 255);
    return Math.round(black);
  }));
  assert(ink.every((value) => value > 5000), `Empty preview: ${ink}`);
  assert((await pageImage.boundingBox())!.width > 620);
  console.log('Nonblank B4 previews, ink pixels:', ink.join(', '));
  await button('PDF出力').click();
  await button('A4').click();
  const { data: zip } = await download(p, p.locator('.export .primary'));
  const files = unzipSync(zip);
  assert.equal(Object.keys(files).length, 2);
  for (const [fileName, data] of Object.entries(files)) checkPdf(data, fileName.endsWith('標準解答.pdf') ? 1 : 2, 'A4');
  await p.keyboard.press('Escape');
  await button('問題 2').click();
  await p.locator('[data-hit="koji.8"]').click();
  assert.equal(await p.locator('textarea:focus').getAttribute('aria-label'), '9番の問題文');
  await button('問題 1').click();
  await p.locator('[data-hit="yomi.0"]').click();
  await prompt.fill('秋空は高く澄む。');
  await prompt.selectText();
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 2));
  await row.getByRole('button', { name: '傍線', exact: true }).click();
  await answer.fill('あきぞら');
  await ready(p);
  assert.equal(await row.locator('.mark').innerText(), '秋空');
  await button('元に戻す').click();
  assert.equal(await answer.inputValue(), referencePaper.yomi[0].answer);
  await button('やり直す').click();
  assert.equal(await answer.inputValue(), 'あきぞら');
  await prompt.selectText();
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 2));
  await row.getByRole('button', { name: 'ふりがな' }).click();
  await p.getByText('傍線や別のふりがなとは重ねられません。').waitFor();
  assert.equal(await row.locator('.reading-bar').count(), 0);
  assert.equal(await row.locator('.mark').innerText(), '秋空');
  await prompt.selectText();
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 4));
  await row.getByRole('button', { name: 'ふりがな' }).click();
  await row.getByRole('textbox', { name: 'ふりがな' }).fill('たか');
  await button('適用').click();
  assert.equal(await row.locator('.ruby').innerText(), '高');
  await p.reload();
  await ready(p);
  assert.equal(await prompt.inputValue(), '秋空は高く澄む。');
  assert.equal(await answer.inputValue(), 'あきぞら');
  await button('ファイル').click();
  const { data: saved } = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
  assert.equal(parseFile(saved.toString()).paper.yomi[0].text, '［秋空］は〔高／たか〕く澄む。');
  await button('ファイル').click();
  await button('新規作成').click();
  await p.getByLabel('模試の名前').fill('自作模試');
  await p.locator('.section-link').first().click();
  await button('一括入力').click();
  await p.locator('dialog textarea').fill('1. ［秋］の空。\tあき\n2. ［夏］の海。\tなつ');
  await button('2問を反映').click();
  assert.equal(await answer.inputValue(), 'あき');
  assert.equal(await p.locator('.question-row').nth(1).locator('input').inputValue(), 'なつ');
  await p.locator('.check-button').click();
  await p.locator('.review-items button').first().click();
  await p.locator('[data-field="yomi.2"] textarea:focus').waitFor();
  await file.setInputFiles({ name: 'paper.json', mimeType: 'application/json', buffer: saved });
  await ready(p);
  assert.equal(await answer.inputValue(), 'あきぞら');
  for (let i = 0; i < 9; i++) {
    await p.locator('.section-link').nth(i).click();
    assert.equal(await p.locator('.editor h1').count(), 1);
    if (await p.locator('.editor-tabs').count()) {
      await p.locator('.editor-tabs button').nth(1).click();
      await p.locator('.editor-tabs button').first().click();
    }
    const inputs = p.locator('.form-scroll input');
    assert((await inputs.count()) > 0);
    const old = await inputs.first().inputValue();
    await inputs.first().fill('新しい値');
    await button('元に戻す').click();
    assert.equal(await inputs.first().inputValue(), old);
  }
  await button('文章を追加').click();
  await p.locator('.passage-text textarea').fill('書をヒラく。');
  await p.locator('.passage-text textarea').evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 4));
  await p.locator('.passage-body .format-tools button').first().click();
  await p.locator('.passage-answer input').fill('開');
  await ready(p);
  await button('ファイル').click();
  const revised = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
  assert.equal(parseFile(revised.data.toString()).paper.passages.at(-1)!.body, '書を【ヒラ｜開】く。');
  await button('文章Cを削除').click();
  await button('削除').click();
  assert.equal(await p.locator('.article-tabs button[aria-pressed]').count(), referencePaper.passages.length);
  const short = emptyPaper();
  short.passages = [{ body: '［風｜かぜ］が吹く。', source: '作者「作品」' }];
  await file.setInputFiles({ name: 'passage.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...short, yomi: 'x' })) });
  await p.getByRole('dialog', { name: '読み込み結果' }).waitFor();
  await p.keyboard.press('Escape');
  await ready(p);
  assert.equal(await p.locator('[name="body"]').inputValue(), '風が吹く。');
  assert.equal(await pageImage.getAttribute('alt'), '問題 2');
  await file.setInputFiles({ name: 'sample.json', mimeType: 'application/json', buffer: Buffer.from(serialize(referencePaper)) });
  await ready(p);
  await button('拡大').click();
  assert((await pageImage.boundingBox())!.width > 800);
  await button('プレビューを広げる').click();
  await button('全体を表示').click();
  await screenshot(p, 'expanded');
  await p.keyboard.press('Escape');
  console.log('PDF, ZIP, marks, ruby, history, reload, file import, table paste and all nine editors passed.');
}

async function authoring(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const row = p.locator('[data-field="yomi.0"]');
  const prompt = row.locator('textarea');
  const upload = async (paper: typeof referencePaper) => p.locator('input[type=file]').setInputFiles({
    name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(serialize(paper)),
  });
  const applyRuby = async (where: Locator, reading: string) => {
    await where.getByRole('button', { name: 'ふりがな', exact: true }).click();
    await where.getByRole('textbox', { name: 'ふりがな' }).fill(reading);
    await button('適用').click();
  };
  await p.route('**/fonts/mincho/index.json', (route) => route.abort(), { times: 1 });
  await openReferenceDraft(p);
  await button('再読み込み').click();
  await ready(p);

  const cdp = engine === 'chromium' && await p.context().newCDPSession(p);
  await prompt.fill('');
  if (cdp) {
    await cdp.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 });
    assert.equal(await prompt.inputValue(), 'にほん');
    await cdp.send('Input.insertText', { text: '日本' });
  } else await p.keyboard.insertText('日本');
  await p.keyboard.insertText('語');
  await p.reload();
  await ready(p);
  assert.equal(await prompt.inputValue(), '日本語');
  await prompt.fill('［春］と𣵺。');
  await ready(p);
  await p.waitForFunction(() => ['Moshi Fallback', 'Moshi Print'].every((name) =>
    [...document.fonts].some((font) => font.family === name && font.status === 'loaded')));
  if (cdp) {
    const rare = row.locator('.flagged');
    await rare.evaluate((el: HTMLElement) => el.style.fontFamily = '"Moshi Fallback", serif');
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const platformFonts = async (selector: string) => {
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      return fonts;
    };
    const usesPrintFont = async (selector: string) =>
      (await platformFonts(selector)).some((font) => font.isCustomFont && font.glyphCount === 1);
    assert(await usesPrintFont('.flagged'), 'Rare editor glyph missing');
    // Simulate Android Chromium where named CJK fonts do not match and fallback hits Moshi Fallback before generic families.
    const heading = p.locator('.editor-heading h1');
    for (const generic of ['sans-serif', 'serif']) {
      await heading.evaluate((el: HTMLElement, family: string) => el.style.fontFamily = family, `"Moshi Fallback", ${generic}`);
      const fonts = await platformFonts('.editor-heading h1');
      assert(fonts.every((font) => !font.isCustomFont), `UI kanji should not use custom fallback font (${generic})`);
      assert.equal(fonts.length, 1, `UI kanji and hiragana should share one font (${generic}): ${JSON.stringify(fonts)}`);
    }
    await heading.evaluate((el: HTMLElement) => el.style.fontFamily = '');
    await screenshot(p, 'rare');
    await prompt.fill('［春］と鴎。');
    await ready(p);
    await p.waitForFunction(() => [...document.fonts].every((font) => font.family !== 'Moshi Fallback'));
    await p.locator('.check-button').click();
    await button('漢字 1').click();
    assert.deepEqual(await p.locator('.compare-glyphs b').allInnerTexts(), ['鴎', '鷗']);
    await p.evaluate(() => document.fonts.ready);
    assert(await usesPrintFont('.compare-glyphs b:first-of-type'), 'Variant glyph missing');
    assert(await usesPrintFont('.compare-glyphs b:last-of-type'), 'Recommended glyph missing');
    await p.keyboard.press('Escape');
    await cdp.detach();
  } else await screenshot(p, 'rare');
  await prompt.fill('');
  await prompt.fill('國の［風］と〔髙／たか〕と髙。');
  await row.locator('input').fill('かぜ');
  await ready(p);
  assert.equal(await row.locator('.kanji-issue').count(), 2);
  assert.match(await row.locator('.kanji-issue').first().innerText(), /「國」.*標準字体「国」/);
  assert.deepEqual(await row.locator('.flagged').allInnerTexts(), ['國', '髙']);
  await screenshot(p, 'warnings');
  await p.locator('.check-button').click();
  await button('漢字 2').click();
  assert.equal(await p.locator('.review-target').count(), 2);
  assert.deepEqual(await p.locator('.compare-glyphs b').allInnerTexts(), ['國', '国', '髙']);
  await screenshot(p, 'review');
  await fakeClipboard(p);
  await button('標準字体「国」をコピー').click();
  await button('コピーしました').waitFor();
  assert.equal(await p.locator('body').getAttribute('data-copied'), '国');
  assert.equal(await prompt.inputValue(), '國の風と髙と髙。');
  await button('標準字体に変換').click();
  assert.deepEqual(await p.locator('.variant-row b').allInnerTexts(), ['國', '国']);
  await screenshot(p, 'convert');
  await button('1か所を変換').click();
  await selected(p, 'text', '国', 0);
  assert.equal(await prompt.inputValue(), '国の風と髙と髙。');
  assert.equal(await row.locator('.mark').innerText(), '風');
  await button('元に戻す').click();
  await button('「國」を標準字体に変換').click();
  await button('キャンセル').click();
  assert.equal(await prompt.inputValue(), '國の風と髙と髙。');
  await p.locator('.check-button').click();
  await button('漢字 2').click();
  await p.locator('.review-items button').filter({ hasText: '髙' }).click();
  await selected(p, 'text', '髙', '國の風と髙と'.length);
  await applyRuby(row, 'たか');
  assert.equal(await row.locator('.kanji-issue').count(), 1);
  await row.locator('.kanji-issue').click();
  await selected(p, 'text', '國', 0);
  await prompt.selectText();
  await paste(prompt, '［雪］が降る。');
  assert.equal(await row.locator('input').inputValue(), '');
  await button('元に戻す').click();

  await p.locator('.section-link').nth(2).click();
  const goi = p.locator('[data-field="goi.items.0"]');
  await goi.locator('[name=meaning]').fill('丂を含む。');
  await goi.locator('.kanji-issue').click();
  await selected(p, 'meaning', '丂');
  await applyRuby(goi, 'こう');
  await p.locator('.section-link').nth(3).click();
  assert(await p.locator('[data-field="yojiKaki.items.4"]').getByRole('button', { name: '下へ移動' }).isDisabled());
  await p.locator('.editor-tabs button').nth(1).click();
  const idiom = p.locator('[data-field="yojiImi.items.0"]');
  await idiom.getByRole('button', { name: '後半' }).click();
  await p.getByRole('dialog').getByRole('textbox').fill('ぎょうぎ');
  await button('変更').click();
  assert.equal(await idiom.locator('[name=reading]').inputValue(), 'ぎょうぎ');
  await button('元に戻す').click();
  assert.equal(await idiom.locator('[name=reading]').inputValue(), referencePaper.yojiImi.items[0].reading);
  await ready(p);
  await button('標準解答').click();
  await p.locator('[data-hit="onkun.0"][data-answer="1"]').click();
  await selected(p, 'kun', referencePaper.onkun[0].kun);
  await p.locator('[data-field="onkun.0"] .answer-entry').last().getByRole('button', { name: '別解を追加' }).click();
  await p.keyboard.insertText('なお');
  assert.equal(await p.locator('[name=kun]').first().inputValue(), referencePaper.onkun[0].kun + '／なお');
  await button('元に戻す').click();
  await ready(p);
  await p.locator('[data-hit="passages.0"][data-answer="1"]').click();
  await selected(p, 'answer.1', '仁恕');
  await p.locator('[name=source]').fill('髙橋「日本語」');
  await p.locator('.passage-editor .kanji-issue').click();
  await selected(p, 'source', '髙');
  await applyRuby(p.locator('.passage-editor .prose-field'), 'たか');
  await p.locator('[name="answer.1"]').fill('仁恕／國');
  await p.locator('.passage-editor .kanji-issue').click();
  await selected(p, 'answer.1', '國');
  await ready(p);
  await button('ファイル').click();
  const json = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
  const saved = parseFile(json.data.toString()).paper;
  assert.equal(saved.yomi[0].text, '國の［風］と〔髙／たか〕と〔髙／たか〕。');
  assert.equal(saved.goi.items[0].meaning, '〔丂／こう〕を含む。');
  assert.equal(saved.passages[0].source, '〔髙／たか〕橋「日本語」');
  assert(saved.passages[0].body.includes('【ジンジョ｜仁恕／國】'));
  await button('PDF出力').click();
  assert.match(await p.locator('.review-message').innerText(), /漢字の確認 2件/);
  const archive = unzipSync((await download(p, p.locator('.export .primary'))).data);
  for (const [name, data] of Object.entries(archive)) checkPdf(data, name.endsWith('標準解答.pdf') ? 1 : 2, 'B4');
  await p.keyboard.press('Escape');
  console.log(cdp ? 'IME,' : 'Japanese text input,', 'font retry, variant warnings, ruby, retained glyphs and answer targets passed.');

  for (const kind of ['missing font', 'clipped']) {
    const invalid = structuredClone(referencePaper);
    if (kind === 'clipped') invalid.passages[0].body = '漢'.repeat(6700);
    else invalid.yomi[0].text = '［春］\ue000';
    await upload(invalid);
    await p.locator('button.document-title').waitFor();
    await p.locator('.check-button small').waitFor();
    await ready(p);
    await button('PDF出力').click();
    await p.locator('.review-message').filter({ hasText: '印刷できない' }).waitFor();
    assert(await p.locator('.export .primary').isDisabled());
    assert(await p.locator('.export-options button').first().isDisabled());
    await p.locator('.review-message').click();
    assert.match(await p.locator('.review-items button').first().innerText(), kind === 'clipped' ? /収まりません/ : /印刷できない文字/);
    await p.keyboard.press('Escape');
  }
  console.log('Unprintable and clipped submissions are refused, unlike nonblocking character warnings.');
}

async function arrangeChoices(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const show = async (name: ChoiceBox) => {
    await p.locator('.section-link').nth(name === 'goi' ? 2 : name === 'tairui' ? 6 : 3).click();
    if (name === 'yojiImi') await p.locator('.editor-tabs button').nth(1).click();
  };
  const words = () => p.locator('.choice-summary > span').allTextContents();
  const entries = () => p.locator('.choice-word').allTextContents();
  const orders = new Map<ChoiceBox, string[]>();
  await openReferenceDraft(p);
  await ready(p);
  for (const name of choiceBoxes) {
    await show(name);
    const start = await words();
    assert.deepEqual(start, boxChoices(referencePaper, name).map((c) => c.word));
    let prior = start;
    for (let i = 0; i < 3; i++) {
      await button('シャッフル').click();
      const next = await words();
      assert.notDeepEqual(next, prior);
      assert.deepEqual([...next].sort(), [...start].sort());
      prior = next;
    }
    await button('並べ替え').click();
    const preview = p.locator('.choice-print img');
    await preview.waitFor({ state: 'visible' });
    await ready(p);
    const before = await preview.getAttribute('src');
    await p.locator('dialog').getByRole('button', { name: 'シャッフル' }).click();
    assert.notEqual(await preview.getAttribute('src'), before);
    await button('キャンセル').click();
    assert.deepEqual(await words(), prior);
    await button('並べ替え').click();
    await button(name === 'yojiImi' ? '初期順に戻す' : '五十音順に戻す').click();
    assert.deepEqual(await entries(), start);
    await button(start[0] + 'を下へ').click();
    const moved = [start[1], start[0], ...start.slice(2)];
    assert.deepEqual(await entries(), moved);
    if (name === 'yojiKaki') {
      const handle = p.locator('.grip');
      const from = (await handle.first().boundingBox())!;
      const to = (await handle.nth(3).boundingBox())!;
      await p.mouse.move(from.x + 10, from.y + 12);
      await p.mouse.down();
      await p.mouse.move(to.x + 10, to.y + 12, { steps: 12 });
      await p.mouse.up();
      moved.splice(3, 0, moved.shift()!);
      assert.deepEqual(await entries(), moved);
      await ready(p);
      await screenshot(p, 'choices');
    }
    await button('適用').click();
    assert.deepEqual(await words(), moved);
    await button('元に戻す').click();
    assert.deepEqual(await words(), prior);
    await button('やり直す').click();
    assert.deepEqual(await words(), moved);
    orders.set(name, moved);
    await p.locator('.question-row').first().getByRole('button', { name: '下へ移動' }).click();
    assert.deepEqual(await words(), moved);
    await button('元に戻す').click();
  }
  await ready(p);
  await p.reload();
  await ready(p);
  for (const [name, order] of orders) {
    await show(name);
    assert.deepEqual(await words(), order);
  }
  await button('ファイル').click();
  const json = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
  const { paper, notices } = parseFile(json.data.toString());
  assert.deepEqual(notices, []);
  assert.deepEqual(answerSheet(paper), answerSheet(referencePaper));
  for (const [name, order] of orders) assert.deepEqual(boxChoices(paper, name).map((c) => c.word), order);
  await p.close();
  console.log('All four boxes: reroll, exact previews, drag, arrows, cancel, undo, row moves, autosave and JSON passed.');
}

async function drafts(p: Page) {
  track(p);
  await openReferenceDraft(p);
  await ready(p);
  const other = await p.context().newPage();
  track(other);
  await other.goto(url);
  await ready(other);
  const first = '[data-field="yomi.0"] input';
  await p.locator(first).fill('いち');
  await other.locator('.save-state.error').waitFor();
  await other.locator(first).selectText();
  await other.keyboard.type('another', { delay: 20 });
  assert.equal(await other.locator(first).inputValue(), 'another');
  assert(await other.locator(first).evaluate((el) => el === document.activeElement));
  await other.reload();
  await p.goto(new URL('index.html', url).href);
  await ready(p);
  await ready(other);
  assert.equal(await p.locator(first).inputValue(), 'いち');
  assert.equal(await other.locator(first).inputValue(), 'another');
  await other.locator('.files-button').click();
  assert.equal(await other.locator('.draft').count(), 2);
  assert(await other.locator('.drafts').evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  const alternate = other.locator('.draft > button:first-child:not([aria-current=true])');
  await alternate.click();
  assert.equal(await other.locator(first).inputValue(), 'いち');
  await other.locator('.files-button').click();
  await alternate.click();
  assert.equal(await other.locator(first).inputValue(), 'another');
  const deleteOther = async () => {
    await other.locator('.files-button').click();
    await other.locator('.draft').filter({ has: other.locator('button:not([aria-current=true]):first-child') })
      .getByRole('button', { name: '模試を削除' }).click();
    await other.getByRole('dialog', { name: '保存した模試を削除しますか？' }).waitFor();
  };
  await deleteOther();
  await p.locator(first).fill('に');
  await other.getByRole('button', { name: '削除', exact: true }).click();
  await other.getByRole('dialog', { name: '削除を取り消しました' }).waitFor();
  await other.keyboard.press('Escape');
  await p.reload();
  await ready(p);
  assert.equal(await p.locator(first).inputValue(), 'に');
  await deleteOther();
  await other.getByRole('button', { name: '削除', exact: true }).click();
  await p.locator('.save-state.error').waitFor();
  await p.locator(first).fill('にばん');
  await p.locator('.save-state:not(.error)').waitFor();
  await other.close();
  await p.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  });
  await p.reload();
  await ready(p);
  assert.equal(await p.locator(first).inputValue(), 'にばん');
  await p.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      document.body.dataset.reading = 'true';
      await new Promise((resume) => window.addEventListener('finish-read', resume, { once: true }));
      return read.call(this);
    };
  });
  await p.locator('input[type=file]').setInputFiles({ name: 'slow.json', mimeType: 'application/json',
    buffer: Buffer.from(serialize(referencePaper)) });
  await p.locator('body[data-reading=true]').waitFor();
  await p.locator(first).fill('さん');
  await p.evaluate(() => window.dispatchEvent(new Event('finish-read')));
  await p.getByRole('button', { name: 'キャンセル' }).click();
  const backup = await download(p, p.locator('.save-state.error'));
  assert.equal(parseFile(backup.data.toString()).paper.yomi[0].answer, 'さん');
  await p.locator('.files-button').click();
  await p.getByRole('button', { name: '新規作成' }).click();
  await p.getByRole('button', { name: 'キャンセル' }).click();
  assert.equal(await p.locator(first).inputValue(), 'さん');
  await p.locator('.files-button').click();
  await p.getByRole('button', { name: 'この模試を複製' }).click();
  await p.getByRole('button', { name: '移動する' }).click();
  await p.locator('.document-title').filter({ hasText: '（複製）' }).waitFor();
  await p.waitForFunction(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await p.close();
  console.log('Typing through a fork, per-tab reload, stale deletion, quota failure and backup guards passed.');
}

async function recovery(p: Page) {
  track(p);
  const original = JSON.stringify({ ...referencePaper, version: 2, custom: { futureField: true } });
  const key = 'moshi-v1:/moshi/index.html:draft:old';
  await p.addInitScript(({ key, original }) => {
    localStorage.setItem(key, original);
    localStorage.setItem('moshi-v1:/moshi/index.html:current', 'old');
    localStorage.setItem('moshi-v1:/moshi:draft:outside', original);
    Object.defineProperty(navigator, 'storage', { value: {
      persisted: async () => false, persist: async () => true,
    } });
  }, { key, original });
  await p.goto(url);
  await ready(p);
  const stored = () => p.evaluate((k) => localStorage.getItem(k), key);
  assert.equal(await stored(), original);
  await p.locator('[data-field="yomi.0"] input').fill('ふくげん');
  assert.equal(await stored(), original);
  await p.locator('.files-button').click();
  assert.equal(await p.locator('.draft').count(), 2);
  await p.getByRole('button', { name: '保存領域を保護', exact: true }).click();
  await p.getByRole('button', { name: '保存領域を保護済み', exact: true }).waitFor();
  await screenshot(p, 'saved');
  await p.keyboard.press('Escape');
  const long = Buffer.concat([Buffer.from(serialize(referencePaper)), Buffer.alloc(2_000_000, 32)]);
  await p.locator('input[type=file]').setInputFiles({ name: 'large.json', mimeType: 'application/json', buffer: long });
  await p.waitForFunction((answer) => document.querySelector<HTMLInputElement>('[data-field="yomi.0"] input')?.value === answer,
    referencePaper.yomi[0].answer);
  assert.equal(await stored(), original);
  const currentKey = await p.evaluate(() => {
    const prefix = 'moshi-v1:/moshi/:';
    const key = prefix + 'draft:' + sessionStorage.getItem(prefix + 'current');
    const draft = JSON.parse(localStorage.getItem(key)!);
    const row = draft.yojiImi.items[0];
    draft.yojiImi.items[0] = { reading: row.reading, ...row };
    localStorage.setItem(key, JSON.stringify(draft));
    return key;
  });
  await p.reload();
  await ready(p);
  await p.locator('[data-field="yomi.0"] input').fill('ほぞん');
  assert.equal(await p.evaluate((key) => JSON.parse(localStorage.getItem(key)!).yomi[0].answer, currentKey), 'ほぞん');
  await p.close();
  console.log('Legacy and future draft preservation, storage opt-in and reopening a >2 MB JSON passed.');
}

async function jun1(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const section = (title: string) => p.locator('.section-link').filter({ hasText: title }).click();
  await openReferenceDraft(p);
  await ready(p);
  assert.match(await p.locator('.brand').innerText(), /漢検一級/);
  await p.locator('.files-button').click();
  await button('準一級').click();
  await screenshot(p, 'jun1-files');
  await button('新規作成').click();
  await p.getByLabel('模試の名前').fill('準一級の練習');
  assert.match(await p.locator('.brand').innerText(), /漢検準一級/);
  assert.match(await p.title(), /漢検準一級 模試メーカー/);
  assert.equal(await p.locator('.section-link').count(), 10);

  const row = p.locator('.question-row').first();
  await p.locator('.section-link').first().click();
  await row.locator('textarea').fill('驟雨の［驟雨｜しゅうう］だ。');
  await row.locator('.kanji-issue').click();
  await selected(p, 'text', '驟', 3);
  assert.equal(await row.locator('.mirror .flagged').count(), 1, 'Only the 一級 kanji being read is flagged');
  await screenshot(p, 'jun1-level');
  await row.locator('textarea').fill('');
  await section('表外の読み');
  await row.locator('textarea').fill('［直｜ただ］ちに行く。');
  assert.equal(await row.locator('input').inputValue(), 'ただ');
  await section('共通の漢字');
  await row.locator('[name=first]').fill('空が（　）い。');
  await row.locator('[name=first]').press('Enter');
  await row.locator('[name=second]:focus').pressSequentially('（　）葉の季節。');
  await row.locator('[name=second]').press('Enter');
  await row.locator('[name=answer]:focus').fill('青');
  await row.locator('[name=reading]').fill('せい');
  await section('誤字訂正');
  await row.locator('textarea').fill('驟雨で［堅｜健］康を損なう。');
  assert.equal(await row.locator('textarea').inputValue(), '驟雨で堅康を損なう。');
  assert.deepEqual([await row.locator('[name=wrong]').inputValue(), await row.locator('[name=right]').inputValue()], ['堅', '健']);
  await ready(p);
  assert.equal(await row.locator('.flagged').count(), 0, '一級 kanji in the text are not flagged in 準一級');
  await screenshot(p, 'jun1-goji');
  const typed = await saved(p);
  assert.equal(typed.level, 'jun1');
  assert.deepEqual(typed.kyotsu!.items[0], { first: '空が（　）い。', second: '（　）葉の季節。', answer: '青', reading: 'せい' });
  assert.deepEqual(typed.goji![0], { text: '驟雨で堅康を損なう。', wrong: '堅', right: '健' });
  await row.locator('textarea').evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(1, 2);
  });
  await row.getByRole('button', { name: '誤字に指定' }).click();
  assert.equal(await row.locator('[name=wrong]').inputValue(), '雨');
  assert.equal(await row.locator('.mirror .wrong').innerText(), '雨');
  await section('共通の漢字');
  const sentence = p.locator('.question-row').nth(1).locator('[name=first]');
  const blank = p.locator('.question-row').nth(1).getByRole('button', { name: '空欄' }).first();
  await sentence.fill('空が青い。');
  await sentence.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 3));
  await blank.click();
  await selected(p, 'first', '', 5);
  assert.equal(await sentence.inputValue(), '空が（　）い。');
  assert(await blank.isDisabled());
  await section('誤字訂正');
  await button('一括入力').click();
  await p.locator('dialog textarea').fill('一つ目の文。\t一\t二\n三つ目の文。\t三\t四');
  await button('2問を反映').click();
  assert.equal(await p.locator('.question-row').nth(1).locator('[name=wrong]').inputValue(), '三');
  await button('標準解答').click();
  await ready(p);
  await p.locator('[data-hit="goji.1"]').nth(1).click();
  await p.locator('[data-field="goji.1"] [name=right]:focus').waitFor();
  await p.locator('[data-hit="kyotsu.items.0"]').click();
  await p.locator('[data-field="kyotsu.items.0"] [name=answer]:focus').waitFor();

  await p.locator('.files-button').click();
  await button('見本から作成').click();
  await ready(p);
  assert.deepEqual(await saved(p), sampleJun1Paper);
  await screenshot(p, 'jun1-sample');
  for (let i = 0; i < 10; i++) {
    await p.locator('.section-link').nth(i).click();
    if (await p.locator('.editor-tabs').count()) await p.locator('.editor-tabs button').nth(1).click();
    const input = p.locator('.form-scroll input').first();
    const old = await input.inputValue();
    await input.fill('新しい値');
    await button('元に戻す').click();
    assert.equal(await input.inputValue(), old);
    await screenshot(p, 'jun1-section-' + i);
  }
  await section('共通の漢字');
  await button('並べ替え').click();
  await p.locator('.choice-print img').waitFor({ state: 'visible' });
  await ready(p);
  await screenshot(p, 'jun1-choices');
  const first = await p.locator('.choice-word').first().innerText();
  await button(first + 'を下へ').click();
  await button('適用').click();
  assert.equal(await p.locator('.choice-summary > span').nth(1).innerText(), first);
  await button('PDF出力').click();
  const { name, data } = await download(p, p.locator('.export .primary'));
  assert.equal(name, saveName(sampleJun1Paper).replace(/\.json$/, '.zip'));
  for (const [fileName, bytes] of Object.entries(unzipSync(data))) checkPdf(bytes, fileName.endsWith('標準解答.pdf') ? 1 : 2, 'B4');
  await p.keyboard.press('Escape');
  await p.locator('.files-button').click();
  assert.deepEqual(await p.locator('.draft').filter({ hasText: '準一級の練習' }).locator('small').first().innerText(), '準一級');
  await p.locator('.draft').filter({ hasText: referencePaper.meta.title }).locator('button').first().click();
  await ready(p);
  assert.equal(await p.locator('.section-link').count(), 9);
  assert.match(await p.locator('.brand').innerText(), /漢検一級/);
  await p.locator('.files-button').click();
  await p.locator('.draft').filter({ hasText: '準一級の練習' }).locator('button').first().click();
  await ready(p);
  for (const width of [320, 390, 768, 930, 1152, 1366]) {
    await p.setViewportSize({ width, height: 740 });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}px`);
  }
  await p.close();
  console.log('準一級: new paper, its three sections, sample, choices, ZIP and switching between levels passed.');
}

async function proofreading(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const steps = p.locator('.review-steps');
  const total = p.locator('.check-button small');
  const open = () => p.locator('.check-button').click();
  const paper = structuredClone(referencePaper);
  for (const i of [0, 3, 7]) paper.yomi[i].answer = 'カナ' + 'アイウエオカキク'[i];
  paper.jukujikun[2].word = '［海豚｜いるか］';
  await openReferenceDraft(p, paper);
  await ready(p);
  const link = (title: string) => p.locator('.section-link').filter({ hasText: title });
  assert.equal(await link('熟字訓').locator('.blocked').count(), 1);
  assert.equal(await link('読み').first().locator('.warning').count(), 1);
  assert.equal(await p.locator('.check-button .blocked').count(), 1);
  const before = Number(await total.innerText());

  await open();
  await button('その他 4').click();
  await p.locator('.review-target').filter({ hasText: '4番' }).click();
  await p.locator('[data-field="yomi.3"] :focus').waitFor();
  assert.match(await steps.innerText(), /3 \/ 4[^]*「カナエ」/);
  await screenshot(p, 'steps');
  await button('次の項目').click();
  await p.locator('[data-field="yomi.7"] :focus').waitFor();
  await button('前の項目').click();
  await button('確認済みにして次へ').click();
  await p.locator('[data-field="yomi.7"] :focus').waitFor();
  assert.match(await steps.innerText(), /3 \/ 3[^]*「カナク」/);
  assert.equal(Number(await total.innerText()), before - 1);
  await p.locator('[data-field="yomi.7"] [name=answer]').fill('かな');
  await ready(p);
  await steps.filter({ hasText: '残り2' }).waitFor();
  await steps.locator('.steps-list').click();
  assert.equal(await button('その他 2').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('.review-row').filter({ hasText: '要修正' }).getByRole('button', { name: '確認済みにする' }).count(), 0);
  await p.keyboard.press('Escape');
  await button('チェックを終了').click();
  assert.equal(await steps.count(), 0);

  await p.locator('[data-field="yomi.3"]').getByRole('button', { name: '下へ移動' }).click();
  await p.reload();
  await ready(p);
  assert.equal(await p.locator('[data-field="yomi.4"] .field-warnings').count(), 0);
  assert.equal(await p.locator('[data-field="yomi.0"] .field-warnings').count(), 1);
  await open();
  await button('確認済み 1').click();
  await p.locator('.review-row').filter({ hasText: '5番' }).getByRole('button', { name: '戻す' }).click();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('[data-field="yomi.4"] .field-warnings').count(), 1);
  await button('元に戻す').click();
  await p.locator('.toast').filter({ hasText: '確認済み' }).waitFor();
  assert.equal(await p.locator('[data-field="yomi.4"] .field-warnings').count(), 0);
  assert.equal((await saved(p)).confirmed?.length, 1);

  await link('語選択').click();
  const { reading } = paper.goi.items[1];
  await p.locator('[data-field="goi.dummies.0"] input').fill(reading);
  const same = (ref: string) => p.locator(`[data-field="${ref}"] [data-kind=choice]`);
  await same('goi.items.1').filter({ hasText: `選択肢「${reading}」が重複しています` }).waitFor();
  await screenshot(p, 'same-choice');
  await same('goi.items.1').getByRole('button', { name: '語選択 追加1番' }).click();
  assert.equal(await p.locator('.comparison mark').innerText(), reading);
  await p.locator('.comparison').getByRole('button', { name: '移動' }).click();
  await selected(p, 'reading', reading);
  await p.locator('[data-field="goi.dummies.0"] :focus').waitFor();
  await open();
  await p.locator('.review-count button').filter({ hasText: '重複' }).click();
  assert.equal(await p.locator('.review-items [data-kind=choice]').count(), 1);
  const conflict = p.locator('.review-conflict[data-kind=choice]');
  await conflict.locator('.conflict-heading').click();
  await conflict.getByRole('button', { name: '確認済みにする' }).first().click();
  assert.equal(await same('goi.items.1').count(), 0);
  await p.locator('.review-count button').filter({ hasText: '確認済み' }).click();
  await conflict.getByRole('button', { name: '戻す', exact: true }).click();
  await p.keyboard.press('Escape');
  await p.locator('[data-field="goi.dummies.1"] input').fill(reading);
  await same('goi.dummies.1').waitFor();
  await same('goi.dummies.0').getByRole('button', { name: '確認済みにする' }).click();
  assert.equal(await same('goi.dummies.0').count(), 0);
  assert.equal(await same('goi.items.1').count(), 1);
  await open();
  await p.locator('.review-count button').filter({ hasText: '重複' }).click();
  assert.match(await conflict.locator('.conflict-heading').innerText(), /残り2か所/);
  if (await conflict.locator('.conflict-heading').getAttribute('aria-expanded') === 'false') await conflict.locator('.conflict-heading').click();
  assert.equal(await conflict.getByRole('button', { name: '確認済みを取り消す' }).getAttribute('aria-pressed'), 'true');
  await conflict.getByRole('button', { name: 'すべて確認済みにする' }).waitFor();
  await screenshot(p, 'review-three');
  await p.keyboard.press('Escape');
  await same('goi.items.1').getByRole('button', { name: '確認済みにする' }).click();
  assert.equal(await same('goi.items.1').count(), 0);
  assert.equal(await same('goi.dummies.1').count(), 0);
  await p.close();
  console.log('入力チェック: stepping, remembered list, blocking marks and 確認済み that follow their questions passed.');
}

async function grouping(p: Page) {
  track(p);
  const paper = structuredClone(referencePaper);
  const { kaki } = paper;
  [kaki[2], kaki[15]] = [kaki[15], kaki[2]];
  await openReferenceDraft(p, paper);
  await ready(p);
  await p.locator('.section-link').filter({ hasText: '書き取り' }).click();
  const row = (i: number) => p.locator(`[data-field="kaki.${i}"]`);
  const offers = p.getByRole('button', { name: 'まとめる', exact: true });
  const up = p.getByRole('button', { name: 'まとめて上へ移動' });
  const down = p.getByRole('button', { name: 'まとめて下へ移動' });
  const range = (text: string) => p.locator('.group-heading').filter({ hasText: text }).waitFor();
  const order = () => p.locator('.question-row [name=answer]').evaluateAll((fields) => fields.map((el) => (el as HTMLInputElement).value));
  const undo = () => p.getByRole('button', { name: '元に戻す', exact: true }).click();
  const focusOn = (label: string) => p.waitForFunction((label) => document.activeElement?.getAttribute('aria-label') === label, label);
  const answers = kaki.map(({ answer }) => answer);
  const before = answers.slice(0, 18);
  const group = [2, 14, 16, 17].map((i) => answers[i]);
  const others = before.filter((answer) => !group.includes(answer));
  const placed = (at: number) => [...others.slice(0, at), ...group, ...others.slice(at)];

  assert.equal(await offers.count(), 4);
  await row(2).getByRole('button', { name: '確認済みにする' }).click();
  assert.equal(await offers.count(), 0);
  await undo();
  await row(2).getByRole('button', { name: '17番' }).click();
  await selected(p, 'text', 'コウカ');
  await p.locator('.check-button').click();
  await screenshot(p, 'scattered');
  await p.locator('.review-items').getByRole('button', { name: 'まとめる', exact: true }).click();
  await p.locator('.toast').filter({ hasText: '「コウカ」の4問を15〜18番にまとめました。' }).waitFor();
  await range('15〜18番');
  await focusOn('15番の問題文');
  assert.deepEqual(await order(), placed(14));
  assert.equal(await offers.count(), 0);
  assert(await down.isDisabled());
  await ready(p);
  await screenshot(p, 'gathered');

  const { x, y, height } = (await up.boundingBox())!;
  await p.mouse.move(x + 13, y + height / 2);
  for (let at = 13; at > 5; at--) {
    await p.mouse.down();
    await p.mouse.up();
    await range(`${at + 1}〜${at + 4}番`);
    await focusOn('まとめて上へ移動');
    assert(Math.abs((await up.boundingBox())!.y - y) < 1.5, 'The arrow of a group must stay under the pointer');
  }
  assert.deepEqual(await order(), placed(6));
  await row(5).getByRole('button', { name: '下へ移動' }).click();
  await range('6〜9番');
  assert.deepEqual(await order(), placed(5));
  await up.focus();
  for (let at = 4; at >= 0; at--) {
    await p.keyboard.press('Enter');
    await range(`${at + 1}〜${at + 4}番`);
  }
  await focusOn('まとめて下へ移動');
  assert.deepEqual(await order(), placed(0));
  const toEnd = p.getByRole('button', { name: '末尾に移動', exact: true });
  assert.equal(await toEnd.count(), 1);
  await p.locator('[data-kind=early]').getByRole('button', { name: '1〜4番' }).click();
  await selected(p, 'text', 'コウカ');
  await screenshot(p, 'early');
  await toEnd.click();
  await p.locator('.toast').filter({ hasText: '同音の問題を15〜18番に移動しました。' }).waitFor();
  assert.deepEqual(await order(), placed(14));
  assert.equal(await toEnd.count(), 0);
  await undo();

  await row(3).getByRole('button', { name: '下へ移動' }).click();
  await range('1〜3番');
  assert.equal(await offers.count(), 4);
  assert.deepEqual(await order(), [...group.slice(0, 3), others[0], group[3], ...others.slice(1)]);
  for (let steps = 16; steps; steps--) await undo();
  assert.deepEqual(await order(), before);

  await row(0).locator('textarea').fill('その【シシュ】。');
  await row(1).locator('textarea').fill('');
  await row(1).locator('textarea').pressSequentially('あのシシュ');
  await range('1〜2番');
  assert.equal(await row(1).locator('textarea').inputValue(), 'あのシシュ');
  await focusOn('2番の問題文');
  await p.close();
  console.log('同音: offer, confirm, links, gathering, moving as one, hopping over, leaving, undo and focus passed.');
}

async function navigating(p: Page) {
  track(p);
  const paper = structuredClone(referencePaper);
  paper.yomi[3].answer = 'カナエ';
  paper.yomi[6] = { text: '', answer: '' };
  paper.yomi[25].answer = '';
  paper.goi.dummies[1] = '';
  paper.jukujikun[2].word = '［海豚｜いるか］';
  paper.passages = [{ body: '庭の【スミ｜隅】に［梅｜うめ］が咲く。', source: '某「庭の記」' }, { body: '風が【カオ｜】る。', source: '某「風の記」' }];
  await openReferenceDraft(p, paper);
  await ready(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const cell = (text: string) => p.locator('.cell').filter({ hasText: new RegExp(`^${text}$`) });
  const focused = (ref: string, name: string) => p.waitForFunction(([ref, name]) => {
    const el = document.activeElement;
    return el?.getAttribute('name') === name && el.closest<HTMLElement>('[data-field]')?.dataset.field === ref;
  }, [ref, name]);
  const tabs = () => p.locator('.editor-tabs button').allInnerTexts();
  const section = (name: string) => p.locator('.section-link').filter({ hasText: name }).first().click();
  const states = (name: string) => p.locator(`.cell.${name}`).allInnerTexts();

  assert.deepEqual(await tabs(), ['音読み19/20', '訓読み9/10']);
  assert.equal(await p.locator('.cell').count(), 20);
  assert.deepEqual([await states('unfinished'), await states('warned')], [['7'], ['4']]);
  await button('次の未入力へ').click();
  await focused('yomi.6', 'text');
  assert.equal(await p.locator('.cell[aria-current]').innerText(), '7');
  await p.keyboard.type('朝の湖水。');
  await p.keyboard.press('Control+Enter');
  await focused('yomi.6', 'answer');
  await p.keyboard.type('こすい');
  await p.keyboard.press('Control+Enter');
  await focused('yomi.25', 'answer');
  assert.deepEqual(await states('unfinished'), ['26']);
  await p.keyboard.type('かな');
  assert.match((await tabs())[1], /10\/10/);
  await p.keyboard.press('Control+Enter');
  await focused('goi.dummies.1', 'reading');
  assert.equal(await p.locator('.cell[aria-current]').innerText(), '選択肢');
  await p.keyboard.type('あき');
  await p.keyboard.press('Control+Enter');
  await focused('passages.1', 'answer.0');
  assert.equal(await p.locator('.cell').count(), 20);
  assert.equal(await p.locator('.cell[aria-current]').innerText(), '2');
  await screenshot(p, 'navigator-passages');
  await p.keyboard.type('薫');
  await p.keyboard.press('Control+Enter');
  await focused('passages.1', 'body');
  await cell('ア').click();
  await focused('passages.0', 'answer.1');
  await p.keyboard.press('Control+Enter');
  await focused('passages.1', 'body');
  await p.keyboard.press('Control+Enter');
  await focused('yomi.6', 'text');

  await cell('7').focus();
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await focused('yomi.17', 'text');
  await section('熟字訓');
  assert.deepEqual(await states('blocked'), ['3']);

  await p.locator('.section-link').first().click();
  const mark = (i: number) => p.locator(`[data-field="yomi.${i}"] .number`);
  await mark(3).hover();
  assert(await mark(3).evaluate((el) => {
    const tip = getComputedStyle(el, '::after');
    return tip.visibility === 'visible' && parseFloat(tip.left) >= 0;
  }), 'The flag tooltip runs off the left edge of the editor');
  await mark(3).click();
  assert.equal(await mark(3).getAttribute('aria-pressed'), 'true');
  await p.locator('[data-field="yomi.8"] [name=answer]').click();
  await p.keyboard.press('Control+b');
  assert.deepEqual(await states('flagged'), ['4', '9']);
  await button('元に戻す').click();
  assert.deepEqual(await states('flagged'), ['4']);
  await button('やり直す').click();
  await p.locator('[data-field="yomi.3"]').getByRole('button', { name: '下へ移動' }).click();
  assert.deepEqual(await states('flagged'), ['5', '9']);
  await section('文章題');
  await button('文章Aをあとで見直す').click();
  assert.equal(await p.locator('.article-tabs .ribbon').count(), 1);
  await p.reload();
  await ready(p);
  assert.deepEqual((await saved(p)).flagged, ['yomi.4', 'yomi.8', 'passages.0']);
  await p.locator('[name=source]').fill('某「朝の記」');
  await p.locator('.files-button').click();
  assert.equal(await p.locator('.draft').count(), 1, 'Flags must not fork the draft');
  await p.keyboard.press('Escape');
  await screenshot(p, 'flagged');

  const steps = p.locator('.review-steps');
  await p.locator('.check-button.later').click();
  assert.equal(await p.locator('.review-row').count(), 3);
  await p.locator('.review-target').first().click();
  await focused('yomi.4', 'text');
  assert.match(await steps.innerText(), /見直し\s*1 \/ 3[^]*5番/);
  await button('見直し済みにして次へ').click();
  await focused('yomi.8', 'text');
  assert.match(await steps.innerText(), /1 \/ 2/);
  await steps.locator('.steps-list').click();
  assert.equal(await button('見直し 2').getAttribute('aria-pressed'), 'true');
  await p.locator('.review-row').first().getByRole('button', { name: '外す' }).click();
  assert.equal(await p.locator('.review-row').count(), 1);
  await p.keyboard.press('Escape');
  await p.locator('.check-button').first().click();
  assert.equal(await button('見直し 1').getAttribute('aria-pressed'), 'false');
  await p.keyboard.press('Escape');
  await button('PDF出力').click();
  await p.getByRole('button', { name: /見直す問題が1問残っています/ }).click();
  assert.equal(await button('見直し 1').getAttribute('aria-pressed'), 'true');
  await p.keyboard.press('Escape');
  await p.close();
  console.log('Question strip, tab counts, next empty field, flags that follow their questions, and their list passed.');
}

async function listing(p: Page) {
  track(p);
  await openReferenceDraft(p);
  await ready(p);
  const paper = referencePaper;
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const section = (name: string) => p.locator('.section-link').filter({ hasText: name }).first().click();
  const row = (ref: string) => p.locator(`[data-field="${ref}"]`);
  const field = (ref: string, name: string) => row(ref).locator(`[name=${name}]`);
  const focused = (ref: string, name: string) => p.waitForFunction(([ref, name]) => {
    const el = document.activeElement;
    return el?.getAttribute('name') === name && el.closest<HTMLElement>('[data-field]')?.dataset.field === ref;
  }, [ref, name]);
  const top = async (ref: string) => Math.round((await row(ref).boundingBox())!.y);
  const answers = () => p.locator('.question-row [name=answer]').evaluateAll((fields) => fields.map((el) => (el as HTMLInputElement).value));
  const tools = p.locator('.floating-tools');
  const selectText = (ref: string, name: string, start: number, end: number) => field(ref, name).evaluate((el: HTMLTextAreaElement, [start, end]) => {
    el.focus();
    el.setSelectionRange(start, end);
  }, [start, end]);
  const drag = async (from: string, to: string, release = true) => {
    await p.locator('.settling').waitFor({ state: 'detached' });
    const start = (await row(from).boundingBox())!;
    const end = (await row(to).boundingBox())!;
    const by = end.y > start.y ? end.y + end.height - start.y - start.height : end.y - start.y;
    await p.mouse.move(start.x + 8, start.y + 16);
    await p.mouse.down();
    await p.mouse.move(start.x + 8, start.y + 16 + by, { steps: 6 });
    if (release) await p.mouse.up();
  };

  await field('yomi.5', 'answer').click();
  await field('yomi.5', 'answer').evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 1));
  const before = await top('yomi.5');
  await button('一覧表示').click();
  await focused('yomi.5', 'answer');
  assert.equal(await field('yomi.5', 'answer').evaluate((el: HTMLInputElement) => el.selectionStart), 1);
  assert(Math.abs(await top('yomi.5') - before) <= 1 || await p.locator('.form-scroll').evaluate((el) => !el.scrollTop), 'Switching keeps the row in place');
  assert.equal(await p.locator('.cells .marked-field').count(), 20);
  assert.equal(await p.locator('.format-tools, .move-tools').count(), 0);
  await screenshot(p, 'list-yomi');

  await field('yomi.0', 'text').click();
  await p.keyboard.press('ArrowDown');
  await focused('yomi.1', 'text');
  assert(await field('yomi.1', 'text').evaluate((el: HTMLTextAreaElement) => el.selectionStart === el.selectionEnd), 'A sentence is not selected as a whole');
  await p.keyboard.press('Enter');
  await focused('yomi.1', 'answer');
  await p.keyboard.press('ArrowDown');
  await focused('yomi.2', 'answer');
  await p.keyboard.type('ためし');
  await p.keyboard.press('ArrowUp');
  await focused('yomi.1', 'answer');
  assert.equal((await saved(p)).yomi[2].answer, 'ためし');
  await button('元に戻す').click();
  assert.equal(await field('yomi.2', 'answer').inputValue(), paper.yomi[2].answer);

  const long = '湖のほとりに立つ小さな家の窓から、夕暮れの山が静かに見えている。';
  await field('yomi.0', 'text').fill(long);
  await field('yomi.0', 'text').evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0));
  await p.keyboard.press('ArrowDown');
  await focused('yomi.0', 'text');
  await field('yomi.0', 'text').evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await p.keyboard.press('ArrowDown');
  await focused('yomi.1', 'text');

  await field('yomi.0', 'text').click();
  assert.equal(await tools.count(), 0, 'Typing needs no tools');
  const still = await top('yomi.6');
  await selectText('yomi.0', 'text', 0, 1);
  await tools.getByRole('button', { name: '傍線' }).click();
  await selectText('yomi.0', 'text', 21, 23);
  assert.equal(await field('yomi.0', 'text').evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)), '山が');
  await selectText('yomi.0', 'text', 21, 22);
  await screenshot(p, 'list-tools');
  await tools.getByRole('button', { name: 'ふりがな' }).click();
  await tools.getByRole('textbox', { name: 'ふりがな' }).fill('やま');
  assert.equal(await top('yomi.6'), still, 'Tools must not move the rows');
  await p.keyboard.press('Enter');
  await focused('yomi.0', 'text');
  assert.equal((await saved(p)).yomi[0].text, long.replace('湖', '［湖］').replace('山', '〔山／やま〕'));

  await row('yomi.7').getByRole('button', { name: '開いて編集' }).focus();
  await p.keyboard.press('Enter');
  assert.equal(await row('yomi.7').getByRole('button', { name: '閉じる' }).evaluate((el) => el === document.activeElement), true);
  await row('yomi.7').getByRole('button', { name: '下へ移動' }).click();
  assert.equal(await field('yomi.8', 'answer').inputValue(), paper.yomi[7].answer);
  await row('yomi.8').getByRole('button', { name: '別解を追加', includeHidden: true }).waitFor({ state: 'attached' });
  assert.equal(await p.locator('.question-row.open').count(), 1);
  const lower = await top('yomi.12');
  await row('yomi.12').hover();
  await row('yomi.12').getByRole('button', { name: '開いて編集' }).click();
  assert.equal(await p.locator('.question-row.open').count(), 1);
  assert(await top('yomi.12') <= lower);
  await button('元に戻す').click();
  await section('書き取り');
  await p.locator('.section-link').first().click();
  assert.equal(await p.locator('.question-row.open').count(), 0);

  const order = await answers();
  assert.deepEqual(order.slice(1), paper.yomi.slice(1, 20).map(({ answer }) => answer));
  const [from, to, height] = [await top('yomi.2'), await top('yomi.6'), (await row('yomi.2').boundingBox())!.height];
  await drag('yomi.2', 'yomi.6', false);
  assert.deepEqual(await p.locator('.up').evaluateAll((rows) => rows.map((el) => (el as HTMLElement).dataset.field)), ['yomi.3', 'yomi.4', 'yomi.5', 'yomi.6'], 'The rows it passed make room');
  await p.waitForFunction(({ to, height }) => {
    const above = document.querySelector('[data-field="yomi.6"]')!.getBoundingClientRect();
    return Math.abs(above.top - (to - height)) < 1 && Math.abs(document.querySelector('.slot')!.getBoundingClientRect().top - above.bottom) < 1;
  }, { to, height });
  await p.mouse.move(214, to - 60);
  assert(await top('yomi.2') > from + height, 'The lifted row follows the pointer');
  await screenshot(p, 'list-drag');
  await p.keyboard.press('Escape');
  await p.mouse.up();
  assert.equal(await p.locator('.slot, .up, .down').count(), 0);
  assert.deepEqual(await answers(), order, 'Escape cancels a drag');
  await drag('yomi.2', 'yomi.6');
  assert.deepEqual(await answers(), [...order.slice(0, 2), ...order.slice(3, 7), order[2], ...order.slice(7)]);
  await drag('yomi.6', 'yomi.2');
  assert.deepEqual(await answers(), order);

  await field('yomi.3', 'answer').fill('カナエ');
  await row('yomi.3').getByRole('button', { name: '警告1件を表示' }).click();
  await row('yomi.3').locator('.field-warnings').waitFor();
  await row('yomi.3').getByRole('button', { name: '閉じる' }).click();
  await p.locator('.check-button').click();
  await p.locator('.review-items .review-target').first().click();
  await p.locator('.question-row.open .field-warnings').waitFor();
  await field('yomi.3', 'answer').fill(paper.yomi[3].answer);

  await section('書き取り');
  await field('kaki.14', 'answer').scrollIntoViewIfNeeded();
  await p.locator('.group-heading').waitFor();
  const kaki = await answers();
  const start = kaki.indexOf(paper.kaki[14].answer);
  await drag('kaki.10', `kaki.${start + 1}`);
  assert.deepEqual((await answers()).slice(start - 1, start + 1), [kaki[10], kaki[start]], 'A dragged row does not split a group');
  await drag(`kaki.${start + 1}`, `kaki.${start + 2}`);
  assert.deepEqual((await answers()).slice(start, start + 3), [kaki[start], kaki[start + 2], kaki[start + 1]], 'Its own rows change places within it');
  await screenshot(p, 'list-kaki');

  await section('四字熟語');
  const words = () => p.locator('.question-row [name=word]').evaluateAll((fields) => fields.map((el) => (el as HTMLInputElement).value));
  const idioms = await words();
  await drag('yojiKaki.items.1', 'yojiKaki.items.8');
  assert.deepEqual(await words(), [idioms[0], ...idioms.slice(2, 5), idioms[1], ...idioms.slice(5)], 'A dragged idiom stays in its half');
  await button('問題用紙と同じ表示').first().click();
  assert.match(await row('yojiKaki.items.0').locator('.printed').innerText(), /^（１）..$/);
  await p.locator('.editor-tabs button').nth(1).click();
  assert.equal(await row('yojiImi.items.0').locator('.printed u').count(), 1);
  await fakeClipboard(p);
  await paste(field('yojiImi.items.1', 'reading'), 'よみ\nかな');
  await p.getByRole('dialog', { name: '一括入力' }).getByRole('button', { name: '2問を反映' }).click();
  assert.equal(await field('yojiImi.items.2', 'reading').inputValue(), 'かな');
  for (const width of [320, 390, 768, 1112, 1366]) {
    await p.setViewportSize({ width, height: 820 });
    assert(await p.locator('.question-list').evaluate((el) => el.scrollWidth <= el.clientWidth), `The list overflows at ${width}px`);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}px in the list view`);
  }

  for (const name of ['語選択', '熟字訓', '音読み・訓読み', '対義語', '故事']) {
    await section(name);
    assert(await p.locator('.form-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth), `${name} overflows sideways`);
    assert(await p.locator('.editor-heading h1').evaluate((el) => el.clientHeight < 45), `${name} wraps`);
  }
  await section('文章題');
  assert.equal(await button('一覧表示').count(), 0);

  await section('語選択');
  await field('goi.items.0', 'reading').fill('');
  await p.keyboard.press('Control+Enter');
  await focused('goi.items.0', 'reading');
  await p.reload();
  await ready(p);
  await focused('goi.items.0', 'reading');
  assert.equal(await button('一覧表示').getAttribute('aria-pressed'), 'true');
  await button('通常表示').click();
  await focused('goi.items.0', 'reading');
  assert.equal(await p.locator('.cells').count(), 0);
  await p.close();
  console.log('List view: switching in place, column keys, tools beside a selection, opening, dragging within bounds, warnings, paste and memory passed.');
}

async function resuming(p: Page) {
  track(p);
  const paper = structuredClone(referencePaper);
  paper.passages[0].body = Array.from({ length: 40 }, (_, i) => `第${i + 1}段落。庭に花が咲き、風が吹く。`).join('\n');
  await openReferenceDraft(p, paper);
  await ready(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const place = () => p.evaluate(() => {
    const el = document.activeElement as HTMLTextAreaElement;
    const view = document.querySelector('.viewport')!;
    return {
      heading: document.querySelector('.editor h1')!.textContent, tab: document.querySelector('.editor-tabs [aria-pressed=true]')?.textContent,
      field: el.closest<HTMLElement>('[data-field]')?.dataset.field, name: el.name, caret: el.selectionStart,
      scroll: Math.round(document.querySelector('.form-scroll')!.scrollTop), zoom: document.querySelector('.zoom-level')!.textContent,
      page: document.querySelector('.thumbnails [aria-current]')!.textContent,
      preview: [Math.round(view.scrollLeft / 4), Math.round(view.scrollTop / 4)],
    };
  });
  const settle = () => p.waitForTimeout(400);
  const same = async (before: Awaited<ReturnType<typeof place>>, how: string) => {
    await p.waitForFunction((zoom) => document.querySelector('.zoom-level')!.textContent === zoom, before.zoom);
    await settle();
    assert.deepEqual(await place(), before, how);
  };

  await p.locator('.section-link').filter({ hasText: '対義語' }).click();
  await p.locator('.editor-tabs button').nth(1).click();
  const answer = p.locator('[data-field="tairui.items.8"] [name=answer]');
  await answer.click();
  await answer.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 1));
  await p.locator('.form-scroll').evaluate((el) => el.scrollBy(0, 37));
  for (const _ of [1, 2, 3]) await button('拡大').click();
  await answer.focus();
  await p.locator('.viewport').evaluate((el) => el.scrollTo(410, 130));
  await settle();
  const first = await place();
  assert.deepEqual([first.field, first.caret, first.zoom, first.page], ['tairui.items.8', 1, '175%', '問題 2']);
  assert(first.scroll > 0 && first.preview[0] > 0);
  await p.reload();
  await ready(p);
  await same(first, 'A reload returns to the same place');
  await p.keyboard.type('々');
  assert.equal((await answer.inputValue())[1], '々');
  await p.keyboard.press('Control+z');
  await settle();
  const undone = await place();
  assert.deepEqual([undone.field, undone.name], ['tairui.items.8', 'answer']);
  await p.reload();
  await ready(p);
  await same(undone, 'So does one after an undo');
  await answer.blur();
  await answer.evaluate((el: HTMLInputElement) => { el.focus({ preventScroll: true }); el.setSelectionRange(1, 1); });
  await settle();

  await p.locator('.files-button').click();
  await button('新規作成').click();
  await p.waitForFunction(() => document.querySelector('.editor h1')!.textContent === '基本情報');
  assert.equal((await place()).zoom, '100%');
  await p.locator('.section-link').filter({ hasText: '書き取り' }).click();
  await p.locator('[data-field="kaki.12"] textarea').click();
  await settle();
  const second = await place();
  const other = p.locator('.draft > button:first-child:not([aria-current=true])');
  const swap = async () => {
    await p.locator('.files-button').click();
    await other.click();
    await ready(p);
  };
  await swap();
  await same(first, 'Each draft keeps its own place');
  await swap();
  await same(second, 'Each draft keeps its own place');
  await swap();

  await p.locator('.section-link').filter({ hasText: '文章題' }).click();
  await p.locator('[name=body]').evaluate((el: HTMLTextAreaElement) => { el.focus(); el.setSelectionRange(600, 600); });
  await p.locator('.form-scroll').evaluate((el) => el.scrollTo(0, 700));
  await settle();
  const deep = await place();
  assert.deepEqual([deep.name, deep.caret], ['body', 600]);
  assert(deep.scroll > 600);
  await p.reload();
  await ready(p);
  await same(deep, 'A long passage returns to the same line');

  const views = () => p.evaluate(() => Object.keys(localStorage).filter((key) => key.includes(':view:')).length);
  assert.equal(await views(), 2);
  await p.locator('.files-button').click();
  await p.locator('.draft').filter({ has: p.locator('button:not([aria-current=true]):first-child') }).getByRole('button', { name: '模試を削除' }).click();
  await button('削除').click();
  assert.equal(await views(), 1);
  await p.addInitScript(() => {
    const key = Object.keys(localStorage).find((key) => key.includes(':view:'))!;
    localStorage.setItem(key, '{"position":{"section":"goji","tab":9}}');
  });
  await p.reload();
  await ready(p);
  assert.equal((await place()).heading, '読み', 'An unusable record falls back to the first question');
  await p.close();
  console.log('Reloading and switching drafts returns to the question, caret, scroll and zoom of each.');
}

async function printedIdioms(p: Page) {
  track(p);
  await openReferenceDraft(p);
  await ready(p);
  await p.locator('.section-link').nth(3).click();
  const printed = p.locator('.printed');
  const toggles = p.getByRole('button', { name: '問題用紙と同じ表示', exact: true });
  const pressed = () => toggles.evaluateAll((all) => all.map((el) => el.getAttribute('aria-pressed')));
  assert.deepEqual(await pressed(), ['false', 'false']);
  assert.equal(await printed.count(), 0, 'Whole words are shown until asked otherwise');
  await toggles.first().click();
  assert.deepEqual(await pressed(), ['true', 'true']);
  const expected = referencePaper.yojiKaki.items.map((item, i) => {
    const { shown } = yojiBlank(item, i);
    const number = ['１', '２', '３', '４', '５', '６', '７', '８', '９', '１０'][i];
    return i < 5 ? `（${number}）${shown}` : `${shown}（${number}）`;
  });
  assert.deepEqual(await printed.allTextContents(), expected);
  await screenshot(p, 'printed-idioms');

  const row = p.locator('[data-field="yojiKaki.items.5"]');
  const word = row.locator('[name=word]');
  const ink = () => word.evaluate((el) => getComputedStyle(el).color);
  const hidden = 'rgba(0, 0, 0, 0)';
  assert.equal(await ink(), hidden);
  const font = (field: Locator) => field.evaluate((el) => {
    const { fontFamily, fontSize, fontWeight } = getComputedStyle(el);
    return { fontFamily, fontSize, fontWeight };
  });
  assert.deepEqual(await font(row.locator('.printed')), await font(word), 'The same type as the field');
  await word.click();
  assert.notEqual(await ink(), hidden);
  assert(!await row.locator('.printed').isVisible(), 'The whole word is shown while it is edited');
  assert.equal(await word.inputValue(), referencePaper.yojiKaki.items[5].word);
  await word.fill('深山幽谷／深山幽壑');
  await word.press('Enter');
  assert.equal(await row.locator('.printed').innerText(), '深山（６）');
  assert(await row.locator('.printed').isVisible());
  assert.equal(await ink(), hidden);
  await word.fill('');
  await word.press('Enter');
  assert.equal(await row.locator('.printed').count(), 0, 'An empty field keeps its hint');

  await p.reload();
  await ready(p);
  assert.deepEqual(await pressed(), ['true', 'true'], 'The choice is kept');
  assert.equal(await printed.count(), 9);
  await toggles.last().click();
  assert.deepEqual(await pressed(), ['false', 'false']);
  assert.equal(await printed.count(), 0);
  assert.notEqual(await ink(), hidden);
  await p.close();
  console.log('問1 shows each 四字熟語 as printed, the whole word while it is edited, once switched on.');
}

async function zooming(p: Page) {
  track(p);
  await openReferenceDraft(p);
  await ready(p);
  const sheet = p.locator('.paper');
  const level = async (text: string) => p.waitForFunction((text) => document.querySelector('.zoom-level')!.textContent === text, text);
  const at = { x: 1000, y: 380 };
  const spot = async () => {
    const box = (await sheet.boundingBox())!;
    return { x: (at.x - box.x) / box.width, y: (at.y - box.y) / box.height, width: box.width };
  };
  const steady = async (task: () => Promise<unknown>) => {
    const before = await spot();
    await task();
    await p.waitForFunction((width) => Math.abs(document.querySelector('.paper')!.getBoundingClientRect().width - width) > 1, before.width);
    const after = await spot();
    assert(Math.abs(after.x - before.x) * after.width < 2 && Math.abs(after.y - before.y) * after.width < 2,
      `The page slid while zooming: ${JSON.stringify({ before, after })}`);
  };
  const wheel = (by: number) => async () => {
    await p.keyboard.down('Control');
    await p.mouse.wheel(0, by);
    await p.keyboard.up('Control');
  };
  await p.mouse.move(at.x, at.y);
  await steady(() => p.mouse.dblclick(at.x, at.y));
  await level('200%');
  for (const by of [-100, -100, 100]) await steady(wheel(by));
  assert.equal(await p.evaluate(() => visualViewport!.scale), 1);
  await p.mouse.dblclick(at.x, at.y);
  await level('100%');
  await p.evaluate(() => (document.activeElement as HTMLElement).blur());
  await p.keyboard.press('+');
  await level('125%');
  await p.keyboard.press('-');
  await level('100%');
  await p.keyboard.press('+');
  await p.keyboard.press('0');
  await level('100%');
  await p.locator('[data-field="yomi.0"] [name=answer]').press('-');
  await level('100%');
  const size = p.locator('.print-type');
  const points = async () => Number((await size.innerText()).match(/[\d.]+/)![0]);
  const b4 = await points();
  await p.getByLabel('用紙サイズ').selectOption('A4');
  assert(await points() < b4);

  await p.getByRole('button', { name: 'プレビューを広げる' }).click();
  await p.mouse.move(700, 450);
  await p.locator('[data-hit="yomi.4"]').dblclick();
  await level('200%');
  await p.waitForTimeout(350);
  assert.equal(await p.locator('.preview.expanded').count(), 1, 'A double click does not leave the expanded preview');
  await p.locator('[data-hit="yomi.4"]').click();
  await p.locator('[data-field="yomi.4"] :focus').waitFor();
  await p.close();
  console.log('Zoom by wheel, double click and keys stays on the spot; the type size follows the paper size.');
}

async function resizing(p: Page) {
  track(p);
  await openReferenceDraft(p);
  await ready(p);
  const line = p.getByRole('separator', { name: '編集欄の幅' });
  const width = (selector: string) => p.locator(selector).evaluate((el) => el.getBoundingClientRect().width);
  const drag = async (by: number) => {
    const box = (await line.boundingBox())!;
    const x = box.x + box.width / 2;
    await p.mouse.move(x, 400);
    await p.mouse.down();
    // Firefox reports clientX=0 for synthetic moves outside the viewport.
    const target = Math.max(1, Math.min(x + by, p.viewportSize()!.width - 1));
    await p.mouse.move(target, 420, { steps: 8 });
    await p.mouse.up();
  };
  const original = await width('.editor');
  await drag(100);
  const wider = await width('.editor');
  assert(Math.abs(wider - original - 100) <= 1, `Dragging 100px moved the line ${wider - original}px`);
  await p.reload();
  await ready(p);
  assert.equal(await width('.editor'), wider);
  await line.press('ArrowLeft');
  assert.equal(await width('.editor'), wider - 24);

  await drag(2000);
  assert.equal(await width('.preview'), 440);
  await p.getByLabel('用紙サイズ').selectOption('A4');
  assert(await p.locator('.preview-heading').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await screenshot(p, 'narrow-preview');
  await drag(-2000);
  assert.equal(await width('.editor'), 382);

  const middle = () => p.evaluate(() => {
    const view = document.querySelector('.viewport')!.getBoundingClientRect();
    const paper = document.querySelector('.paper')!.getBoundingClientRect();
    return (view.left + view.width / 2 - paper.left) / paper.width;
  });
  await p.locator('.paper').dblclick({ position: { x: 600, y: 100 } });
  await p.waitForFunction(() => document.querySelector('.zoom-level')!.textContent === '200%');
  const before = await middle();
  assert(before > 0.6);
  await drag(150);
  assert(Math.abs(await middle() - before) < 0.01, 'Resizing slid the zoomed page');

  await line.dblclick();
  assert.equal(await width('.editor'), original);
  await p.reload();
  await ready(p);
  assert.equal(await width('.editor'), original);
  await p.close();
  console.log('Resizing by drag and arrows, its limits, reload and reset passed.');
}

async function assertMarksDoNotMoveText(p: Page) {
  const [numbered, plain] = await p.evaluate(() => {
    const mirror = document.querySelector('.passage-body .mirror')!;
    const places = () => {
      const nodes = document.createTreeWalker(mirror, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const found: number[] = [];
      while (nodes.nextNode()) for (let i = 0; i < nodes.currentNode.textContent!.length; i++) {
        range.setStart(nodes.currentNode, i);
        range.setEnd(nodes.currentNode, i + 1);
        const box = range.getBoundingClientRect();
        found.push(box.left, box.top);
      }
      return found;
    };
    const before = places();
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '.mirror * { all: unset !important; } .mirror *::before { content: none !important; }';
    const after = places();
    style.remove();
    return [before, after];
  });
  assert(numbered.length > 1000);
  assert.deepEqual(numbered, plain, `Marks move the text at ${p.viewportSize()!.width}px`);
}

async function spaceBudget(p: Page) {
  track(p);
  const paper = structuredClone(referencePaper);
  paper.passages = [{ body: '庭に花が咲く。'.repeat(80), source: '某「庭の記」' }, { body: '雪が降る。'.repeat(60), source: '某「雪の記」' }];
  await openReferenceDraft(p, paper);
  await ready(p);
  await p.locator('.section-link').last().click();
  const budget = p.locator('.space-budget');
  const body = p.locator('.passage-text textarea');
  const points = async () => Number((await p.locator('.print-type').innerText()).match(/[\d.]+/)![0]);
  const shows = (text: string) => budget.filter({ hasText: new RegExp(`^${text}$`) }).waitFor();
  const add = async (text: string) => {
    await body.evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    await p.keyboard.insertText(text);
  };
  await budget.filter({ hasText: 'で縮小' }).waitFor();
  const room = Number((await budget.innerText()).match(/\d+/)![0]);
  const fullSize = await points();
  await add('あ');
  await shows(`あと約${room - 1}字で縮小`);
  await add('あ'.repeat(room - 1));
  await shows('余裕なし');
  await ready(p);
  assert.equal(await points(), fullSize, 'The passages shrink before the room is used up');
  assert.equal(await budget.locator('.excess').count(), 0);
  await screenshot(p, 'budget-full');
  await add('あ'.repeat(12));
  await budget.filter({ hasText: '約12字超過' }).waitFor();
  await ready(p);
  assert(await points() < fullSize, 'The passages keep their size past the room');
  assert.equal(await budget.innerText(), `約12字超過（${(await points()).toFixed(1)} pt）`);
  assert.equal(await budget.locator('.excess').count(), 1);
  await screenshot(p, 'budget-over');
  await p.getByLabel('用紙サイズ').selectOption('A4');
  assert.equal(await budget.innerText(), `約12字超過（${(await points()).toFixed(1)} pt）`);
  await p.getByLabel('用紙サイズ').selectOption('B4');
  for (const width of [320, 360, 390, 768, 851, 930, 1152, 1366]) {
    await p.setViewportSize({ width, height: 740 });
    assert(await p.locator('.form-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth), `The space budget overflows at ${width}px`);
  }
  await body.press('Backspace');
  await budget.filter({ hasText: '約11字超過' }).waitFor();
  await p.locator('.article-tabs button').nth(1).click();
  await budget.filter({ hasText: '字超過' }).waitFor();
  assert.equal(await budget.locator('.space-bar i').nth(1).getAttribute('class'), 'here');
  await p.getByRole('button', { name: '文章を追加' }).click();
  await budget.locator('.here').waitFor();
  assert.equal(await budget.locator('.space-bar i:not(.excess)').count(), 3);
  await p.close();
  console.log('The space budget counts down to the size change, follows cuts, paper and passage, and fits narrow screens.');
}

async function passageEditing(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const paper = structuredClone(referencePaper);
  paper.passages = [
    { body: '庭のスミに梅が咲く。風がカオる。\n〔宿／やど〕に着く。', source: '某「庭の記」' },
    { body: '［雪｜ゆき］が【フ｜降】る。', source: '某「雪の記」' },
  ];
  await openReferenceDraft(p, paper);
  await ready(p);
  await p.locator('.section-link').last().click();
  const body = p.locator('[name=body]');
  const select = (word: string) => body.evaluate((el: HTMLTextAreaElement, word) => {
    el.focus();
    el.setSelectionRange(el.value.indexOf(word), el.value.indexOf(word) + word.length);
  }, word);
  const text = await body.inputValue();
  await select('スミ');
  await p.keyboard.press('Control+u');
  await p.locator('[name="answer.0"]:focus').waitFor();
  await p.keyboard.insertText('隅');
  await p.keyboard.press('Enter');
  await selected(p, 'body', '', text.indexOf('スミ') + 2);
  await select('梅');
  await p.keyboard.press('Control+i');
  await p.locator('[name="answer.1"]:focus').waitFor();
  await p.keyboard.insertText('うめ');
  await p.keyboard.press('Enter');
  await selected(p, 'body', '', text.indexOf('梅') + 1);
  await select('カオ');
  await p.keyboard.press('Control+u');
  await p.locator('[name="answer.2"]:focus').waitFor();
  await p.keyboard.insertText('薫');
  assert.equal(await p.locator('.passage-answer.active .passage-word').innerText(), 'カオ');
  assert.equal(await p.locator('.mirror .mark.active').innerText(), 'カオ');
  assert.deepEqual(await p.locator('.mirror .mark').evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.number)), ['1', 'ア', '2']);
  await p.locator('.passage-word').first().click();
  await selected(p, 'body', 'スミ');
  await p.locator('.mirror .mark').nth(1).scrollIntoViewIfNeeded();
  const mark = (await p.locator('.mirror .mark').nth(1).boundingBox())!;
  await p.mouse.move(mark.x + mark.width / 2, mark.y + mark.height / 2);
  await p.locator('.passage-answer.active').filter({ hasText: '梅' }).waitFor();
  await screenshot(p, 'passage-marks');

  await p.locator('.passage-body .ruby-list button').filter({ hasText: 'やど' }).click();
  await p.locator('.passage-body').getByRole('textbox', { name: 'ふりがな' }).fill('しゅく');
  await button('適用').click();
  await button('文章AとBを入れ替え').click();
  assert.equal(await p.locator('.article-tabs [aria-pressed=true]').innerText(), '文章B');
  const { passages } = await saved(p);
  assert.deepEqual(passages, [paper.passages[1],
    { body: '庭の【スミ｜隅】に［梅｜うめ］が咲く。風が【カオ｜薫】る。\n〔宿／しゅく〕に着く。', source: '某「庭の記」' }]);

  await body.fill('幕府は和宮の降嫁を奏請した。\n庭に〔薔薇／ばら〕が咲く。');
  const reading = p.locator('.reading-bar').getByRole('textbox', { name: '読み' });
  const states = () => p.locator('.passage-body .format-tools button').evaluateAll((all) => all.map((el) =>
    el.getAttribute('aria-pressed') === 'true' ? 'pressed' : el.classList.contains('live') ? 'live' : 'idle').join(' '));
  const shows = (wanted: string) => p.waitForFunction((wanted) =>
    [...document.querySelectorAll('.passage-body .format-tools button')].map((el) =>
      el.getAttribute('aria-pressed') === 'true' ? 'pressed' : el.classList.contains('live') ? 'live' : 'idle').join(' ') === wanted, wanted)
    .catch(async () => assert.fail(`Buttons are ${await states()}, not ${wanted}`));
  const caret = (at: number) => body.evaluate((el: HTMLTextAreaElement, at) => {
    el.focus();
    el.setSelectionRange(at, at);
  }, at);
  await caret(0);
  await shows('idle idle idle');
  await p.locator('.passage-body .tool-ruby').click();
  await p.locator('.reading-bar b').filter({ hasText: '幕府' }).waitFor();
  await p.keyboard.press('Escape');
  await caret('幕府は和宮の降嫁を奏請し'.length);
  await button('書き取り').click();
  await p.getByText('先に文字を選択してください。').waitFor();
  for (const [word, name] of [['降嫁を', '.tool-kaki'], ['の降嫁', '.tool-yomi'], ['奏請した', '.tool-ruby']]) {
    await select(word);
    await shows('idle idle idle');
    await p.locator('.passage-body ' + name).click();
    await p.getByText('漢字とひらがなが混ざっています。どちらか一方だけを選択してください。').waitFor();
    assert.equal(await p.locator('.reading-bar').count(), 0);
    assert.equal(await p.locator('.mirror .mark').count(), 0);
    await selected(p, 'body', word);
  }
  await select('降嫁');
  await shows('live live live');
  await screenshot(p, 'passage-selected');
  await button('書き取り').click();
  assert.equal(await p.locator('dialog').count(), 0);
  assert.equal(await p.locator('.asked span').innerText(), '降嫁');
  await p.keyboard.insertText('こ');
  await p.keyboard.press('Escape');
  await selected(p, 'body', '降嫁');
  await button('書き取り').click();
  assert.equal(await reading.inputValue(), '');
  assert(await reading.evaluate((el) => el === document.activeElement));
  assert(await button('適用').isDisabled());
  await reading.fill('kouka');
  assert(await button('適用').isDisabled());
  await reading.fill('こうか');
  await screenshot(p, 'passage-writing');
  await p.keyboard.press('Enter');
  await selected(p, 'body', '', '幕府は和宮のコウカ'.length);
  assert.equal(await body.inputValue(), '幕府は和宮のコウカを奏請した。\n庭に薔薇が咲く。');
  assert.equal(await p.locator('[name="answer.0"]').inputValue(), '降嫁');
  await caret('幕府は和宮のコ'.length);
  await shows('pressed live idle');
  await caret('幕府は和宮のコウカを奏請した。\n庭に薔'.length);
  await shows('live live pressed');
  await screenshot(p, 'passage-pressed');
  await p.locator('[name="answer.0"]').focus();
  await shows('idle idle idle');
  await select('奏請');
  await p.keyboard.press('Control+i');
  await p.locator('[name="answer.1"]:focus').waitFor();
  await p.keyboard.insertText('そうせい');
  await select('奏請');
  await p.keyboard.press('Control+u');
  assert.equal(await reading.inputValue(), 'そうせい');
  await p.locator('.reading-bar').getByText('今の傍線と答えは置き換わります。').waitFor();
  await screenshot(p, 'passage-replacing');
  await button('キャンセル').click();
  await selected(p, 'body', '奏請');
  await select('のコウカを');
  await p.keyboard.press('Control+i');
  await p.locator('.reading-bar .primary:focus').waitFor();
  assert.equal(await p.locator('.reading-bar input').count(), 0);
  await p.locator('[name="answer.1"]').click();
  await p.locator('.reading-bar').waitFor({ state: 'detached' });
  await select('薔薇');
  await p.keyboard.press('Control+u');
  assert.equal(await reading.inputValue(), 'ばら');
  await p.keyboard.press('Enter');
  await selected(p, 'body', '');
  assert.equal((await saved(p)).passages[1].body, '幕府は和宮の【コウカ｜降嫁】を［奏請｜そうせい］した。\n庭に【バラ｜薔薇】が咲く。');
  await button('元に戻す').click();
  assert.equal(await body.inputValue(), '幕府は和宮のコウカを奏請した。\n庭に薔薇が咲く。');

  await body.fill('窓をたたく雨。');
  await select('たた');
  await button('書き取り').click();
  await p.locator('[name="answer.0"]:focus').waitFor();
  assert.equal(await body.inputValue(), '窓をタタく雨。');
  await p.keyboard.insertText('叩');
  await p.keyboard.press('Enter');
  await selected(p, 'body', '', '窓をタタ'.length);
  assert.equal((await saved(p)).passages[1].body, '窓を【タタ｜叩】く雨。');

  await p.locator('.section-link').filter({ hasText: '書き取り' }).first().click();
  const row = p.locator('[data-field="kaki.0"]');
  const prompt = row.locator('textarea');
  await prompt.fill('窓をたたく雨。');
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 4));
  await p.keyboard.press('Control+u');
  await selected(p, 'text', '', '窓をタタ'.length);
  assert.equal(await row.locator('.mark').innerText(), 'タタ');
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 3));
  await row.locator('.tool-kaki[aria-pressed=true]').click();
  await p.getByText('カタカナが1か所だけのときは、自動で傍線が付きます。').waitFor();
  await prompt.fill('ガラス越しに降嫁の列を見た。');
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, 7));
  const height = await row.evaluate((el) => el.getBoundingClientRect().height);
  await p.keyboard.press('Control+u');
  assert.equal(await row.evaluate((el) => el.getBoundingClientRect().height), height, 'The reading bar moves the questions below');
  await row.getByRole('textbox', { name: '読み' }).fill('コウカ');
  for (const width of [320, 402, 851, 1366]) {
    await p.setViewportSize({ width, height: 740 });
    assert(await row.locator('.reading-bar').evaluate((el) => el.scrollWidth <= el.clientWidth && el.querySelector('input')!.clientWidth >= 58),
      `Reading bar overflows at ${width}px`);
  }
  await button('適用').click();
  await selected(p, 'text', '', 'ガラス越しにコウカ'.length);
  assert.equal(await row.locator('.mark').innerText(), 'コウカ');
  assert.equal(await row.locator('[name=answer]').inputValue(), '降嫁');
  assert.deepEqual((await saved(p)).kaki[0], { text: 'ガラス越しに【コウカ】の列を見た。', answer: '降嫁' });
  await p.locator('.section-link').last().click();
  await p.locator('.article-tabs button').nth(1).click();

  await body.fill('春のスミと梅の花がカオる夕べ。'.repeat(40));
  const scroll = p.locator('.form-scroll');
  await scroll.evaluate((el) => el.scrollTop = 0);
  await body.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 6));
  const ruby = (await p.locator('.passage-body .tool-ruby').boundingBox())!;
  await p.mouse.click(ruby.x + ruby.width / 2, ruby.y + ruby.height / 2);
  await p.locator('.reading-bar input:focus').waitFor();
  await p.keyboard.type('うめ');
  assert.equal(await scroll.evaluate((el) => el.scrollTop), 0, 'Opening the reading bar scrolls the passage');
  await p.keyboard.press('Escape');
  await selected(p, 'body', '梅');
  assert.equal(await scroll.evaluate((el) => el.scrollTop), 0, 'Closing the reading bar scrolls the passage');
  for (const word of ['スミ', '梅']) {
    await select(word);
    await p.keyboard.press(word === '梅' ? 'Control+i' : 'Control+u');
  }
  for (const width of [320, 361, 402, 768, 930, 1101, 1366]) {
    await p.setViewportSize({ width, height: 740 });
    await assertMarksDoNotMoveText(p);
  }
  await p.close();
  console.log('Passages: shortcuts, buttons that follow the selection, answer and back, kanji and hiragana to 書き取り, linked numbers, ruby chips, moving and exact overlay passed.');
}

async function finding(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const dialog = p.getByRole('dialog', { name: '問題を検索' });
  const query = dialog.getByRole('combobox');
  const paper = structuredClone(referencePaper);
  paper.yomi[4].text = '國の［宝｜たから］。';
  await openReferenceDraft(p, paper);
  await ready(p);
  const chosen = await p.locator('[data-field="yomi.4"] textarea').inputValue();
  await p.keyboard.press('Control+k');
  await query.fill('国の宝');
  await dialog.getByRole('option').filter({ hasText: '國の宝' }).waitFor();
  await screenshot(p, 'search');
  await p.keyboard.press('Enter');
  await selected(p, 'text', chosen.slice(0, 3));
  await p.keyboard.press('Control+f');
  assert.equal(await query.inputValue(), chosen.slice(0, 3));
  await query.fill('書き取り20');
  assert.equal(await dialog.getByRole('option').count(), 1);
  await p.keyboard.press('Enter');
  await p.locator('[data-field="kaki.19"] :focus').waitFor();
  await p.keyboard.press('Control+k');
  await query.fill('存在しない語');
  await dialog.getByText('見つかりませんでした').waitFor();
  await p.keyboard.press('Escape');

  await p.locator('.section-link').first().click();
  await p.locator('[data-field="yomi.19"] [name=answer]').press('Enter');
  await p.locator('.next-section:focus').waitFor();
  await p.keyboard.press('Enter');
  await p.locator('[data-field="yomi.20"] textarea:focus').waitFor();
  await p.locator('.next-section').click();
  assert.equal(await p.locator('.editor h1').innerText(), '書き取り');
  await p.locator('.section-link').last().click();
  await p.locator('.article-tabs button').nth(paper.passages.length - 1).click();
  await button('入力チェックを開く').click();
  await p.locator('dialog.review[open]').waitFor();
  await p.keyboard.press('Escape');

  await p.locator('.section-link').first().click();
  await p.locator('[data-field="yomi.2"] [name=answer]').fill('変更');
  await p.locator('.section-link').nth(4).click();
  await p.keyboard.press('Control+z');
  await p.locator('.toast').filter({ hasText: '読み　3番を元に戻しました' }).waitFor();
  assert.equal(await p.locator('[data-field="yomi.2"] [name=answer]').inputValue(), paper.yomi[2].answer);

  await p.locator('.section-link').nth(2).click();
  const choices = await p.locator('.choice-summary').innerText();
  await button('シャッフル').click();
  await p.locator('.section-link').first().click();
  await p.keyboard.press('Control+z');
  await p.locator('.toast').filter({ hasText: '語選択　選択肢の順番を元に戻しました' }).waitFor();
  assert.equal(await p.locator('.choice-summary').innerText(), choices);
  await p.locator('.section-link').first().click();

  await fakeClipboard(p);
  await button('表をコピー').click();
  await p.locator('.toast').filter({ hasText: '20問をコピー' }).waitFor();
  const table = (await p.locator('body').getAttribute('data-copied'))!;
  assert.equal(table.split('\n').length, 20);
  await paste(p.locator('[data-field="yomi.0"] textarea'), table);
  assert.equal(await p.locator('.paste-preview tbody tr').count(), 20);
  assert.equal(await p.locator('.paste-preview .replaced').count(), 0);
  await button('キャンセル').click();
  await paste(p.locator('[data-field="yomi.1"] [name=answer]'), 'いち\n\nさん');
  assert.equal(await p.getByLabel('開始列').inputValue(), '1');
  assert.equal(await p.locator('.paste-preview .replaced').count(), 2);
  await button('2問を反映').click();
  const now = await saved(p);
  assert.deepEqual(now.yomi.slice(1, 4), [{ ...paper.yomi[1], answer: 'いち' }, paper.yomi[2], { ...paper.yomi[3], answer: 'さん' }]);
  await p.close();
  console.log('Search, next section, undo across sections, table copy and column paste passed.');
}

async function dropping(p: Page) {
  track(p);
  const drag = (type: string, files: [name: string, text: string][]) => p.evaluate(({ type, files }) => {
    const dataTransfer = new DataTransfer();
    for (const [name, text] of files) dataTransfer.items.add(new File([text], name));
    return document.querySelector('.editor')!.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
  }, { type, files });
  const title = (text: string) => p.locator('.document-title').filter({ hasText: text }).waitFor();
  await openReferenceDraft(p);
  await ready(p);
  const dropped = structuredClone(referencePaper);
  dropped.meta.title = '落とした模試';
  const file: [string, string] = ['paper.json', serialize(dropped)];
  assert.equal(await drag('dragover', [file]), false);
  await p.locator('.drop-target').waitFor();
  await screenshot(p, 'drop');
  assert.equal(await drag('drop', [file]), false);
  await title('落とした模試');
  assert.equal(await p.locator('.drop-target').count(), 0);
  const refused = async (files: [string, string][], reason: RegExp) => {
    await drag('drop', files);
    assert.match(await p.getByRole('dialog', { name: '読み込みエラー' }).innerText(), reason);
    await p.keyboard.press('Escape');
    await title('落とした模試');
  };
  await refused([['paper.md', '# 試作\n\n## 熟字訓\n土産（みやげ）']], /模試のデータではない/);
  await refused([file, file], /1つずつ/);
  await p.locator('.check-button').click();
  await p.locator('dialog.review[open]').waitFor();
  assert.equal(await drag('drop', [['other.json', serialize(referencePaper)]]), false, 'The browser must not open a file dropped on a dialog');
  await p.keyboard.press('Escape');
  await title('落とした模試');
  assert.equal(await p.evaluate(() => {
    const event = new DragEvent('dragover', { dataTransfer: new DataTransfer(), bubbles: true, cancelable: true });
    return document.querySelector('textarea')!.dispatchEvent(event);
  }), true, 'Text can still be dragged within the page');

  await p.locator('.files-button').click();
  const current = p.locator('.draft').filter({ hasText: '落とした模試' });
  assert.match(await current.innerText(), /130 \/ 130問/);
  await current.getByRole('button', { name: '模試を削除' }).click();
  await p.getByRole('button', { name: '削除', exact: true }).click();
  await title(referencePaper.meta.title);
  await p.locator('.files-button').click();
  assert.equal(await p.locator('.draft').count(), 1);
  await p.getByRole('button', { name: '模試を削除' }).click();
  await p.getByRole('button', { name: '削除', exact: true }).click();
  await title('無題の模試');
  await p.reload();
  await ready(p);
  await p.close();
  console.log('Dropping a file, refusing others and deleting the open draft passed.');
}

async function keptPages(p: Page) {
  track(p);
  await openReferenceDraft(p);
  await ready(p);
  const pages = () => p.locator('.miniature img').evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
  const edited = async (task: () => Promise<void>) => {
    const before = await pages();
    await task();
    await p.locator('.viewport[aria-busy="true"]').waitFor();
    // Also decodes every image, so a page that is kept must not have been revoked.
    await ready(p);
    return (await pages()).map((src, i) => src !== before[i]);
  };
  const row = p.locator('[data-field="yomi.0"]');
  const { text, answer } = referencePaper.yomi[0];
  assert.deepEqual(await edited(() => row.locator('textarea').fill('新しい' + text.replace(/［(.+?)］/, '$1'))), [true, false, false]);
  assert.deepEqual(await edited(() => row.locator('[name=answer]').fill(answer + 'ん')), [false, false, true]);
  assert.deepEqual(await edited(() => p.keyboard.press('Control+z')), [false, false, true]);
  await p.locator('.thumbnails button').nth(1).click();
  await ready(p);
  await p.close();
  console.log('Only the pages an edit changes are drawn again.');
}

async function importFiles(p: Page, files: string[]) {
  track(p);
  await p.goto(url);
  await ready(p);
  for (const [index, file] of files.entries()) {
    const { paper, notices } = parseFile(readFileSync(file, 'utf8'));
    await p.locator('input[type=file]').setInputFiles(file);
    if (notices.length) {
      await p.getByRole('dialog', { name: '読み込み結果' }).waitFor();
      await p.keyboard.press('Escape');
    }
    await p.locator('.section-link').last().click();
    await ready(p);
    await screenshot(p, 'import-' + index);
    await p.getByRole('button', { name: 'ファイル', exact: true }).click();
    const json = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
    assert(serialize(paper) === json.data.toString(), 'Browser import changed the paper');
    await p.getByRole('button', { name: 'PDF出力' }).click();
    const zip = await download(p, p.locator('.export .primary'));
    const archive = Object.entries(unzipSync(zip.data));
    assert.equal(archive.length, 2);
    for (const [name, bytes] of archive) checkPdf(bytes, name.endsWith('標準解答.pdf') ? 1 : 2, 'B4');
    await p.keyboard.press('Escape');
  }
  console.log(files.length, 'local papers imported, saved unchanged and exported to ZIP.');
}

async function mobile(p: Page) {
  track(p);
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  await openReferenceDraft(p);
  await ready(p);
  await screenshot(p, 'mobile');
  await button('大問').click();
  await p.locator('.section-link').nth(8).click();
  await p.locator('.passage-answer input').first().fill('雄渾／雄健');
  await ready(p);
  await button('ダークモード').click();
  assert.equal(await button('ダークモード').getAttribute('aria-pressed'), 'true');
  await button('プレビュー').click();
  await p.waitForFunction(() => document.querySelector('.paper')!.clientWidth > 300);
  assert.equal(await p.locator('.paper img').getAttribute('alt'), '問題 2');
  await button('標準解答').click();
  await screenshot(p, 'mobile-key');
  await p.locator('[data-hit="yomi.20"]').click();
  await p.getByLabel('21番の問題文').waitFor();
  await button('PDF出力').click();
  checkPdf((await download(p, p.locator('.export-options button').last())).data, 1, 'B4');
  await p.keyboard.press('Escape');
  await p.getByLabel('21番の問題文').fill('國の［風］と髙。');
  await ready(p);
  await p.setViewportSize({ width: 320, height: 568 });
  await checkGuide(p);
  await button('大問').click();
  await p.locator('.check-button').click();
  await button('漢字 2').click();
  await screenshot(p, 'mobile-review');
  assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator('.review-items button').filter({ hasText: '髙' }).click();
  await p.locator('[data-field="yomi.20"] textarea:focus').waitFor();
  await screenshot(p, 'mobile-warnings');
  await button('大問').click();
  await p.locator('.section-link').nth(3).click();
  await button('並べ替え').click();
  await p.locator('.choice-print img').waitFor({ state: 'visible' });
  await ready(p);
  await screenshot(p, 'mobile-choices');
  assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight));
  const first = await p.locator('.choice-word').first().innerText();
  await button(first + 'を下へ').click();
  await button('適用').click();
  assert.equal(await p.locator('.choice-summary > span').nth(1).innerText(), first);
  for (const width of [320, 360, 390, 768, 930, 1152, 1366]) {
    await p.setViewportSize({ width, height: 740 });
    assert(await p.locator('.navigator nav').evaluate((el) => el.scrollWidth <= el.clientWidth), `The question strip overflows at ${width}px`);
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}px`);
  }
  console.log('Mobile editing, proof navigation, PDF download and responsive bounds passed.');
}

try {
  const browser = await { chromium, firefox, webkit }[engine].launch({ executablePath });
  console.log(engine, browser.version());
  try {
    const desk = { viewport: { width: 1366, height: 820 } };
    const files = process.argv.slice(2);
    const scenarios: [(p: Page) => Promise<void>, BrowserContextOptions?][] = [
      [desktop, { viewport: { width: 1440, height: 900 } }],
      [authoring, desk],
      [arrangeChoices, { viewport: { width: 1280, height: 800 } }],
      [jun1, desk],
      [editorialChecks, desk],
      [savedQuestions, desk],
      [appearance, desk],
      [publishedSample],
      [mobile, { viewport: { width: 390, height: 844 }, colorScheme: 'light', isMobile: engine !== 'firefox', hasTouch: true }],
      [drafts, { viewport: { width: 1280, height: 800 } }],
      [recovery, { viewport: { width: 1280, height: 800 } }],
      [proofreading, desk],
      [grouping, desk],
      [navigating, desk],
      [listing, desk],
      [resuming, desk],
      [printedIdioms, desk],
      [zooming, desk],
      [resizing, desk],
      [spaceBudget, desk],
      [passageEditing, desk],
      [finding, desk],
      [dropping, desk],
      [keptPages, desk],
      ...files.length ? [[(p: Page) => importFiles(p, files), desk] as [(p: Page) => Promise<void>, BrowserContextOptions]] : [],
    ];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let next = scenarios.shift(); next; next = scenarios.shift()) {
        const [scenario, options] = next;
        const context = await browser.newContext({ locale: 'ja-JP', ...options });
        await context.route('*://gc.zgo.at/count.js', (route) => route.abort());
        await scenario(await context.newPage()).catch((e: Error) => failures.push(`${scenario.name}: ${e.stack}`));
        await context.close();
      }
    }));
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
