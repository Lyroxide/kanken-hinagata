import { Parentheses, SpellCheck } from 'lucide-preact';
import { useContext } from 'preact/hooks';
import { kanjiIn } from '../model/kanji.ts';
import { BLANK } from '../model/markup.ts';
import type { Paper } from '../model/paper.ts';
import { columnsOf, rowRef, rowsOf, setCell } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { Notify } from './controls.tsx';
import type { FieldTool, MarkedProps } from './marked-field.tsx';
import type { Change } from './sections.ts';

export type ProseKey = 'text' | 'meaning' | 'first' | 'second';

const placeholders: Partial<Record<Table, string>> = {
  yomi: '問題文',
  hyogai: '問題文',
  kaki: '問題文（書き取り部分はカタカナ）',
  koji: '問題文（書き取り部分はカタカナ）',
  goi: '語の意味',
  yojiImi: '四字熟語の意味',
  kyotsu: '文（漢字が入る所に（　）と入力）',
  goji: '誤字を一字だけ含む文',
};

export function useProseProps({ name, paper, change, i }: { name: Table; paper: Paper; change: Change; i: number }) {
  const notify = useContext(Notify);
  const ref = rowRef(name, i);
  const row = Object.fromEntries(columnsOf(name, rowsOf(paper, name)[i]));
  const toolFor = (text: string): FieldTool | undefined => {
    if (name === 'kyotsu') return {
      label: '空欄', title: '漢字が入る所に（　）を入れる', icon: <Parentheses />, disabled: !!text.match(BLANK), showAtCaret: true,
      run: (text, { start, end }) => ({ text: text.slice(0, start) + '（　）' + text.slice(end), caret: start + 3 }),
    };
    if (name === 'goji') return {
      label: '誤字に指定', title: '選択した漢字を誤字の欄に入れる', icon: <SpellCheck />, disabled: !text,
      run: (text, { start, end }) => {
        const chosen = Array.from(kanjiIn(text), ({ 0: char, index }) => ({ char, index }))
          .filter(({ char, index }) => start === end ? index <= start && start <= index + char.length : index < end && start < index + char.length);
        if (!chosen.length || (start < end && chosen.length > 1)) return notify('問題文の漢字を一字選んでから押してください。');
        change((p) => p.goji![i].wrong = chosen.at(-1)!.char);
        document.querySelector<HTMLElement>(`[data-field="${ref}"] [name="right"]`)?.focus();
      },
    };
  };
  return (field: ProseKey): Omit<MarkedProps, 'label' | 'name'> & { name: ProseKey } => ({
    name: field,
    style: name === 'yomi' || name === 'hyogai' ? 'yomi' : name === 'kaki' || name === 'koji' ? 'kaki' : undefined,
    source: row[field],
    placeholder: placeholders[name] ?? '',
    wrong: name === 'goji' ? row.wrong : undefined,
    tool: toolFor(row[field]),
    onChange: (value, typing) => change((p) => setCell(p, name, i, field, value), typing ? `${ref}.${field}` : undefined),
  });
}
