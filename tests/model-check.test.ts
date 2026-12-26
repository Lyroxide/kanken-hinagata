import { beforeEach, expect, test } from 'vitest';
import type { Fonts } from '../src/layout/display.ts';
import { checkPaper, progress } from '../src/model/check.ts';
import { COUNTS, emptyPaper } from '../src/model/paper.ts';
import type { Paper } from '../src/model/paper.ts';

const kana = (i: number) => 'あいうえおかきくけこさしすせそたちつてと'[i] + 'ん';

function completePaper(): Paper {
  const paper = emptyPaper();
  paper.meta.title = '第１回 試作模試';
  paper.yomi = paper.yomi.map(() => ({ text: '朝の［湖水］は静かだ。', answer: 'こすい' }));
  paper.kaki = paper.kaki.map(() => ({ text: '庭の【ハナゾノ】を歩く。', answer: '花園／華園' }));
  paper.koji = paper.koji.map(() => ({ text: 'イシの上にも三年。', answer: '石' }));
  paper.goi.items = paper.goi.items.map((_, i) => ({ meaning: 'もの静かなこと。', answer: '閑静', reading: kana(i) }));
  paper.goi.dummies = [kana(10), kana(11), kana(12)];
  paper.yojiKaki.items = paper.yojiKaki.items.map((_, i) => ({ word: '春風駘蕩', reading: kana(i) }));
  paper.yojiImi.items = paper.yojiImi.items.map((_, i) => ({ meaning: '穏やかなこと。', word: `春風駘${'一二三四五'[i]}`, half: 'last', reading: 'たいとう' }));
  paper.yojiImi.dummies = paper.yojiImi.dummies.map((_, i) => ({ word: `深山幽${'一二三'[i]}`, half: 'first' }));
  paper.jukujikun = paper.jukujikun.map(() => ({ word: '麺麭', reading: 'パン' }));
  paper.onkun = paper.onkun.map(() => ({ jukugo: '清流', on: 'せいりゅう', kunWord: '清い', kun: 'きよ' }));
  paper.tairui.items = paper.tairui.items.map((_, i) => ({ word: '寒冷', answer: '温暖', reading: kana(i) }));
  paper.passages = [
    { body: '庭の【スミ｜隅】。'.repeat(COUNTS.passageKaki), source: '某「庭の記」' },
    { body: '［梅｜うめ］の花。'.repeat(COUNTS.passageYomi), source: '某「庭の記」' },
  ];
  return paper;
}

let paper: Paper;
beforeEach(() => void (paper = completePaper()));
const fieldProblems = (fonts?: Fonts) => checkPaper(paper, fonts).filter((p) => !p.overlap && !p.misplaced);
const problems = (fonts?: Fonts) => fieldProblems(fonts).map((p) => `${p.level} ${p.ref} ${p.message}`);

test('a fully filled paper can still have editorial warnings without losing progress', () => {
  expect(fieldProblems()).toEqual([]);
  const checks = checkPaper(paper);
  expect(checks.some((p) => p.overlap?.kind === 'question' && p.overlap.places.length === 30)).toBe(true);
  expect(checks.every((p) => p.level === 'warning' && !p.blocksPrint)).toBe(true);
  expect(Object.values(progress(paper)).every(({ done, total }) => done === total)).toBe(true);
});

test('a blank paper has one problem per question, per set of dummies and per passage', () => {
  const found = checkPaper(emptyPaper());
  expect(found.every((p) => p.level === 'missing')).toBe(true);
  expect(new Set(found.map((p) => p.ref)).size).toBe(found.length);
  expect(found).toHaveLength(1 + 30 + 20 + (5 + 1) + (10 + 5 + 1) + 10 + 5 + 10 + 10 + 3);
  expect(found[0]).toEqual({ ref: 'meta.title', section: 'meta', level: 'missing', message: '模試の名前がまだ空欄です' });
  expect(found[1].message).toBe('1番がまだ空欄です');
  expect(progress(emptyPaper())).toEqual({
    meta: { done: 0, total: 1 },
    yomi: { done: 0, total: 30 },
    kaki: { done: 0, total: 20 },
    goi: { done: 0, total: 5 },
    yoji: { done: 0, total: 15 },
    jukujikun: { done: 0, total: 10 },
    onkun: { done: 0, total: 10 },
    tairui: { done: 0, total: 10 },
    koji: { done: 0, total: 10 },
    passages: { done: 0, total: 20 },
    hyogai: { done: 0, total: 0 },
    kyotsu: { done: 0, total: 0 },
    goji: { done: 0, total: 0 },
  });
});

