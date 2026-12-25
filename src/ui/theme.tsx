import { Moon, Sun } from 'lucide-preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { IconButton } from './controls.tsx';

const root = document.documentElement;
const key = root.dataset.themeKey!;
const system = matchMedia('(prefers-color-scheme: dark)');

function preference() {
  try {
    const value = localStorage.getItem(key);
    if (value === 'dark' || value === 'light') return value;
  } catch {}
}

export function ThemeToggle() {
  const [chosen, choose] = useState(preference);
  const [systemDark, setSystemDark] = useState(system.matches);
  const dark = chosen ? chosen === 'dark' : systemDark;
  useLayoutEffect(() => {
    root.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  useEffect(() => {
    const update = () => setSystemDark(system.matches);
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) choose(preference());
    };
    system.addEventListener('change', update);
    window.addEventListener('storage', sync);
    return () => {
      system.removeEventListener('change', update);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    choose(next);
    try { localStorage.setItem(key, next); } catch {}
  };
  return <IconButton label="ダークモード" aria-pressed={dark} data-tip={dark ? 'ライトモードに切り替え' : 'ダークモードに切り替え'}
    onClick={toggle}>{dark ? <Sun /> : <Moon />}</IconButton>;
}
