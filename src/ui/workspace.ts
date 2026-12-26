import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { samplePaper } from '../data/sample.ts';
import { emptyPaper, levelOf } from '../model/paper.ts';
import type { Paper } from '../model/paper.ts';
import { indexSavedQuestions } from '../model/saved-questions.ts';
import { shareUnchanged } from '../model/sharing.ts';
import {
  initialDraft, isDraftKey, listDrafts, newDraft, pristineOldSample, readDraft, remember, removeDraft, saveDraft, storedDrafts,
} from './drafts.ts';
import type { Draft, DraftInfo } from './drafts.ts';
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
type Removal = { result: 'refused' | 'removed' } | { result: 'replaced'; paper: Paper; id: string };

export function useWorkspace() {
  const [state, set] = useState(() => session(initialDraft()));
  const { opened, paper, past, future } = state;
  const [id, setId] = useState(opened.id);
  const [revision, refreshDrafts] = useState(0);
  const savedQuestions = useMemo(() => indexSavedQuestions(Array.from(storedDrafts(id), (draft) => draft.paper)), [id, revision]);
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
      if (event && (!event.key || (event.key !== last.key && isDraftKey(event.key)))) refreshDrafts((n) => n + 1);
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
      const copy = structuredClone(s.paper);
      edit(copy);
      const next = shareUnchanged(s.paper, copy);
      if (next === s.paper) return s;
      const grouped = field && s.field === field && now - s.time < 800;
      return {
        opened: s.opened, paper: next, field, time: now, future: [],
        past: grouped ? s.past : [...s.past.slice(-74), s.paper],
      };
    });
  };
  const undo = () => {
    set((s) => s.past.length ? {
      ...s, paper: s.past.at(-1)!, past: s.past.slice(0, -1), future: [s.paper, ...s.future], field: undefined,
    } : s);
    return past.at(-1);
  };
  const redo = () => {
    set((s) => s.future.length ? {
      ...s, paper: s.future[0], past: [...s.past, s.paper], future: s.future.slice(1), field: undefined,
    } : s);
    return future.at(0);
  };
  const remove = (draft: DraftInfo): Removal => {
    if (!removeDraft(draft)) return { result: 'refused' };
    if (draft.id !== id) {
      refreshDrafts((n) => n + 1);
      return { result: 'removed' };
    }
    const [latest] = listDrafts();
    const other = (latest && readDraft(latest.id)) ?? newDraft(emptyPaper(levelOf(paper)));
    set(session(other));
    return { result: 'replaced', paper: other.paper, id: other.id };
  };

  return {
    id, editorKey: opened.id, status, saved, forked: id !== opened.id, savedQuestions,
    paper, change, undo, redo, canUndo: !!past.length, canRedo: !!future.length,
    create: (value: Paper) => set(session(newDraft(value))),
    open: (id: string) => {
      const draft = readDraft(id);
      if (!draft) throw new Error('模試が見つかりません。');
      set(session(draft));
      return draft.paper;
    },
    remove,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
