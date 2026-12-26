import { done, resolve, value, type Card, type Deal, type Move } from './blackjack';

export type RaceSeat = { name: string; lane: Card[]; moves: Move[] };
export type Race = { id: string; dealer: Card[]; seats: RaceSeat[] };

const CARD = /^([2-9]|10|[JQKA])[SHDC]$/;
const MOVES = ['hit', 'stand', 'double'];
const STAKES = [10, 20, 50];

function checkRace({ dealer, seats }: Race) {
  if (seats.length !== 3) throw new RangeError('A race needs exactly three seats.');
  const hands = [dealer, ...seats.map((seat) => seat.lane)];
  const cards = hands.flat();
  if (hands.some((hand) => hand.length !== 11) || !cards.every((card) => CARD.test(card)) || new Set(cards).size !== 44)
    throw new RangeError('A race needs 44 different cards, 11 per hand.');
}

function checkMoves(deal: Deal, moves: Move[]) {
  if (!moves.every((move) => MOVES.includes(move))) throw new RangeError('Unknown move.');
  // A natural ends the hand before any move, so the first check rejects those too.
  if (done(deal, moves.slice(0, -1))) throw new RangeError('The hand ended before the last move.');
  if (!done(deal, moves)) throw new RangeError('The hand is still in play.');
}

export function finishRace(race: Race): {
  dealer: Card[];
  results: { cards: Card[]; net: number; total: number }[];
  winners: number[];
} {
  checkRace(race);
  const hands = race.seats.map(({ lane, moves }) => {
    const deal = { id: race.id, lane, dealer: race.dealer };
    checkMoves(deal, moves);
    return resolve(deal, moves);
  });
  const results = hands.map(({ cards, net }) => ({ cards, net, total: value(cards).total }));
  const dealer = hands[0].dealer;
  if (results.every(({ total }) => total > 21)) return { dealer, results, winners: [] };

  const live = (total: number) => (total > 21 ? 0 : total);
  const topNet = Math.max(...results.map(({ net }) => net));
  const topTotal = Math.max(...results.filter(({ net }) => net === topNet).map(({ total }) => live(total)));
  const winners = results.flatMap(({ net, total }, i) => (net === topNet && live(total) === topTotal ? [i] : []));
  return { dealer, results, winners };
}

/** Chips gained or lost on a prediction. Ties and all-bust races return the stake. */
export function raceDelta(winners: number[], pick: number, stake: number): number {
  if (![0, 1, 2].includes(pick)) throw new RangeError('Pick seat 0, 1 or 2.');
  if (!STAKES.includes(stake)) throw new RangeError('Stake 10, 20 or 50.');
  if (winners.length === 0) return 0;
  if (!winners.includes(pick)) return -stake;
  return winners.length === 1 ? 2 * stake : 0;
}
