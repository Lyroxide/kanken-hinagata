import { inflateSync } from 'fflate';
import type { FontId, Fonts, GlyphData, GlyphSource, Item } from '../layout/display.ts';

export type FontLoader = (path: string) => Promise<Uint8Array>;

const FONT_IDS: readonly FontId[] = ['mincho', 'gothic', 'title', 'sans', 'fallback'];
const ALWAYS_USED: readonly FontId[] = ['mincho', 'gothic', 'title', 'sans'];

interface PackIndex {
  sizes: number[];
  chars: string;
  variants: string;
  defaults?: Record<string, string>;
  advances: Record<string, string>;
}

const CODE_POINT_BITS = 21;
const CODE_POINT_MASK = (1 << CODE_POINT_BITS) - 1;
const VERTICAL_BIT = 0x80000000;

export class FontLoadError extends Error {
  readonly path: string;

  constructor(path: string, cause: unknown) {
    super(`フォントを読み込めませんでした（${path}）: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'FontLoadError';
    this.path = path;
  }
}

function keyOf(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  const selector = char.codePointAt(code > 0xffff ? 2 : 1);
  if (selector === undefined) return code;
  if (selector >= 0xfe00 && selector <= 0xfe0f) return code | ((selector - 0xfe00 + 1) << CODE_POINT_BITS);
  if (selector >= 0xe0100 && selector <= 0xe01ef) return code | ((selector - 0xe0100 + 17) << CODE_POINT_BITS);
  return code;
}

function forEachInRuns(runs: string, visit: (code: number) => void): void {
  if (!runs) return;
  let next = 0;
  for (const run of runs.split(',')) {
    const [gap, more = '0'] = run.split('+');
    next += parseInt(gap, 36);
    for (const last = next + parseInt(more, 36); next <= last; next++) visit(next);
  }
}

class Pack {
  readonly chunkOf = new Map<number, number>();
  readonly advances = new Map<number, number>();
  readonly #sizes: number[];
  readonly #defaults = new Set<number>();
  readonly #upright = new Map<number, GlyphData>();
  readonly #vertical = new Map<number, GlyphData>();

  constructor(index: PackIndex) {
    this.#sizes = index.sizes;
    let chunk = 0;
    let room = index.sizes[0];
    const add = (key: number) => {
      if (room === 0) room = index.sizes[++chunk];
      this.chunkOf.set(key, chunk);
      room--;
    };
    forEachInRuns(index.chars, add);
    for (const [variant] of index.variants.matchAll(/.[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu)) add(keyOf(variant));
    for (const [selector, runs] of Object.entries(index.defaults ?? {})) {
      forEachInRuns(runs, (code) => this.#defaults.add(keyOf(String.fromCodePoint(code, Number(selector)))));
    }
    for (const [advance, runs] of Object.entries(index.advances)) {
      forEachInRuns(runs, (code) => this.advances.set(code, Number(advance)));
    }
  }

  exact(key: number): boolean {
    return this.chunkOf.has(key) || this.#defaults.has(key);
  }

  key(char: string): number | undefined {
    const key = keyOf(char);
    if (this.chunkOf.has(key)) return key;
    const base = key & CODE_POINT_MASK;
    return this.chunkOf.has(base) ? base : undefined;
  }

  glyph(key: number, vertical: boolean): GlyphData | undefined {
    return (vertical ? this.#vertical.get(key) : undefined) ?? this.#upright.get(key);
  }

  addChunk(chunk: number, file: Uint8Array): void {
    const data = inflateSync(file);
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const count = view.getUint16(0);
    let outlineAt = 2 + count * 8;
    let characters = 0;
    for (let at = 2; at < 2 + count * 8; at += 8) {
      const bits = view.getUint32(at);
      const end = outlineAt + view.getUint16(at + 6);
      if (end > data.length || this.chunkOf.get(bits & ~VERTICAL_BIT) !== chunk) throw new Error('索引と一致しません');
      const glyph = { advance: view.getUint16(at + 4), outline: data.subarray(outlineAt, end) };
      outlineAt = end;
      if (bits >= VERTICAL_BIT) {
        this.#vertical.set(bits - VERTICAL_BIT, glyph);
      } else {
        characters++;
        this.#upright.set(bits, glyph);
      }
    }
    if (characters !== this.#sizes[chunk] || outlineAt !== data.length) throw new Error('索引と一致しません');
  }
}

export class FontStore implements Fonts, GlyphSource {
  readonly #load: FontLoader;
  readonly #packs = new Map<FontId, Pack>();
  readonly #files = new Map<string, Promise<void>>();
  readonly #loaded = new Set<string>();

  constructor(load: FontLoader) {
    this.#load = load;
  }

  async init(): Promise<void> {
    await Promise.all(
      FONT_IDS.map(async (font) => {
        await this.#once(`${font}/index.json`, (file) => {
          this.#packs.set(font, new Pack(JSON.parse(new TextDecoder().decode(file))));
        });
        if (ALWAYS_USED.includes(font)) await this.#loadChunk(font, 0);
      }),
    );
  }

  async ensure(items: Iterable<Item>): Promise<void> {
    const missing = [...this.#chunksOf(items)].filter(([path]) => !this.#loaded.has(path));
    await Promise.all(missing.map(([, { font, chunk }]) => this.#loadChunk(font, chunk)));
  }

  ready(items: Iterable<Item>): boolean {
    return [...this.#chunksOf(items).keys()].every((path) => this.#loaded.has(path));
  }

  resolve(font: FontId, char: string): FontId | null {
    const key = keyOf(char);
    const faces = [font, 'mincho', 'fallback'] as const;
    for (const id of faces) if (this.#pack(id).exact(key)) return id;
    if (key > CODE_POINT_MASK) for (const id of faces) if (this.#pack(id).exact(key & CODE_POINT_MASK)) return id;
    return null;
  }

  supportsVariant(char: string): boolean {
    const face = this.resolve('mincho', char);
    return face !== null && this.#pack(face).exact(keyOf(char));
  }

  advance(font: FontId, char: string): number {
    const id = this.resolve(font, char);
    if (id === null) return 1;
    const pack = this.#pack(id);
    return (pack.advances.get(pack.key(char)!) ?? 1000) / 1000;
  }

  glyph(font: FontId, char: string, vertical: boolean): GlyphData | undefined {
    const pack = this.#pack(font);
    const key = pack.key(char);
    return key === undefined ? undefined : pack.glyph(key, vertical);
  }

  async loadGlyph(font: FontId, char: string): Promise<GlyphData | undefined> {
    const id = this.resolve(font, char);
    if (!id) return;
    const pack = this.#pack(id);
    const key = pack.key(char)!;
    await this.#loadChunk(id, pack.chunkOf.get(key)!);
    return pack.glyph(key, false);
  }

  #pack(font: FontId): Pack {
    const pack = this.#packs.get(font);
    if (!pack) throw new Error('FontStore.init() has not finished');
    return pack;
  }

  #chunksOf(items: Iterable<Item>): Map<string, { font: FontId; chunk: number }> {
    const chunks = new Map<string, { font: FontId; chunk: number }>();
    for (const item of items) {
      if (item.kind !== 'text') continue;
      const pack = this.#pack(item.font);
      for (const char of item.chars) {
        const key = pack.key(char);
        if (key === undefined) continue;
        const chunk = pack.chunkOf.get(key)!;
        chunks.set(chunkPath(item.font, chunk), { font: item.font, chunk });
      }
    }
    return chunks;
  }

  #loadChunk(font: FontId, chunk: number): Promise<void> {
    return this.#once(chunkPath(font, chunk), (file) => this.#pack(font).addChunk(chunk, file));
  }

  #once(path: string, accept: (file: Uint8Array) => void): Promise<void> {
    const known = this.#files.get(path);
    if (known) return known;
    const loading = this.#load(path)
      .then((file) => {
        accept(file);
        this.#loaded.add(path);
      })
      .catch((cause: unknown) => {
        this.#files.delete(path);
        throw new FontLoadError(path, cause);
      });
    this.#files.set(path, loading);
    return loading;
  }
}

function chunkPath(font: FontId, chunk: number): string {
  return `${font}/${chunk}.bin`;
}

export function browserLoader(base: string | URL = new URL('fonts/', document.baseURI)): FontLoader {
  return async (path) => {
    const response = await fetch(new URL(path, base));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
}
