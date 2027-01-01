import { describe, expect, it } from 'vitest';
import { sampleJun1Paper } from '../src/data/sample-jun1.ts';
import { referenceJun1Paper as reference, referencePaper } from './reference.ts';
import { openFonts } from '../src/fonts/node.ts';
import type { Page } from '../src/layout/display.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { answerSheet } from '../src/model/answers.ts';
import { checkPaper, progress } from '../src/model/check.ts';
import type { Section } from '../src/model/check.ts';
import { parseFile, pdfName, serialize } from '../src/model/file.ts';
import { inspectField, kanjiIn, levelOf } from '../src/model/kanji.ts';
import { checkOverlaps, fixedKanjiJun1 } from '../src/model/overlaps.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Jun1Paper } from '../src/model/paper.ts';
import { parseMarkup } from '../src/model/markup.ts';
import { fillRows, previewRows } from '../src/model/table.ts';
import { firstPosition, locate, pageFor, sectionsOf, tabsOf } from '../src/ui/sections.ts';

const fonts = await openFonts();
const runs = (page: Page) => page.items.filter((item) => item.kind === 'text');
const text = (page: Page) => runs(page).flatMap((run) => run.chars).join('');
const hits = (page: Page) => page.items.filter((item) => item.kind === 'hit');
const lay = (edit: (paper: Jun1Paper) => void) => {
  const paper = emptyPaper('jun1');
  edit(paper);
  return layoutPaper(paper, fonts);
};
function inside(page: Page, ref: string, answer?: number) {
  const area = hits(page).find((hit) => hit.ref === ref && (answer === undefined || hit.answer === answer))!;
  return runs(page).filter((r) => r.x > area.x && r.x < area.x + area.w && r.y > area.y && r.y < area.y + area.h);
}
const printed = (...args: Parameters<typeof inside>) =>
  inside(...args).filter((r) => r.dir === 'v').sort((a, b) => b.x - a.x || a.y - b.y);
const joined = (...args: Parameters<typeof printed>) => printed(...args).flatMap((r) => r.chars).join('');

describe('a 準一級 paper', () => {
  const sample = layoutPaper(reference, fonts);
  const pages = [...sample.questions, sample.answers];

  it('has a clean reference with 130 answers, each linked to its editor', () => {
    expect(checkPaper(reference, fonts)).toEqual([]);
    const counts = Object.entries(progress(reference)).filter(([name]) => name !== 'meta');
    expect(counts.reduce((sum, [, { done }]) => sum + done, 0)).toBe(130);
    const cells = hits(sample.answers).filter((hit) => !hit.ref.startsWith('meta.'));
    expect(cells).toHaveLength(130 + 5);
    expect(new Set(cells.map(({ ref, answer }) => `${ref}:${answer}`)).size).toBe(cells.length);
    for (const page of pages) {
      expect(page.overflow).toEqual([]);
      expect(text(page)).not.toContain('〓');
    }
  });

  it('keeps the editable sample printable and unchanged by saving', () => {
    expect(parseFile(serialize(sampleJun1Paper))).toEqual({ paper: sampleJun1Paper, notices: [] });
    expect(checkPaper(sampleJun1Paper, fonts).filter((p) => p.blocksPrint)).toEqual([]);
    const { questions, answers } = layoutPaper(sampleJun1Paper, fonts);
    expect([...questions, answers].flatMap((page) => page.clipped ?? [])).toEqual([]);
  });

  it('names the level on every page and prints no answer on the questions', () => {
    for (const page of pages) expect(text(page)).toContain('準１級');
    expect(pages.map(text).join('')).not.toContain('語選択');
    const questions = sample.questions.map(text).join('');
    const key = text(sample.answers);
    for (const answer of ['寡', '衷', '証', '朽', '鶏鳴', '軒昂', '聡明', '手拭']) {
      for (const char of answer) expect(key).toContain(char);
      expect(questions).not.toContain(answer);
    }
    expect(questions).not.toMatch(/[｜［］]/);
  });

  it('keeps the ten grids of the key at their measured B4 positions', () => {
    const key = layoutPaper(emptyPaper('jun1'), fonts).answers;
    const grids = key.items.filter((item) => item.kind === 'rect').filter((rect) => rect.w > 100)
      .map(({ x, y, w, h }) => [x, y, x + w, h]);
    const expected = [
      [146.4, 18.97, 883.55], [637.8, 138.06, 883.55], [367.7, 138.06, 613.4], [158.7, 138.06, 342.9],
      [146.4, 256.6, 883.55], [674.7, 375.19, 883.55], [256.9, 375.19, 625.5], [109.5, 375.19, 232.35],
      [515, 493.57, 883.55], [121.9, 493.57, 490.4], [674.8, 612.2, 859.04], [404.4, 612.2, 650.2],
    ];
    expect(grids).toHaveLength(expected.length);
    for (const [left, top, right] of expected) {
      expect(grids).toContainEqual([left, top, right, 95.4].map((pt) => expect.closeTo(pt, 0)));
    }
  });

  it('leaves 一級 as it was', () => {
    const { questions, answers } = layoutPaper(referencePaper, fonts);
    for (const page of [...questions, answers]) expect(text(page)).not.toContain('準１級');
    expect(checkPaper(referencePaper, fonts)).toEqual([]);
  });
});

