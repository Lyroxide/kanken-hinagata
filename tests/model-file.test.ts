import { expect, test } from 'vitest';
import { parseFile, pdfName, saveName, serialize } from '../src/model/file.ts';
import { emptyPaper } from '../src/model/paper.ts';

const titled = (title: string) => ({ ...emptyPaper(), meta: { ...emptyPaper().meta, title } });

test('a saved paper comes back as it was', () => {
  const paper = titled('第１回 試作模試');
  paper.kaki[0] = { text: '月が【ノボ】る。', answer: '昇／登' };
  paper.goi.dummies = ['かんせい', '', '', 'せいち'];
  paper.yojiImi.items[1].half = 'last';
  paper.yojiImi.seed = 7;
  paper.passages = [{ body: '一段落目。\n二段落目。', source: '某「庭の記」' }];
  expect(parseFile(serialize(paper))).toEqual({ paper, notices: [] });
});

test('fields that are missing are blank', () => {
  const { paper, notices } = parseFile('\uFEFF{"meta":{"title":"試作"},"yomi":[{"text":"［湖水］"}],"passages":[]}');
  const expected = titled('試作');
  expected.yomi[0].text = '［湖水］';
  expected.passages = [{ body: '', source: '' }];
  expect(paper).toEqual(expected);
  expect(notices).toEqual([]);
  expect(parseFile('{"meta":{}}').paper).toEqual(emptyPaper());
});

test('Windows line endings and inline answers are normalised once, before the first edit', () => {
  const { paper, notices } = parseFile(JSON.stringify({
    yomi: [{ text: '［明日｜あす］は晴れ。', answer: 'あした' }],
    kaki: [{ text: '【アメ｜雨】が降る。' }],
    passages: [{ body: '春の［風｜かぜ］。\r\n［明日｜あした］は【アメ｜雨】。\r［晴｜は］れる。' }],
  }));
  expect(notices).toHaveLength(1);
  expect(paper.yomi[0]).toEqual({ text: '［明日］は晴れ。', answer: 'あした' });
  expect(paper.kaki[0]).toEqual({ text: '【アメ】が降る。', answer: '雨' });
  expect(paper.passages[0].body).toBe('春の［風｜かぜ］。\n［明日｜あした］は【アメ｜雨】。\n［晴｜は］れる。');
  expect(parseFile(serialize(paper))).toEqual({ paper, notices: [] });
});

test('fields that are wrong or too many are dropped with a notice', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ text: String(i), answer: '', extra: 1 }));
  const { paper, notices } = parseFile(JSON.stringify({
    version: 9,
    meta: 'x',
    yomi: many,
    kaki: 'x',
    goi: { items: [{ meaning: 1, answer: '閑静' }], dummies: Array(30).fill('あ') },
    yojiImi: { items: [{ half: 'middle' }], dummies: [null], seed: 'x' },
    passages: many.map(({ text }) => ({ body: text })),
  }));
  expect(paper.version).toBe(1);
  expect(paper.meta).toEqual(emptyPaper().meta);
  expect(paper.yomi).toHaveLength(30);
  expect(paper.yomi[29]).toEqual({ text: '29', answer: '' });
  expect(paper.kaki).toEqual(emptyPaper().kaki);
  expect(paper.goi.items[0]).toEqual({ meaning: '', answer: '閑静', reading: '' });
  expect(paper.goi.dummies).toHaveLength(10);
  expect(paper.yojiImi).toEqual(emptyPaper().yojiImi);
  expect(paper.passages.map((p) => p.body)).toEqual(['0', '1', '2', '3', '4', '5']);
  expect(notices).toHaveLength(1);
});

test('confirmed warnings are kept with the paper', () => {
  const paper = { ...titled('試作'), confirmed: ['yomi.0 あ', 'kaki.1,yomi.0 い'] };
  expect(parseFile(serialize(paper))).toEqual({ paper, notices: [] });
  const { paper: read, notices } = parseFile('{"meta":{},"confirmed":["yomi.0 あ","yomi.0 あ",3]}');
  expect(read.confirmed).toEqual(['yomi.0 あ']);
  expect(notices).toHaveLength(1);
  expect(parseFile('{"meta":{},"confirmed":[]}')).toEqual({ paper: emptyPaper(), notices: [] });
});

test('anything else is refused with a message for the user', () => {
  for (const text of ['', '買い物の一覧', '# 試作\n\n## 熟字訓\n土産（みやげ）', '{"name":"other"}']) expect(() => parseFile(text), text).toThrow(/模試のデータではない|空です/);
  expect(() => parseFile('{"meta":')).toThrow(/壊れている/);
});

test('file names', () => {
  expect(pdfName(titled('第１回 試作模試'), 'questions')).toBe('第１回試作模試　問題.pdf');
  expect(pdfName(titled('第１回 試作模試'), 'answers')).toBe('第１回試作模試　標準解答.pdf');
  expect(saveName(titled(' ..Mock Exam　１/２: "春"\n'))).toBe('Mock Exam１／２：”春”.json');
  expect(saveName(titled(' . '))).toBe('漢検一級模試.json');
  expect(pdfName(emptyPaper(), 'answers')).toBe('漢検一級模試　標準解答.pdf');
  expect([...saveName(titled('𠮟'.repeat(300)))]).toHaveLength(65);
});
