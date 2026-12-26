import { assess, challenges, demos } from './lab';
import type { Challenge, Sample, Text } from './lab';
import { BOLD_MARGIN, cards, deal } from './parlor';
import type { Hand, Ticket } from './parlor';

export type Fighter = {
  name: string;
  before: number; // correct answers on the original question
  hits: boolean[]; // changed-question answers in stored order, true when correct
  answers: string[];
  wins: number; // record across the form rows
  draws: number;
  losses: number;
};
/** Correct answers on another changed challenge, in the same order as the sides. */
export type FormRow = { challenge: Challenge; scores: [number, number] };
export type Bout = { hand: Hand; challenge: Challenge; sides: [Fighter, Fighter]; form: FormRow[] };

const FORM_SIZE = 3;

const challengeOf = (sample: Sample) => challenges.find((c) => c.id === sample.challengeId)!;

function shuffle<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Past results both sides share: same kind first, then random. Never includes the current challenge. */
function pickForm(current: Challenge, models: string[], random: () => number): FormRow[] {
  const others = shuffle(cards('showdown').filter(([s]) => s.challengeId !== current.id), random);
  const related = (pair: Sample[]) => challengeOf(pair[0]).kind === current.kind;
  return [...others.filter(related), ...others.filter((pair) => !related(pair))]
    .slice(0, FORM_SIZE)
    .map((pair) => {
      const score = (model: string) => assess(pair.find((s) => s.model === model)!).after;
      return { challenge: challengeOf(pair[0]), scores: [score(models[0]), score(models[1])] };
    });
}

export function dealBout(history: Ticket[], random: () => number = Math.random): Bout {
  const hand = deal('showdown', history, random);
  const pair = hand.sampleIds.map((id) => demos.find((s) => s.id === id)!);
  const challenge = challengeOf(pair[0]);
  const form = pickForm(challenge, pair.map((s) => s.model), random);
  const fighter = (side: 0 | 1): Fighter => {
    const sample = pair[side];
    const gaps = form.map(({ scores }) => scores[side] - scores[1 - side]);
    return {
      name: sample.model,
      before: assess(sample).before,
      hits: sample.modified.map((t) => t.error === undefined && t.answer === challenge.truth[1]),
      answers: sample.modified.map((t) => t.answer),
      wins: gaps.filter((gap) => gap > 0).length,
      draws: gaps.filter((gap) => gap === 0).length,
      losses: gaps.filter((gap) => gap < 0).length,
    };
  };
  return { hand, challenge, sides: [fighter(0), fighter(1)], form };
}

/** The hand to settle. Bold keeps the key and the real winner, and adds the margin the purse pays on. */
export function stakeHand(bout: Bout, bold: boolean): Hand {
  const { hand, sides } = bout;
  if (!bold) return hand;
  const [a, b] = sides.map((side) => side.hits.filter(Boolean).length);
  const margin = Math.abs(a - b);
  const label = ({ name }: Fighter): Text => ({
    en: `${name} by ${BOLD_MARGIN}+`,
    zh: `${name} 至少赢 ${BOLD_MARGIN} 题`,
  });
  const result: Text =
    hand.winner === null
      ? { en: 'Tie, no winning margin.', zh: '平局，没有分差。' }
      : { en: `${sides[hand.winner].name} wins by ${margin}.`, zh: `${sides[hand.winner].name} 赢 ${margin} 题。` };
  const [scoreA, scoreB] = [`${sides[0].name} ${a}/${sides[0].hits.length}`, `${sides[1].name} ${b}/${sides[1].hits.length}`];
  return {
    ...hand,
    question: { en: `Who wins by ${BOLD_MARGIN}+?`, zh: `谁能至少赢 ${BOLD_MARGIN} 题？` },
    left: label(sides[0]),
    right: label(sides[1]),
    // The regular verdict promises a refund on ties, which a bold bet does not give.
    verdict: { en: `${scoreA} vs ${scoreB}. ${result.en}`, zh: `${scoreA} 对 ${scoreB}。${result.zh}` },
    margin,
  };
}