describe('the questions only 準一級 has', () => {
  it('prints the number of the question in each blank of 共通の漢字, however it was typed', () => {
    const { questions: [page] } = lay((p) => {
      p.kyotsu.items[1] = { first: '空が（　）い。', second: '（2）葉の季節。', answer: '青', reading: 'せい' };
    });
    const { x, w } = hits(page).find((hit) => hit.ref === 'kyotsu.items.1')!;
    const cells = inside(page, 'kyotsu.items.1').filter((r) => Math.abs(r.x - x - w / 2) > 4).sort((a, b) => a.y - b.y);
    const column = (inside: (r: { x: number }) => boolean) => cells.filter(inside).flatMap((r) => r.chars).join('').trim();
    expect(column((r) => r.x > x + w / 2)).toBe('空が（2）い。');
    expect(column((r) => r.x < x + w / 2)).toBe('（2）葉の季節。');
    expect(page.items.filter((item) => item.kind === 'path' && item.stroke === 0.58).length).toBeGreaterThanOrEqual(5);
  });

  it('breaks a correction sentence after 16 characters and hangs its full stop', () => {
    const sentence = '春夏秋冬東西南北上下左右前後' + '山川草木花鳥風月日月星辰雲雨雪氷空海' + '。';
    const { questions: [, page] } = lay((p) => { p.goji[0].text = sentence; });
    const columns = printed(page, 'goji.0');
    const lines = [...new Set(columns.map((r) => Math.round(r.x)))]
      .map((x) => columns.filter((r) => Math.round(r.x) === x).flatMap((r) => r.chars).join(''));
    expect(lines).toEqual([sentence.slice(0, 16), sentence.slice(16)]);
    expect(page.overflow).toEqual([]);
  });

  it('keeps a longer correction sentence in two columns and reports one that cannot fit', () => {
    const { questions: [, page] } = lay((p) => {
      p.goji[0].text = '文'.repeat(37) + '。';
      p.goji[1].text = '文'.repeat(90);
    });
    expect(new Set(printed(page, 'goji.0').map((r) => Math.round(r.x))).size).toBe(2);
    expect(page.overflow).toContain('goji.1');
    expect(page.overflow).not.toContain('goji.0');
  });

  it('prints the wrong kanji over the right one, each linked to its own field', () => {
    const { answers } = lay((p) => { p.goji[2] = { text: '堅康を保つ。', wrong: '堅', right: '健／康' }; });
    expect(joined(answers, 'goji.2', 0)).toBe('堅');
    expect(joined(answers, 'goji.2', 1)).toBe('健康');
  });

  it('sets other forms in brackets smaller, in 準一級 only', () => {
    const edit = (p: { kaki: { answer: string }[] }) => { p.kaki[0].answer = '尋（訊）'; };
    const sizes = (page: Page) => printed(page, 'kaki.0').flatMap((r) => r.chars.map((char) => [char, r.size] as const));
    const find = (page: Page, char: string) => sizes(page).find(([c]) => c === char)![1];
    const { answers } = lay(edit);
    expect(find(answers, '訊')).toBeLessThan(find(answers, '尋') * 0.9);
    const first = emptyPaper();
    edit(first);
    const other = layoutPaper(first, fonts).answers;
    expect(find(other, '訊')).toBe(find(other, '尋'));
  });

  it('draws braces up to question 20, which 一級 stops at 18', () => {
    const edit = (p: { kaki: { text: string }[] }) => p.kaki.slice(18).forEach((q) => { q.text = '【コウカ】の例。'; });
    const first = emptyPaper();
    edit(first);
    const braces = (page: Page, top: number) => page.items.filter((item) => item.kind === 'path' && item.stroke === 0.58
      && Number(item.d[0][2]) > top).length;
    const blank = layoutPaper(emptyPaper('jun1'), fonts).questions[0];
    expect(braces(lay(edit).questions[0], 0)).toBe(braces(blank, 0) + 1);
    expect(braces(layoutPaper(first, fonts).questions[0], 0)).toBe(0);
  });
});

