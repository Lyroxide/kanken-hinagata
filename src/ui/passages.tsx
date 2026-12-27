import { ArrowLeftRight, Bookmark, Plus, Trash2, X } from 'lucide-preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fullSizeBudget } from '../layout/passages.ts';
import { kanaNumbers, passageMarks } from '../model/answers.ts';
import { setMarkAnswer } from '../model/edit.ts';
import { isFlagged, toggleFlag } from '../model/flags.ts';
import { parseMarkup } from '../model/markup.ts';
import { COUNTS, MAX_PASSAGES, passageKakiCount } from '../model/paper.ts';
import type { Paper } from '../model/paper.ts';
import { remapNotes } from '../model/rows.ts';
import type { PaperSize } from '../render/pdf.ts';
import { Confirm, IconButton, Ribbon, withKeys } from './controls.tsx';
import { selectField, Warnings } from './issues.tsx';
import type { Issues } from './issues.tsx';
import { MarkedField, ProseField } from './marked-field.tsx';
import { passageType } from './proof.ts';
import type { Proof } from './proof.ts';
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
          <span>文章</span>{String.fromCharCode(65 + i)}{isFlagged(paper, `passages.${i}`) && <Ribbon />}
        </button>
      ))}
      {paper.passages.length < MAX_PASSAGES && <IconButton label="文章を追加" onClick={() => {
        change((p) => p.passages.push({ body: '', source: '' }));
        switchTab(paper.passages.length);
      }}><Plus /></IconButton>}
    </div>
  );
}

interface BudgetProps {
  tab: number;
  proof: Proof | null;
  size: PaperSize;
}

const SpaceBudgetPlaceholder = () => <div class="space-budget"><div class="space-bar" /></div>;

function SpaceBudget({ tab, proof, size }: BudgetProps) {
  const budget = useMemo(() => proof?.paper.passages[tab] && fullSizeBudget(proof.paper, proof.fonts, tab), [proof, tab]);
  if (!budget) return <SpaceBudgetPlaceholder />;
  const { columnLimit, columnsTaken } = budget;
  const used = columnsTaken.reduce((sum, n) => sum + n, 0);
  const share = (columns: number) => ({ width: `${columns * 100 / Math.max(columnLimit, used)}%` });
  const letter = (i: number) => String.fromCharCode(65 + i);
  const points = passageType(proof, size)?.points;
  return (
    <div class={`space-budget${budget.fits ? '' : ' over'}`} title={[
      !budget.fits ? `約${budget.charsToCut}字減らすと、本文の文字が元の大きさに戻ります。`
        : budget.charsToSpare ? `文章${letter(tab)}にあと約${budget.charsToSpare}字書き足すと、本文の文字が小さくなり始めます。`
          : `文章${letter(tab)}にこれ以上書き足すと、本文の文字が小さくなります。`,
      `使用中：${used} / ${columnLimit}行（${columnsTaken.map((n, i) => `${letter(i)} ${n}行`).join('、')}）`,
      `${size}に印刷したときの本文：${points} pt`,
    ].join('\n')}>
      <div class="space-bar" aria-hidden="true">
        {columnsTaken.map((n, i) => <i class={i === tab ? 'here' : ''} style={share(n)} />)}
        {!budget.fits && <i class="excess" style={share(used - columnLimit)} />}
      </div>
      {!budget.fits ? <>約<b>{budget.charsToCut}</b>字超過<span class="detail">（{points} pt）</span></>
        : budget.charsToSpare ? <>あと約<b>{budget.charsToSpare}</b>字<span class="detail">で縮小</span></> : <b>余裕なし</b>}
    </div>
  );
}

