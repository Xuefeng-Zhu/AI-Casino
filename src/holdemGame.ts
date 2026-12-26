import type { Card } from './blackjack';
import { compare, rank } from './holdem';

export type Action = 'fold' | 'check' | 'call' | 'raise' | 'allin';
export type Seat = {
  name: string;
  hole: Card[];
  stack: number;
  bet: number; // chips in on this street
  paid: number; // chips in over the whole hand
  folded: boolean;
};
export type Game = {
  seats: Seat[];
  watch?: boolean; // Pick has no human at seat zero. Older Pick saves had exactly three seats.
  button: number;
  actor: number; // -1 once the hand is over
  board: Card[];
  street: 'preflop' | 'flop' | 'turn' | 'river' | 'done';
  pot: number; // everything paid in, kept after the hand ends
  log: { seat: number; street: string; action: string; amount: number }[];
  payouts: number[];
  deck: Card[]; // undealt cards, never show these to a player
  currentBet: number;
  raiseSize: number; // the last full bet or raise on this street
  acted: number[]; // the bet each seat last responded to, -1 before its first turn
};

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUITS = ['S', 'H', 'D', 'C'];
export const isPickHand = (game: Game) => game.watch ?? game.seats.length === 3;

const START = 200;
const SMALL = 5;
const BIG = 10;

