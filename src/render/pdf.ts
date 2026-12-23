import type { FontId, GlyphSource, LineItem, Page, PathItem, RectItem, TextItem } from '../layout/display.ts';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../layout/display.ts';
import type { WritingMode } from './pdf-font.ts';
import { FontSubset } from './pdf-font.ts';
import { codes, PdfFile, textString } from './pdf-file.ts';
import { decimal, runOf } from './run.ts';

export type PaperSize = 'A4' | 'B4';

export interface PdfOptions {
  /** Landscape. On A4 the B4 page is reduced to fit and centred. */
  paper: PaperSize;
  title: string;
  author?: string;
  date?: Date;
}

const SITE_NAME = '漢検一級模試メーカー';

const SIZES: Record<PaperSize, [width: number, height: number]> = {
  A4: [841.89, 595.276],
  B4: [PAGE_WIDTH, PAGE_HEIGHT],
};

export function paperScale(paper: PaperSize) {
  const [width, height] = SIZES[paper];
  return Math.min(width / PAGE_WIDTH, height / PAGE_HEIGHT);
}

export function renderPdf(pages: Page[], source: GlyphSource, options: PdfOptions): Uint8Array {
  const file = new PdfFile();
  const fonts = new Map<FontId, FontSubset>();
  const [width, height] = SIZES[options.paper];
  const parent = file.reserve();
  const resources = file.reserve();
  const kids = pages.map((page) => {
    const contents = file.addStream(fitting(options.paper) + new Content(source, fonts).draw(page));
    return file.add(
      `<< /Type /Page /Parent ${parent} /MediaBox [0 0 ${width} ${height}] /Resources ${resources} /Contents ${contents} >>`,
    );
  });
  const named = [...fonts].flatMap(([font, subset]) =>
    [...subset.write(file)].map(([mode, ref]) => `/${resourceName(font, mode)} ${ref} `),
  );
  file.add(`<< /ProcSet [/PDF /Text] /Font << ${named.join('')}>> >>`, resources);
  file.add(`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`, parent);
  // No Direction R2L: Chrome would take the text for Arabic and copy and search 「（驚いて）」 as 「）驚いて（」.
  const catalog = file.add(`<< /Type /Catalog /Pages ${parent} /Lang (ja-JP) /ViewerPreferences << /DisplayDocTitle true >> >>`);
  return file.finish(catalog, file.add(information(options)));
}

function information({ title, author, date = new Date() }: PdfOptions): string {
  const time = `(D:${date.toISOString().replace(/\D/g, '').slice(0, 14)}Z)`;
  const by = author ? `/Author ${textString(author)} ` : '';
  const site = textString(SITE_NAME);
  return `<< /Title ${textString(title)} ${by}/Creator ${site} /Producer ${site} /CreationDate ${time} /ModDate ${time} >>`;
}

function fitting(paper: PaperSize): string {
  const [width, height] = SIZES[paper];
  const scale = paperScale(paper);
  if (scale === 1) return '';
  const left = (width - PAGE_WIDTH * scale) / 2;
  const bottom = (height - PAGE_HEIGHT * scale) / 2;
  return `${numbers([scale, 0, 0, scale, left, bottom], 5)} cm\n`;
}

const numbers = (values: number[], places?: number) => values.map((value) => decimal(value, places)).join(' ');

const resourceName = (font: FontId, mode: WritingMode) => `${font}${mode}`;

class Content {
  readonly #source: GlyphSource;
  readonly #fonts: Map<FontId, FontSubset>;
  readonly #out: string[] = [];
  #inText = false;
  #fill = '0 g';
  #font = '';
  #stroke = '';

  constructor(source: GlyphSource, fonts: Map<FontId, FontSubset>) {
    this.#source = source;
    this.#fonts = fonts;
  }

  draw(page: Page): string {
    for (const item of page.items) {
      if (item.kind === 'text') this.#text(item);
      else if (item.kind === 'line') this.#path(this.#line(item), item.width, undefined, item.dash);
      else if (item.kind === 'rect') this.#path(this.#rect(item), item.stroke, item.fill, item.dash);
      else if (item.kind === 'path') this.#path(this.#curve(item), item.stroke, item.fill);
    }
    this.#textMode(false);
    return this.#out.join('\n');
  }

  #text(item: TextItem): void {
    const { vertical, x, y, right, up, glyphs } = runOf(item, this.#source);
    if (glyphs.length !== item.chars.length || glyphs.some(({ char, data }) => char.trim() && !data.outline.length)) {
      throw new Error(`印刷用のフォントが不足しています（${item.font}）`);
    }
    if (!glyphs.length) return;
    let subset = this.#fonts.get(item.font);
    if (!subset) this.#fonts.set(item.font, (subset = new FontSubset(item.font)));
    const mode = vertical ? 'V' : 'H';
    subset.modes.add(mode);

    // Numbers between the glyphs move the pen back along the text axis, which points up in vertical writing.
    const shown: string[] = [];
    let ids: number[] = [];
    let pen = 0;
    for (const { char, data, offset } of glyphs) {
      const gap = Math.round(offset - pen);
      if (gap !== 0) {
        if (ids.length) shown.push(`<${codes(ids)}>`);
        shown.push(String(vertical ? gap : -gap));
        ids = [];
      }
      ids.push(subset.codeOf(char, data));
      pen += gap + (vertical ? 1000 : data.advance);
    }
    shown.push(`<${codes(ids)}>`);

    this.#textMode(true);
    this.#setFill(item.color ?? 'black');
    const font = `/${resourceName(item.font, mode)} ${decimal(item.size)} Tf`;
    if (font !== this.#font) this.#out.push((this.#font = font));
    const matrix = [right[0], -right[1], up[0], -up[1]].map((value) => value / item.size);
    this.#out.push(`${numbers(matrix, 5)} ${numbers([x, PAGE_HEIGHT - y])} Tm`);
    this.#out.push(shown.length === 1 ? `${shown[0]} Tj` : `[${shown.join('')}] TJ`);
  }

  #path(path: string, width: number | undefined, fill: 'black' | 'white' | undefined, dash: number[] = []): void {
    if (!width && !fill) return;
    this.#textMode(false);
    if (fill) this.#setFill(fill);
    if (width) {
      const stroke = `${decimal(width)} w [${numbers(dash)}] 0 d`;
      if (stroke !== this.#stroke) this.#out.push((this.#stroke = stroke));
    }
    this.#out.push(`${path} ${width && fill ? 'B' : fill ? 'f' : 'S'}`);
  }

  #line({ x1, y1, x2, y2 }: LineItem): string {
    return `${numbers([x1, PAGE_HEIGHT - y1])} m ${numbers([x2, PAGE_HEIGHT - y2])} l`;
  }

  /** From the top left clockwise, as SVG draws it, so that dashes fall alike. */
  #rect({ x, y, w, h }: RectItem): string {
    return `${numbers([x, PAGE_HEIGHT - y, w, -h])} re`;
  }

  #curve({ d }: PathItem): string {
    return d
      .map(([command, ...values]) => {
        const flipped = values.map((value, i) => (i % 2 ? PAGE_HEIGHT - value : value));
        return command === 'Z' ? 'h' : `${numbers(flipped)} ${command.toLowerCase()}`;
      })
      .join(' ');
  }

  #setFill(color: 'black' | 'white'): void {
    const fill = color === 'white' ? '1 g' : '0 g';
    if (fill !== this.#fill) this.#out.push((this.#fill = fill));
  }

  #textMode(on: boolean): void {
    if (on !== this.#inText) this.#out.push(on ? 'BT' : 'ET');
    this.#inText = on;
  }
}
