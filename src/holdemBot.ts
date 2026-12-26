import type { Card } from './blackjack';
import { compare, rank } from './holdem';
import { legal } from './holdemGame';
import type { Action, Game } from './holdemGame';

type Style = 'tight' | 'balanced' | 'bold';
export type BotChoice = { move: Action; raiseTo?: number; equity: number; price: number; style: Style };

const DECK: Card[] = ['S', 'H', 'D', 'C'].flatMap((suit) =>
  ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].map((face) => face + suit),
);
const SAMPLES = 50;
const STYLES: Style[] = ['balanced', 'tight', 'balanced', 'bold'];

// margin: strength wanted beyond the price. value: strength worth raising.
// bluff: how often to bluff a single rival. size: typical raise as a share of the pot.
const PROFILES: Record<Style, { margin: number; value: number; bluff: number; size: number }> = {
  tight: { margin: 0.14, value: 0.7, bluff: 0.1, size: 0.5 },
  balanced: { margin: 0.08, value: 0.64, bluff: 0.2, size: 0.6 },
  bold: { margin: 0.02, value: 0.58, bluff: 0.35, size: 0.8 },
};

/** Average share of the pot against random hands, with unseen cards drawn from a full deck. */
function estimate(hole: Card[], board: Card[], rivals: number, random: () => number): number {
  const unseen = DECK.filter((card) => !hole.includes(card) && !board.includes(card));
  const missing = 5 - board.length;
  let total = 0;
  for (let sample = 0; sample < SAMPLES; sample++) {
    for (let i = 0; i < missing + 2 * rivals; i++) {
      const j = i + Math.floor(random() * (unseen.length - i));
      [unseen[i], unseen[j]] = [unseen[j], unseen[i]];
    }
    const full = [...board, ...unseen.slice(0, missing)];
    const mine = rank([...hole, ...full]);
    let sharing = 1;
    for (let i = 0; i < rivals && sharing > 0; i++) {
      const from = missing + 2 * i;
      const gap = compare(mine, rank([...unseen.slice(from, from + 2), ...full]));
      if (gap < 0) sharing = 0;
      else if (gap === 0) sharing++;
    }
    if (sharing > 0) total += 1 / sharing;
  }
  return total / SAMPLES;
}

/** Picks a move for the seat to act. Never reads the deck or another seat's hole cards. */
export function chooseBot(game: Game, random: () => number = Math.random, profile = game.actor): BotChoice {
  const seat = game.seats[game.actor];
  if (!seat) throw new RangeError('Nobody is left to act.');
  const style = STYLES[profile];
  const { margin, value, bluff, size } = PROFILES[style];
  const { moves, call, minRaise, maxRaise } = legal(game);
  const rivals = game.seats.filter((other, i) => i !== game.actor && !other.folded);

  const equity = estimate(seat.hole, game.board, rivals.length, random);
  const price = call / (game.pot + call);
  const result = { equity, price, style };

  // Rescaled so an average hand is 0.5 against any number of rivals, plus a little mood.
  const odds = equity * rivals.length;
  const strength = odds / (odds + 1 - equity) + (random() - 0.5) * 0.08;
  // Big bets usually mean better than random cards, so they need a stronger hand.
  const need = Math.min(0.76, price + margin + (0.22 * call) / (call + 100));

  const strong = strength > Math.max(value, need + 0.08) && random() < 0.8;
  const bluffing = !strong && call * 5 <= seat.stack && random() < (bluff / rivals.length) * (call > 0 ? 0.5 : 1);

  if (maxRaise > 0 && (strong || bluffing)) {
    const raise = (game.pot + call) * size * (0.7 + 0.6 * random());
    const reach = Math.max(...rivals.map((other) => other.bet + other.stack));
    const rounded = Math.round((game.currentBet + raise) / 5) * 5;
    const raiseTo = Math.max(minRaise, Math.min(maxRaise, reach, rounded));
    // A raise this deep commits the stack, so shove with a real hand and drop the bluff.
    if (raiseTo - seat.bet <= seat.stack * 0.7) return { move: 'raise', raiseTo, ...result };
    if (strong) return { move: 'allin', ...result };
  }
  // Too short for a full raise, but still able to put in more than a call.
  if (strong && maxRaise === 0 && seat.stack > call && moves.includes('allin')) return { move: 'allin', ...result };
  if (call === 0) return { move: 'check', ...result };
  return { move: strength >= need ? 'call' : 'fold', ...result };
}