test('sentences', () => {
  paper.yomi[0] = { text: '', answer: 'こすい' };
  paper.yomi[1] = { text: '朝の湖水。', answer: '' };
  paper.yomi[2] = { text: '［朝］の［湖水］。', answer: 'あさ／コスイ' };
  paper.kaki[3] = { text: '庭の［はなぞの］。', answer: 'はなぞの' };
  paper.koji[9] = { text: 'イシのウエにも三年。', answer: '石' };
  expect(problems()).toEqual([
    'missing yomi.0 1番の問題文がありません',
    'missing yomi.1 2番の答えがありません',
    'missing yomi.1 2番に傍線がありません。答えさせる部分を選んで、傍線を付けてください',
    'warning yomi.2 3番に傍線が2か所あります。1か所だけにしてください',
    'warning yomi.2 3番の答え「コスイ」にひらがな以外の文字があります',
    'warning kaki.3 4番の答え「はなぞの」に漢字がありません',
    'warning kaki.3 4番の傍線部「はなぞの」がカタカナではありません',
    'missing koji.9 10番に傍線がありません。答えさせる部分を選んで、傍線を付けてください',
  ]);
  expect(progress(paper).yomi).toEqual({ done: 28, total: 30 });
  expect(progress(paper).koji).toEqual({ done: 9, total: 10 });
});

test('written answers mixing kanji with anything else', () => {
  paper.kaki[0].answer = '花ぞの';
  paper.kaki[1].answer = '花園／ハナ園';
  paper.koji[2].answer = '石1';
  paper.goi.items[0].answer = '閑せい';
  paper.tairui.items[0].answer = '温（おん）暖';
  paper.passages[0].body = paper.passages[0].body.replace('隅', '隅っこ');
  expect(problems()).toEqual([
    'warning kaki.0 1番の答え「花ぞの」に漢字以外の文字があります',
    'warning kaki.1 2番の答え「ハナ園」に漢字以外の文字があります',
    'warning goi.items.0 1番の答え「閑せい」に漢字以外の文字があります',
    'warning tairui.items.0 1番の答え「温（おん）暖」に漢字以外の文字があります',
    'warning koji.2 3番の答え「石1」に漢字以外の文字があります',
    'warning passages.0 文章Aの書き取り1「スミ」の答え「隅っこ」に漢字以外の文字があります',
  ]);
  paper = completePaper();
  ['堂々', '尋（訊）', '横(汪)溢', '葛\u{e0100}', '𠮟責／叱責'].forEach((answer, i) => { paper.kaki[i].answer = answer; });
  expect(problems().filter((p) => p.includes('漢字以外'))).toEqual([]);
});

test('words and boxes', () => {
  paper.goi.items[1].reading = '';
  paper.goi.items[2].reading = 'あん／いん';
  paper.goi.dummies = ['サン', '', ' '];
  paper.yojiKaki.items[0].word = '春風駘';
  paper.yojiKaki.dummies = ['いん'];
  paper.yojiImi.dummies[0].word = '春風駘二';
  paper.yojiImi.items[4].reading = '駘蕩';
  paper.jukujikun[0].reading = '麺ぽう';
  paper.onkun[4].kun = '';
  paper.tairui.items[7].answer = 'おんだん';
  expect(problems()).toEqual([
    'missing goi.items.1 2番の読みがありません',
    'missing goi.dummies.1 答えにならない選択肢があと2つ空欄です',
    'warning goi.dummies.0 答えにならない選択肢の読み「サン」にひらがな以外の文字があります',
    'warning yojiKaki.items.0 問1の1番の「春風駘」が四文字ではありません',
    'warning yojiImi.items.4 問2の5番の読み「駘蕩」にひらがな以外の文字があります',
    'warning jukujikun.0 1番の読み「麺ぽう」にかな以外の文字があります',
    'missing onkun.4 オの訓読みがありません',
    'warning tairui.items.7 8番の答え「おんだん」に漢字がありません',
  ]);
  expect(checkPaper(paper).filter((p) => p.overlap?.kind === 'choice').map((p) => `${p.section} ${p.message}`)).toEqual([
    'goi 選択肢「あん」が重複しています',
    'yoji 選択肢「いん」が重複しています',
    'yoji 選択肢「春風駘二」が重複しています',
  ]);
  expect(progress(paper).goi).toEqual({ done: 4, total: 5 });
});

test('both words of an 音訓 question use the same kanji', () => {
  const pair = (jukugo: string, kunWord: string) => ({ jukugo, on: 'おん', kunWord, kun: 'くん' });
  paper.onkun = [pair('清流', '凋む'), pair('健勝', 'すぐれる'), pair('冬至／夏日', '至る'), pair('國語', '国'), pair('繋\u{e0100}留', '繫ぐ')];
  expect(problems().filter((p) => p.includes('共通'))).toEqual([
    'warning onkun.0 アの「清流」と「凋む」に共通の漢字がありません',
    'warning onkun.1 イの「健勝」と「すぐれる」に共通の漢字がありません',
    'warning onkun.2 ウの「夏日」と「至る」に共通の漢字がありません',
  ]);
  paper.onkun = [pair('冬至／夏至', '至る'), pair('侃々', '侃い'), pair('清流', ''), pair('', '清い'), pair('', '')];
  expect(problems().filter((p) => p.includes('共通'))).toEqual([]);
});

