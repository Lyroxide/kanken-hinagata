import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { samplePaper } from '../data/sample.ts';
import type { Paper } from '../model/paper.ts';
import { initialDraft, newDraft, pristineOldSample, readDraft, remember, removeDraft, saveDraft } from './drafts.ts';
import type { Draft } from './drafts.ts';
import type { Change } from './sections.ts';

interface Session {
  opened: Draft;
  paper: Paper;
  past: Paper[];
  future: Paper[];
  field?: string;
  time: number;
}

function session(opened: Draft): Session {
  return { opened, paper: opened.paper, past: [], future: [], time: 0 };
}

type Status = 'saved' | 'changed' | 'failed';

export function useWorkspace() {
  const [state, set] = useState(() => session(initialDraft()));
  const { opened, paper, past, future } = state;
  const [id, setId] = useState(opened.id);
  const [status, setStatus] = useState<Status>('saved');
  const previous = useRef<{ opened: Draft; last: Draft } | null>(null);

  useEffect(() => {
    void pristineOldSample(opened).then((pristine) => {
      if (pristine) set((s) => s === state ? session(newDraft(samplePaper)) : s);
    }).catch(() => {});
  }, []);

  useLayoutEffect(() => {
    const same = previous.current?.opened === opened;
    const before = same ? previous.current!.last : opened;
    const editing = same || opened.raw === null;
    let last: Draft;
    try {
      last = editing ? saveDraft(before, paper) : opened;
      previous.current = { opened, last };
      setId(last.id);
      remember(last, editing);
    } catch {
      setId(before.id);
      setStatus('failed');
      return;
    }
    const check = (event?: StorageEvent) => {
      if (event?.key && event.key !== last.key) return;
      try {
        setStatus(localStorage.getItem(last.key) === last.raw ? 'saved' : 'changed');
      } catch { setStatus('failed'); }
    };
    check();
    window.addEventListener('storage', check);
    return () => window.removeEventListener('storage', check);
  }, [opened, paper]);

  const saved = status === 'saved';
  useEffect(() => {
    if (saved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saved]);

  const change: Change = (edit, field) => {
    const now = Date.now();
    set((s) => {
      const next = structuredClone(s.paper);
      edit(next);
      if (JSON.stringify(next) === JSON.stringify(s.paper)) return s;
      const grouped = field && s.field === field && now - s.time < 800;
      return {
        opened: s.opened, paper: next, field, time: now, future: [],
        past: grouped ? s.past : [...s.past.slice(-74), s.paper],
      };
    });
  };
  const undo = () => set((s) => s.past.length ? {
    ...s, paper: s.past.at(-1)!, past: s.past.slice(0, -1), future: [s.paper, ...s.future], field: undefined,
  } : s);
  const redo = () => set((s) => s.future.length ? {
    ...s, paper: s.future[0], past: [...s.past, s.paper], future: s.future.slice(1), field: undefined,
  } : s);

  return {
    id, editorKey: opened.id, status, saved, forked: id !== opened.id,
    paper, change, undo, redo, canUndo: !!past.length, canRedo: !!future.length,
    create: (value: Paper) => set(session(newDraft(value))),
    open: (id: string) => {
      const draft = readDraft(id);
      if (!draft) throw new Error('模試が見つかりません。');
      set(session(draft));
      return draft.paper;
    },
    remove: removeDraft,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
