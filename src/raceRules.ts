import { done, resolve, value, validTableCards, type Card, type Deal, type Move } from './blackjack';

export type RaceSeat = { name: string; lane: Card[]; moves: Move[] };
export type Race = { id: string; dealer: Card[]; seats: RaceSeat[] };

const MOVES = ['hit', 'stand', 'double'];
const STAKES = [10, 20, 50];

function checkRace({ dealer, seats }: Race) {
  if (
    seats.length < 3 ||
    seats.length > 6 ||
    !validTableCards(
      dealer,
      seats.map((s) => s.lane),
    )
  )
    throw new RangeError('A race needs 3 to 6 disjoint complete hands.');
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
export function raceDelta(winners: number[], pick: number, stake: number, count = 3): number {
  if (!Number.isInteger(count) || count < 2 || count > 6 || !Number.isInteger(pick) || pick < 0 || pick >= count)
    throw new RangeError('Invalid seat for this table.');
  if (!STAKES.includes(stake)) throw new RangeError('Stake 10, 20 or 50.');
  if (winners.length === 0) return 0;
  if (!winners.includes(pick)) return -stake;
  return winners.length === 1 ? (count - 1) * stake : 0;
}
