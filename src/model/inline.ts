import { markWriting, toggleMark } from './edit.ts';
import { parseMarkup } from './markup.ts';
import type { MarkStyle, Segment } from './markup.ts';

export interface Range {
  start: number;
  end: number;
}

export interface Annotation extends Range {
  part: Exclude<Segment, { kind: 'text' }>;
}

export function annotate(parts: Segment[]): Annotation[] {
  let end = 0;
  return parts.flatMap((part) => {
    const start = end;
    end += part.text.length;
    return part.kind === 'text' ? [] : [{ part, start, end }];
  });
}

export function inlineText(source: string) {
  const parts = parseMarkup(source);
  return { text: parts.map((part) => part.text).join(''), annotations: annotate(parts) };
}

export function sourceRange(source: string, range: Range): Range {
  const { annotations } = inlineText(source);
  const raw = (offset: number, right: boolean) => {
    let extra = 0;
    for (const { part, start, end } of annotations) {
      if (offset < start || (right && offset === start)) break;
      if (offset < end || (right && offset === end)) return part.start + 1 + offset - start;
      extra += part.end - part.start - part.text.length;
    }
    return offset + extra;
  };
  const start = raw(range.start, false);
  return { start, end: range.end === range.start ? start : raw(range.end, true) };
}

export function markText(source: string, range: Range, style: MarkStyle, single: boolean): string {
  const { start, end } = sourceRange(source, range);
  return toggleMark(source, start, end, style, { single }).text;
}

export function writingText(source: string, range: Range, reading: string, single: boolean): string {
  const { start, end } = sourceRange(source, range);
  return markWriting(source, start, end, reading, { single }).text;
}

export function rubyText(source: string, range: Range, reading: string): string {
  const { annotations, text } = inlineText(source);
  const existing = annotations.find(({ part, start, end }) =>
    part.kind === 'ruby' && start <= range.start && range.end <= end);
  const base = existing?.part.text ?? text.slice(range.start, range.end);
  const { start, end } = existing?.part ?? sourceRange(source, range);
  const value = reading.trim() ? `〔${base}／${reading.trim()}〕` : base;
  return source.slice(0, start) + value + source.slice(end);
}

export function editInline(source: string, value: string, caret: number): string {
  const { text, annotations } = inlineText(source);
  if (!annotations.length) return value;
  if (text === value) return source;
  let a = 0;
  let b = text.length;
  const delta = value.length - b;
  while (a < caret && a < text.length && text[a] === value[a]) a++;
  while (b > a && b + delta > caret && text[b - 1] === value[b + delta - 1]) b--;
  let result = '';
  let cursor = 0;
  for (const { part, start, end } of annotations) {
    let left = start;
    let right = end;
    if (start >= b) {
      left += delta;
      right += delta;
    } else if (end > a) {
      if (start >= a && end <= b && (start !== a || end !== b)) continue;
      if (start < a && end < b) right = a;
      else {
        if (start < b && start > a) left = b + delta;
        right += delta;
      }
    }
    const base = value.slice(left, right);
    if (!base || /[\n【】［］〔〕｜|]/.test(base) || (part.kind === 'ruby' && /[／/]/.test(base))) continue;
    result += value.slice(cursor, left) + source[part.start] + base + source.slice(part.start + 1 + part.text.length, part.end);
    cursor = right;
  }
  return result + value.slice(cursor);
}