test('passages', () => {
  paper.passages[0] = { body: '【スミ】の【はな｜花】と【カゼ｜かぜ】。', source: '' };
  paper.passages[1].body += '［梅｜ウメ］';
  paper.passages.push({ body: '', source: '' }, { body: '', source: '某' });
  expect(problems()).toEqual([
    'warning passages.0 文章Aに出典（作者と作品名）がありません',
    'missing passages.0 文章Aの書き取り1「スミ」の答えがありません',
    'warning passages.0 文章Aの書き取り2「はな」がカタカナではありません',
    'warning passages.0 文章Aの書き取り3「カゼ」の答え「かぜ」に漢字がありません',
    'warning passages.1 文章Bの読みサ「梅」の答え「ウメ」にひらがな以外の文字があります',
    'missing passages.2 文章Cがまだ空欄です。使わないときは削除してください',
    'missing passages.3 文章Dの本文がありません',
    'missing passages.0 文章題の書き取りが3問あります（本番は10問）',
    'warning passages.0 文章題の読みが11問あります（本番は10問）',
  ]);
  expect(progress(paper).passages).toEqual({ done: 13, total: 21 });
});

test('characters no font has', () => {
  const fonts: Fonts = { resolve: (font, char) => ('𰻞☃'.includes(char) ? null : font), advance: () => 1 };
  expect(problems(fonts)).toEqual([]);
  paper.meta.author = '☃亭';
  paper.koji[0].text = 'イシの☃にも𰻞年☃。';
  expect(problems(fonts)).toEqual([
    'warning meta.author 「☃」は印刷できない文字です。ほかの字に替えてください',
    'warning koji.0 1番の問題文：配当外漢字「𰻞」にふりがな（ルビ）がありません',
    'warning koji.0 「☃」「𰻞」は印刷できない文字です。ほかの字に替えてください',
  ]);
  expect(checkPaper(paper, fonts).filter((p) => p.blocksPrint).map((p) => p.ref)).toEqual(['meta.author', 'koji.0']);
});

test('a broken answer annotation never prints its solution as part of the question', () => {
  paper.passages[0].body += '街の【スミ｜隅。';
  paper.yomi[3].text = '［梅］を〔例〕とする。';
  paper.goi.items[0].meaning = '【スミ｜隅。';
  paper.yojiImi.items[2].meaning = '［梅｜うめ。';
  expect(checkPaper(paper).filter((p) => p.blocksPrint).map((p) => p.ref))
    .toEqual(['goi.items.0', 'yojiImi.items.2', 'passages.0']);
});

test('inline answers are rejected in fields printed verbatim', () => {
  paper.jukujikun[0] = { word: '［海豚｜いるか］', reading: 'いるか' };
  paper.onkun[1].jukugo = '［健勝｜けんしょう］';
  paper.yojiImi.dummies[0].word = '【しんざんゆうこく｜深山幽谷】';
  paper.tairui.items[1].word = '【テン｜天】';
  expect(checkPaper(paper).filter((p) => p.blocksPrint).map((p) => p.ref))
    .toEqual(['yojiImi.dummies.0', 'jukujikun.0', 'onkun.1', 'tairui.items.1']);
  paper.onkun[1].kun = '';
  expect(progress(paper).onkun).toEqual({ done: 9, total: 10 });
});

test('unsupported ideographic variants are reported separately from missing letters', () => {
  const fonts: Fonts = { resolve: (font) => font, advance: () => 1, supportsVariant: () => false };
  paper.yomi[0].text = '［葛\u{e01ef}］の葉を摘む。';
  expect(fieldProblems(fonts)).toEqual([
    expect.objectContaining({ ref: 'yomi.0', level: 'warning', message: expect.stringContaining('異体字') }),
  ]);
});

test('answer separators alone never count as completed entries', () => {
  paper.yomi[0].answer = '／ / ';
  paper.onkun[0].kun = '／';
  paper.passages[0].body = paper.passages[0].body.replace('隅', '／');
  expect(progress(paper).yomi.done).toBe(29);
  expect(progress(paper).onkun.done).toBe(9);
  expect(progress(paper).passages.done).toBe(19);
});
test('flags alternatives that do not fit the printed half of a four-character idiom', () => {
  paper.yojiKaki.items[0].word = '一石二鳥／一挙両得';
  paper.yojiKaki.items[1].word = '明鏡止水／名鏡止水';
  paper.yojiKaki.items[5].word = '一石二鳥／一挙両得';
  paper.yojiKaki.items[6].word = '以心伝心／以心傳心';
  expect(checkPaper(paper).filter((p) => p.message.includes('二字が一致')).map((p) => p.ref))
    .toEqual(['yojiKaki.items.0', 'yojiKaki.items.5']);
});

test('rejects a broken embedded answer in the attribution as well as the body', () => {
  paper.passages[0].source = '［海豚｜いるか';
  expect(checkPaper(paper).find((p) => p.ref === 'passages.0')?.blocksPrint).toBe(true);
});
