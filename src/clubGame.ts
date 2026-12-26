import { compareThree, flowerBot } from './threeCard';
export type Kind = 'dice' | 'flower';
export type Entry = {
  actor: number;
  move: string;
  cost: number;
  round: number;
  out?: number;
  count?: number;
  bid?: string;
  zh?: string;
  en?: string;
};
export type Club = {
  kind: Kind;
  seed: number;
  actor: number;
  active: number[];
  hands: string[][];
  seen: boolean[];
  paid: number[];
  price: number;
  round: number;
  turns: number;
  start: number;
  limit: number;
  log: Entry[];
  winners: number[];
  bid?: string;
  pause: boolean;
};
export const potOf = (g: Club) => g.paid.reduce((a, b) => a + b, 0);
export function createClub(kind: Kind, seats: number, seed: number, start = 0, limit = 97): Club {
  if (
    !Number.isInteger(seats) ||
    seats < 3 ||
    seats > 7 ||
    !Number.isInteger(start) ||
    start < 0 ||
    start >= seats ||
    limit < 10
  )
    throw Error('Table settings');
  const active = Array.from({ length: seats }, (_, i) => i);
  const g: Club = {
    kind,
    active,
    seed,
    start,
    actor: start,
    limit,
    price: 1,
    hands: [],
    seen: active.map(() => false),
    paid: active.map(() => (kind === 'dice' ? 10 : 1)),
    round: 1,
    turns: 0,
    log: [],
    winners: [],
    pause: false,
  };
  return distribute(g);
}
function distribute(g: Club) {
  let seed = g.seed;
  const rand = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
  const deck = ['S', 'C', 'D', 'H'].flatMap((s) => '23456789TJQKA'.split('').map((v) => (v === 'T' ? '10' : v) + s));
  const hands = g.paid.map((_, i) =>
    g.active.includes(i)
      ? g.kind === 'dice'
        ? Array.from({ length: 5 }, () => String(1 + rand(6)))
        : Array.from({ length: 3 }, () => deck.splice(rand(deck.length), 1)[0])
      : [],
  );
  return { ...g, seed, hands };
}
export const bidParts = (move: string) => move.split(':').slice(1).map(Number);
export function cost(g: Club, move: string) {
  const base = g.price * (g.seen[g.actor] ? 2 : 1);
  return move === 'call' ? base : move === 'raise' || move.startsWith('duel:') ? base * 2 : 0;
}
export function options(g: Club): string[] {
  if (g.winners.length) return [];
  if (g.pause) return ['roll'];
  const i = g.actor;
  if (g.kind === 'dice') {
    const [count, face] = g.bid ? bidParts(g.bid) : [g.active.length, 0];
    const moves = g.bid ? ['challenge'] : [];
    for (let n = count; n <= 5 * g.active.length; n++) {
      for (let v = n === count ? face + 1 : 1; v <= 6; v++) moves.push('bid:' + n + ':' + v);
    }
    return moves;
  }
  const moves = ['fold', 'call'];
  if (!g.seen[i] && g.paid[i] + 2 * g.price <= g.limit) moves.unshift('look');
  if (g.price < 4) moves.push('raise');
  if (g.round >= 2) moves.push(...g.active.filter((x) => x !== i).map((x) => 'duel:' + x));
  return moves.filter((m) => cost(g, m) + g.paid[i] <= g.limit);
}
function following(g: Club, from: number) {
  const n = g.paid.length;
  for (let j = 1; j <= n; j++) if (g.active.includes((from + j) % n)) return (from + j) % n;
  throw Error('No seat');
}
export function apply(g: Club, move: string, comment?: { zh: string; en: string }): Club {
  if (!options(g).includes(move)) throw Error('Invalid club action ' + move);
  if (move === 'roll') return distribute({ ...g, pause: false, round: g.round + 1, bid: undefined });
  const i = g.actor;
  const e: Entry = { actor: i, round: g.round, move, cost: cost(g, move), zh: comment?.zh, en: comment?.en };
  const a = { ...g, paid: g.paid.slice(), seen: g.seen.slice(), log: [...g.log, e] };
  if (move === 'look') {
    a.seen[i] = true;
    return a;
  }
  a.turns++;
  if (g.kind === 'dice') {
    if (move === 'challenge') {
      const [n, v] = bidParts(g.bid!);
      e.count = g.active.flatMap((j) => g.hands[j]).filter((x) => +x === v).length;
      e.out = e.count >= n ? i : g.log.at(-1)!.actor;
      e.bid = g.bid;
      a.pause = true;
    } else a.bid = move;
  } else {
    a.paid[i] += e.cost;
    if (move === 'fold') e.out = i;
    if (move === 'raise') a.price *= 2;
    if (move.startsWith('duel:')) {
      const j = Number(move.slice(5));
      e.out = compareThree(g.hands[i], g.hands[j]) > 0 ? j : i;
    }
  }
  if (e.out !== undefined) a.active = g.active.filter((x) => x !== e.out);
  a.actor = following(a, i);
  if (a.active.length === 1) a.winners = a.active;
  else if (g.kind === 'flower') {
    const n = g.paid.length;
    if ((a.actor + n - g.start) % n <= (i + n - g.start) % n) a.round++;
    if (a.round > 6 || a.active.some((j) => a.paid[j] + a.price * (a.seen[j] ? 2 : 1) > a.limit)) {
      a.round = Math.min(a.round, 6);
      a.winners = a.active.filter((j) => a.active.every((k) => compareThree(a.hands[j], a.hands[k]) >= 0));
    }
  }
  if (a.winners.length) {
    a.actor = -1;
    a.pause = false;
  }
  return a;
}
export function profit(g: Club) {
  if (!g.winners.length) throw Error('Unfinished match');
  const pot = potOf(g),
    n = g.winners.length;
  return g.paid.map((p, i) => {
    const idx = g.winners.indexOf(i);
    return idx < 0 ? -p : Math.floor(pot / n) + (idx < pot % n ? 1 : 0) - p;
  });
}
export function viewForActor(g: Club) {
  const { actor, active, round, kind, price, paid, turns, seen, bid } = g;
  const cards = kind === 'dice' || seen[actor] ? g.hands[actor] : [];
  const moves = options(g);
  const legal =
    kind === 'dice'
      ? [...moves.filter((m) => m === 'challenge' || bidParts(m)[0] <= active.length + (bid ? bidParts(bid)[0] : 1))]
      : moves;
  return {
    actor,
    active,
    round,
    kind,
    price,
    paid,
    turns,
    seen,
    bid,
    cards,
    pot: potOf(g),
    moves: legal,
    history: g.log
      .filter((e) => kind === 'flower' || e.round === round)
      .map(({ actor, move, out, cost }) => ({ actor, move, out, cost })),
  };
}
export function clubBot(g: Club, random = Math.random, profile = g.actor) {
  const state = viewForActor(g);
  if (g.kind === 'flower') return flowerBot(state, random, profile);
  const { active, cards, bid, moves } = state;
  const count = (v: number) => cards.filter((c) => +c === v).length;
  const mean = ((active.length - 1) * 5) / 6;
  const bias = [0, -0.25, 0.05, 0.55][profile];
  if (bid) {
    const [n, v] = bidParts(bid);
    if (n > count(v) + mean + 0.85 + bias + random() * 1.15 || moves.length === 1) return 'challenge';
  }
  const scores = moves
    .filter((m) => m !== 'challenge')
    .map((m) => {
      const [n, v] = bidParts(m);
      return { m, score: Math.min(count(v), n) - 1.4 * n + random() * (1.5 + bias * 2) - (bid ? 0 : v * 0.14) };
    });
  const best = scores.sort((a, b) => b.score - a.score)[0].m;
  const [n, v] = bidParts(best);
  if (bid && n > count(v) + mean + 1.4 + bias) return 'challenge';
  return best;
}
