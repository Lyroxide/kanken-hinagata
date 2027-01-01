import { zipSync } from 'fflate';
import {
  Archive, Bookmark, Check, ChevronDown, ChevronRight, CircleAlert, Copy, Download, FileDown, FilePlus2,
  FileText, FolderOpen, LoaderCircle, NotebookText, ShieldCheck, Trash2, Upload,
} from 'lucide-preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { samples } from '../data/samples.ts';
import type { Problem } from '../model/check.ts';
import { parseFile, pdfName, saveName, serialize } from '../model/file.ts';
import { defaultTitle, emptyPaper, levelNames, levelOf } from '../model/paper.ts';
import type { Level, Paper } from '../model/paper.ts';
import { renderPdf } from '../render/pdf.ts';
import type { PaperSize } from '../render/pdf.ts';
import { Confirm, Dialog, download, IconButton, Notify, Segments, shortcut } from './controls.tsx';
import { listDrafts } from './drafts.ts';
import type { DraftInfo } from './drafts.ts';
import { passageType } from './proof.ts';
import type { ProofState } from './proof.ts';
import type { Workspace } from './workspace.ts';

export const saveFile = (paper: Paper) => download(serialize(paper), saveName(paper), 'application/json');
const modified = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

interface FilesProps {
  workspace: Workspace;
  loaded: (paper: Paper, id?: string) => void;
  report: (title: string, messages: string[]) => void;
}

