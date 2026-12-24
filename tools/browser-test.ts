import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { chromium, firefox, webkit } from 'playwright-core';
import type { Locator, Page } from 'playwright-core';
import { preview } from 'vite';
import { sampleJun1Paper } from '../src/data/sample-jun1.ts';
import { samplePaper as sitePaper } from '../src/data/sample.ts';
import { referencePaper } from '../tests/reference.ts';
import { answerSheet } from '../src/model/answers.ts';
import { boxChoices } from '../src/model/choices.ts';
import { parseFile, saveName, serialize } from '../src/model/file.ts';
import { choiceBoxes } from '../src/model/paper.ts';
import type { ChoiceBox } from '../src/model/paper.ts';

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
  await guide.getByText('保存・再開・別の端末への移動', { exact: true }).click();
  await guide.getByText(/バックアップや端末の移動/).waitFor();
  assert.equal(await guide.getByRole('link', { name: 'らいろしぃ' }).getAttribute('href'), 'https://x.com/lyro_kanji');
  assert.equal(await guide.getByRole('link', { name: /うどん模試/ }).getAttribute('href'), 'https://note.com/umiushi_udon/n/n8f16b99da112');
  assert(await guide.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.keyboard.press('Escape');
  await guide.waitFor({ state: 'detached' });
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
  const first = p.locator('[data-field="yomi.0"]');
  const selected = async (name: string, value: string) => {
    await p.waitForFunction(({ name, value }) => {
      const el = document.activeElement;
      return (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.name === name &&
        el.value.slice(el.selectionStart!, el.selectionEnd!) === value;
    }, { name, value });
  };
  await openReferenceDraft(p);
  await ready(p);
  assert.equal(await p.locator('.overlap-warning').count(), 0);
  await first.locator('textarea').fill('');
  await first.locator('textarea').fill('〔宿／やど〕で［篝火］を焚く。');
  await first.locator('input').fill('かがりび');
  await ready(p);
  const inline = first.locator('.overlap-warning[data-kind="clue"]');
  assert.match(await inline.innerText(), /答え「篝火」/);
  assert.equal(await p.locator('.section-link .warning').count(), 2);
  await screenshot(p, 'live-clue');
  await inline.getByRole('button', { name: /書き取り 15番/ }).click();
  await selected('answer', '篝火');
  await p.locator('[data-field="kaki.14"] .related-fields button').filter({ hasText: '読み 1番' }).click();
  await selected('text', '篝火');
  await open();
  await button('ヒント 1').click();
  await review.getByRole('button', { name: /書き取り 15番/ }).click();
  await selected('answer', '篝火');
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
  many.kaki[14].answer = '憂憫';
  await upload(many);
  await open();
  const group = review.locator('.overlap-warning').filter({ hasText: '答え「憂憫」' });
  assert.match(await group.locator('.related-fields button').nth(1).innerText(), /読み 4番/);
  await group.locator('summary').press('Enter');
  await group.getByRole('button', { name: '読み 2番' }).click();
  await selected('text', '憫');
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
  await review.locator('[data-kind=question]').getByRole('button', { name: /読み 2番/ }).click();
  await selected('text', '朕、百姓を憂憫して早暮忘れず。');
  await p.setViewportSize({ width: 320, height: 568 });
  await button('大問').click();
  await open();
  await button('ヒント 1').click();
  await screenshot(p, 'mobile-overlaps');
  assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await review.getByRole('button', { name: '文章B' }).click();
  await selected('body', '篝火');
  await screenshot(p, 'mobile-selected');
  assert(await p.locator('.form-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await p.locator('.files-button').click();
  const result = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
  assert.deepEqual(JSON.parse(result.data.toString()), changed);
  await p.close();
  console.log('Live duplicate and clue checks, exact links, mobile passage scroll and nonblocking PDF/JSON passed.');
}

async function openReferenceDraft(p: Page) {
  await p.addInitScript((paper) => {
    const base = 'moshi-v1:/moshi/:';
    if (!localStorage.getItem(base + 'current')) {
      localStorage.setItem(base + 'draft:fixture', JSON.stringify(paper));
      localStorage.setItem(base + 'current', 'fixture');
    }
  }, referencePaper);
  await p.goto(url);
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
  await p.getByRole('dialog').getByRole('textbox', { name: 'ふりがな' }).fill('あきぞら');
  assert(await button('適用').isDisabled());
  await button('キャンセル').click();
  assert.equal(await row.locator('.mark').innerText(), '秋空');
  await prompt.selectText();
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 4));
  await row.getByRole('button', { name: 'ふりがな' }).click();
  await p.getByRole('dialog').getByRole('textbox', { name: 'ふりがな' }).fill('たか');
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
  await file.setInputFiles({ name: 'test.md', mimeType: 'text/markdown', buffer: Buffer.from('# テスト\n## 音読み\n［試験｜しけん］を受ける。') });
  await p.locator('dialog.messages, dialog .messages').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await answer.inputValue(), 'しけん');
  await file.setInputFiles({ name: 'passage.md', mimeType: 'text/markdown',
    buffer: Buffer.from('# 本文\n出典：作者「作品」\n［風｜かぜ］が吹く。') });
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
  const select = async (name: string, text: string, start?: number) => {
    await p.waitForFunction(({ name, text, start }) => {
      const el = document.activeElement;
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.name !== name) return false;
      return (start === undefined || el.selectionStart === start) &&
        el.value.slice(el.selectionStart!, el.selectionEnd!) === text;
    }, { name, text, start });
  };
  const applyRuby = async (where: Locator, reading: string) => {
    await where.getByRole('button', { name: 'ふりがな', exact: true }).click();
    await p.getByRole('dialog').getByRole('textbox', { name: 'ふりがな' }).fill(reading);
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
  await p.waitForFunction(() => [...document.fonts].some((font) => font.family === 'Moshi Print' && font.status === 'loaded'));
  if (cdp) {
    const rare = row.locator('.flagged');
    await rare.evaluate((el: HTMLElement) => el.style.fontFamily = '"Moshi Print"');
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const usesPrintFont = async (selector: string) => {
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      return fonts.some((font) => font.isCustomFont && font.glyphCount === 1);
    };
    assert(await usesPrintFont('.flagged'), 'Rare editor glyph missing');
    await screenshot(p, 'rare');
    await prompt.fill('［春］と鴎。');
    await ready(p);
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
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (value: string) => { document.body.dataset.copied = value; },
    } });
  });
  await button('標準字体「国」をコピー').click();
  await button('コピーしました').waitFor();
  assert.equal(await p.locator('body').getAttribute('data-copied'), '国');
  assert.equal(await prompt.inputValue(), '國の風と髙と髙。');
  await button('標準字体に変換').click();
  assert.deepEqual(await p.locator('.variant-row b').allInnerTexts(), ['國', '国']);
  await screenshot(p, 'convert');
  await button('1か所を変換').click();
  await select('text', '国', 0);
  assert.equal(await prompt.inputValue(), '国の風と髙と髙。');
  assert.equal(await row.locator('.mark').innerText(), '風');
  await button('元に戻す').click();
  await button('「國」を標準字体に変換').click();
  await button('キャンセル').click();
  assert.equal(await prompt.inputValue(), '國の風と髙と髙。');
  await p.locator('.check-button').click();
  await button('漢字 2').click();
  await p.locator('.review-items button').filter({ hasText: '髙' }).click();
  await select('text', '髙', '國の風と髙と'.length);
  await applyRuby(row, 'たか');
  assert.equal(await row.locator('.kanji-issue').count(), 1);
  await row.locator('.kanji-issue').click();
  await select('text', '國', 0);
  await prompt.selectText();
  const paste = async (text: string) => prompt.evaluate((el, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    // Firefox gives constructed ClipboardEvents an empty transfer even when clipboardData is supplied.
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    if (!event.clipboardData?.getData('text/plain')) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    if (el.dispatchEvent(event)) throw new Error('Full-field paste was not handled');
  }, text);
  await paste('［雪］が降る。');
  assert.equal(await row.locator('input').inputValue(), '');
  await button('元に戻す').click();

  await p.locator('.section-link').nth(2).click();
  const goi = p.locator('[data-field="goi.items.0"]');
  await goi.locator('[name=meaning]').fill('丂を含む。');
  await goi.locator('.kanji-issue').click();
  await select('meaning', '丂');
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
  await select('kun', referencePaper.onkun[0].kun);
  await p.locator('[data-field="onkun.0"] .answer-entry').last().getByRole('button', { name: '別解を追加' }).click();
  await p.keyboard.insertText('なお');
  assert.equal(await p.locator('[name=kun]').first().inputValue(), referencePaper.onkun[0].kun + '／なお');
  await button('元に戻す').click();
  await ready(p);
  await p.locator('[data-hit="passages.0"][data-answer="1"]').click();
  await select('answer.1', '仁恕');
  await p.locator('[name=source]').fill('髙橋「日本語」');
  await p.locator('.passage-editor .kanji-issue').click();
  await select('source', '髙');
  await applyRuby(p.locator('.passage-editor .prose-field'), 'たか');
  await p.locator('[name="answer.1"]').fill('仁恕／國');
  await p.locator('.passage-editor .kanji-issue').click();
  await select('answer.1', '國');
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
  const alternate = other.locator('.draft > button:first-child:not([aria-current=true])');
  await alternate.click();
  assert.equal(await other.locator(first).inputValue(), 'いち');
  await other.locator('.files-button').click();
  await alternate.click();
  assert.equal(await other.locator(first).inputValue(), 'another');
  const deleteOther = async () => {
    await other.locator('.files-button').click();
    await other.getByRole('button', { name: '模試を削除' }).click();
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
  const saved = async () => {
    await p.locator('.files-button').click();
    const { data } = await download(p, p.getByRole('button', { name: /編集データを保存/ }));
    return parseFile(data.toString()).paper;
  };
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

  await section('表外の読み');
  const row = p.locator('.question-row').first();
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
  assert.equal(await row.locator('.flagged').count(), 0, '一級 kanji are not flagged in 準一級');
  await screenshot(p, 'jun1-goji');
  const typed = await saved();
  assert.equal(typed.level, 'jun1');
  assert.deepEqual(typed.kyotsu!.items[0], { first: '空が（　）い。', second: '（　）葉の季節。', answer: '青', reading: 'せい' });
  assert.deepEqual(typed.goji![0], { text: '驟雨で堅康を損なう。', wrong: '堅', right: '健' });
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
  assert.deepEqual(await saved(), sampleJun1Paper);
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
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${width}px`);
  }
  console.log('Mobile editing, proof navigation, PDF download and responsive bounds passed.');
}

try {
  const browser = await { chromium, firefox, webkit }[engine].launch({ executablePath });
  console.log(engine, browser.version());
  try {
    await publishedSample(await browser.newPage({ locale: 'ja-JP' }));
    await editorialChecks(await browser.newPage({ viewport: { width: 1366, height: 820 }, locale: 'ja-JP' }));
    await desktop(await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' }));
    await authoring(await browser.newPage({ viewport: { width: 1366, height: 820 }, locale: 'ja-JP' }));
    await arrangeChoices(await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP' }));
    await jun1(await browser.newPage({ viewport: { width: 1366, height: 820 }, locale: 'ja-JP' }));
    await mobile(await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: engine !== 'firefox', hasTouch: true, locale: 'ja-JP' }));
    const shared = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP' });
    await drafts(await shared.newPage());
    await shared.close();
    await recovery(await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP' }));
    const files = process.argv.slice(2);
    if (files.length) await importFiles(await browser.newPage({ viewport: { width: 1366, height: 820 }, locale: 'ja-JP' }), files);
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
