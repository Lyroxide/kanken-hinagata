import { ArrowRight } from 'lucide-preact';
import { useState } from 'preact/hooks';
import type { Problem } from '../model/check.ts';
import { fieldName } from '../model/kanji.ts';
import { isVariant, variantKey } from '../model/variants.ts';
import type { Variant } from '../model/variants.ts';
import { Dialog } from './controls.tsx';
import { fieldLabel, sections } from './sections.ts';

export function VariantDialog({ problems, preselected, close, apply }: {
  problems: Problem[]; preselected?: Variant; close: () => void; apply: (variants: Variant[]) => void;
}) {
  const first = preselected && variantKey(preselected);
  const variants = problems.filter(isVariant)
    .sort((a, b) => Number(variantKey(b) === first) - Number(variantKey(a) === first));
  const [chosen, setChosen] = useState(() => new Set(first ? [first] : variants.map(variantKey)));
  const picked = variants.filter((v) => chosen.has(variantKey(v)));
  const count = picked.reduce((sum, { kanji }) => sum + kanji.count, 0);
  const toggle = (key: string) => setChosen((keys) => {
    const next = new Set(keys);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  return (
    <Dialog title="標準字体に変換" class="variants" onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); if (count) apply(picked); }}>
        {variants.length > 1 && <label class="variant-all">
          <input type="checkbox" checked={picked.length === variants.length}
            indeterminate={!!picked.length && picked.length < variants.length}
            onChange={(e) => setChosen(new Set(e.currentTarget.checked ? variants.map(variantKey) : []))} />
          すべて選択<small>{picked.length} / {variants.length}</small>
        </label>}
        <div class="variant-list">
          {variants.map((v) => {
            const { ref, section, kanji: { char, standard, field, count } } = v;
            const key = variantKey(v);
            return (
              <label class="variant-row" key={key}>
                <input type="checkbox" checked={chosen.has(key)} onChange={() => toggle(key)} />
                <span class="variant-place"><small>{sections[section].title}</small>
                  {section === 'meta' ? '' : `${fieldLabel(ref)}の`}{fieldName(field)}{count > 1 && `（${count}か所）`}
                </span>
                <b>{char}</b><ArrowRight /><b>{standard}</b>
              </label>
            );
          })}
        </div>
        <footer class="dialog-footer">
          <button type="button" class="button" onClick={close}><span class="label">キャンセル</span></button>
          <button class="button primary" disabled={!count} data-autofocus="">
            <span class="label">{count ? `${count}か所を変換` : '変換'}</span>
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
