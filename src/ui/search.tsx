import { Search } from 'lucide-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { sectionFor } from '../model/check.ts';
import { fieldName } from '../model/kanji.ts';
import type { Paper } from '../model/paper.ts';
import { searchPaper } from '../model/search.ts';
import type { Hit } from '../model/search.ts';
import { rowRef, rowsOf, tables } from '../model/table.ts';
import { Dialog } from './controls.tsx';
import type { FieldRange } from './issues.tsx';
import { Excerpt } from './marked-field.tsx';
import { placeLabel, sectionsOf } from './sections.ts';

const LIMIT = 100;
type Found = Pick<Hit, 'ref'> & Partial<Hit>;

function numbered(paper: Paper, query: string): Found[] {
  const wanted = query.normalize('NFKC').replace(/\s/g, '');
  if (!/\d/.test(wanted)) return [];
  const refs = tables.flatMap((name) => rowsOf(paper, name).map((_, i) => rowRef(name, i)));
  return refs.filter((ref) => {
    const label = placeLabel(ref).normalize('NFKC').replace(/\s/g, '');
    const at = label.indexOf(wanted);
    return at >= 0 && !/\d/.test(label[at - 1] ?? '') && !/\d/.test(label[at + wanted.length] ?? '');
  }).map((ref) => ({ ref }));
}

export function SearchDialog({ paper, initial, close, jump }: {
  paper: Paper; initial: string; close: (query: string) => void; jump: (ref: string, range?: FieldRange) => void;
}) {
  const [query, setQuery] = useState(initial);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const found = useMemo((): Found[] => {
    const order = ['meta', ...sectionsOf(paper)];
    const place = ({ ref }: Found) => order.indexOf(sectionFor(ref));
    return [...numbered(paper, query), ...searchPaper(paper, query)].sort((a, b) => place(a) - place(b));
  }, [paper, query]);
  const shown = found.slice(0, LIMIT);
  useEffect(() => input.current?.select(), []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const open = (hit: Found | undefined) => {
    if (!hit) return;
    close(query);
    const { ref, field, start, end } = hit;
    jump(ref, field === undefined ? undefined : { field, start: start!, end: end! });
  };
  return (
    <Dialog title="問題を検索" class="search" onClose={() => close(query)}>
      <div class="search-field">
        <Search />
        <input ref={input} data-autofocus="" aria-label="検索する語" placeholder="語・漢字・問題番号" value={query} autoComplete="off" spellcheck={false}
          role="combobox" aria-expanded={shown.length > 0} aria-controls="search-results" aria-activedescendant={shown.length ? `search-${active}` : undefined}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              open(shown[active]);
            }
            const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
            if (!by || !shown.length) return;
            e.preventDefault();
            setActive((active + by + shown.length) % shown.length);
          }} />
        {query.trim() && <small aria-live="polite">{found.length}件</small>}
      </div>
      <div class="search-results" id="search-results" role="listbox" aria-label="検索結果" ref={list}>
        {shown.map((hit, i) => (
          <button type="button" role="option" id={`search-${i}`} tabIndex={-1} aria-selected={i === active} onClick={() => open(hit)}>
            <small>{placeLabel(hit.ref)}{hit.field && sectionFor(hit.ref) !== 'meta' && `　${fieldName(hit.field)}`}</small>
            {hit.text !== undefined && <span class="search-text">
              <Excerpt text={hit.text} marks={[{ start: hit.start!, end: hit.end! }]} around={16} />{hit.ruby && `（${hit.ruby}）`}
            </span>}
          </button>
        ))}
        {found.length > LIMIT && <p>ほか{found.length - LIMIT}件。語を足すと絞り込めます。</p>}
        {!query.trim() && <p>問題文、答え、選択肢、文章題をまとめて探します。かな・カナ、異体字、全角・半角は区別しません。「書き取り 3」のように番号でも探せます。</p>}
        {query.trim() && !found.length && <p>「{query.trim()}」は見つかりませんでした。</p>}
      </div>
    </Dialog>
  );
}
