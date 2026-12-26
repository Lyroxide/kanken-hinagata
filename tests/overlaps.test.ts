import { describe, expect, test } from 'vitest';
import { openFonts } from '../src/fonts/node.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { checkPaper, progress } from '../src/model/check.ts';
import { serialize } from '../src/model/file.ts';
import { inlineText } from '../src/model/inline.ts';
import { kanjiIn } from '../src/model/kanji.ts';
import { checkOverlaps, fixedKanji } from '../src/model/overlaps.ts';
import type { Place } from '../src/model/overlaps.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Paper } from '../src/model/paper.ts';
import { issuesByRef } from '../src/ui/issues.tsx';
import { referencePaper } from './reference.ts';

const select = (value: string, place: Place) => value.slice(place.start, place.end);

test('a reading can give away a different writing question, even across spelling variants and selectors', () => {
  const p = emptyPaper();
  const text = '〔宿／やど〕で［繋\u{e0100}留］する。';
  p.yomi[24] = { text, answer: 'けいりゅう' };
  p.kaki[3] = { text: '船をケイリュウする。', answer: '繫留' };
  const original = serialize(p);
  const problems = checkPaper(p).filter((issue) => issue.overlap);
  expect(problems).toHaveLength(1);
  const [issue] = problems;
  expect(issue.blocksPrint).toBeUndefined();
  expect(issue.level).toBe('warning');
  expect(issue.overlap!.kind).toBe('clue');
  const { places: [answer], mentions: [reading] } = issue.overlap!;
  expect(select(p.kaki[3].answer, answer)).toBe('繫留');
  expect(select(inlineText(text).text, reading)).toBe('繋\u{e0100}留');
  const byRow = issuesByRef(p, problems);
  expect(byRow.get('yomi.24')).toEqual([issue]);
  expect(byRow.get('kaki.3')).toEqual([issue]);
  expect(serialize(p)).toBe(original);
  expect(progress(p).kaki.done).toBe(1);
  p.yomi[24].text = '〔宿／やど〕で［枕］を買う。';
  expect(checkOverlaps(p)).toEqual([]);
});

test('readings alone, natural prose repetitions, a pair and in-answer alternatives are not duplicates', () => {
  const p = emptyPaper();
  p.onkun[0] = { jukugo: '貶議', kunWord: '貶める', on: 'へんぎ', kun: 'おとし' };
  p.yomi[0] = { text: '花が［燦燦］と。', answer: 'さんさん' };
  p.yomi[1] = { text: '花が［珊珊］と。', answer: 'さんさん' };
  p.kaki[0].answer = '錙銖／錙銖';
  p.kaki[1].answer = '堂々';
  p.kaki[2].answer = '凜々';
  p.kaki.splice(14, 4, ...referencePaper.kaki.slice(14, 18));
  expect(checkOverlaps(p)).toEqual([]);
  p.onkun[0].kunWord = '貶議';
  expect(checkOverlaps(p)).toEqual([]);
  p.onkun[1].jukugo = '貶斥';
  expect(checkOverlaps(p)).toMatchObject([{ kind: 'kanji', places: [{ ref: 'onkun.0' }, { ref: 'onkun.1' }] }]);
});

test('duplicate prompts compare the rendered wording and the sentence with its answer restored', () => {
  const p = emptyPaper();
  p.yomi[0] = { text: '〔夜／よる〕の［篝火］を眺める。', answer: 'かがりび' };
  p.koji[1] = { text: '夜の カガリビ を眺める！', answer: '篝火' };
  p.kaki[4] = { text: '夜の【カガリビ】を眺める。', answer: '篝火' };
  p.goi.items[0].meaning = '〔國／くに〕のこと。';
  p.yojiImi.items[2].meaning = '国 のこと';
  const questions = checkOverlaps(p).filter((w) => w.kind === 'question');
  expect(questions.some((w) => w.places.length === 3)).toBe(true);
  expect(questions.find((w) => w.places[0].field === 'meaning')?.places.map((at) => at.ref))
    .toEqual(['goi.items.0', 'yojiImi.items.2']);
});

