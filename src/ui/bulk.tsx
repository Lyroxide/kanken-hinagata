import { useState } from 'preact/hooks';
import { parseRows } from '../model/paste.ts';
import type { Paper } from '../model/paper.ts';
import { fillRows, headings, previewRows, rowsOf } from '../model/table.ts';
import type { Table } from '../model/table.ts';
import { Dialog } from './controls.tsx';
import type { Change } from './sections.ts';

export interface BulkStart {
  name: Table;
  index: number;
  value?: string;
}

export function BulkDialog({ start, paper, change, close }: {
  start: BulkStart; paper: Paper; change: Change; close: () => void;
}) {
  const { name } = start;
  const [input, setInput] = useState(start.value ?? '');
  const [offset, setOffset] = useState(start.index);
  const fields = headings[name];
  const rows = parseRows(input) ?? (input.trim() ? [[input.trim()]] : []);
  const total = rowsOf(paper, name).length;
  const overflow = Math.max(0, offset + rows.length - total);
  const tooWide = rows.some((r) => r.length > fields.length);
  const wrongHalf = name === 'yojiImi' && rows.some((r) => r[3] && !/^(?:前半?|後半?|first|last)$/.test(r[3]));
  const apply = () => {
    change((p) => fillRows(p, name, offset, rows));
    close();
  };
  return (
    <Dialog title="一括入力" class="bulk-dialog" onClose={close}>
      <div class="dialog-body stack">
        <label>開始番号
          <select class="field" value={offset} onChange={(e) => setOffset(Number(e.currentTarget.value))}>
            {Array.from({ length: total }, (_, i) => <option value={i}>{i + 1}番</option>)}
          </select>
        </label>
        <label>入力内容（タブ区切り）
          <textarea class="field" rows={6} value={input} onInput={(e) => setInput(e.currentTarget.value)}
            placeholder={fields.join('　')} data-autofocus="" />
        </label>
        <div class="paste-preview">
          <table>
            <thead><tr><th>番号</th>{fields.map((field) => <th>{field}</th>)}</tr></thead>
            <tbody>{previewRows(paper, name, offset, rows).map((row, i) => (
              <tr><td>{offset + i + 1}</td>{fields.map((_, j) => <td>{row[j] ?? ''}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
        {!!overflow && <p class="error">問題数が上限を{overflow}問超えています。</p>}
        {tooWide && <p class="error">列が多すぎます。{fields.length}列まで入力できます。</p>}
        {wrongHalf && <p class="error">傍線の位置は「前半」または「後半」で指定してください。</p>}
      </div>
      <footer class="dialog-footer">
        <button class="button" onClick={close}><span class="label">キャンセル</span></button>
        <button class="button primary" disabled={!rows.length || !!overflow || tooWide || wrongHalf} onClick={apply}>
          <span class="label">{rows.length ? `${rows.length}問を反映` : '反映'}</span>
        </button>
      </footer>
    </Dialog>
  );
}
