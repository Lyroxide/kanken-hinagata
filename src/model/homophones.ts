import { parseQuestion } from './markup.ts';

export function homophones(prompts: string[]): { start: number; end: number }[] {
  const marks = prompts.map((text) => {
    const marked = parseQuestion(text, 'kaki').filter((part) => part.kind === 'mark');
    const readings = new Set(marked.map((part) => part.text.trim().normalize('NFKC')));
    const [kana] = readings;
    return readings.size === 1 && /^[ァ-ヺー]+$/.test(kana) ? kana : undefined;
  });
  const runs: { start: number; end: number }[] = [];
  for (let start = 0; start < marks.length;) {
    let end = start;
    while (marks[start] && marks[end + 1] === marks[start]) end++;
    if (end > start) runs.push({ start, end });
    start = end + 1;
  }
  return runs;
}