describe('checks of 準一級', () => {
  const messages = (edit: (paper: Jun1Paper) => void) => {
    const paper = structuredClone(reference);
    edit(paper);
    return checkPaper(paper, fonts).map((p) => `${p.ref} ${p.message}`);
  };

  it('counts every question of a blank paper', () => {
    const counts = progress(emptyPaper('jun1'));
    expect(counts).toMatchObject({
      hyogai: { done: 0, total: 10 }, kyotsu: { done: 0, total: 5 }, goji: { done: 0, total: 5 },
      goi: { done: 0, total: 0 }, jukujikun: { done: 0, total: 0 }, passages: { done: 0, total: 15 },
    });
    expect(Object.values(counts).reduce((sum, { total }) => sum + total, 0)).toBe(131);
    expect(checkPaper(emptyPaper('jun1')).every((p) => p.level === 'missing')).toBe(true);
  });

  it('wants 常用漢字 where the paper asks for them', () => {
    expect(messages((p) => { p.hyogai[0] = { text: '［俄］に曇る。', answer: 'にわか' }; }).join())
      .toContain('hyogai.0 1番の「俄」は常用漢字ではありません');
    expect(messages((p) => { p.kyotsu.items[0].answer = '禽'; }).join()).toContain('常用漢字ではありません');
    expect(messages((p) => { p.kyotsu.items[0].answer = '寡聞'; }).join()).toContain('漢字一字ではありません');
    expect(messages((p) => { p.kyotsu.items[0].second = '空欄のない文。'; }).join()).toContain('二つ目の文に空欄（　）がありません');
  });

  it('finds the wrong kanji of a correction exactly once in its sentence', () => {
    expect(messages((p) => { p.goji[0].wrong = '傷'; }).join()).toContain('誤字「傷」が問題文にありません');
    expect(messages((p) => { p.goji[0].text += '障'; }).join()).toContain('誤字「障」が問題文に2か所あります');
    expect(messages((p) => { p.goji[0].right = '障'; }).join()).toContain('誤字と正しい漢字が同じです');
  });

  it('counts 一級 kanji as assigned, and wants furigana on any other kanji only once', () => {
    const chars = (value: string, field: string, jun1 = true) => inspectField(value, field, jun1).map((i) => i.char);
    expect(levelOf('驟')).toBe('1');
    expect(chars('驟雨が降る。', 'text')).toEqual([]);
    expect(chars('漱石', 'source')).toEqual([]);
    expect(chars('漱', 'answer')).toEqual([]);
    expect(chars('灌（髙）', 'answer')).toEqual(['髙']);
    expect(chars('髙が鳴る。', 'text')).toEqual(['髙']);
    expect(chars('〔髙／たか〕と髙。', 'text')).toEqual([]);
    expect(chars('〔髙／たか〕と髙。', 'text', false)).toEqual(['髙']);
  });

  it('warns of 一級 kanji that are read or written, but not of those in the text around them', () => {
    const found = (edit: (paper: Jun1Paper) => void) => {
      const paper = structuredClone(reference);
      edit(paper);
      return checkPaper(paper, fonts).filter((p) => p.kanji?.kind === 'level1');
    };
    const tested = found((p) => {
      p.yomi[0] = { text: '驟雨の［驟雨］だ。', answer: 'しゅうう' };
      p.onkun[1].kunWord = '驟い';
      p.kaki[2].answer = '集雨／驟雨';
      p.goji[0].right = '驟';
      p.yojiKaki.items[0].word = '驟雨定規';
      p.yojiImi.items[0] = { ...p.yojiImi.items[0], word: '安車驟雨', half: 'last' };
      p.tairui.items[0].answer = '驟雨';
      p.koji[0].answer = '驟驟';
      p.passages[0].body = '驟雨と〔驟／しゅう〕と［驟雨｜しゅうう］と【シュウウ｜驟雨】。';
    });
    expect(tested.map(({ ref, answer, kanji }) => [ref, answer, kanji!.field, kanji!.start])).toEqual([
      ['yomi.0', undefined, 'text', 3], ['onkun.1', undefined, 'kunWord', 0], ['kaki.2', undefined, 'answer', 3],
      ['goji.0', undefined, 'right', 0], ['yojiKaki.items.0', undefined, 'word', 0], ['yojiImi.items.0', undefined, 'word', 2],
      ['tairui.items.0', undefined, 'answer', 0], ['koji.0', undefined, 'answer', 0],
      ['passages.0', 0, 'body', 5], ['passages.0', 1, 'answer.1', 0],
    ]);
    expect(tested[0].message).toBe('1番の「驟雨」の「驟」は一級配当漢字です（準一級の出題範囲外）');
    expect(tested[3].message).toBe('1番の「驟」は一級配当漢字です（準一級の出題範囲外）');
    expect(tested.every((p) => p.level === 'warning' && !p.blocksPrint && p.confirmKey)).toBe(true);

    expect(found((p) => {
      p.yomi[0].text = '驟雨の［碩学］だ。';
      p.goji[0].text += '驟雨';
      p.kyotsu.items[0].first += '驟雨';
      p.yojiKaki.items[0].word = '杓子驟雨';
      p.yojiImi.items[0] = { ...p.yojiImi.items[0], word: '驟雨蒲輪', half: 'last', meaning: '驟雨のこと。' };
      p.yojiImi.dummies[0].word = '驟雨帯礪';
      p.tairui.items[0].word = '驟雨';
      p.passages[0].body += '驟雨。';
      p.meta.title = '驟雨模試';
    })).toEqual([]);
    const first = emptyPaper();
    first.kaki[0].answer = '驟雨';
    expect(checkPaper(first, fonts).filter((p) => p.kanji)).toEqual([]);
  });

  it('uses the kanji really printed on its blank pages as the fixed text', () => {
    const paper = emptyPaper('jun1');
    paper.meta = { title: 'す', date: 'あ', edition: '', author: '', note: '' };
    const fixed = layoutPaper(paper, fonts).questions.map((page) => new Set(Array.from(kanjiIn(text(page)), (m) => m[0])));
    expect(fixed).toEqual(fixedKanjiJun1.map((s) => new Set(s)));
    paper.kaki[0].answer = '諺';
    expect(checkOverlaps(paper)[0].message).toContain('「諺」が問題用紙にもあります（2枚目の固定文を含む）');
  });

  it('ignores a common 常用漢字 elsewhere but not a repeated 準一級 one', () => {
    const paper = emptyPaper('jun1');
    paper.yomi[0] = { text: '［碩学］の話。', answer: 'せきがく' };
    paper.yomi[1] = { text: '学生が語る。［蕪雑］な文。', answer: 'ぶざつ' };
    expect(checkOverlaps(paper)).toEqual([]);
    paper.yomi[2] = { text: '［碩儒］を招く。', answer: 'せきじゅ' };
    expect(checkOverlaps(paper).map((o) => o.message)).toEqual(['出題漢字「碩」が重複しています']);
  });

  it('has a reference that asks what the level asks', () => {
    const target = (source: string) => parseMarkup(source).find((s) => s.kind === 'mark')!.text;
    for (const q of reference.yomi) expect([...target(q.text)].some((c) => levelOf(c) === 'jun1'), q.text).toBe(true);
    for (const q of reference.hyogai) expect(levelOf(target(q.text)), q.text).toBe('jouyou');
  });
});