export function Files({ workspace, loaded, report }: FilesProps) {
  const { paper, id, saved, create, open, remove } = workspace;
  const wrapper = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const latestRead = useRef(0);
  const canLeave = useRef(saved);
  canLeave.current = saved;
  const [visible, setVisible] = useState(false);
  const [level, setLevel] = useState<Level>(levelOf(paper));
  const [deleting, setDeleting] = useState<DraftInfo | null>(null);
  const [protectedStorage, protect] = useState<boolean | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [dropping, setDropping] = useState(false);
  const notify = useContext(Notify);
  const drafts = visible ? listDrafts() : [];
  useEffect(() => {
    if (!visible) return;
    if (typeof navigator.storage?.persist === 'function' && typeof navigator.storage.persisted === 'function') {
      void navigator.storage.persisted().then(protect).catch(() => protect(null));
    }
    const outside = (e: Event) => {
      if (!wrapper.current?.contains(e.target as Node)) setVisible(false);
    };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setVisible(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [visible]);

  const requestProtection = async () => {
    setRequesting(true);
    try {
      if (await navigator.storage.persist()) {
        protect(true);
        return;
      }
    } catch {}
    finally { setRequesting(false); }
    setVisible(false);
    report('保存領域を保護できませんでした', ['ブラウザの自動削除に備えて、編集データを JSON で保存してください。']);
  };

  const switchTo = (task: () => void) => {
    latestRead.current++;
    setVisible(false);
    if (!canLeave.current) setPending(() => task);
    else task();
  };
  const add = (value: Paper) => switchTo(() => {
    create(value);
    loaded(value);
  });
  const readFile = async (file: File) => {
    const token = ++latestRead.current;
    try {
      if (file.size > 16_000_000) throw new Error('ファイルが大きすぎます。16 MB以内の JSON を選んでください。');
      const source = await file.text();
      if (token !== latestRead.current) return;
      const { paper, notices } = parseFile(source);
      switchTo(() => {
        create(paper);
        loaded(paper);
        if (notices.length) report('読み込み結果', notices);
      });
    } catch (error) {
      if (token !== latestRead.current) return;
      report('読み込みエラー', [error instanceof Error ? error.message : 'ファイルを読み込めませんでした。']);
    }
  };
  const latestReader = useRef(readFile);
  latestReader.current = readFile;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const busy = () => !!document.querySelector('dialog[open]');
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = busy() ? 'none' : 'copy';
      setDropping(!busy());
    };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDropping(false); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDropping(false);
      if (busy()) return;
      const files = [...e.dataTransfer!.files];
      if (files.length > 1) report('読み込みエラー', ['ファイルは1つずつドロップしてください。']);
      else if (files.length) void latestReader.current(files[0]);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return (
    <div class="files" ref={wrapper}>
      {dropping && <div class="drop-target"><p><Upload />ここにドロップして開く<small>編集データ（JSON）</small></p></div>}
      <input ref={input} type="file" accept=".json,application/json" hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void readFile(file);
        }} />
      <button class="button files-button" aria-label="ファイル" aria-expanded={visible} onClick={() => {
        setLevel(levelOf(paper));
        setVisible(!visible);
      }}>
        <FolderOpen /><span class="label">ファイル</span><ChevronDown />
      </button>
      {visible && <div class="file-menu">
        <div class="file-level">新しい模試の級<Segments label="新しい模試の級" options={[['1', levelNames[1]], ['jun1', levelNames.jun1]]}
          value={level} onChange={setLevel} /></div>
        <button onClick={() => add(emptyPaper(level))}><FilePlus2 /><span class="label">新規作成</span></button>
        <button onClick={() => add(samples[level])}><NotebookText /><span class="label">見本から作成</span></button>
        <button onClick={() => { setVisible(false); input.current?.click(); }}><Upload /><span class="label">ファイルを開く</span><small>JSON</small></button>
        <button onClick={() => { setVisible(false); saveFile(paper); }}><FileDown /><span class="label">編集データを保存</span><small>JSON<span class="key-hint"> · {shortcut('Ctrl+S')}</span></small></button>
        <button onClick={() => add({ ...paper, meta: { ...paper.meta, title: (paper.meta.title || '無題の模試') + '（複製）' } })}>
          <Copy /><span class="label">この模試を複製</span>
        </button>
        {protectedStorage !== null && <button class="protect" disabled={requesting || protectedStorage}
          title="ブラウザによるサイトデータの自動削除を防ぐ設定です。手動の削除は防げません。"
          onClick={() => void requestProtection()}>
          <ShieldCheck /><span class="label">{protectedStorage ? '保存領域を保護済み' : '保存領域を保護'}</span>
        </button>}
        {drafts.length > 0 && <>
          <h3>このブラウザの模試</h3>
          <div class="drafts">
            {drafts.map((draft) => (
              <div class="draft" key={draft.id}>
                <button aria-current={draft.id === id} title={draft.title} onClick={() => switchTo(() => {
                  try {
                    loaded(open(draft.id), draft.id);
                  } catch { report('読み込みエラー', ['保存した模試を開けませんでした。']); }
                })}>{draft.id === id ? <Check /> : <FileText />}<span class="draft-title">{draft.title}</span>
                  <span class="draft-info">
                    {draft.level === 'jun1' && <small>{levelNames.jun1}</small>}
                    <small title="入力済みの問題数">{draft.done} / {draft.total}問</small>
                    {draft.updated > 0 && <small>{modified.format(draft.updated)}</small>}
                  </span>
                </button>
                {(draft.id !== id || saved) && <IconButton label="模試を削除" onClick={() => { setDeleting(draft); setVisible(false); }}><Trash2 /></IconButton>}
              </div>
            ))}
          </div>
        </>}
      </div>}
      {deleting && <Confirm title="保存した模試を削除しますか？" action="削除" cancel={() => setDeleting(null)}
        accept={() => {
          setDeleting(null);
          try {
            const removed = remove(deleting);
            if (removed.result === 'refused') report('削除を取り消しました', ['別のタブで模試が変更または削除されました。']);
            if (removed.result !== 'replaced') return;
            loaded(removed.paper, removed.id);
            notify(`「${removed.paper.meta.title || '無題の模試'}」を開きました。`);
          } catch { report('削除できませんでした', ['保存先を確認してください。']); }
        }}>「{deleting.title}」をこのブラウザから削除します。{deleting.id === id && '編集中の模試です。削除すると、ほかの模試か白紙の模試に切り替わります。'}</Confirm>}
      {pending && <Confirm title="保存されていない変更があります" action="移動する" cancel={() => setPending(null)}
        accept={() => { pending(); setPending(null); }}>この模試を閉じると変更が失われます。</Confirm>}
    </div>
  );
}

interface ExportProps extends ProofState {
  unconfirmedProblems: Problem[];
  size: PaperSize;
  setSize: (size: PaperSize) => void;
  close: () => void;
  check: () => void;
  flagged: number;
  checkFlagged: () => void;
}

