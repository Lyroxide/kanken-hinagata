import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FontStore } from './store.ts';
import type { FontLoader } from './store.ts';

const PUBLIC_FONTS = fileURLToPath(new URL('../../public/fonts/', import.meta.url));

export function fileLoader(directory = PUBLIC_FONTS): FontLoader {
  return async (path) => new Uint8Array(await readFile(`${directory}/${path}`));
}

export async function openFonts(directory?: string): Promise<FontStore> {
  const store = new FontStore(fileLoader(directory));
  await store.init();
  return store;
}