export function PassageEditor({ tab, paper, change, switchTab, issues, proof, size }: Props & BudgetProps & { issues: Issues }) {
  const [confirm, setConfirm] = useState(false);
  const ref = `passages.${tab}`;
  const article = paper.passages[tab];
  const letter = String.fromCharCode(65 + tab);
  const flagged = isFlagged(paper, ref);
  const marks = passageMarks(paper.passages);
  const here = marks.filter((m) => m.passage === tab);
  const count = marks.filter((m) => m.style === 'kaki').length;
  const labels = here.map(({ style, number }) => style === 'kaki' ? String(number) : kanaNumbers[number - 1] ?? String(number));
  const editor = useRef<HTMLDivElement>(null);
  const [pointed, point] = useState<number | null>(null);
  const [entered, enter] = useState<number | null>(null);
  const added = useRef<{ mark: number; caret: number; focus: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!added.current?.focus) return;
    added.current.focus = false;
    editor.current!.querySelector<HTMLInputElement>(`input[data-answer="${added.current.mark}"]`)?.focus();
  }, [article.body]);
  const swapWith = (to: number) => {
    change((p) => {
      [p.passages[tab], p.passages[to]] = [p.passages[to], p.passages[tab]];
      remapNotes(p, 'passages', (n) => n === tab ? to : n === to ? tab : n);
    });
    switchTab(to);
  };
  const neighbours = [tab - 1, tab + 1].filter((i) => paper.passages[i]);
  let before = 0;
  const places = parseMarkup(article.body).flatMap((part) => {
    const start = before;
    before += part.text.length;
    return part.kind === 'mark' ? [{ field: 'body', start, end: before }] : [];
  });
  return (
    <div class="passage-editor stack" data-field={ref} ref={editor}>
      <div class="row-heading">
        <div class="passage-totals"><span>書き取り <b>{count}</b> / {passageKakiCount(paper)}</span><span>読み <b>{marks.length - count}</b> / {COUNTS.passageYomi}</span></div>
        <div class="passage-tools">
          <IconButton label={`文章${letter}をあとで見直す`} class="flag" aria-pressed={flagged}
            data-tip={withKeys(flagged ? '見直しの印を外す' : 'あとで見直す', 'Ctrl+B')} onClick={() => change((p) => toggleFlag(p, ref))}><Bookmark /></IconButton>
          {neighbours.map((i) => {
            const other = String.fromCharCode(65 + i);
            const label = `文章${letter}と${other}を入れ替え`;
            return (
              <button type="button" class="text-tool" aria-label={label} data-tip={label} onClick={() => swapWith(i)}>
                <ArrowLeftRight /><span class="label">{other}</span>
              </button>
            );
          })}
          {paper.passages.length > 1 && <IconButton label={`文章${letter}を削除`} onClick={() => setConfirm(true)}><Trash2 /></IconButton>}
        </div>
      </div>
      <ProseField name="source" label="出典" source={article.source} placeholder="著者名「作品名」"
        onChange={(value, typing) => change((p) => p.passages[tab].source = value, typing ? ref + '.source' : undefined)} />
      <Warnings paper={paper} issues={issues} at={ref} />
      <div class="passage-body">
        <MarkedField key={tab} source={article.body} label={`文章${letter}の本文`} placeholder="本文"
          marks={{ labels, active: pointed ?? entered, point, enter, added: (mark, caret) => added.current = { mark, caret, focus: true } }}
          onChange={(body, typing) => change((p) => p.passages[tab].body = body, typing ? ref + '.body' : undefined)}>
          <SpaceBudget tab={tab} proof={proof} size={size} />
        </MarkedField>
      </div>
      {here.length > 0 && <div class="passage-answers" onMouseLeave={() => point(null)}>
        <h3>文章{letter}の答え</h3>
        {here.map(({ start, end, style, text, answer }, i) => {
          const label = labels[i];
          return (
            <div class={`passage-answer${(pointed ?? entered) === i ? ' active' : ''}`} onMouseEnter={() => point(i)} onFocusIn={() => enter(i)} onFocusOut={() => enter(null)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229 || !(e.target instanceof HTMLInputElement)) return;
                const { mark, caret } = added.current ?? {};
                added.current = null;
                if (mark !== i || caret === undefined) return;
                e.preventDefault();
                e.stopPropagation();
                selectField(editor.current!, { field: 'body', start: caret, end: caret });
              }}>
              <span class={`passage-number ${style}`}>{label}</span>
              <button type="button" class="passage-word" title="本文で確認"
                onClick={() => selectField(editor.current!, places[i])}>{text}</button>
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
          change((p) => {
            p.passages.splice(tab, 1);
            remapNotes(p, 'passages', (n) => n === tab ? -1 : n > tab ? n - 1 : n);
          });
          switchTab(Math.min(tab, paper.passages.length - 2));
          setConfirm(false);
        }}>本文、出典、答えを削除します。</Confirm>}
    </div>
  );
}