test('a single marked sentence inside a longer passage can repeat a question via an alternate answer', () => {
  const p = emptyPaper();
  p.koji[0] = { text: '廃墟が【カイジン】に帰す。', answer: '灰塵／灰燼' };
  p.passages[0].body = '前文。〔廃墟／はいきょ〕が［灰燼｜かいじん］に帰す。次の［句｜く］。';
  const repeated = checkOverlaps(p).find((w) => w.kind === 'question')!;
  expect(repeated.places.map((at) => at.label)).toEqual(['故事 1番', '文章A 読みア']);
  expect(select(inlineText(p.passages[0].body).text, repeated.places[1])).toBe('廃墟が灰燼に帰す。');
});

test('the full word comes before partial clues, with the right span even after isolated matches', () => {
  const p = emptyPaper();
  p.kaki[0].answer = '憂憫';
  ['［憂］い。', '［憫］れむ。', '［憂慮］した。', '［憂憫］する。', '憫の後で〔憂／ゆう〕憫する。']
    .forEach((text, i) => p.yomi[i].text = text);
  const full = checkOverlaps(p).find((w) => w.message.includes('答え「憂憫」'))!;
  expect(full.places.map((at) => at.ref)).toEqual(['kaki.0']);
  expect(full.mentions.slice(0, 2).map((at) => at.ref)).toEqual(['yomi.3', 'yomi.4']);
  expect(select(inlineText(p.yomi[4].text).text, full.mentions[1])).toBe('憂憫');
});

test('every kanji in the message is marked, even where they are apart in the same text', () => {
  const p = emptyPaper();
  p.yomi[25].text = '嶺に錦の旗、［深山颪］に吹きなびかされる。';
  p.yojiImi.items[3].meaning = '文章を深く味わい、その妙を知ること。';
  p.passages[0].body = '友愛の深情を湛える。遠き山に登り、山を下る。';
  p.onkun[0].jukugo = '山河';
  p.onkun[0].kunWord = '深い';
  const spans = (place: Place) => [place, ...place.otherSpans ?? []].map(({ field, start, end }) => [field, start, end]);
  const twice = checkOverlaps(p).find((w) => w.message === '出題漢字「深」「山」が重複しています')!;
  expect(spans(twice.places[1])).toEqual([['kunWord', 0, 1], ['jukugo', 0, 1]]);
  p.onkun[0] = { ...p.onkun[0], jukugo: '', kunWord: '' };
  const [warning] = checkOverlaps(p);
  expect(warning.message).toBe('出題漢字「深」「山」が別の箇所にもあります');
  const { places: [question], mentions: [meaning, passage] } = warning;
  expect(spans(question)).toEqual([['text', 6, 8]]);
  expect(spans(meaning)).toEqual([['meaning', 3, 4]]);
  expect(spans(passage)).toEqual([['body', 3, 4], ['body', 12, 13]]);
});

test('unnumbered prose and distractors may give clues, but do not count as two tested targets', () => {
  const p = emptyPaper();
  p.yojiImi.dummies[0].word = '朝令暮改';
  p.yojiImi.dummies[1].word = '朝三暮四';
  p.goi.items[0].meaning = '朝の出来事。';
  p.yomi[0].text = '朝の［気配］。';
  expect(checkOverlaps(p)).toEqual([]);
  p.yomi[1].text = '［朝］を迎える。';
  expect(checkOverlaps(p)).toMatchObject([{ kind: 'kanji', message: expect.stringContaining('別の箇所') }]);
  p.kaki[0].answer = '暮';
  const clue = checkOverlaps(p).find((w) => w.kind === 'clue')!;
  expect(clue.mentions.map((at) => at.ref).sort()).toEqual(['yojiImi.dummies.0', 'yojiImi.dummies.1']);
});

test('no question-sheet warning treats the unprinted half of an idiom as a reading', () => {
  const p = emptyPaper();
  p.yojiKaki.items[0].word = '慷慨憤激';
  p.yojiImi.items[0] = { word: '春寒料峭', reading: 'りょうしょう', half: 'last', meaning: '' };
  p.yomi[0].text = '［春］の［憤］。';
  expect(checkOverlaps(p).filter((w) => w.kind === 'clue')).toEqual([]);
  p.koji[0].answer = '慷';
  const found = checkOverlaps(p);
  expect(found.some((w) => w.message.includes('「慷」が重複'))).toBe(true);
  expect(found.filter((w) => w.kind === 'clue')).toEqual([]);
});

