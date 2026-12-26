import type { Card } from './blackjack';

/**
 * category: 0 high card, 1 pair, 2 two pair, 3 trips, 4 straight, 5 flush, 6 full house, 7 quads, 8 straight flush.
 * kickers: values that break ties within a category, most important first. Aces are 14, or 5-high in A-2-3-4-5.
 */
export type Rank = { category: number; kickers: number[]; best: Card[] };

const ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const CARD = /^(10|[2-9JQKA])[SHDC]$/;

const value = (card: Card) => ORDER.indexOf(card.slice(0, -1)) + 2;

function check(cards: Card[]) {
  const bad = cards.find((card) => !CARD.test(card));
  if (bad !== undefined) throw new RangeError(`Not a card: ${bad}`);
  if (new Set(cards).size !== cards.length) throw new RangeError('Every card must be unique.');
}

function choose(cards: Card[], count: number): Card[][] {
  if (count === 0) return [[]];
  return cards.flatMap((card, i) => choose(cards.slice(i + 1), count - 1).map((rest) => [card, ...rest]));
}

function rankFive(cards: Card[]): Rank {
  const copies = (card: Card) => cards.filter((other) => value(other) === value(card)).length;
  const best = [...cards].sort((a, b) => copies(b) - copies(a) || value(b) - value(a));
  const values = [...new Set(best.map(value))];
  const most = copies(best[0]);
  const flush = cards.every((card) => card.slice(-1) === cards[0].slice(-1));
  const wheel = values.join() === '14,5,4,3,2';
  const straight = wheel || (values.length === 5 && values[0] - values[4] === 4);
  if (wheel) best.push(best.shift()!);

  let category = 0;
  if (straight && flush) category = 8;
  else if (most === 4) category = 7;
  else if (most === 3 && values.length === 2) category = 6;
  else if (flush) category = 5;
  else if (straight) category = 4;
  else if (most === 3) category = 3;
  else if (most === 2) category = values.length === 3 ? 2 : 1;

  return { category, kickers: straight ? [value(best[0])] : values, best };
}

/** Positive when a wins, negative when b wins, 0 for a tie. */
export function compare(a: Rank, b: Rank): number {
  return a.category - b.category || (a.kickers.map((n, i) => n - b.kickers[i]).find((gap) => gap !== 0) ?? 0);
}

/** Ranks the best five cards out of five to seven. */
export function rank(cards: Card[]): Rank {
  if (cards.length < 5 || cards.length > 7) throw new RangeError('A hand needs five to seven cards.');
  check(cards);
  return choose(cards, 5)
    .map(rankFive)
    .reduce((best, next) => (compare(next, best) > 0 ? next : best));
}

/** Ranks every player on a full board. winners holds player indexes, more than one when the pot is split. */
export function showdown(board: Card[], holes: Card[][]): { ranks: Rank[]; winners: number[] } {
  if (board.length !== 5) throw new RangeError('The board needs five cards.');
  if (holes.length === 0) throw new RangeError('A showdown needs at least one player.');
  if (holes.some((hole) => hole.length !== 2)) throw new RangeError('Every player needs two hole cards.');
  check([...board, ...holes.flat()]);
  const ranks = holes.map((hole) => rank([...hole, ...board]));
  const top = ranks.reduce((best, next) => (compare(next, best) > 0 ? next : best));
  return { ranks, winners: ranks.flatMap((entry, i) => (compare(entry, top) === 0 ? [i] : [])) };
}
