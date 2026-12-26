import { resolveLineup, type HedraModel } from './hedraRoster';
import { tableModels } from './hedraGames';
import { dealTable, validTableCards, done, newDeal, otherSeat, opponent, type Deal, type Move } from './blackjack';

export type Seating = { same: boolean; rival: number };
export type Round = Seating & {
  deal: Deal;
  other: Deal;
  stake: number;
  canDouble: boolean;
  moves: Move[];
  hedra?: { model: string; moves: Move[]; ids?: string[]; extra?: { lane: string[]; moves: Move[] }[] };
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
  return typeof p?.same === 'boolean' && Number.isInteger(p.rival) && p.rival >= -1 && p.rival < 6;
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
  const roster = resolveLineup(ids, undefined, 1);
  if (!roster) throw Error('Invalid blackjack roster');
  return roster;
}
export function checkSeats(r: Round) {
  if (!valid(r) || r.other.id !== r.deal.id || r.other.dealer.join() !== r.deal.dealer.join()) return false;
  if (r.hedra === undefined && r.rival !== -1) return false;
  if (r.hedra !== undefined && (!r.hedra || r.rival < 0)) return false;
  try {
    const lanes = [r.other.lane, ...(r.hedra?.extra ?? []).map((s) => s.lane)];
    if (r.same && lanes.some((l) => l.join() !== r.deal.lane.join())) return false;
    if (!validTableCards(r.deal.dealer, r.same ? [r.deal.lane] : [r.deal.lane, ...lanes])) return false;
    if (!r.hedra) return true;
    const { model, ids, extra } = r.hedra;
    const roster = blackjackRoster(ids);
    if (model !== roster[r.rival]?.id) return false;
    if (extra !== undefined && (!Array.isArray(extra) || r.rival !== 0 || extra.length !== roster.length - 1))
      return false;
    return rivals(r).every(
      ({ deal, moves }) =>
        Array.isArray(moves) &&
        moves.length <= 9 &&
        moves.every(
          (m, i) =>
            (m === 'hit' || m === 'stand' || (m === 'double' && i === 0 && r.canDouble)) &&
            !done(deal, moves.slice(0, i)),
        ) &&
        done(deal, moves),
    );
  } catch {
    return false;
  }
}
// Legacy duels saved only one rival from the pool. New tables seat every
// selected model, keeping the first rival in the compatible single-seat slot.
export function rivals(round: Round) {
  return [
    { index: round.rival, deal: round.other, moves: rivalMoves(round) },
    ...(round.hedra?.extra ?? []).map(({ lane, moves }, i) => ({ index: i + 1, deal: { ...round.deal, lane }, moves })),
  ];
}
export function newHedraTable(same: boolean, stake: number, chips: number, models: readonly HedraModel[]): Round {
  const ids = models.map((m) => m.id);
  const roster = blackjackRoster(ids);
  if (chips < stake) throw Error('Unavailable seat');
  const [deal, other, ...extra] = same ? Array<Deal>(roster.length + 1).fill(newDeal()) : dealTable(roster.length + 1);
  return {
    same,
    stake,
    rival: 0,
    deal,
    other,
    moves: [],
    canDouble: chips >= 2 * stake,
    hedra: { ids, model: roster[0].id, moves: [], extra: extra.map((d) => ({ lane: d.lane, moves: [] })) },
  };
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
