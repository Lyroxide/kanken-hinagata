import { zlibSync } from 'fflate';

export type Ref = `${number} 0 R`;

export class PdfFile {
  readonly #parts: Uint8Array[] = [];
  readonly #offsets: number[] = [];
  #length = 0;

  constructor() {
    // The comment with bytes above 127 tells transfer programs that the file is binary.
    this.#write('%PDF-1.7\n%');
    this.#write(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3]));
    this.#write('\n');
  }

  reserve(): Ref {
    this.#offsets.push(0);
    return `${this.#offsets.length} 0 R`;
  }

  add(body: string, ref = this.reserve()): Ref {
    this.#begin(ref);
    this.#write(`${body}\nendobj\n`);
    return ref;
  }

  addStream(content: string | Uint8Array, entries = ''): Ref {
    const data = zlibSync(typeof content === 'string' ? asciiBytes(content) : content);
    const ref = this.reserve();
    this.#begin(ref);
    this.#write(`<< /Length ${data.length} /Filter /FlateDecode ${entries}>>\nstream\n`);
    this.#write(data);
    this.#write('\nendstream\nendobj\n');
    return ref;
  }

  finish(catalog: Ref, info: Ref): Uint8Array {
    const start = this.#length;
    const size = this.#offsets.length + 1;
    const rows = this.#offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`);
    this.#write(`xref\n0 ${size}\n0000000000 65535 f \n${rows.join('')}`);
    this.#write(`trailer\n<< /Size ${size} /Root ${catalog} /Info ${info} >>\nstartxref\n${start}\n%%EOF\n`);
    const file = new Uint8Array(this.#length);
    let at = 0;
    for (const part of this.#parts) {
      file.set(part, at);
      at += part.length;
    }
    return file;
  }

  #begin(ref: Ref): void {
    const number = parseInt(ref, 10);
    this.#offsets[number - 1] = this.#length;
    this.#write(`${number} 0 obj\n`);
  }

  #write(part: string | Uint8Array): void {
    const bytes = typeof part === 'string' ? asciiBytes(part) : part;
    this.#parts.push(bytes);
    this.#length += bytes.length;
  }
}

const encoder = new TextEncoder();
const asciiBytes = (text: string) => encoder.encode(text);

const hex4 = (number: number) => number.toString(16).toUpperCase().padStart(4, '0');

export function utf16Hex(text: string): string {
  let hex = '';
  for (let i = 0; i < text.length; i++) hex += hex4(text.charCodeAt(i));
  return hex;
}

export const textString = (text: string) => `<FEFF${utf16Hex(text)}>`;

export const codes = (ids: number[]) => ids.map(hex4).join('');
