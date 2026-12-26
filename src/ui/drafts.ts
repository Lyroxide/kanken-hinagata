import { samplePaper } from '../data/sample.ts';
import { progress } from '../model/check.ts';
import { parseFile } from '../model/file.ts';
import { levelOf } from '../model/paper.ts';
import type { Level, Paper } from '../model/paper.ts';

// GitHub Pages can host many apps on one origin. Keep /repo/ and /repo/index.html together.
const directory = location.pathname.replace(/\/index\.html$/, '/');
export const prefix = `moshi-v1:${directory}:`;
const legacy = `moshi-v1:${directory}index.html:`;
const current = prefix + 'current';
const timestamp = (id: string) => prefix + 'updated:' + id;
export const viewKey = (id: string) => prefix + 'view:' + id;
const sampleSeen = prefix + 'sample-2';

export interface Draft {
  id: string;
  key: string;
  paper: Paper;
  raw: string | null;
  preserve?: boolean;
}

export interface DraftInfo {
  id: string;
  title: string;
  level: Level;
  raw: string;
  updated: number;
  done: number;
  total: number;
}

export function newDraft(paper: Paper): Draft {
  const id = crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
  return { id, key: prefix + 'draft:' + id, paper, raw: null };
}

function needsOriginal(raw: string, paper: Paper): boolean {
  if (raw === JSON.stringify(paper)) return false;
  const canonical = (value: unknown) => JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
  try { return canonical(JSON.parse(raw)) !== canonical(paper); }
  catch { return true; }
}

export function readDraft(id: string): Draft | null {
  for (const root of [prefix, legacy]) {
    const key = root + 'draft:' + id;
    const raw = localStorage.getItem(key);
    if (raw) {
      const { paper } = parseFile(raw);
      return { id, key, raw, paper, preserve: needsOriginal(raw, paper) };
    }
  }
  return null;
}

const completionCache = new Map<DraftInfo['id'], Pick<DraftInfo, 'raw' | 'done' | 'total'>>();

function completion(id: string, raw: string, paper: Paper) {
  const cached = completionCache.get(id);
  if (cached?.raw === raw) return cached;
  const sections = Object.entries(progress(paper)).filter(([name]) => name !== 'meta').map(([, section]) => section);
  const count = { raw, done: sections.reduce((n, s) => n + s.done, 0), total: sections.reduce((n, s) => n + s.total, 0) };
  completionCache.set(id, count);
  return count;
}

const draftRoot = (key: string) => [prefix, legacy].find((root) => key.startsWith(root + 'draft:'));
export const isDraftKey = (key: string) => !!draftRoot(key);

export function* storedDrafts(exclude?: string) {
  try {
    for (const name of Object.keys(localStorage)) {
      const start = draftRoot(name);
      if (!start) continue;
      const id = name.slice(start.length + 'draft:'.length);
      if (id === exclude) continue;
      try {
        const draft = readDraft(id);
        if (draft?.raw && draft.key === name) yield { id, paper: draft.paper, raw: draft.raw };
      } catch {}
    }
  } catch {}
}

export function listDrafts(): DraftInfo[] {
  const items: DraftInfo[] = [];
  for (const { id, paper, raw } of storedDrafts()) {
    try {
      const updated = new Date(Number(localStorage.getItem(timestamp(id)))).getTime() || 0;
      items.push({ id, title: paper.meta.title || '無題の模試', level: levelOf(paper), updated, ...completion(id, raw, paper) });
    } catch {}
  }
  return items.sort((a, b) => b.updated - a.updated);
}

export function initialDraft(): Draft {
  try {
    let tab: string | null = null;
    try { tab = sessionStorage.getItem(current); } catch {}
    const ids = [tab, localStorage.getItem(current), localStorage.getItem(legacy + 'current')];
    for (const id of new Set(ids)) {
      if (!id) continue;
      try {
        const draft = readDraft(id);
        if (draft) return draft;
      } catch {}
    }
    const [latest] = listDrafts();
    if (latest) return readDraft(latest.id) ?? newDraft(samplePaper);
  } catch {}
  return newDraft(samplePaper);
}

export function saveDraft(previous: Draft, paper: Paper): Draft {
  const raw = JSON.stringify(paper);
  const existing = localStorage.getItem(previous.key);
  const fork = (existing !== previous.raw || previous.preserve) && existing !== raw;
  const draft = fork ? newDraft(paper) : previous;
  if (existing !== raw) localStorage.setItem(draft.key, raw);
  return { id: draft.id, key: draft.key, paper, raw };
}

export function remember(draft: Draft, edited: boolean) {
  try { sessionStorage.setItem(current, draft.id); } catch {}
  try {
    if (localStorage.getItem(current) !== draft.id) localStorage.setItem(current, draft.id);
    if (edited) localStorage.setItem(timestamp(draft.id), String(Date.now()));
    if (draft.paper === samplePaper) localStorage.setItem(sampleSeen, draft.id);
  } catch {}
}

export function removeDraft({ id, raw }: DraftInfo): boolean {
  const stored = readDraft(id);
  if (!stored || raw !== stored.raw) return false;
  localStorage.removeItem(stored.key);
  localStorage.removeItem(timestamp(id));
  localStorage.removeItem(viewKey(id));
  completionCache.delete(id);
  return true;
}

export async function pristineOldSample(draft: Draft): Promise<boolean> {
  const { raw } = draft;
  if (raw?.length !== 6170 || !crypto.subtle || localStorage.getItem(sampleSeen)) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return hex === '27979c36d692dbdefef305a59febbe091934422791cd8039ce8f72c6c3d5e7ed'
    && localStorage.getItem(draft.key) === raw && !localStorage.getItem(sampleSeen);
}
