import { expect, test } from 'vitest';
import { checkPaper } from '../src/model/check.ts';
import { importMarkdown, splitYojiReading } from '../src/model/markdown.ts';

const repeat = (n: number, line: string) => Array.from({ length: n }, () => line).join('\n');

const FULL = `# 第1回試作模試

## 音読み
${repeat(19, '朝の［湖水｜こすい］は静かだ。')}
〔凍／い〕てつく［厳寒｜げんかん？］の朝。

## 訓読み
縁側で猫が［眠｜ねむ］る。 → 眠る（ねむ・る）
${repeat(9, '古い門が［軋｜きし］む。 → 軋む（きし・む）')}

## 書き取り
月が【ノボ｜昇／登】る。 → 昇る（のぼる）
${repeat(17, '庭の【ハナゾノ｜花園】を歩く。')}

## 語選択
閑静（かんせい）：もの静かなこと。
${repeat(4, '精緻（せいち）：細かく行き届いていること。')}

## 四字熟語
春風駘蕩（しゅんぷうたいとう）
${repeat(4, '深山幽谷／深山幽壑（しんざんゆうこく／しんざんゆうがく）')}
${repeat(5, '深山幽谷／深山幽壑（しんざんゆうこく／しんざんゆうがく）')}

## 四字熟語の意味
${repeat(5, '晴耕雨読（せいこううどく）：気ままに暮らすこと。')}

## 熟字訓・当て字
土産（みやげ）
${repeat(9, '時雨（しぐれ）')}

## 音訓
清流（せいりゅう）、清い（きよ・い）
彫刻（ちょうこく）、彫る（ほ・る／え・る）
朝夕（ちょうせき）、朝（あさ／あした）
燃焼（ねんしょう）、燃える（もえる）
燃焼（ねんしょう）、燃える（も・える）

## 対義語
${repeat(5, '寒冷（かんれい）、温暖（おんだん）')}

## 類義語
${repeat(5, '永久、永遠／永劫（えいえん）')}

## 故事・成語・諺
${repeat(10, '【イシ｜石】の上にも三年。 → 石の上にも三年')}

## 文章題

### 庭の記
出典: 某「庭の記」

　庭の【スミ｜隅】に［梅｜うめ？］が咲く。

二つ目の段落。

### 無題

【カゼ｜風】が吹く。
`;

test('a complete paper arrives in its fields', () => {
  const { paper, notices } = importMarkdown(FULL);
  expect(paper.meta.title).toBe('第1回試作模試');
  expect(paper.yomi[19]).toEqual({ text: '〔凍／い〕てつく［厳寒］の朝。', answer: 'げんかん' });
  expect(paper.yomi[20]).toEqual({ text: '縁側で猫が［眠］る。', answer: 'ねむ' });
  expect(paper.kaki[0]).toEqual({ text: '月が【ノボ】る。', answer: '昇／登' });
  expect(paper.kaki[18]).toEqual({ text: '', answer: '' });
  expect(paper.goi.items[0]).toEqual({ meaning: 'もの静かなこと。', answer: '閑静', reading: 'かんせい' });
  expect(paper.yojiKaki.items[0]).toEqual({ word: '春風駘蕩', reading: 'しゅんぷう' });
  expect(paper.yojiKaki.items[4]).toEqual({ word: '深山幽谷／深山幽壑', reading: 'しんざん' });
  expect(paper.yojiKaki.items[5].reading).toBe('ゆうこく／ゆうがく');
  expect(paper.yojiImi.items[0]).toEqual({ meaning: '気ままに暮らすこと。', word: '晴耕雨読', half: 'last', reading: 'うどく' });
  expect(paper.jukujikun[0]).toEqual({ word: '土産', reading: 'みやげ' });
  expect(paper.onkun.map((o) => o.kun)).toEqual(['きよ', 'ほ／え', 'あさ／あした', 'も', 'も']);
  expect(paper.onkun[1]).toEqual({ jukugo: '彫刻', on: 'ちょうこく', kunWord: '彫る', kun: 'ほ／え' });
  expect(paper.tairui.items[0]).toEqual({ word: '寒冷', answer: '温暖', reading: 'おんだん' });
  expect(paper.tairui.items[5]).toEqual({ word: '永久', answer: '永遠／永劫', reading: 'えいえん' });
  expect(paper.koji[9]).toEqual({ text: '【イシ】の上にも三年。', answer: '石' });
  expect(paper.passages).toEqual([
    { body: '庭の【スミ｜隅】に［梅｜うめ］が咲く。\n二つ目の段落。', source: '某「庭の記」' },
    { body: '【カゼ｜風】が吹く。', source: '' },
  ]);
  expect(notices).toEqual([
    expect.stringContaining('19と20（国字）'),
    expect.stringContaining('すべて後ろの二字'),
    expect.stringContaining('ダミー'),
    expect.stringContaining('「無題」に出典がありません'),
    expect.stringContaining('音読みの20、文章題「庭の記」の「梅」'),
  ]);
  const checks = checkPaper(paper).filter((p) => p.section === 'yomi' || p.section === 'koji');
  expect(checks.filter((p) => !p.overlap)).toEqual([]);
  expect(checks.filter((p) => p.overlap?.kind === 'question').map((p) => p.overlap!.places.length))
    .toEqual([19, 9, 10]);
});