test('each passage mark is independent even within one article, but its hidden key is never a visible hint', () => {
  const p = emptyPaper();
  p.passages = [
    { body: '【コウ｜鴻】と［雁｜かり］と【コウ｜鴻】。', source: '' },
    { body: '〔夕／ゆう〕に［鴻雁｜こうがん］を望む。', source: '' },
  ];
  const checks = checkOverlaps(p);
  const duplicate = checks.find((w) => w.kind === 'kanji' && w.message.includes('鴻'))!;
  expect(duplicate.places.map((place) => place.field)).toEqual(['answer.0', 'answer.2']);
  const clues = checks.filter((w) => w.kind === 'clue');
  expect(clues.map((w) => [...w.places, ...w.mentions].map((place) => place.label))).toEqual([
    ['文章A 書き取り1 答え', '文章B 読みイ'], ['文章A 書き取り2 答え', '文章B 読みイ'],
  ]);
  for (const clue of clues) expect(select(inlineText(p.passages[1].body).text, clue.mentions[0])).toBe('鴻');
  p.passages.pop();
  expect(checkOverlaps(p).filter((w) => w.kind === 'clue')).toEqual([]);
  p.passages[0].body += '鴻。';
  expect(checkOverlaps(p).filter((w) => w.kind === 'clue')).toHaveLength(2);
});

test('both writing halves, secondary answers, boxed distractors, definitions, author and credits are compared', () => {
  const p = emptyPaper();
  p.yojiKaki.items[0].word = '明鏡止水／名鏡止水';
  p.yojiKaki.items[5].word = '孤陋寡聞';
  p.yojiImi.dummies[1].word = '寡黙沈思';
  p.goi.items[0].meaning = '澄んだ鏡。';
  p.goi.items[1].answer = '揶揄／嘲弄';
  p.passages[0].source = '某「嘲笑」';
  p.tairui.items[3].answer = '野雉';
  p.meta.author = '雉田';
  const clues = checkOverlaps(p).filter((w) => w.kind === 'clue');
  expect(clues).toHaveLength(4);
  const sources = Object.fromEntries(clues.map(({ places: [answer], mentions }) => [answer.ref, mentions.map((at) => at.ref)]));
  expect(sources).toMatchObject({
    'yojiKaki.items.0': expect.arrayContaining(['goi.items.0']),
    'yojiKaki.items.5': ['yojiImi.dummies.1'],
    'goi.items.1': ['passages.0'],
    'tairui.items.3': ['meta.author'],
  });
  const late = clues.find((w) => w.places[0].ref === 'yojiKaki.items.5')!;
  expect(select(p.yojiKaki.items[5].word, late.places[0])).toBe('寡');
});

test('only printed idiom spellings can give a hint, including a clue in the same blanked idiom', () => {
  const p = emptyPaper();
  p.kaki[0].answer = '篝火';
  p.yojiImi.dummies[0].word = '孤陋寡聞／篝火孤陋';
  p.yojiKaki.items[0].word = '慷慨憤激／慷慨篝火';
  expect(checkOverlaps(p)).toEqual([]);
  p.yojiKaki.items[0].word = '以心伝心';
  const [clue] = checkOverlaps(p);
  expect(clue.kind).toBe('clue');
  expect([...clue.places, ...clue.mentions].map((at) => [at.start, at.end])).toEqual([[1, 2], [3, 4]]);
});

test.each([['𠮟', '叱'], ['雲', '𠮟'], ['葛\u{e0100}湯', '𠮟']])('a kanji in ruby selects the entire editable base %s', (base, ruby) => {
  const p = emptyPaper();
  p.yomi[1].text = `〔${base}／${ruby}〕を読む。`;
  p.kaki[0].answer = '叱';
  const link = checkOverlaps(p)[0].mentions.find((at) => at.label.includes('ふりがな'))!;
  expect(select(inlineText(p.yomi[1].text).text, link)).toBe(base);
});