function shuffled(random: () => number): Card[] {
  const deck = SUITS.flatMap((suit) => RANKS.map((face) => face + suit));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const copy = (game: Game): Game => ({
  ...game,
  seats: game.seats.map((seat) => ({ ...seat, hole: [...seat.hole] })),
  board: [...game.board],
  log: game.log.map((entry) => ({ ...entry })),
  payouts: [...game.payouts],
  deck: [...game.deck],
  acted: [...game.acted],
});

const rivals = (game: Game, seat: number) => game.seats.filter((other, i) => i !== seat && !other.folded);

// The helpers below change the game they are given. Only startTableHand and act
// call them, always on a game no caller has seen yet.

function put(game: Game, index: number, amount: number, action: string) {
  const seat = game.seats[index];
  seat.stack -= amount;
  seat.bet += amount;
  seat.paid += amount;
  game.pot += amount;
  game.log.push({ seat: index, street: game.street, action, amount });
}

function mustAct(game: Game, index: number): boolean {
  const seat = game.seats[index];
  if (seat.folded || seat.stack === 0 || game.acted[index] >= game.currentBet) return false;
  // With every rival all in, there is only a decision if their bet is unmatched.
  return rivals(game, index).some((other) => other.stack > 0 || other.bet > seat.bet);
}

function nextStreet(game: Game) {
  const count = game.street === 'preflop' ? 3 : 1;
  game.street = game.street === 'preflop' ? 'flop' : game.street === 'flop' ? 'turn' : 'river';
  game.deck.shift(); // burn
  game.board.push(...game.deck.splice(0, count));
  for (const seat of game.seats) seat.bet = 0;
  game.currentBet = 0;
  game.raiseSize = BIG;
  game.acted.fill(-1);
}

function finish(game: Game) {
  const { seats, button, payouts } = game;
  // Left of the button first, which is also the order for odd chips.
  const live = seats.map((_, i) => (button + 1 + i) % seats.length).filter((i) => !seats[i].folded);
  if (live.length === 1) {
    payouts[live[0]] = game.pot;
  } else {
    const ranks = new Map(live.map((i) => [i, rank([...seats[i].hole, ...game.board])] as const));
    const levels = [...new Set(live.map((i) => seats[i].paid))].sort((a, b) => a - b);
    let floor = 0;
    // One pot per level. An uncalled bet is a top pot with a single contender.
    for (const level of levels) {
      const amount = seats.reduce((sum, seat) => sum + Math.max(0, Math.min(seat.paid, level) - floor), 0);
      const contenders = live.filter((i) => seats[i].paid >= level);
      const winners = contenders.filter((i) =>
        contenders.every((other) => compare(ranks.get(i)!, ranks.get(other)!) >= 0),
      );
      const share = Math.floor(amount / winners.length);
      const odd = amount % winners.length;
      winners.forEach((i, order) => {
        payouts[i] += share + (order < odd ? 1 : 0);
      });
      floor = level;
    }
  }
  seats.forEach((seat, i) => {
    seat.stack += payouts[i];
    seat.bet = 0;
  });
  game.street = 'done';
  game.actor = -1;
}

/** Passes the turn on, dealing streets and paying out whenever nobody is left to act. */
function advance(game: Game, from: number): Game {
  const count = game.seats.length;
  for (;;) {
    if (game.seats.filter((seat) => !seat.folded).length > 1) {
      for (let step = 1; step <= count; step++) {
        const index = (from + step) % count;
        if (mustAct(game, index)) {
          game.actor = index;
          return game;
        }
      }
      if (game.street !== 'river') {
        nextStreet(game);
        from = game.button;
        continue;
      }
    }
    finish(game);
    return game;
  }
}

/** Any whole button number works, so the next hand can simply pass button + 1. */
export function startGame(
  names: string[],
  button: number,
  random: () => number = Math.random,
  stacks: number[] = names.map(() => START),
): Game {
  if (stacks.some((stack) => stack <= 0)) throw new RangeError('Every new player needs a positive stack.');
  return startTableHand(names, button, random, stacks);
}

// A busted seat keeps its index for profiles, receipts and the UI. Only funded
// seats receive cards and post blinds. Heads-up, the button posts the small blind.
export function tablePositions(stacks: number[], button: number) {
  const count = stacks.length;
  const funded = stacks.map((_, i) => (((button + i) % count) + count) % count).filter((i) => stacks[i] > 0);
  if (funded.length < 2) throw new RangeError('Need two funded seats.');
  const dealer = funded[0];
  const small = funded.length === 2 ? dealer : funded[1];
  const big = funded.length === 2 ? funded[1] : funded[2];
  return { dealer, small, big, funded };
}

export function startTableHand(names: string[], button: number, random: () => number, stacks: number[]): Game {
  const count = names.length;
  if (count < 3 || count > 7) throw new RangeError('A table needs three to seven seats.');
  if (new Set(names).size !== count) throw new RangeError('Seat names must be unique.');
  if (!Number.isSafeInteger(button)) throw new RangeError('The button must be a whole number.');
  if (stacks.length !== count || !stacks.every((stack) => Number.isSafeInteger(stack) && stack >= 0)) {
    throw new RangeError('Seat stacks must be non-negative whole numbers.');
  }

  const { dealer, small, big, funded } = tablePositions(stacks, button);
  const game: Game = {
    seats: names.map((name, i) => ({ name, hole: [], stack: stacks[i], bet: 0, paid: 0, folded: stacks[i] === 0 })),
    button: dealer,
    actor: -1,
    board: [],
    street: 'preflop',
    pot: 0,
    log: [],
    payouts: names.map(() => 0),
    deck: shuffled(random),
    currentBet: BIG, // owed in full even when the big blind is short
    raiseSize: BIG,
    acted: names.map(() => -1),
  };
  for (let i = 1; i <= 2 * funded.length; i++) {
    game.seats[funded[i % funded.length]].hole.push(...game.deck.splice(0, 1));
  }
  put(game, small, Math.min(SMALL, stacks[small]), 'sb');
  put(game, big, Math.min(BIG, stacks[big]), 'bb');
  return advance(game, big);
}

/** Raise limits are totals for this street, and 0 when 'raise' is not available. */
export function legal(game: Game): { moves: Action[]; call: number; minRaise: number; maxRaise: number } {
  const seat = game.seats[game.actor];
  if (!seat) return { moves: [], call: 0, minRaise: 0, maxRaise: 0 };
  const others = rivals(game, game.actor);
  const hasCover = others.some((other) => other.stack > 0);
  // If only a short big blind is still in, calling covers just their actual bet.
  const owed = (hasCover ? game.currentBet : Math.max(...others.map((other) => other.bet))) - seat.bet;
  const last = game.acted[game.actor];
  // Short all-ins only reopen the betting once they add up to a full raise.
  const open = last < 0 || game.currentBet - last >= game.raiseSize;
  const canExceed = open && seat.stack > owed && hasCover;
  const min = game.currentBet + game.raiseSize;
  const max = seat.bet + seat.stack;
  const canRaise = canExceed && max >= min;

  const moves: Action[] = ['fold', owed > 0 ? 'call' : 'check'];
  if (canRaise) moves.push('raise');
  if (canExceed || seat.stack <= owed) moves.push('allin');
  return {
    moves,
    call: Math.min(owed, seat.stack),
    minRaise: canRaise ? min : 0,
    maxRaise: canRaise ? max : 0,
  };
}

/** Returns a new game. raiseTo is only read for 'raise' and defaults to the minimum. */
export function act(game: Game, move: Action, raiseTo?: number): Game {
  const options = legal(game);
  if (!options.moves.includes(move)) throw new RangeError(`Illegal move: ${move}.`);
  const target = raiseTo ?? options.minRaise;
  if (move === 'raise' && (!Number.isSafeInteger(target) || target < options.minRaise || target > options.maxRaise)) {
    throw new RangeError(`A raise must be a whole total from ${options.minRaise} to ${options.maxRaise}.`);
  }

  const next = copy(game);
  const index = game.actor;
  const seat = next.seats[index];
  const amount =
    move === 'call' ? options.call : move === 'raise' ? target - seat.bet : move === 'allin' ? seat.stack : 0;
  if (move === 'fold') seat.folded = true;
  put(next, index, amount, move);
  if (seat.bet > next.currentBet) {
    next.raiseSize = Math.max(next.raiseSize, seat.bet - next.currentBet);
    next.currentBet = seat.bet;
  }
  next.acted[index] = next.currentBet;
  return advance(next, index);
}
