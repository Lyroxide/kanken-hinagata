/** Cells as spreadsheets copy them: tabs between, and "…" around a cell that contains a tab, a line break or a quote. */
function splitCells(text: string): string[][] {
  const rows: string[][] = [[]];
  for (const m of text.replace(/\r\n?/g, '\n').matchAll(/(?:"((?:[^"]|"")*)"(?=[\t\n]|$)|([^\t\n]*))(\t|\n|$)/g)) {
    rows.at(-1)!.push((m[1]?.replaceAll('""', '"') ?? m[2]).replace(/\s*\n\s*/g, '').trim());
    if (m[3] === '\n') rows.push([]);
    if (!m[3]) break;
  }
  return rows;
}

const DIGITS = '([0-9０-９]{1,3})';
const NUMBER = new RegExp(`^(?:問\\s*)?(?:[(（]\\s*${DIGITS}\\s*[)）]|([①-⒛㉑-㉟㊱-㊿])|${DIGITS}(?:\\s*[.．)）:：、](?![0-9０-９])|(?=\\s|$)))\\s*`);
const BARE_NUMBER = new RegExp(`^${DIGITS}(?![0-9０-９])`);

interface Numbered {
  value: number;
  length: number;
}

function numberOf(cell: string, pattern: RegExp): Numbered | null {
  const m = cell.match(pattern);
  return m && { value: Number(m.slice(1).find(Boolean)!.normalize('NFKC').replace(/\D/g, '')), length: m[0].length };
}

function countsUp(numbers: (Numbered | null)[]): boolean {
  let last = -1;
  return numbers.every((n, i) => {
    if (!n) return true;
    const follows = last < 0 || n.value === 1 || n.value === numbers[last]!.value + i - last;
    last = i;
    return follows;
  });
}

function questionNumbers(rows: string[][]): (Numbered | null)[] {
  const numbers = rows.map((row) => numberOf(row[0], NUMBER));
  if (numbers.filter(Boolean).length * 2 >= rows.length && countsUp(numbers)) return numbers;
  const bare = rows.map((row) => numberOf(row[0], NUMBER) ?? numberOf(row[0], BARE_NUMBER));
  return rows.length >= 3 && bare.every(Boolean) && countsUp(bare) ? bare : rows.map(() => null);
}

const hasText = (row: string[]) => row.some(Boolean);

export const parseRows = (text: string) => withoutNumbers(splitCells(text).filter(hasText));

export function parseColumns(text: string) {
  const rows = splitCells(text);
  return withoutNumbers(rows.slice(0, rows.findLastIndex(hasText) + 1));
}

function withoutNumbers(rows: string[][]): string[][] | null {
  if (!rows.length || (rows.length === 1 && rows[0].length === 1)) return null;
  const numbers = questionNumbers(rows);
  const inOwnColumn = rows.some((row, i) => row.length > 1 && numbers[i]?.length === row[0].length);
  return rows.map(([first, ...rest], i) => {
    const cell = first.slice(numbers[i]?.length ?? 0);
    return inOwnColumn && !cell && rest.length ? rest : [cell, ...rest];
  });
}