test('a ruby clue to a reading is linked to the base, not to its hidden markup', () => {
  const p = emptyPaper();
  p.yomi[1] = { text: '［薔薇］が咲く。', answer: 'ばら' };
  p.goi.items[0].meaning = '〔薔薇／ばら〕の花。';
  const [clue] = checkOverlaps(p);
  expect(clue.message).toContain('ふりがな');
  expect(clue).toMatchObject({ places: [{ ref: 'yomi.1' }], mentions: [{ ref: 'goi.items.0' }] });
});

test('the fixed character list matches the two blank question pages and excludes key-only text', async () => {
  const p = emptyPaper();
  p.meta = { title: 'す', date: 'あ', edition: '', author: '', note: '' };
  const { questions } = layoutPaper(p, await openFonts());
  const fixed = questions.map((page) => {
    const text = page.items.flatMap((item) => item.kind === 'text' ? item.chars : []).join('');
    return new Set(Array.from(kanjiIn(text), (m) => m[0]));
  });
  expect(fixed).toEqual(fixedKanji.map((s) => new Set(s)));
  p.meta.title = 'あ標準解答';
  p.kaki[0].answer = '標準';
  expect(checkOverlaps(p)).toEqual([]);
  p.kaki[0].answer = '健勝';
  expect(checkOverlaps(p)[0].message).toContain('2枚目');
});

describe('the same choice twice in a box', () => {
  const repeated = (p: Paper) => checkOverlaps(p).filter((o) => o.kind === 'choice')
    .map(({ message, places }) => [message, ...places.map(({ ref, label }) => `${ref} ${label}`)]);

  test('is found between questions and added choices, however it is spelt', () => {
    const p = emptyPaper();
    p.goi.items[1].reading = 'さん';
    p.goi.dummies = ['サン', 'ざん', ' さん '];
    p.yojiKaki.items[0].reading = 'こう／きょう';
    p.yojiKaki.items[7].reading = 'こう';
    p.yojiImi.items[2].word = '國士無双';
    p.yojiImi.dummies[1] = { word: '国士無双', half: 'last' };
    p.tairui.items[4].reading = 'かんせい';
    p.tairui.items[5].reading = 'かんせい';
    expect(repeated(p)).toEqual([
      ['選択肢「さん」「サン」が重複しています', 'goi.items.1 語選択 2番', 'goi.dummies.0 語選択 追加1番', 'goi.dummies.2 語選択 追加3番'],
      ['選択肢「こう」が重複しています', 'yojiKaki.items.0 四字 問1・1番', 'yojiKaki.items.7 四字 問1・8番'],
      ['選択肢「國士無双」「国士無双」が重複しています', 'yojiImi.items.2 四字 問2・3番', 'yojiImi.dummies.1 四字 問2・追加2番'],
      ['選択肢「かんせい」が重複しています', 'tairui.items.4 対義語・類義語 5番', 'tairui.items.5 対義語・類義語 6番'],
    ]);
    const { places } = checkOverlaps(p).find((o) => o.kind === 'choice')!;
    expect(select(p.goi.dummies[2], places[2])).toBe('さん');
    expect(checkPaper(p).filter((x) => x.overlap?.kind === 'choice').every((x) => x.confirmKey && !x.blocksPrint)).toBe(true);
  });

  test('is not looked for in other boxes, blanks or readings that are not printed', () => {
    const p = emptyPaper();
    p.goi.items[0].reading = 'かんせい';
    p.yojiKaki.items[0].reading = 'かんせい';
    p.tairui.items[0].reading = 'かんせい';
    p.goi.items[1].reading = 'あん／いん';
    p.goi.dummies = ['いん', '', ''];
    p.tairui.items[1] = { word: '寒冷', answer: '温暖／暖和', reading: 'だん／だん' };
    expect(repeated(p)).toEqual([]);
    expect(repeated(referencePaper)).toEqual([]);
  });

  test('is found in 共通の漢字', () => {
    const p = emptyPaper('jun1');
    p.kyotsu!.items[0].reading = 'せい';
    p.kyotsu!.dummies[0] = 'せい';
    expect(repeated(p)).toEqual([['選択肢「せい」が重複しています', 'kyotsu.items.0 共通の漢字 1番', 'kyotsu.dummies.0 共通の漢字 追加1番']]);
  });
});
