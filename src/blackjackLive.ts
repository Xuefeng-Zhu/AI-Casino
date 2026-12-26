import { podium, recordLiveMatch } from './liveStats';
import type { Ticket } from './parlor';
import { blackjackRoster, type Round } from './blackjackSeats';
import type { HedraModel } from './hedraRoster';
import { useEffect, useRef, useState } from 'react';
import { done, visible, newDeal, otherSeat, type Deal, type Move } from './blackjack';
import { hedraError, requestMove, tableModels } from './hedraGames';
import type { Race } from './raceRules';

// Each POST carries exactly one seat's visible cards and the dealer upcard.
// Keep accepted actions in the caller's private buffer so retries resume at the first missing move.
export async function playHedraSeat(
  deal: Deal,
  seat: number,
  moves: Move[],
  canDouble: boolean,
  signal: AbortSignal,
  ask = requestMove,
  modelId = tableModels[seat].id,
) {
  while (!done(deal, moves)) {
    signal.throwIfAborted();
    const state = { cards: visible(deal, moves), up: deal.dealer[0], canDouble: canDouble && !moves.length };
    const { move, model } = await ask('blackjack', seat, state, signal, modelId);
    signal.throwIfAborted();
    if (model !== modelId || !(move === 'hit' || move === 'stand' || (state.canDouble && move === 'double')))
      throw Error('model');
    moves.push(move);
  }
}

export type HedraRace = Race & { ids?: string[] };
export function raceRoster(race: HedraRace) {
  const roster = blackjackRoster(race.ids);
  if (race.seats.length !== roster.length || race.seats.some((seat, i) => seat.name !== roster[i].short))
    throw Error('Race roster mismatch');
  return roster;
}
export function hedraRace(models: readonly HedraModel[] = tableModels): HedraRace {
  const ids = models.map((m) => m.id);
  const roster = blackjackRoster(ids);
  // Spectator hands must give every model a decision. Deal three disjoint lanes
  // and redraw naturals, as required by finishRace's scoring contract.
  for (let n = 0; n < 100; n++) {
    const a = newDeal();
    const b = otherSeat(a);
    const c = otherSeat({ ...a, lane: [...a.lane, ...b.lane] });
    const hands = [a, b, c];
    if (hands.some((d) => done(d, []))) continue;
    return {
      id: 'hedra-' + a.id,
      ids,
      dealer: a.dealer,
      seats: hands.map(({ lane }, i) => ({ name: roster[i].short, lane, moves: [] })),
    };
  }
  throw Error('Cannot deal');
}

export async function runHedraRace(race: HedraRace, signal: AbortSignal, ask = requestMove) {
  const roster = raceRoster(race);
  // A failed lane must not cause a second paid attempt in another lane on retry.
  const results = await Promise.allSettled(
    race.seats.map(({ lane, moves }, seat) =>
      playHedraSeat({ id: race.id, dealer: race.dealer, lane }, seat, moves, true, signal, ask, roster[seat].id),
    ),
  );
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}

// Only a deliberate deal or lock click starts a paid hand. Never call from an effect.
export function useBjRequest(zh: boolean) {
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => controller.current?.abort(), []);
  async function run(task: (signal: AbortSignal) => Promise<void>, accept: () => void) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError('');
    try {
      await task(request.signal);
      if (!request.signal.aborted) accept();
    } catch (e) {
      if (!request.signal.aborted) setError(hedraError(e, zh));
    } finally {
      if (controller.current === request) {
        controller.current = null;
        setBusy(false);
      }
    }
  }
  return { run, busy, error, clear: () => setError('') };
}

// Score only at settlement. A natural can end the duel without a single model decision.
export function recordDuel(round: Round, receipt: Ticket) {
  if (!round.hedra?.moves.length || receipt.hand.mode !== 'blackjack' || receipt.id !== round.deal.id) return;
  const { winner } = receipt.hand;
  recordLiveMatch({
    id: receipt.id,
    game: 'blackjack',
    mode: 'play',
    results: [{ model: round.hedra.model, outcome: winner === null ? 'tie' : winner === 1 ? 'win' : 'loss' }],
  });
}

export function recordRace(race: HedraRace, receipt: Ticket) {
  const result = receipt.hand.race;
  if (receipt.hand.mode !== 'race' || result?.fixture !== race.id || !race.seats.some((s) => s.moves.length)) return;
  const { winners } = result;
  // An all-bust refund ties the field. A shared top spot only ties the leaders.
  recordLiveMatch({
    id: receipt.id,
    game: 'blackjack',
    mode: 'pick',
    results: raceRoster(race).map(({ id }, i) => ({
      model: id,
      outcome: podium(i, winners),
    })),
  });
}
