/**
 * category: 0 high card, 1 pair, 2 straight, 3 flush, 4 straight flush, 5 trips.
 * kickers: values that break ties within a category, most important first. Aces are 14, and A-2-3 is 3-high.
 */
export type ThreeRank = { category: number; kickers: number[] };

/** What the seat to act can see. cards stays empty until it looks. */
export type FlowerView = {
  cards: string[];
  price: number;
  pot: number;
  turns: number;
  round?: number;
  history?: { actor: number; move: string }[];
  active: number[];
  seen: boolean[];
  actor: number;
  moves: string[];
};

const ORDER = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const CARD = /^(10|[2-9JQKA])[SHDC]$/;

const value = (card: string) => ORDER.indexOf(card.slice(0, -1)) + 2;

export function rankThree(cards: string[]): ThreeRank {
  if (cards.length !== 3) throw new RangeError('A hand needs exactly three cards.');
  const bad = cards.find((card) => !CARD.test(card));
  if (bad !== undefined) throw new RangeError(`Not a card: ${bad}`);
  if (new Set(cards).size !== 3) throw new RangeError('Every card must be unique.');

  const sorted = cards.map(value).sort((a, b) => b - a);
  const [high, middle, low] = sorted;
  if (high === low) return { category: 5, kickers: [high] };
  if (high === middle || middle === low) return { category: 1, kickers: [middle, high === middle ? low : high] };

  const flush = cards.every((card) => card.slice(-1) === cards[0].slice(-1));
  const wheel = sorted.join() === '14,3,2';
  if (wheel || high - low === 2) return { category: flush ? 4 : 2, kickers: [wheel ? 3 : high] };
  return { category: flush ? 3 : 0, kickers: sorted };
}

/** Positive when a wins, negative when b wins, 0 for a tie. */
export function compareThree(a: string[], b: string[]): number {
  const left = rankThree(a);
  const right = rankThree(b);
  return (
    left.category - right.category || (left.kickers.map((n, i) => n - right.kickers[i]).find((gap) => gap !== 0) ?? 0)
  );
}

// Share of all 22,100 hands below each category, closed by 1.
const FLOORS = [0, 0.744, 0.913, 0.946, 0.9955, 0.9976, 1];

/** Roughly the chance of beating one random hand. */
function strengthOf(cards: string[]): number {
  const { category, kickers } = rankThree(cards);
  const [a, b = 2, c = 2] = kickers.map((n) => n - 2);
  let within = a / 13;
  // Counts the rank combinations below this one, since most high cards are ace or king high.
  if (category === 0 || category === 3) {
    within = ((a * (a - 1) * (a - 2)) / 6 + (b * (b - 1)) / 2 + c) / 286;
  }
  return FLOORS[category] + within * (FLOORS[category + 1] - FLOORS[category]);
}

// look: chance to peek each turn. margin: strength wanted beyond the price.
// value: strength worth raising. bluff: how often to raise on nothing. duel: appetite for a duel.
const PROFILES = [
  { look: 0.65, margin: 0.06, value: 0.8, bluff: 0.08, duel: 0.25 },
  { look: 0.85, margin: 0.14, value: 0.88, bluff: 0.03, duel: 0.15 },
  { look: 0.6, margin: 0.05, value: 0.78, bluff: 0.1, duel: 0.4 },
  { look: 0.4, margin: -0.04, value: 0.7, bluff: 0.2, duel: 0.3 },
];

/** Picks one of state.moves using only what the seat to act can see. */
export function flowerBot(state: FlowerView, random: () => number = Math.random, profile = state.actor): string {
  const { cards, price, pot, turns, active, seen, actor, moves } = state;
  if (moves.length === 0) throw new RangeError('There is no legal move.');
  const pick = (...wanted: string[]) => wanted.find((move) => moves.includes(move)) ?? moves[0];

  const { look, margin, value: raiseAt, bluff, duel } = PROFILES[profile % PROFILES.length];
  const orbit = state.round === undefined ? turns / Math.max(1, active.length) : state.round - 1;
  const rivals = active.filter((seat) => seat !== actor);
  const duels = moves.filter((move) => move.startsWith('duel:'));
  // A blind rival holds a random hand, while one who looked and stayed is usually stronger.
  // A raise after looking conveys more than a blind raise. Count only public actions.
  const pressure = (seat: number) => {
    let faceUp = false,
      score = 0;
    for (const step of state.history ?? []) {
      if (step.actor !== seat) continue;
      if (step.move === 'look') faceUp = true;
      if (step.move === 'raise') score += faceUp ? 2 : 0.4;
      if (step.move.startsWith('duel:')) score += 1;
    }
    return score;
  };
  const threat = Math.max(0, ...rivals.map(pressure));
  duels.sort((a, b) => pressure(+a.slice(5)) - pressure(+b.slice(5)));
  const target = duels.find((move) => !seen[Number(move.slice(5))]) ?? duels[0];

  if (cards.length === 0) {
    if (
      moves.includes('look') &&
      random() < look + orbit * 0.1 + Math.min(0.24, threat * 0.09) - (orbit === 0 ? 0.16 : 0)
    )
      return 'look';
    if (random() < bluff) return pick('raise', 'call', 'look');
    if (target && orbit >= 3 && random() < duel) return target;
    return pick('call', 'look', target ?? 'fold');
  }

  const strength = strengthOf(cards);
  const mood = strength + (random() - 0.5) * 0.1;
  const cost = price * 2;
  const wary = rivals.filter((seat) => seen[seat]).length;
  const need = Math.min(
    0.85,
    0.23 + margin + (cost / (pot + cost)) * 0.66 + wary * 0.05 + Math.min(0.19, threat * 0.055),
  );

  if (mood < need && strength < 0.9) {
    return random() < bluff ? pick('raise', 'call') : pick('fold', 'call');
  }
  // Monsters keep building the pot, and middling hands would rather settle it early.
  if (mood > raiseAt && random() < 0.6) return pick('raise', 'call', target ?? 'fold');
  const eager = strength > 0.95 ? 0 : duel * (rivals.length === 1 ? 1.5 : 1) + (orbit >= 3 ? 0.3 : 0);
  if (target && random() < eager) return target;
  return pick('call', target ?? 'fold');
}
