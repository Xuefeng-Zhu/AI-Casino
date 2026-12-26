import type { DerbyProfile } from './liveStats';
import type { QuizAnswer } from './HedraQuiz';
import { shuffled } from './arcadeRules';
import type { Lang } from './lab';

import { hedraHeistModels } from './hedraRoster';
const names = hedraHeistModels.map((m) => m.short);
const silks = [
  { en: 'Crimson', zh: '赤焰' },
  { en: 'Phantom', zh: '幻影' },
  { en: 'Flash', zh: '闪电' },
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
};

// Model indices stay fixed for scoring, form, odds and picks. Only presentation is permuted.
// Draw horses independently from lane order so neither identifies a model.
export function drawField(blind = true, random = Math.random): Field {
  const seats = names.map((_, i) => i);
  const models = shuffled(seats, random);
  const colors = shuffled(seats, random);
  return { blind, choices: shuffled(seats, random), lanes: models.map((model, i) => ({ model, silk: colors[i] })) };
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
  return { actual: run.pick, guess: run.guess };
}
