import { expect, test } from 'vitest';
import { parseFile } from '../src/model/file.ts';
import { splitYojiReading } from '../src/model/markdown.ts';

test('dictionary tables sharing headings with mock papers do not open as empty drafts', () => {
  expect(() => parseFile('# 試\n## 四字熟語\n| 語 | 読み |\n| --- | --- |\n| 試行錯誤 | しこうさくご |\n## 訓読み\n該当なし'))
    .toThrow(/模試のデータではない/);
});

test('a partial paper with an unreadable first row keeps the following rows and their numbers', () => {
  const { paper, notices } = parseFile('## 音読み\n未記入\n［時計｜とけい］を見る。');
  expect(paper.yomi[1]).toEqual({ text: '［時計］を見る。', answer: 'とけい' });
  expect(notices.join()).toContain('音読みの1を読み取れませんでした');
  expect(parseFile('##  文章題\n### 日記\n書きかけの文。').paper.passages[0].body).toBe('書きかけの文。');
});

test('an independent ウ can otherwise be mistaken for the preceding long vowel', () => {
  expect(splitYojiReading('婉曲迂遠', 'えんきょくうえん')).toEqual(['えんきょく', 'うえん']);
  expect(splitYojiReading('凄風苦雨', 'せいふうくう')).toEqual(['せいふう', 'くう']);
  expect(splitYojiReading('子虚烏有', 'しきょうゆう')).toEqual(['しきょ', 'うゆう']);
  expect(splitYojiReading('密雲不雨', 'みつうんふう')).toEqual(['みつうん', 'ふう']);
});

test('a passage number copied into the preceding ruby is flagged without rewriting it', () => {
  const body = '〔川／かわ２〕【ハバ｜幅】と〔山／やま9〕【ミチ｜道】';
  const { paper, notices } = parseFile('# 一\n【オカ｜丘】\n# 二\n' + body);
  expect(paper.passages[1].body).toBe(body);
  const warnings = notices.filter((n) => n.includes('ルビ'));
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain('川');
  expect(warnings[0]).toContain('2');
});
