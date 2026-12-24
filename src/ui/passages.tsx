import { Plus, Trash2, X } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { kanaNumbers, passageMarks } from '../model/answers.ts';
import { setMarkAnswer } from '../model/edit.ts';
import { MAX_PASSAGES } from '../model/markdown.ts';
import { COUNTS, passageKakiCount } from '../model/paper.ts';
import type { Paper } from '../model/paper.ts';
import { Confirm, IconButton } from './controls.tsx';
import { Warnings } from './issues.tsx';
import type { Issues } from './issues.tsx';
import { MarkedField, ProseField } from './marked-field.tsx';
import { Entry } from './questions.tsx';
import type { Change } from './sections.ts';

interface Props {
  tab: number;
  paper: Paper;
  change: Change;
  switchTab: (tab: number) => void;
}

export function PassageTabs({ tab, paper, change, switchTab }: Props) {
  return (
    <div class="editor-tabs article-tabs" role="group" aria-label="文章">
      {paper.passages.map((_, i) => (
        <button aria-pressed={tab === i} onClick={() => switchTab(i)}>
          <span>文章</span>{String.fromCharCode(65 + i)}
        </button>
      ))}
      {paper.passages.length < MAX_PASSAGES && <IconButton label="文章を追加" onClick={() => {
        change((p) => p.passages.push({ body: '', source: '' }));
        switchTab(paper.passages.length);
      }}><Plus /></IconButton>}
    </div>
  );
}

export function PassageEditor({ tab, paper, change, switchTab, issues }: Props & { issues: Issues }) {
  const [confirm, setConfirm] = useState(false);
  const ref = `passages.${tab}`;
  const article = paper.passages[tab];
  const letter = String.fromCharCode(65 + tab);
  const marks = passageMarks(paper.passages);
  const here = marks.filter((m) => m.passage === tab);
  const count = marks.filter((m) => m.style === 'kaki').length;
  return (
    <div class="passage-editor stack" data-field={ref}>
      <div class="row-heading">
        <div class="passage-totals"><span>書き取り <b>{count}</b> / {passageKakiCount(paper)}</span><span>読み <b>{marks.length - count}</b> / {COUNTS.passageYomi}</span></div>
        {paper.passages.length > 1 && <IconButton label={`文章${letter}を削除`} onClick={() => setConfirm(true)}><Trash2 /></IconButton>}
      </div>
      <ProseField name="source" label="出典" source={article.source} placeholder="著者名「作品名」"
        onChange={(value, typing) => change((p) => p.passages[tab].source = value, typing ? ref + '.source' : undefined)} />
      <Warnings problems={issues.get(ref)} />
      <div class="passage-body">
        <MarkedField key={tab} source={article.body} label={`文章${letter}の本文`} placeholder="本文"
          onChange={(body, typing) => change((p) => p.passages[tab].body = body, typing ? ref + '.body' : undefined)} />
      </div>
      {here.length > 0 && <div class="passage-answers">
        <h3>文章{letter}の答え</h3>
        {here.map(({ start, end, number, style, text, answer }, i) => {
          const label = style === 'kaki' ? number : kanaNumbers[number - 1] ?? number;
          return (
            <div class="passage-answer">
              <span class={`passage-number ${style}`}>{label}</span>
              <span class="passage-word">{text}</span>
              <Entry name={`answer.${i}`} label={`${label} ${text}の答え`} value={answer} answer={i}
                hint={style === 'kaki' ? '漢字' : 'ひらがな'} onValue={(value) => {
                  const body = setMarkAnswer(article.body, i, value);
                  change((p) => p.passages[tab].body = body, `${ref}.answer.${i}`);
                }} />
              <IconButton label="傍線を外す" onClick={() => change((p) => {
                p.passages[tab].body = article.body.slice(0, start) + text + article.body.slice(end);
              })}><X /></IconButton>
            </div>
          );
        })}
      </div>}
      {confirm && <Confirm title={`文章${letter}を削除しますか？`} action="削除" cancel={() => setConfirm(false)}
        accept={() => {
          change((p) => p.passages.splice(tab, 1));
          switchTab(Math.min(tab, paper.passages.length - 2));
          setConfirm(false);
        }}>本文、出典、答えを削除します。</Confirm>}
    </div>
  );
}
