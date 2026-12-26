import { podium, recordLiveMatch } from './liveStats';
import type { Ticket } from './parlor';
import { blackjackRoster, rivals, type Round } from './blackjackSeats';
import type { HedraModel } from './hedraRoster';
import { useEffect, useRef, useState } from 'react';
import { done, visible, dealTable, resolve, type Deal, type Move } from './blackjack';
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
  if (roster.length < 3) throw Error('Not enough race seats');
  // Require at least one decision per model in spectator mode.
  for (let n = 0; n < 100; n++) {
    const hands = dealTable(roster.length);
    const [a] = hands;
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

// The local gateway limits concurrent decisions. Keep successful moves in
// the pending hand, wait for in-flight siblings, and stop on a failed batch.
async function playSeats(
  seats: ReturnType<typeof rivals>,
  roster: readonly HedraModel[],
  canDouble: boolean,
  signal: AbortSignal,
  ask: typeof requestMove,
) {
  for (let start = 0; start < seats.length; start += 3) {
    const results = await Promise.allSettled(
      seats
        .slice(start, start + 3)
        .map(({ deal, index, moves }) => playHedraSeat(deal, index, moves, canDouble, signal, ask, roster[index].id)),
    );
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }
}
export async function runHedraRace(race: HedraRace, signal: AbortSignal, ask = requestMove) {
  const seats = race.seats.map(({ lane, moves }, index) => ({
    deal: { id: race.id, dealer: race.dealer, lane },
    moves,
    index,
  }));
  await playSeats(seats, raceRoster(race), true, signal, ask);
}
export async function playHedraTable(round: Round, signal: AbortSignal, ask = requestMove) {
  if (!round.hedra) throw Error('Missing live rivals');
  await playSeats(rivals(round), blackjackRoster(round.hedra.ids), round.canDouble, signal, ask);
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
  if (!round.hedra || receipt.hand.mode !== 'blackjack' || receipt.id !== round.deal.id) return;
  // A natural is a valid table result, but provides no decision sample.
  const acted = rivals(round).filter((b) => b.moves.length);
  if (!acted.length) return;
  if (round.hedra.extra?.length) {
    const roster = blackjackRoster(round.hedra.ids);
    const player = resolve(round.deal, round.moves).net;
    recordLiveMatch({
      id: receipt.id,
      game: 'blackjack',
      mode: 'play',
      results: acted.map(({ index, deal, moves }) => {
        const delta = resolve(deal, moves).net - player;
        return { model: roster[index].id, outcome: delta > 0 ? 'win' : delta < 0 ? 'loss' : 'tie' };
      }),
    });
    return;
  }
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