type Output = 'questions' | 'answers' | 'both';

export function ExportDialog({ size, setSize, unconfirmedProblems, proof, error, retry, ready, close, check, flagged, checkFlagged }: ExportProps) {
  const [busy, setBusy] = useState<Output | null>(null);
  const [failed, setFailed] = useState('');
  const blocked = unconfirmedProblems.some((p) => p.blocksPrint);
  const characters = unconfirmedProblems.filter((p) => p.kanji).length;
  const overlaps = unconfirmedProblems.filter((p) => p.overlap).length;
  const type = passageType(proof, size);
  const exportFile = async (target: Output) => {
    if (busy || !proof || !ready || blocked) return;
    setBusy(target);
    setFailed('');
    try {
      const { paper, fonts, pages } = proof;
      const { title, author } = paper.meta;
      const base = title || defaultTitle(paper);
      const pdf = (kind: 'questions' | 'answers') => renderPdf(kind === 'questions' ? pages.slice(0, 2) : [pages[2]], fonts, {
        paper: size, title: base + (kind === 'questions' ? '　試験問題' : '　標準解答'), author,
      });
      if (target === 'both') {
        const files = { [pdfName(paper, 'questions')]: pdf('questions'), [pdfName(paper, 'answers')]: pdf('answers') };
        download(zipSync(files, { level: 0 }), saveName(paper).replace(/\.json$/, '.zip'), 'application/zip');
      } else download(pdf(target), pdfName(paper, target), 'application/pdf');
    } catch {
      setFailed('PDFを作成できませんでした。入力内容を確認してください。');
    } finally {
      setBusy(null);
    }
  };
  const icon = (value: Output) => busy === value ? <LoaderCircle class="spin" /> : <Download />;
  const disabled = !ready || !!busy || blocked;
  return (
    <Dialog title="PDF出力" class="export" onClose={close}>
      <div class="dialog-body stack">
        <div class="row-heading"><span>用紙サイズ（横）
          <small class="print-size">{size === 'B4' ? '364 × 257 mm' : '297 × 210 mm'}</small>
        </span><Segments label="用紙サイズ" options={[['B4', 'B4'], ['A4', 'A4']]}
          value={size} onChange={setSize} /></div>
        {ready && type?.small && <p role="status" class="small-print">
          文章題の本文が小さくなります（{size}で約{type.points} pt）。
          {size === 'A4' ? `B4では約${passageType(proof, 'B4')!.points} ptです。` : '印刷前に文章の長さをご確認ください。'}
        </p>}
        {error && <div class="error">{error}<button class="button" onClick={retry}><span class="label">再読み込み</span></button></div>}
        {ready && unconfirmedProblems.length > 0 &&
          <button class="review-message" onClick={check}>
            <CircleAlert /><span>{blocked ? '印刷できない項目を確認してください' : <>
              未入力・要確認の項目が{unconfirmedProblems.length}件あります
              {!!overlaps && <small>うち重複・答えのヒント {overlaps}件</small>}
              {!!characters && <small>うち漢字の確認 {characters}件（異体字・配当外漢字など）</small>}
            </>}</span>
            <ChevronRight />
          </button>}
        {flagged > 0 && <button class="review-message later" onClick={checkFlagged}>
          <Bookmark /><span>あとで見直す問題が{flagged}問残っています</span><ChevronRight />
        </button>}
        <div class="export-options">
          {(['questions', 'answers'] as const).map((kind, i) => (
            <button disabled={disabled} onClick={() => void exportFile(kind)}>
              <span class="export-image">{proof && <img src={proof.urls[i * 2]} alt="" />}</span>
              <span>{i ? '標準解答' : '問題用紙'}<small>PDF · {i ? 1 : 2}ページ</small></span>
              {icon(kind)}
            </button>
          ))}
        </div>
        {failed && <p class="error">{failed}</p>}
        <button class="button primary" disabled={disabled} onClick={() => void exportFile('both')}>
          <Archive /><span class="label">まとめてダウンロード（ZIP）</span>
        </button>
      </div>
    </Dialog>
  );
}
