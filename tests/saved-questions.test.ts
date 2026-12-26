import { expect, test } from 'vitest';
import { overlapProblem } from '../src/model/check.ts';
import { setConfirmed, unconfirmed } from '../src/model/confirm.ts';
import { inlineText } from '../src/model/inline.ts';
import { emptyPaper } from '../src/model/paper.ts';
import { indexSavedQuestions, savedOverlaps } from '../src/model/saved-questions.ts';
import { issuesByRef } from '../src/ui/issues.tsx';

test('reading questions require both the marked word and its reading, not the enclosing sentence', () => {
  const before = emptyPaper();
  before.meta.title = '第1回';
  before.yomi[3] = { text: '［今日］は晴れ。', answer: 'きょう' };
  const current = emptyPaper('jun1');
  current.yomi[0] = { text: '［今日］は晴れ。', answer: 'こんにち' };
  current.yomi[1] = { text: '［京］に向かう。', answer: 'きょう' };
  current.yomi[2] = { text: '〔明日／あす〕ではなく［今日］だ。', answer: 'きょう' };
  current.kaki[0] = { text: 'キョウは晴れ。', answer: '今日' };
  const result = savedOverlaps(current, indexSavedQuestions([before]));
  expect(result).toMatchObject([{
    kind: 'saved', message: expect.stringContaining('今日（きょう）'),
    places: [{ ref: 'yomi.2' }], saved: [{ ref: 'yomi.3', label: '第1回・読み 4番' }],
  }]);
  const [at] = result[0].places;
  expect(inlineText(current.yomi[2].text).text.slice(at.start, at.end)).toBe('今日');
});

test('writing compares the explicit or inferred kana with the complete spelling, including alternatives', () => {
  const before = emptyPaper();
  before.kaki[0] = { text: '【キョウ】は晴れ。', answer: '今日' };
  before.kaki[1] = { text: '【コク】を守る。', answer: '國／国' };
  const current = emptyPaper();
  current.kaki[0] = { text: 'コンニチに至る。', answer: '今日' };
  current.kaki[1] = { text: '【キョウ】に向かう。', answer: '京' };
  current.kaki[2] = { text: 'もうキョウだ。', answer: '今日' };
  current.kaki[3] = { text: '【ｺｸ】。', answer: '刻/国' };
  current.yomi[0] = { text: '［今日］だ。', answer: 'きょう' };
  const results = savedOverlaps(current, indexSavedQuestions([before]));
  expect(results).toMatchObject([
    { places: [{ ref: 'kaki.2', start: 2, end: 5 }], saved: [{ ref: 'kaki.0' }] },
    { places: [{ ref: 'kaki.3' }], saved: [{ ref: 'kaki.1' }] },
  ]);
  expect(results[1].message).not.toContain('刻');
});

test('incomplete or ambiguous rows and other sections never supply a match', () => {
  const before = emptyPaper('jun1');
  const reading = { text: '［今日］', answer: 'きょう' };
  const writing = { text: '【キョウ】', answer: '今日' };
  before.hyogai[0] = reading;
  before.koji[0] = writing;
  before.passages[0].body = '［今日｜きょう］と【キョウ｜今日】';
  before.yomi[0] = { ...reading, text: '今日' };
  before.yomi[1] = { ...reading, answer: ' ／ ' };
  before.kaki[0] = { ...writing, text: '【キョウ】と【アス】' };
  before.kaki[1] = { ...writing, answer: '' };
  expect(indexSavedQuestions([before]).size).toBe(0);
});

test('multiple exams and shared alternatives give one confirmable warning per current row', () => {
  const first = emptyPaper();
  first.yomi[0] = { text: '［明日］', answer: 'あした／あす' };
  const second = emptyPaper();
  second.yomi[1] = { text: 'また［明日］。', answer: 'アス' };
  const current = emptyPaper();
  current.yomi[0] = { text: '［明日］まで。', answer: 'あす/あした' };
  const index = indexSavedQuestions([first, second]);
  const problems = () => savedOverlaps(current, index).map(overlapProblem);
  const found = problems();
  expect(found).toMatchObject([{ overlap: { saved: [{ paper: first }, { paper: second }] } }]);
  expect([...issuesByRef(current, found).keys()]).toEqual(['yomi.0']);
  setConfirmed(current, found[0], true, found[0].overlap!.places[0]);
  expect(unconfirmed(current, problems())).toEqual([]);
  current.yomi[0].answer = 'あす';
  expect(unconfirmed(current, problems())).toHaveLength(1);
  expect(first.confirmed).toBeUndefined();
});
