import { X } from 'lucide-preact';
import { createContext } from 'preact';
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';

export const Notify = createContext<(message: string) => void>(() => {});

const apple = /Mac|iPhone|iPad/.test(navigator.platform);
export const shortcut = (keys: string) => apple ? keys.replace('Ctrl+', '⌘').replace('Shift+', '⇧') : keys;
export const withKeys = (text: string, keys: string) => `${text}（${shortcut(keys)}）`;

type IconProps = JSX.IntrinsicElements['button'] & { label: string; keys?: string; children: ComponentChildren };

export function IconButton({ label, keys, children, class: name = '', ...props }: IconProps) {
  return <button type="button" class={`icon-button ${name}`} aria-label={label} data-tip={keys ? withKeys(label, keys) : label}
    {...props}>{children}</button>;
}

export const Ribbon = () => <i class="ribbon" role="img" aria-label="あとで見直す問題あり" />;

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  class?: string;
}

export function Dialog({ title, onClose, children, class: name = '' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} class={name} aria-labelledby={heading} onCancel={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="dialog-inner">
        <header class="dialog-heading">
          <h2 id={heading}>{title}</h2>
          <IconButton label="閉じる" onClick={onClose}><X /></IconButton>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm({ title, children, action, cancel, accept }: {
  title: string; children: ComponentChildren; action: string; cancel: () => void; accept: () => void;
}) {
  return (
    <Dialog title={title} onClose={cancel}>
      <div class="dialog-body">{children}</div>
      <footer class="dialog-footer">
        <button class="button" onClick={cancel}><span class="label">キャンセル</span></button>
        <button class="button primary" onClick={accept}><span class="label">{action}</span></button>
      </footer>
    </Dialog>
  );
}

export function Segments<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div class="segments" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export function download(data: string | Uint8Array, name: string, mime: string) {
  const blob = new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type: mime });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.download = name;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
