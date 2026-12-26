import data from './neonHands.json';
import { newDeal, otherSeat, opponent, type Deal, type Move } from './blackjack';

export const rivals = data.models;
export type Seating = { same: boolean; rival: number; hand: number };
export type Round = Seating & { deal: Deal; other: Deal; stake: number; canDouble: boolean; moves: Move[] };
const PREFS = 'ai-casino:blackjack:seats-v1';

export function preferences(): Seating {
  try {
    const p = JSON.parse(sessionStorage.getItem(PREFS) ?? 'null');
    if (valid(p)) return p;
  } catch {
    /* storage optional */
  }
  return { same: false, rival: 0, hand: 0 };
}
export function remember(p: Seating) {
  try {
    sessionStorage.setItem(PREFS, JSON.stringify(p));
  } catch {
    /* storage optional */
  }
}
function valid(p: Seating) {
  return (
    typeof p?.same === 'boolean' &&
    Number.isInteger(p.rival) &&
    p.rival >= -1 &&
    p.rival < rivals.length &&
    Number.isInteger(p.hand) &&
    p.hand >= 0 &&
    p.hand < data.hands.length
  );
}
export function nextSeat(p: Seating): Seating {
  return { ...p, hand: p.rival < 0 ? p.hand : (p.hand + 1) % data.hands.length };
}
export function beginRound(p: Seating, stake: number, chips: number): Round {
  if (!valid(p) || chips < stake || (p.rival >= 0 && chips < 2 * stake)) throw Error('Unavailable seat');
  const fresh = newDeal();
  const { lane, dealer } = p.rival < 0 ? fresh : data.hands[p.hand];
  const other = { id: fresh.id, lane, dealer };
  const deal = p.same ? other : otherSeat(other);
  return { ...p, deal, other, stake, canDouble: chips >= 2 * stake, moves: [] };
}
export function checkSeats(r: Round) {
  if (!valid(r) || r.other.id !== r.deal.id || r.other.dealer.join() !== r.deal.dealer.join()) return false;
  if (
    r.same
      ? r.deal.lane.join() !== r.other.lane.join()
      : r.other.lane.length !== 11 ||
        !r.other.lane.every((c) => typeof c === 'string' && /^([2-9]|10|[JQKA])[SHDC]$/.test(c)) ||
        new Set([...r.other.lane, ...r.deal.lane, ...r.deal.dealer]).size !== 33
  )
    return false;
  const hand = data.hands[r.hand];
  return (
    r.rival < 0 ||
    (r.canDouble && r.other.lane.join() === hand.lane.join() && r.other.dealer.join() === hand.dealer.join())
  );
}
export function rivalMoves(r: Round): Move[] {
  return r.rival < 0 ? opponent(r.other, r.canDouble) : (data.hands[r.hand].moves[r.rival] as Move[]);
}
export function recordings(r: Round) {
  return r.rival < 0 ? null : data.hands[r.hand];
}