describe('files and tables of 準一級', () => {
  it('saves its level, and a 一級 file still opens as 一級', () => {
    expect(parseFile(serialize(emptyPaper('jun1')))).toEqual({ paper: emptyPaper('jun1'), notices: [] });
    const old = JSON.parse(serialize(emptyPaper()));
    expect(old).not.toHaveProperty('level');
    expect(parseFile(JSON.stringify(old)).paper).toEqual(emptyPaper());
    expect(pdfName(emptyPaper('jun1'), 'questions')).toBe('漢検準一級模試　問題.pdf');
  });

  it('keeps extra choices and their order', () => {
    const paper = emptyPaper('jun1');
    paper.kyotsu.dummies = ['あ', 'い', 'う', 'え'];
    paper.kyotsu.order = ['kyotsu.dummies.3', 'kyotsu.items.0'];
    expect(parseFile(serialize(paper)).paper).toEqual(paper);
  });

  it('pastes rows, taking ［誤｜正］ out of a correction', () => {
    const paper = structuredClone(reference);
    expect(previewRows(paper, 'goji', 0, [['［堅｜健］康を保つ。']])).toEqual([['堅康を保つ。', '堅', '健']]);
    expect(previewRows(paper, 'goji', 0, [['堅康を保つ。', '堅', '健']])).toEqual([['堅康を保つ。', '堅', '健']]);
    expect(previewRows(paper, 'goji', 0, [['新しい文。']])).toEqual([['新しい文。', '', '']]);
    const { text: same, wrong, right } = reference.goji[0];
    expect(previewRows(paper, 'goji', 0, [[same]])).toEqual([[same, wrong, right]]);
    const row = ['空が（　）い。', '（　）葉の季節。', '青', 'せい'];
    fillRows(paper, 'kyotsu', 4, [row, row]);
    expect(paper.kyotsu.items).toHaveLength(5);
    expect(paper.kyotsu.items[4]).toEqual({ first: row[0], second: row[1], answer: '青', reading: 'せい' });
    expect(previewRows(paper, 'hyogai', 0, [['［直｜ただ］ちに行く。']])).toEqual([['［直］ちに行く。', 'ただ']]);
  });

  it('gives the key two rows of corrections', () => {
    const { goji, kyotsu, hyogai, passageKaki } = answerSheet(reference);
    expect(goji.wrong).toHaveLength(5);
    expect(goji.right[0]).toEqual([reference.goji[0].right]);
    expect([kyotsu.length, hyogai.length, passageKaki.length]).toEqual([5, 10, 5]);
  });
});

