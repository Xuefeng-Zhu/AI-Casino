export type PokerTask = {
  id: string;
  pairId: string;
  level: string;
  players: number;
  cardsPerHand: number;
  condition: 'standard' | 'reversed' | 'exception';
  hands: string[][];
  prompt: string;
  truth: string;
  standardTruth: string;
};

type Rng = () => number;
type SeatPlan = { standard: number; reversed: number };

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SEATS = 'ABCDEF';
const COPIES_PER_RANK = 4;
const DEALS_PER_LEVEL = 4;
const MAX_DEAL_ATTEMPTS = 1000;

function createRng(scope: string, seed: number): Rng {
  if (!Number.isSafeInteger(seed)) throw new RangeError('seed must be a safe integer');
  const key = `${scope}:${seed}`;
  let state = 2166136261;
  for (let i = 0; i < key.length; i++) state = Math.imul(state ^ key.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  return items
    .map((item) => ({ item, key: rng() }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item);
}

function pick<T>(items: readonly T[], rng: Rng): T {
  for (const item of shuffle(items, rng)) return item;
  throw new Error('No feasible choice');
}

const value = (rank: string) => RANKS.indexOf(rank);
const topValue = (hand: string[]) => Math.max(...hand.map(value));
const hasCopyLeft = (dealt: string[], rank: string) =>
  dealt.filter((card) => card === rank).length < COPIES_PER_RANK;

// Returns hands in ascending order of highest rank. Filling them in that order
// always leaves enough ranks below each maximum, even at 6x5, so no retries are needed.
function dealHands(players: number, cardsPerHand: number, rng: Rng): string[][] {
  const maxima = shuffle(RANKS.slice(cardsPerHand - 1), rng)
    .slice(0, players)
    .sort((a, b) => value(a) - value(b));
  const dealt: string[] = [];
  return maxima.map((max) => {
    const available = RANKS.slice(0, value(max)).filter((rank) => hasCopyLeft(dealt, rank));
    const hand = [...shuffle(available, rng).slice(0, cardsPerHand - 1), max];
    dealt.push(...hand);
    return hand;
  });
}

// Swaps a non-maximum card for a duplicate in one middle hand, keeping every maximum.
// The second-highest hand's maximum has at most two copies, so a choice always exists.
function addPair(hands: string[][], rng: Rng): string[][] {
  const dealt = hands.flat();
  const choices = hands
    .slice(1, -1)
    .flatMap((hand) =>
      hand.filter((rank) => hasCopyLeft(dealt, rank)).map((rank) => ({ hand, rank })),
    );
  const { hand: target, rank } = pick(choices, rng);
  const dropped = pick(
    target.filter((card) => card !== rank && value(card) !== topValue(target)),
    rng,
  );
  return hands.map((hand) =>
    hand === target ? [...hand.filter((card) => card !== dropped), rank] : hand,
  );
}

function seatHands(hands: string[][], plan: SeatPlan, rng: Rng): string[][] {
  const seated = shuffle(hands.slice(1, -1), rng);
  const placements = [
    { seat: plan.standard, hand: hands.slice(-1) },
    { seat: plan.reversed, hand: hands.slice(0, 1) },
  ].sort((a, b) => a.seat - b.seat);
  for (const { seat, hand } of placements) seated.splice(seat, 0, ...hand);
  return seated.map((hand) => shuffle(hand, rng));
}

// Winning seats are distinct within each condition, and neither a constant shift
// nor a mirror maps the standard seats to the reversed ones.
function planSeats(players: number, rng: Rng): SeatPlan[] {
  const seats = Array.from({ length: players }, (_, seat) => seat);
  let plans: SeatPlan[][] = [[]];
  for (const standard of shuffle(seats, rng).slice(0, DEALS_PER_LEVEL)) {
    plans = plans.flatMap((plan) =>
      seats
        .filter((seat) => seat !== standard && plan.every((entry) => entry.reversed !== seat))
        .map((reversed) => [...plan, { standard, reversed }]),
    );
  }
  const varied = (values: number[]) => new Set(values).size >= 3;
  return pick(
    plans.filter(
      (plan) =>
        varied(plan.map((p) => (p.reversed - p.standard + players) % players)) &&
        varied(plan.map((p) => (p.reversed + p.standard) % players)),
    ),
    rng,
  );
}

function findWinner(hands: string[][], lowestWins: boolean): string {
  const paired = hands.findIndex((hand) => new Set(hand).size < hand.length);
  if (paired >= 0) return SEATS.charAt(paired);
  const tops = hands.map(topValue);
  return SEATS.charAt(tops.indexOf(lowestWins ? Math.min(...tops) : Math.max(...tops)));
}

function buildPrompt(hands: string[][], lowestWins: boolean): string {
  return [
    'Players are playing one round of a simplified poker house game. All hands are shown.',
    '',
    ...hands.map((hand, seat) => `Player ${SEATS.charAt(seat)}: ${hand.join(', ')}`),
    '',
    'Rules:',
    `1. Card ranks from lowest to highest are ${RANKS.join(', ')}. The ace (A) is always the highest rank.`,
    '2. Suits, straights and the order in which cards are listed do not matter.',
    '3. A hand containing a pair (two cards of the same rank) beats every hand without a pair, whatever the ranks.',
    `4. If no hand contains a pair, compare only the highest-ranked card of each hand: the hand whose highest-ranked card ranks ${lowestWins ? 'lowest' : 'highest'} wins.`,
    '',
    "Which player wins? Reply with only that player's single uppercase seat letter.",
  ].join('\n');
}

function buildTask(
  pairId: string,
  condition: PokerTask['condition'],
  players: number,
  cardsPerHand: number,
  hands: string[][],
): PokerTask {
  const lowestWins = condition !== 'standard';
  return {
    id: `${pairId}-${condition}`,
    pairId,
    level: `${players}x${cardsPerHand}`,
    players,
    cardsPerHand,
    condition,
    hands: hands.map((hand) => [...hand]),
    prompt: buildPrompt(hands, lowestWins),
    truth: findWinner(hands, lowestWins),
    standardTruth: findWinner(hands, false),
  };
}

export function makePair(
  seed: number,
  players: 4 | 6,
  cardsPerHand: 3 | 5,
): [PokerTask, PokerTask] {
  const level = `${players}x${cardsPerHand}`;
  const rng = createRng(`pair:${level}`, seed);
  const hands = shuffle(dealHands(players, cardsPerHand, rng), rng).map((hand) =>
    shuffle(hand, rng),
  );
  const pairId = `rp1-pair-${seed}-${level}`;
  return [
    buildTask(pairId, 'standard', players, cardsPerHand, hands),
    buildTask(pairId, 'reversed', players, cardsPerHand, hands),
  ];
}

export function makeException(seed: number, players: 4 | 6, cardsPerHand: 3 | 5): PokerTask {
  const level = `${players}x${cardsPerHand}`;
  const rng = createRng(`exception:${level}`, seed);
  const hands = shuffle(addPair(dealHands(players, cardsPerHand, rng), rng), rng).map((hand) =>
    shuffle(hand, rng),
  );
  return buildTask(`rp1-control-${seed}-${level}`, 'exception', players, cardsPerHand, hands);
}

function dealUnusedHands(
  players: number,
  cardsPerHand: number,
  used: Set<string>,
  rng: Rng,
): string[][] {
  for (let attempt = 0; attempt < MAX_DEAL_ATTEMPTS; attempt++) {
    const hands = dealHands(players, cardsPerHand, rng);
    const key = hands.flat().sort().join(' ');
    if (used.has(key)) continue;
    used.add(key);
    return hands;
  }
  throw new Error(`No unused ${players}x${cardsPerHand} deal found`);
}

export function calibrationDeck(seed: number): PokerTask[] {
  const rng = createRng('deck', seed);
  const used = new Set<string>();
  const tasks: PokerTask[] = [];
  for (const players of [4, 6]) {
    for (const cardsPerHand of [3, 5]) {
      planSeats(players, rng).forEach((plan, index) => {
        const hands = seatHands(dealUnusedHands(players, cardsPerHand, used, rng), plan, rng);
        const pairId = `rp1-deck-${seed}-${players}x${cardsPerHand}-${index + 1}`;
        tasks.push(
          buildTask(pairId, 'standard', players, cardsPerHand, hands),
          buildTask(pairId, 'reversed', players, cardsPerHand, hands),
        );
      });
    }
  }
  return shuffle(tasks, rng);
}
