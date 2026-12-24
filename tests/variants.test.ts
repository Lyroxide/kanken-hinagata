import { describe, expect, it } from 'vitest';
import { checkPaper } from '../src/model/check.ts';
import { emptyPaper } from '../src/model/paper.ts';
import type { Paper } from '../src/model/paper.ts';
import { convertVariant, isVariant, variantKey } from '../src/model/variants.ts';

const variants = (paper: Paper) => checkPaper(paper).filter(isVariant);
const convertAll = (paper: Paper) => {
  for (const variant of variants(paper)) convertVariant(paper, variant);
  return paper;
};

describe('converting variants to their standard forms', () => {
  it('converts only the field and the character that were asked for', () => {
    const paper = emptyPaper();
    paper.kaki[3] = { text: '【タンノウ】と胆嚢と國。', answer: '胆嚢' };
    const asked = variants(paper).find((v) => variantKey(v) === 'kaki.3 text 嚢')!;
    convertVariant(paper, asked);
    expect(paper.kaki[3]).toEqual({ text: '【タンノウ】と胆囊と國。', answer: '胆嚢' });
    expect(variants(paper).map(variantKey)).toEqual(['kaki.3 text 國', 'kaki.3 answer 嚢']);
  });

  it('reaches every kind of field a warning can be about', () => {
    const paper = emptyPaper('jun1');
    paper.meta.author = '國男';
    paper.hyogai[1].text = '［國］の花。';
    paper.kyotsu.items[0].second = '國に（　）く。';
    paper.goji[0] = { text: '國を築く。', wrong: '國', right: '築' };
    paper.yojiImi.dummies[1].word = '國士無双';
    paper.tairui.items[2].word = '國内';
    paper.tairui.dummies = ['國'];
    paper.passages[1] = { body: '國を【ヒラ｜開國】く。', source: '某「國」' };
    expect(variants(paper)).toHaveLength(11);
    convertAll(paper);
    expect(JSON.stringify(paper)).not.toContain('國');
    expect(paper.passages[1]).toEqual({ body: '国を【ヒラ｜開国】く。', source: '某「国」' });
  });

  it('keeps marks, furigana and the other answers of a passage', () => {
    const paper = emptyPaper();
    paper.passages[0].body = '［國｜くに］と〔國土／こくど〕を【ヒラ｜開】き、【クニ｜國／邦】を叱り、\n國へ。';
    expect(variants(paper).map((v) => [v.kanji.field, v.kanji.char, v.kanji.count]))
      .toEqual([['body', '國', 3], ['answer.2', '國', 1], ['body', '叱', 1]]);
    expect(convertAll(paper).passages[0].body)
      .toBe('［国｜くに］と〔国土／こくど〕を【ヒラ｜開】き、【クニ｜国／邦】を𠮟り、\n国へ。');
  });

  it('treats a kanji with a variation selector as its own variant', () => {
    const paper = emptyPaper();
    paper.jukujikun[0].word = '繋\u{e0100}繋';
    const [selected] = variants(paper);
    convertVariant(paper, selected);
    expect(paper.jukujikun[0].word).toBe('繫繋');
  });

  it('leaves a variant listed beside its standard form as another answer', () => {
    const paper = emptyPaper('jun1');
    paper.kaki[0].answer = '国／國';
    paper.kaki[1].answer = '国（國）';
    paper.kaki[2].answer = '國家／国土';
    paper.yojiKaki.items[6].word = '以心伝心／以心傳心';
    paper.passages[0].body = '【クニ｜国／國】';
    expect(checkPaper(paper).filter((p) => p.kanji?.standard)).toHaveLength(5);
    expect(variants(paper).map((v) => v.ref)).toEqual(['kaki.2']);
  });
});
