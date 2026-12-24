import { useEffect, useRef, useState } from 'preact/hooks';
import { browserLoader, FontStore } from '../fonts/store.ts';
import type { GlyphData, Page } from '../layout/display.ts';
import { layoutPaper } from '../layout/index.ts';
import { checkPaper, confirmKey, sectionFor } from '../model/check.ts';
import type { Problem } from '../model/check.ts';
import type { Paper } from '../model/paper.ts';
import { paperScale } from '../render/pdf.ts';
import type { PaperSize } from '../render/pdf.ts';
import { renderSvg } from '../render/svg.ts';
import { buildScreenFont } from '../render/truetype.ts';
import { fieldLabel } from './sections.ts';

export interface Proof {
  paper: Paper;
  pages: Page[];
  urls: string[];
  problems: Problem[];
  fonts: FontStore;
}

export const READABLE_POINTS = 7.5;

export function passageType(proof: Proof | null, size: PaperSize) {
  const body = proof?.pages[1].passageSize;
  const points = body && body * paperScale(size);
  return points ? { points: points.toFixed(1), small: points < READABLE_POINTS } : undefined;
}

function useEditorFont(proof: Proof | null) {
  const active = useRef<{ face: FontFace; chars: string } | null>(null);
  useEffect(() => {
    if (!proof || typeof FontFace === 'undefined') return;
    const glyphs = new Map<number, GlyphData>();
    const add = (char: string) => {
      const code = char.codePointAt(0)!;
      if (glyphs.has(code) || !/^\p{Script=Han}/u.test(char)) return;
      const base = String.fromCodePoint(code);
      const face = proof.fonts.resolve('mincho', base);
      const glyph = face && proof.fonts.glyph(face, base, false);
      if (glyph) glyphs.set(code, glyph);
    };
    for (const page of proof.pages) for (const item of page.items) {
      if (item.kind === 'text') item.chars.forEach(add);
    }
    const comparisons = new Set<string>();
    for (const { kanji } of proof.problems) {
      if (!kanji) continue;
      comparisons.add(String.fromCodePoint(kanji.char.codePointAt(0)!));
      if (kanji.standard) comparisons.add(kanji.standard);
    }
    let cancelled = false;
    const load = async () => {
      await Promise.allSettled([...comparisons].map(async (ch) => {
        const code = ch.codePointAt(0)!;
        if (glyphs.has(code)) return;
        const glyph = await proof.fonts.loadGlyph('mincho', ch);
        if (glyph) glyphs.set(code, glyph);
      }));
      const chars = [...glyphs.keys()].sort().join(',');
      if (cancelled || !chars || active.current?.chars === chars) return;
      const face = new FontFace('Moshi Print', new Uint8Array(buildScreenFont(glyphs)));
      await face.load();
      if (cancelled) return;
      document.fonts.add(face);
      if (active.current) document.fonts.delete(active.current.face);
      active.current = { face, chars };
    };
    void load().catch(() => {});
    return () => { cancelled = true; };
  }, [proof]);
  useEffect(() => () => { if (active.current) document.fonts.delete(active.current.face); }, []);
}

function problemsFor(paper: Paper, fonts: FontStore, pages: Page[]) {
  const problems = checkPaper(paper, fonts);
  const clipped = new Set(pages.flatMap((page) => page.clipped ?? []));
  for (const ref of new Set(pages.flatMap((page) => page.overflow))) {
    const problem = { level: 'warning', ref, section: sectionFor(ref) } as const;
    const small = 'の文字が小さくなっています。';
    problems.push(clipped.has(ref)
      ? { ...problem, message: fieldLabel(ref) + 'が用紙に収まりません。内容を減らしてください。', blocksPrint: true }
      : { ...problem, message: fieldLabel(ref) + small, confirmKey: confirmKey(ref, small) });
  }
  return problems.sort((a, b) => Number(!!b.blocksPrint) - Number(!!a.blocksPrint));
}

export function useProof(paper: Paper) {
  const [fonts] = useState(() => new FontStore(browserLoader()));
  const [proof, setProof] = useState<Proof | null>(null);
  useEditorFont(proof);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      setError('');
      try {
        await fonts.init();
        if (cancelled) return;
        const layout = layoutPaper(paper, fonts);
        const pages = [...layout.questions, layout.answers];
        await fonts.ensure(pages.flatMap((page) => page.items));
        if (cancelled) return;
        const problems = problemsFor(paper, fonts, pages);
        const urls = pages.map((page) => URL.createObjectURL(new Blob([renderSvg(page, fonts, 'g')], { type: 'image/svg+xml' })));
        setProof({ paper, fonts, pages, urls, problems });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'プレビューを作成できませんでした。');
      }
    };
    const timer = setTimeout(run, proof ? 110 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [paper, fonts, attempt]);
  useEffect(() => () => proof?.urls.forEach((url) => URL.revokeObjectURL(url)), [proof]);
  return { proof, error, retry: () => retry((n) => n + 1), ready: proof?.paper === paper && !error };
}

export type ProofState = ReturnType<typeof useProof>;
