import { describe, expect, it } from 'vitest';
import table from '../src/data/kanji.json' with { type: 'json' };
import { referencePaper } from './reference.ts';
import { openFonts } from '../src/fonts/node.ts';
import { layoutPaper } from '../src/layout/index.ts';
import { checkPaper } from '../src/model/check.ts';
import { parseFile, serialize } from '../src/model/file.ts';
import { inlineText } from '../src/model/inline.ts';
import { characterIssues, inspectField, levelOf, standardForm } from '../src/model/kanji.ts';

describe('kanji levels, variants and furigana', () => {
  it('matches all assigned levels and every single-character conversion in the source table', () => {
    expect(Object.fromEntries(Object.entries(table.levels).map(([k, v]) => [k, [...v].length])))
      .toEqual({ jouyou: 2136, jun1: 849, '1': 2651 });
    for (const [level, chars] of Object.entries(table.levels)) {
      expect([...chars].filter((c) => levelOf(c) !== level)).toEqual([]);
      expect(characterIssues(chars)).toEqual([]);
    }
    const variants = Object.entries(table.variants);
    expect(variants.length).toBe(668);
    expect(variants.filter(([ch, standard]) => standardForm(ch) !== standard)).toEqual([]);
    expect(variants.filter(([ch]) => characterIssues(ch)[0]?.kind !== 'variant')).toEqual([]);
    expect(checkPaper(referencePaper)).toEqual([]);
  });

  it('folds compatibility forms before lookup but skips punctuation, kana and iteration marks', () => {
    expect(standardForm('兔')).toBe('兎');
    expect(standardForm('\uf9db')).toBe('率');
    expect(standardForm('繋')).toBe('繫');
    expect(standardForm('叱')).toBe('𠮟');
    expect(standardForm('繋\u{e0100}')).toBe('繫');
    expect(levelOf('繋\u{e0100}')).toBe(levelOf('繫'));
    expect(levelOf('繫\ufe00')).toBe(levelOf('繫'));
    expect(characterIssues('〇々〻ヶ・「ア」\n𠮟繫蟬')).toEqual([]);
    expect(characterIssues('𠮟繋\u{e0100}')).toEqual([
      { kind: 'variant', char: '繋\u{e0100}', standard: '繫', start: 2, end: 5 },
    ]);
  });

  it('checks ruby per occurrence, including multi-kanji bases; ruby never hides a variant', () => {
    const body = '〔髙丂／こうこう〕と〔國／くに〕。𠮟り、髙を髙と書く。';
    const issues = inspectField(body, 'body');
    expect(issues.map((i) => [i.char, i.kind, i.count])).toEqual([['國', 'variant', 1], ['髙', 'outside', 2]]);
    const shown = inlineText(body).text;
    expect(shown.slice(issues[1].start, issues[1].end)).toBe('髙');
    expect(issues[1].start).toBe(shown.indexOf('髙を'));
    expect(inspectField('〔髙／ 〕〔髙/こう〕', 'text')[0].count).toBe(1);
    expect(inspectField('〔髙／こう〕', 'meaning')).toEqual([]);
    expect(inspectField('〔髙／こう〕', 'source')).toEqual([]);
  });

  it('separates tested characters and answers from ordinary prose', () => {
    const issues = inspectField('前【カン｜漢】と［髙｜こう］と【クニ｜国／國】と丂。', 'body');
    expect(issues.map((i) => [i.field, i.char, i.canRuby, i.start])).toEqual([
      ['body', '髙', false, 4], ['answer.2', '國', false, 2], ['body', '丂', true, 9],
    ]);
    expect(inspectField('髙', 'word')[0].canRuby).toBe(false);
    expect(inspectField('髙', 'answer')[0].canRuby).toBe(false);
  });

  it('warns without rewriting imported text, answers, selectable PDF glyphs or the saved file', async () => {
    const paper = structuredClone(referencePaper);
    paper.meta.author = '國語会';
    paper.yomi[0].text = '國の［繋留］と〔丂／こう〕。';
    paper.goi.items[0].meaning = '〔丂／こう〕と髙。';
    paper.yojiImi.dummies[0].word = '國士無双';
    paper.onkun[2].kunWord = '髙い';
    paper.koji[0].answer = '國';
    paper.passages[0].body = '〔丂／こう〕の【クニ｜國】。髙と［髙｜こう］。';
    const original = serialize(paper);
    const imported = parseFile(original).paper;
    const fonts = await openFonts();
    const problems = checkPaper(imported, fonts).filter((p) => p.kanji);
    expect(problems.map((p) => p.ref)).toEqual([
      'meta.author', 'yomi.0', 'yomi.0', 'goi.items.0', 'yojiImi.dummies.0', 'onkun.2', 'koji.0',
      'passages.0', 'passages.0', 'passages.0',
    ]);
    expect(problems.every((p) => p.level === 'warning' && !p.blocksPrint)).toBe(true);
    const { questions, answers } = layoutPaper(imported, fonts);
    const chars = (page: typeof answers) => page.items.flatMap((i) => i.kind === 'text' ? i.chars : []).join('');
    expect(chars(questions[0])).toContain('繋留');
    expect(chars(questions[1])).toContain('髙');
    expect(chars(answers)).toContain('國');
    expect(serialize(imported)).toBe(original);
  });

  it('typesets furigana in meanings and attributions instead of printing the editor notation', async () => {
    const paper = structuredClone(referencePaper);
    paper.goi.items[0].meaning = '〔髙／たか〕い。';
    paper.yojiImi.items[0].meaning = '〔丂／こう〕を含む語。';
    paper.passages[1].source = '〔髙／たか〕橋「試験」';
    expect(checkPaper(paper)).toEqual([]);
    const { questions } = layoutPaper(paper, await openFonts());
    for (const page of questions) {
      const runs = page.items.filter((item) => item.kind === 'text');
      const small = runs.filter((item) => item.size < 6).flatMap((i) => i.chars).join('');
      expect(small).toContain('たか');
      const all = runs.flatMap((i) => i.chars).join('');
      expect(all).toContain('髙');
      expect(all).not.toContain('髙／');
      expect(page.clipped ?? []).toEqual([]);
    }
  });
});
