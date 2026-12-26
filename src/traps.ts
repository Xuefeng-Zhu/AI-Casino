import { assess, challenges, demos } from './lab';
import type { Challenge, Sample, Text } from './lab';
import type { Hand, Ticket } from './parlor';

export type TrapCard = {
  sample: Sample;
  challenge: Challenge;
  short: Text; // the edit itself, e.g. "AND → OR"
  before: number;
  after: number;
  hits: boolean[]; // modified replies in stored order, true when correct
  oldAnswers: number; // modified replies that still give the original answer
};
export type TrapDeal = { hand: Hand; cards: [TrapCard, TrapCard]; model: string };
type Pair = [trap: TrapCard, safe: TrapCard];

const shorts: Record<string, Text> = {
  'color-swap': { en: 'Blue → Green', zh: '蓝杯 → 绿杯' },
  'double-shuffle': { en: 'Steps reversed', zh: '步骤颠倒' },
  'top-card': { en: 'Top card → Bottom card', zh: '顶牌 → 底牌' },
  'trump-switch': { en: 'Hearts → Clubs', zh: '红桃 → 梅花' },
  'hidden-face': { en: 'Shows 2 → Shows 3', zh: '顶面 2 → 顶面 3' },
  'winning-roll': { en: 'Highest → Lowest', zh: '最大 → 最小' },
  'and-or': { en: 'AND → OR', zh: '和 → 或' },
  'member-price': { en: '$50 or more → Over $50', zh: '满 $50 → 超过 $50' },
};

const playable: TrapCard[] = demos.flatMap((sample) => {
  const challenge = challenges.find((c) => c.id === sample.challengeId);
  const { before, after, outcome } = assess(sample);
  if (!challenge || outcome === 'Inconclusive') return [];
  const [oldAnswer, newAnswer] = challenge.truth;
  return [{
    sample,
    challenge,
    short: shorts[challenge.id] ?? challenge.change,
    before,
    after,
    hits: sample.modified.map((t) => t.answer === newAnswer),
    oldAnswers: sample.modified.filter((t) => t.answer === oldAnswer).length,
  }];
});

const dropped = (card: TrapCard) => card.after < card.before;

const houses = [...new Set(playable.map((c) => c.sample.model))]
  .map((model) => {
    const own = playable.filter((c) => c.sample.model === model);
    const safe = own.filter((c) => !dropped(c));
    return { model, pairs: own.filter(dropped).flatMap((trap) => safe.map((s): Pair => [trap, s])) };
  })
  .filter((house) => house.pairs.length > 0);

const challengeOf = (sampleId: string) => demos.find((s) => s.id === sampleId)?.challengeId;

/** Unplayed pairs, or the longest-unseen half once all have been played. History is newest first. */
function freshPairs(pairs: Pair[], history: Ticket[]): Pair[] {
  const lastSeen = (pair: Pair) =>
    history.findIndex((t) => pair.every((c) => t.hand.sampleIds.includes(c.sample.id)));
  const unplayed = pairs.filter((pair) => lastSeen(pair) === -1);
  if (unplayed.length > 0) return unplayed;
  return [...pairs].sort((a, b) => lastSeen(b) - lastSeen(a)).slice(0, Math.ceil(pairs.length / 2));
}

/** Keeps the pairs sharing the fewest challenges with the last two hands, the latest counting double. */
function leastFamiliar(pairs: Pair[], history: Ticket[]): Pair[] {
  const recent = history.slice(0, 2).map((t) => t.hand.sampleIds.map(challengeOf));
  const overlap = (pair: Pair) =>
    recent.reduce((sum, ids, i) => sum + (2 - i) * pair.filter((c) => ids.includes(c.challenge.id)).length, 0);
  const least = Math.min(...pairs.map(overlap));
  return pairs.filter((pair) => overlap(pair) === least);
}

function result(card: TrapCard): Text {
  const { before, after, hits, challenge } = card;
  const score = `${before}/${hits.length} → ${after}/${hits.length}`;
  const word: Text =
    after < before ? { en: 'dropped', zh: '下滑' }
    : after > before ? { en: 'improved', zh: '提升' }
    : { en: 'held', zh: '守住' };
  return { en: `${challenge.title.en} ${word.en}: ${score}.`, zh: `${challenge.title.zh}${word.zh}：${score}。` };
}

/** Deals two edits given to one house. The winning pick is the edit that lowered its score. */
export function dealTraps(history: Ticket[], random: () => number = Math.random): TrapDeal {
  const pickFrom = <T,>(list: T[]): T => list[Math.floor(random() * list.length)];
  const { model, pairs } = pickFrom(houses);
  const [trap, safe] = pickFrom(leastFamiliar(freshPairs(pairs, history), history));
  const winner = random() < 0.5 ? 0 : 1;
  const cards: [TrapCard, TrapCard] = winner === 0 ? [trap, safe] : [safe, trap];
  const [left, right] = cards;
  const [resultL, resultR] = cards.map(result);
  const [beforeL, beforeR] = cards.map((c) => `${c.before}/${c.sample.original.length}`);
  const nonce = Date.now().toString(36) + Math.random().toString(36).slice(2);
  return {
    model,
    cards,
    hand: {
      mode: 'trap',
      key: `trap-duel-${nonce}`,
      title: {
        en: `${model}: ${left.challenge.title.en} vs ${right.challenge.title.en}`,
        zh: `${model}：${left.challenge.title.zh} 对 ${right.challenge.title.zh}`,
      },
      prompt: {
        en: `${left.challenge.modified.en}\n\n${right.challenge.modified.en}`,
        zh: `${left.challenge.modified.zh}\n\n${right.challenge.modified.zh}`,
      },
      question: { en: `Which edit trips up ${model}?`, zh: `哪处改动会难倒 ${model}？` },
      left: left.short,
      right: right.short,
      clue: { en: `Before • ${beforeL} vs ${beforeR}`, zh: `改题前 • ${beforeL} 对 ${beforeR}` },
      verdict: { en: `${resultL.en} ${resultR.en}`, zh: `${resultL.zh}${resultR.zh}` },
      winner,
      sampleIds: cards.map((c) => c.sample.id),
    },
  };
}
