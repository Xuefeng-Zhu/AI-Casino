import { resolveEntrants, type HedraModel } from './hedraRoster';
import { tableModels } from './hedraGames';
import { done, newDeal, otherSeat, opponent, type Deal, type Move } from './blackjack';

export type Seating = { same: boolean; rival: number };
export type Round = Seating & {
  deal: Deal;
  other: Deal;
  stake: number;
  canDouble: boolean;
  moves: Move[];
  hedra?: { model: string; moves: Move[]; ids?: string[] };
};
const PREFS = 'ai-casino:blackjack:seats-v1';

export function preferences(): Seating {
  try {
    const p = JSON.parse(sessionStorage.getItem(PREFS) ?? 'null');
    if (valid(p)) return { same: p.same, rival: p.rival };
  } catch {
    /* storage optional */
  }
  return { same: false, rival: 0 };
}
export function remember(p: Seating) {
  try {
    sessionStorage.setItem(PREFS, JSON.stringify(p));
  } catch {
    /* storage optional */
  }
}
function valid(p: Seating) {
  return typeof p?.same === 'boolean' && Number.isInteger(p.rival) && p.rival >= -1 && p.rival < tableModels.length;
}
export function beginRound(same: boolean, stake: number, chips: number): Round {
  if (chips < stake) throw Error('Unavailable seat');
  const other = newDeal();
  const deal = same ? other : otherSeat(other);
  return { same, rival: -1, deal, other, stake, canDouble: chips >= 2 * stake, moves: [] };
}
// Earlier live saves used the default three models in a fixed order.
// Never resolve saved hands from today's picker preferences.
export function blackjackRoster(ids?: readonly string[]): HedraModel[] {
  if (ids === undefined) return tableModels;
  const roster = resolveEntrants(ids, 3);
  if (!roster) throw Error('Invalid blackjack roster');
  return roster;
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
  if (r.hedra !== undefined) {
    if (!r.hedra) return false;
    const { model, moves, ids } = r.hedra;
    try {
      if (r.rival < 0 || model !== blackjackRoster(ids)[r.rival].id || !Array.isArray(moves) || moves.length > 9)
        return false;
    } catch {
      return false;
    }
    return (
      moves.every(
        (m, i) =>
          (m === 'hit' || m === 'stand' || (m === 'double' && i === 0 && r.canDouble)) &&
          !done(r.other, moves.slice(0, i)),
      ) && done(r.other, moves)
    );
  }
  // Only the local EV opponent can play without a live model receipt.
  return r.rival === -1;
}
export function rivalMoves(r: Round): Move[] {
  if (r.hedra) return r.hedra.moves;
  if (r.rival !== -1) throw Error('Missing model decisions');
  return opponent(r.other, r.canDouble);
}

/** Live games deal fresh cards. The caller commits the round only after all model actions are validated. */
export function newHedraDuel(
  p: Seating,
  stake: number,
  chips: number,
  models: readonly HedraModel[] = tableModels,
): Round {
  const ids = models.map((m) => m.id);
  const model = blackjackRoster(ids)[p.rival];
  if (!model) throw Error('Invalid Hedra opponent');
  const round = beginRound(p.same, stake, chips);
  return { ...round, rival: p.rival, hedra: { model: model.id, moves: [], ids } };
}
