import type { FontId, GlyphData } from '../layout/display.ts';
import type { PdfFile, Ref } from './pdf-file.ts';
import { codes, utf16Hex } from './pdf-file.ts';
import { ASCENT, buildTrueType, DESCENT, UNITS_PER_EM } from './truetype.ts';

export type WritingMode = 'H' | 'V';

interface Look {
  name: string;
  serif: boolean;
  stem: number;
}

/** Generic names: the sources are modified, and some of their names are trademarks. */
const LOOKS: Record<FontId, Look> = {
  mincho: { name: 'Mincho-Regular', serif: true, stem: 80 },
  gothic: { name: 'Gothic-Bold', serif: false, stem: 120 },
  title: { name: 'Mincho-Black', serif: true, stem: 160 },
  sans: { name: 'Sans-Regular', serif: false, stem: 85 },
  fallback: { name: 'MinchoRare-Regular', serif: true, stem: 60 },
};

const NOTDEF: GlyphData = { advance: UNITS_PER_EM, outline: new Uint8Array(0) };
/** Full-width glyphs hang from the middle of the top of their em box and lead down by 1 em. */
const VERTICAL_METRICS = `[${ASCENT} -${UNITS_PER_EM}]`;
const ENTRIES_PER_BLOCK = 100;

export class FontSubset {
  readonly modes = new Set<WritingMode>();
  readonly #look: Look;
  readonly #glyphs: GlyphData[] = [NOTDEF];
  readonly #chars: string[] = [''];
  readonly #ids = new Map<GlyphData, Map<string, number>>();

  constructor(font: FontId) {
    this.#look = LOOKS[font];
  }

  /** The code of a glyph. Characters that share an outline get separate codes, so that each can be copied from the PDF. */
  codeOf(char: string, glyph: GlyphData): number {
    let ids = this.#ids.get(glyph);
    if (!ids) this.#ids.set(glyph, (ids = new Map()));
    let id = ids.get(char);
    if (id === undefined) {
      id = this.#glyphs.push(glyph) - 1;
      this.#chars.push(char);
      ids.set(char, id);
    }
    return id;
  }

  write(file: PdfFile): Map<WritingMode, Ref> {
    const { serif, stem } = this.#look;
    const { file: program, bounds } = buildTrueType(this.#glyphs);
    const name = `/${subsetTag(this.#chars)}+${this.#look.name}`;
    const flags = 4 + (serif ? 2 : 0);
    const { xMin, yMin, xMax, yMax } = bounds;
    const fontFile = file.addStream(program, `/Length1 ${program.length} `);
    const descriptor = file.add(
      `<< /Type /FontDescriptor /FontName ${name} /Flags ${flags} /FontBBox [${xMin} ${yMin} ${xMax} ${yMax}] /ItalicAngle 0 ` +
        `/Ascent ${ASCENT} /Descent ${DESCENT} /CapHeight 700 /StemV ${stem} /FontFile2 ${fontFile} >>`,
    );
    const descendant = file.add(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${name} /FontDescriptor ${descriptor} /CIDToGIDMap /Identity ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
        `/DW ${UNITS_PER_EM} ${this.#widths()}/DW2 ${VERTICAL_METRICS} >>`,
    );
    const toUnicode = file.addStream(this.#toUnicode());
    const composite = (mode: WritingMode) =>
      file.add(
        `<< /Type /Font /Subtype /Type0 /BaseFont ${name} /Encoding /Identity-${mode} ` +
          `/DescendantFonts [${descendant}] /ToUnicode ${toUnicode} >>`,
      );
    return new Map([...this.modes].sort().map((mode) => [mode, composite(mode)]));
  }

  #widths(): string {
    const runs: string[] = [];
    this.#glyphs.forEach(({ advance }, id) => {
      if (advance === UNITS_PER_EM) return;
      const continues = id > 0 && this.#glyphs[id - 1].advance !== UNITS_PER_EM;
      runs.push(continues ? ` ${advance}` : `${runs.length ? '] ' : ''}${id} [${advance}`);
    });
    return runs.length ? `/W [${runs.join('')}]] ` : '';
  }

  #toUnicode(): string {
    const entries = this.#chars.map((char, id) => `<${codes([id])}> <${utf16Hex(char)}>`).slice(1);
    const blocks: string[] = [];
    for (let at = 0; at < entries.length; at += ENTRIES_PER_BLOCK) {
      const block = entries.slice(at, at + ENTRIES_PER_BLOCK);
      blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar\n`);
    }
    return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${blocks.join('')}endcmap
CMapName currentdict /CMap defineresource pop
end
end
`;
  }
}

/** Six letters that differ between subsets, since programs may take fonts of the same name for the same font (FNV-1a). */
function subsetTag(chars: string[]): string {
  let hash = 0x811c9dc5;
  for (const char of chars.join(' ')) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  let tag = '';
  for (let i = 0; i < 6; i++) {
    tag += String.fromCharCode(65 + (hash % 26));
    hash = Math.floor(hash / 26);
  }
  return tag;
}
