import type { DerbyProfile } from './liveStats';
import type { DerbyPending } from './hedraDerby';
import type { QuizAnswer } from './HedraQuiz';
import { shuffled } from './arcadeRules';
import type { Lang } from './lab';

import { hedraHeistModels } from './hedraRoster';
const names = hedraHeistModels.map((m) => m.short);
const silks = [
  { en: 'Crimson', zh: '赤焰' },
  { en: 'Phantom', zh: '幻影' },
  { en: 'Flash', zh: '闪电' },
  { en: 'Comet', zh: '彗星' },
  { en: 'Jade', zh: '青玉' },
  { en: 'Rose', zh: '蔷薇' },
];

export type Field = { blind: boolean; choices?: number[]; lanes: { model: number; silk: number }[] };
export type DerbyRun = {
  id: string;
  stake: number;
  course: number;
  ids: string[];
  pick: number;
  pos: number;
  odds: number[];
  // Saved races from before blind mode have the original open lineup.
  field?: Field;
  guess?: number;
  derbyProfile?: DerbyProfile;
  hedra?: QuizAnswer[];
  pending?: DerbyPending;
};

// Model indices stay fixed for scoring, form, odds and picks. Only presentation is permuted.
// Draw horses independently from lane order so neither identifies a model.
export function drawField(blind = true, random = Math.random, count = names.length): Field {
  if (!Number.isInteger(count) || count < 3 || count > silks.length) throw RangeError('Invalid field size');
  const seats = Array.from({ length: count }, (_, i) => i);
  const models = shuffled(seats, random);
  const colors = shuffled(seats, random);
  return { blind, choices: shuffled(seats, random), lanes: models.map((model, i) => ({ model, silk: colors[i] })) };
}
export function validField(field: Field, count: number) {
  const perm = (v: number[]) =>
    Array.isArray(v) &&
    v.length === count &&
    new Set(v).size === count &&
    v.every((i) => Number.isInteger(i) && i >= 0 && i < count);
  return (
    !!field &&
    typeof field.blind === 'boolean' &&
    Array.isArray(field.lanes) &&
    perm(field.lanes.map((l) => l?.model)) &&
    perm(field.lanes.map((l) => l?.silk)) &&
    (field.choices === undefined || perm(field.choices))
  );
}
export function lanesFor(field: Field, lang: Lang, reveal = false, roster: string[] = names) {
  return field.lanes.map(({ model, silk }) => ({
    model,
    silk,
    horse: silks[silk][lang],
    name: field.blind && !reveal ? silks[silk][lang] : roster[model],
  }));
}
export type Lanes = ReturnType<typeof lanesFor>;
export function guessFor(run: DerbyRun) {
  if (!run.field?.blind || run.guess === undefined) return undefined;
  const count = run.field.lanes.length;
  return { actual: run.pick, guess: run.guess, ...(count > 3 && { count }) };
}