describe('finding a place in the editor', () => {
  it('lists the sections of each level in print order, on the page that prints them', () => {
    const order = (paper: Parameters<typeof sectionsOf>[0]) => sectionsOf(paper).join(' ');
    expect(order(emptyPaper())).toBe('yomi kaki goi yoji jukujikun onkun tairui koji passages');
    expect(order(reference)).toBe('yomi hyogai onkun kyotsu kaki goji yoji tairui koji passages');
    const { questions } = layoutPaper(reference, fonts);
    const prefixes: Partial<Record<Section, string>> = { yoji: 'yojiKaki' };
    for (const section of sectionsOf(reference)) {
      const page = questions[pageFor(section, reference)];
      expect(hits(page).some((hit) => hit.ref.startsWith(prefixes[section] ?? section)), section).toBe(true);
    }
  });

  it('opens the tab that shows a question', () => {
    expect(locate('kaki.19', emptyPaper()).tab).toBe(1);
    expect(locate('kaki.19', reference).tab).toBe(0);
    expect(tabsOf('kaki', reference)).toBeUndefined();
    expect(locate('goji.3', reference)).toMatchObject({ section: 'goji' });
    expect(locate('yomi.25', reference).tab).toBe(1);
    expect(firstPosition(emptyPaper('jun1')).section).toBe('meta');
  });
});
