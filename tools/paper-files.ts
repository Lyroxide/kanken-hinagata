import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMarkdownPaper } from '../src/model/markdown.ts';

export function paperFiles(paths: string[]) {
  const files = new Set<string>();
  const explicit = new Set(paths.map((path) => resolve(path)));
  const failed: string[] = [];
  function collect(folder: string) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) collect(path);
      else if (entry.isFile() && /\.md$/i.test(entry.name)) files.add(path);
    }
  }
  for (const path of explicit) {
    try {
      if (statSync(path).isDirectory()) collect(path);
      else files.add(path);
    } catch {
      failed.push(path);
    }
  }
  const read = (path: string) => {
    const source = readFileSync(path, 'utf8');
    return explicit.has(path) || isMarkdownPaper(source) ? source : null;
  };
  return { files: [...files].sort(), failed, read };
}
