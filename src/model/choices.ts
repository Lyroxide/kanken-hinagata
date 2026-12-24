import { alternatives } from './markup.ts';
import type { ChoiceBox, Half, Paper, YojiChoice, YojiKakiItem } from './paper.ts';

export const graphemes = (text: string): string[] => text.match(/.\p{M}*/gsu) ?? [];

const gojuon = new Intl.Collator('ja');

export function choiceReadings(item: { reading: string; answer?: string }): string[] {
  const all = alternatives(item.reading);
  const spellings = alternatives(item.answer ?? '');
  return spellings.length > 1 && spellings.length === all.length ? [...new Set(all)] : all.slice(0, 1);
}

export interface BoxChoice {
  word: string;
  ref: string;
  half?: Half;
  variant?: number;
}

export const choiceKey = ({ ref, variant }: BoxChoice) => variant ? `${ref}:${variant}` : ref;

export function boxEntries(paper: Paper, name: ChoiceBox): BoxChoice[] {
  if (name === 'yojiImi') {
    const { items, dummies } = paper.yojiImi;
    const choices = (list: YojiChoice[], path: string) =>
      list.flatMap(({ word, half }, i) => alternatives(word).slice(0, 1).map((shown) => ({ word: shown, half, ref: `yojiImi.${path}.${i}` })));
    return [...choices(items, 'items'), ...choices(dummies, 'dummies')];
  }
  const { items, dummies } = paper[name]!;
  const shown: BoxChoice[] = [];
  const add = (readings: string[], ref: string) => readings.forEach((word, variant) => {
    shown.push({ word, ref, variant });
  });
  items.forEach((item, i) => add(choiceReadings(item), `${name}.items.${i}`));
  dummies.forEach((reading, i) => add(choiceReadings({ reading }), `${name}.dummies.${i}`));
  return shown;
}

function hash(text: string): number {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.codePointAt(0)!, 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function yojiImiChoices(paper: Paper): BoxChoice[] {
  return boxEntries(paper, 'yojiImi')
    .map((choice) => ({ choice, key: hash(`${paper.yojiImi.seed}/${choice.word}`) }))
    .sort((a, b) => a.key - b.key)
    .map(({ choice }) => choice);
}

export function boxChoices(paper: Paper, name: ChoiceBox): BoxChoice[] {
  const choices = name === 'yojiImi' ? yojiImiChoices(paper)
    : boxEntries(paper, name).sort((a, b) => gojuon.compare(a.word, b.word));
  const { order } = paper[name]!;
  if (order?.length) {
    const ranks = new Map(order.map((key, i) => [key, i]));
    const rank = (c: BoxChoice) => ranks.get(choiceKey(c)) ?? order.length;
    choices.sort((a, b) => rank(a) - rank(b));
  }
  if (name === 'yojiImi') return choices;
  const seen = new Set<string>();
  return choices.filter(({ word }) => {
    if (seen.has(word)) return false;
    seen.add(word);
    return true;
  });
}

export function remapChoices(paper: Paper, name: ChoiceBox, list: 'items' | 'dummies', move: (i: number) => number) {
  const { order } = paper[name]!;
  if (!order) return;
  const prefix = `${name}.${list}.`;
  paper[name]!.order = order.flatMap((key) => {
    if (!key.startsWith(prefix)) return [key];
    const [index, variant] = key.slice(prefix.length).split(':');
    const dest = move(Number(index));
    return dest < 0 ? [] : [prefix + dest + (variant ? ':' + variant : '')];
  });
}

export function shuffleChoices(choices: BoxChoice[]): string[] {
  const order = choices.map(choiceKey);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.length > 1 && order.every((key, i) => key === choiceKey(choices[i]))) {
    [order[0], order[1]] = [order[1], order[0]];
  }
  return order;
}

export function splitYoji(word: string): [string, string] {
  const chars = graphemes(alternatives(word)[0] ?? '');
  return [chars.slice(0, 2).join(''), chars.slice(2).join('')];
}

export const yojiHalf = (index: number): Half => (index < 5 ? 'first' : 'last');

export function yojiBlank(item: YojiKakiItem, index: number): { shown: string; answers: string[] } {
  const blank = yojiHalf(index) === 'first' ? 0 : 1;
  const answers = alternatives(item.word).map((word) => splitYoji(word)[blank]).filter(Boolean);
  return { shown: splitYoji(item.word)[1 - blank], answers: [...new Set(answers)] };
}
