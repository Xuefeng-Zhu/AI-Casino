export type Card = string; // rank then suit, e.g. '10H' or 'AS'
export type Move = 'hit' | 'stand' | 'double';
export type Deal = {
  id: string;
  lane: Card[]; // a seat starts with lane[0..1] and draws onward in this order
  dealer: Card[]; // up card, hole card, then the dealer's own draws
};

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['S', 'H', 'D', 'C'];
const LANE = 11; // the longest hand one deck allows: four aces, four twos, three threes

/** Aces count 1 here. bestTotal decides when one is worth 11. */
function points(card: Card): number {
  const rank = card.slice(0, -1);
  if (rank === 'A') return 1;
  return 'JQK'.includes(rank) ? 10 : Number(rank);
}

const bestTotal = (hard: number, ace: boolean) => (ace && hard <= 11 ? hard + 10 : hard);

export function value(cards: Card[]): { total: number; soft: boolean; natural: boolean } {
  const pips = cards.map(points);
  const hard = pips.reduce((sum, n) => sum + n, 0);
  const total = bestTotal(hard, pips.includes(1));
  return { total, soft: total !== hard, natural: cards.length === 2 && total === 21 };
}

function shuffled(random: () => number) {
  const deck = SUITS.flatMap((suit) => RANKS.map((rank) => rank + suit));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// The first seat and the dealer keep their exact draws. The other seat
// draws without replacement from the unused cards of the same deck.
export function otherSeat(deal: Deal, random: () => number = Math.random): Deal {
  const taken = new Set([...deal.lane, ...deal.dealer]);
  return {
    ...deal,
    lane: shuffled(random)
      .filter((card) => !taken.has(card))
      .slice(0, LANE),
  };
}

export function newDeal(random: () => number = Math.random): Deal {
  const deck = shuffled(random);
  const nonce = Date.now().toString(36) + Math.random().toString(36).slice(2);
  return { id: `blackjack-${nonce}`, lane: deck.slice(0, LANE), dealer: deck.slice(LANE, 2 * LANE) };
}

// Reserve only reachable draws at large tables. All starting hands come off
// the same shuffle before anyone receives extra cards. Even if seven players
// always hit until 21, the deck's total pip value exceeds the maximum used.
export function dealTable(seats: number, random: () => number = Math.random): Deal[] {
  if (!Number.isInteger(seats) || seats < 1 || seats > 7) throw RangeError('Invalid blackjack seat count');
  const deck = shuffled(random);
  const hands = Array.from({ length: seats + 1 }, () => deck.splice(0, 2));
  for (const hand of hands) {
    while (seats <= 3 ? hand.length < LANE : value(hand).total < 21) {
      const card = deck.pop();
      if (!card) throw RangeError('Incomplete shoe');
      hand.push(card);
    }
  }
  const [dealer, ...lanes] = hands;
  const id = 'blackjack-' + crypto.randomUUID();
  return lanes.map((lane) => ({ dealer, lane, id }));
}

// Old hands and tables of up to three players reserve full eleven-card
// lanes. A shorter lane must suffice even if the player always hits.
export function validTableCards(dealer: Card[], lanes: Card[][]) {
  const hands = [dealer, ...lanes];
  const cards = hands.flat();
  return (
    new Set(cards).size === cards.length &&
    cards.every((c) => typeof c === 'string' && /^([2-9]|10|[JQKA])[SHDC]$/.test(c)) &&
    hands.every(
      (h) =>
        Array.isArray(h) &&
        (lanes.length <= 3
          ? h.length === LANE
          : h.length >= 2 &&
            h.length <= LANE &&
            value(h).total >= 21 &&
            (h.length === 2 || value(h.slice(0, -1)).total < 21)),
    )
  );
}

const dealt = (deal: Deal) => [deal.lane.slice(0, 2), deal.dealer.slice(0, 2)];
const anyNatural = (deal: Deal) => dealt(deal).some((cards) => value(cards).natural);

/** Replays moves in order. Moves after the hand has ended are ignored. */
function replay(deal: Deal, moves: Move[]): { cards: Card[]; ended: boolean; units: 1 | 2 } {
  let drawn = 2;
  let units: 1 | 2 = 1;
  let ended = anyNatural(deal);
  for (const move of moves) {
    if (ended) break;
    if (move === 'stand') {
      ended = true;
      continue;
    }
    if (move === 'double') {
      if (drawn !== 2) throw new RangeError('Double is only allowed on the first two cards.');
      units = 2;
    }
    drawn += 1;
    ended = move === 'double' || value(deal.lane.slice(0, drawn)).total >= 21;
  }
  return { cards: deal.lane.slice(0, drawn), ended, units };
}

export const done = (deal: Deal, moves: Move[]): boolean => replay(deal, moves).ended;
export const visible = (deal: Deal, moves: Move[]): Card[] => replay(deal, moves).cards;

/** The dealer's final hand depends only on the deal, so both players always face the same one. */
function dealerHand(deal: Deal): Card[] {
  let count = 2;
  if (!anyNatural(deal)) {
    while (value(deal.dealer.slice(0, count)).total < 17) count += 1;
  }
  return deal.dealer.slice(0, count);
}

export function resolve(deal: Deal, moves: Move[]): { cards: Card[]; dealer: Card[]; net: number } {
  const { cards, ended, units } = replay(deal, moves);
  if (!ended) throw new RangeError('The hand is still in play.');
  const dealer = dealerHand(deal);
  const [own, house] = [value(cards), value(dealer)];
  const settle = (): number => {
    if (own.natural || house.natural) return own.natural && house.natural ? 0 : own.natural ? 1.5 : -1;
    if (own.total > 21) return -units;
    if (house.total > 21 || own.total > house.total) return units;
    return own.total === house.total ? 0 : -units;
  };
  return { cards, dealer, net: settle() };
}

// The AI treats every unseen card as an independent draw from an infinite deck.
const DRAWS = Array.from({ length: 10 }, (_, i) => ({ pips: i + 1, p: (i === 9 ? 4 : 1) / 13 }));
const BUST = 5; // index after dealer totals 17 to 21

const dealerMemo = new Map<number, number[]>();

/** Chances that the dealer finishes on 17, 18, 19, 20, 21 or busts. */
function dealerOdds(hard: number, ace: boolean): number[] {
  const key = hard * 2 + Number(ace);
  const known = dealerMemo.get(key);
  if (known) return known;
  const total = bestTotal(hard, ace);
  const odds = new Array<number>(6).fill(0);
  if (total >= 17) {
    odds[Math.min(total - 17, BUST)] = 1;
  } else {
    for (const { pips, p } of DRAWS) {
      dealerOdds(hard + pips, ace || pips === 1).forEach((q, i) => {
        odds[i] += p * q;
      });
    }
  }
  dealerMemo.set(key, odds);
  return odds;
}

// Indexed by up card. The dealer has already peeked, so a hole card making a natural is ruled out.
const UP_ODDS = DRAWS.map(({ pips: up }) => {
  const holes = DRAWS.filter(({ pips }) => !(up === 1 && pips === 10) && !(up === 10 && pips === 1));
  const share = holes.reduce((sum, { p }) => sum + p, 0);
  const odds = new Array<number>(6).fill(0);
  for (const { pips, p } of holes) {
    dealerOdds(up + pips, up === 1 || pips === 1).forEach((q, i) => {
      odds[i] += (p / share) * q;
    });
  }
  return odds;
});

function standEv(total: number, up: number): number {
  if (total > 21) return -1;
  return UP_ODDS[up - 1].reduce((ev, p, i) => {
    if (i === BUST || total > i + 17) return ev + p;
    return total < i + 17 ? ev - p : ev;
  }, 0);
}

const playMemo = new Map<number, number>();

/** Value of a hand when the better of hit and stand is chosen from here on. */
function playEv(hard: number, ace: boolean, up: number): number {
  const total = bestTotal(hard, ace);
  if (total >= 21) return standEv(total, up);
  const key = up * 100 + hard * 2 + Number(ace);
  let ev = playMemo.get(key);
  if (ev === undefined) {
    ev = Math.max(standEv(total, up), hitEv(hard, ace, up));
    playMemo.set(key, ev);
  }
  return ev;
}

function hitEv(hard: number, ace: boolean, up: number): number {
  return DRAWS.reduce((ev, { pips, p }) => ev + p * playEv(hard + pips, ace || pips === 1, up), 0);
}

function doubleEv(hard: number, ace: boolean, up: number): number {
  return 2 * DRAWS.reduce((ev, { pips, p }) => ev + p * standEv(bestTotal(hard + pips, ace || pips === 1), up), 0);
}

/** Picks the move with the highest expected net units, given only the cards a player can see. */
export function advise(
  cards: Card[],
  up: Card,
  allowDouble: boolean,
): { move: Move; ev: Partial<Record<Move, number>> } {
  const { total, natural } = value(cards);
  if (natural) return { move: 'stand', ev: { stand: 1.5 } };
  const pips = cards.map(points);
  const hard = pips.reduce((sum, n) => sum + n, 0);
  const ace = pips.includes(1);
  const upPips = points(up);
  const ev: Partial<Record<Move, number>> = { stand: standEv(total, upPips) };
  if (total < 21) {
    ev.hit = hitEv(hard, ace, upPips);
    if (allowDouble && cards.length === 2) ev.double = doubleEv(hard, ace, upPips);
  }
  const move = (Object.keys(ev) as Move[]).reduce((best, next) => (ev[next]! > ev[best]! ? next : best));
  return { move, ev };
}

export function opponent(deal: Deal, allowDouble: boolean): Move[] {
  const moves: Move[] = [];
  while (!done(deal, moves)) moves.push(advise(visible(deal, moves), deal.dealer[0], allowDouble).move);
  return moves;
}