test('unreadable, missing and surplus lines are reported and keep the numbering', () => {
  const { paper, notices } = importMarkdown(`## 熟字訓\r\n土産\r\n時雨（しぐれ）\r\n\r\n## 対義語\r\n${repeat(6, '寒冷、温暖（おんだん）')}\r\n## 付録\r\nなにか`);
  expect(paper.jukujikun[0].word).toBe('');
  expect(paper.jukujikun[1].word).toBe('時雨');
  expect(paper.tairui.items[5].word).toBe('');
  const said = notices.join('\n');
  expect(said).toContain('熟字訓の1を読み取れませんでした：土産');
  expect(said).toContain('熟字訓が2問しかありません（本番は10問）');
  expect(said).toContain('対義語は5問までなので、6問目から後の1問を省きました');
  expect(said).toContain('「付録」という大問は取り込めない');
  expect(said).toMatch(/元のデータにない大問は空欄です：音読み、.*文章題/);
});

test('a file of passages alone', () => {
  const { paper } = importMarkdown('# 庭の記\n出典：某「庭の記」\n作成: 某\n\n庭の【スミ｜隅】。\n\n# 続き\n［梅｜うめ］。');
  expect(paper.meta.title).toBe('');
  expect(paper.passages).toEqual([{ body: '庭の【スミ｜隅】。', source: '某「庭の記」' }, { body: '［梅｜うめ］。', source: '' }]);
});

test('a reading that cannot be halved is left to the user', () => {
  const { paper, notices } = importMarkdown('## 四字熟語\n手前味噌（てまえみそ）');
  expect(paper.yojiKaki.items[0]).toEqual({ word: '手前味噌', reading: '' });
  expect(notices.join()).toContain('全体の読み：てまえみそ');
});

test('readings of 四字熟語 are cut between the second and third kanji', () => {
  const cases = [
    '意気軒昂 いき けんこう', '意気揚々 いき ようよう', '奇奇怪怪 きき かいかい', '一期一会 いちご いちえ', '四苦八苦 しく はっく',
    '晴耕雨読 せいこう うどく', '五里霧中 ごり むちゅう', '無為自然 むい しぜん', '不即不離 ふそく ふり', '自由自在 じゆう じざい',
    '粉骨砕身 ふんこつ さいしん', '徒手空拳 としゅ くうけん', '虎視眈眈 こし たんたん', '付和雷同 ふわ らいどう', '会者定離 えしゃ じょうり',
    '刎頸之交 ふんけい のまじわり', '井底之蛙 せいてい のあ',
  ];
  for (const line of cases) {
    const [word, first, last] = line.split(' ');
    expect(splitYojiReading(word, first + last), word).toEqual([first, last]);
  }
  expect(splitYojiReading('井底蛙鳴', 'せいていのあめい')).toEqual(['せいてい', 'あめい']);
  expect(splitYojiReading('手前味噌', 'てまえみそ')).toBeNull();
  expect(splitYojiReading('風', 'かぜ')).toBeNull();
});
