import { hedraHeistModels, hedraModels } from './hedraRoster';
import { createClub, type Kind, type Club } from './clubGame';
import type { Ticket } from './parlor';
import type { Assignment } from './identityRules';

type Entrant = Pick<(typeof hedraModels)[number], 'id' | 'short'>;
export type Match = {
  id: string;
  game?: Club;
  profiles?: number[];
  assignment?: Assignment;
  hedra?: boolean;
  entrants?: Entrant[];
  pick?: number;
  receipt?: Ticket;
  stake: number;
  first: number;
};
export function nextMatch(kind: Kind, prev?: Match): Match {
  return {
    id: kind + '-' + crypto.randomUUID(),
    first: prev ? (prev.first + 1) % 4 : 0,
    stake: prev?.stake ?? 20,
  };
}
export function restore(kind: Kind, key: string, watch: boolean) {
  try {
    const r: Match = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (
      r?.id.startsWith(kind + '-') &&
      r.game?.kind === kind &&
      (!watch || r.hedra === true) &&
      r.game.paid.length === (watch ? 3 : 4) &&
      (r.entrants === undefined || validEntrants(r.entrants))
    )
      return r;
    // No live game means no locked pick or result to restore.
    if (!watch && !r?.game && !r?.receipt && r?.hedra === false) return { ...nextMatch(kind), hedra: false };
  } catch {}
  return nextMatch(kind);
}

function validEntrants(list: Entrant[]) {
  return (
    Array.isArray(list) &&
    list.length === 3 &&
    list.every((e) => typeof e?.id === 'string' && !!e.id && typeof e.short === 'string' && !!e.short) &&
    new Set(list.map((e) => e.id)).size === list.length
  );
}

// Saved Hedra hands from before roster selection used the original three seats.
// A changed picker preference only applies to a future hand.
export function clubEntrants(run: Match): readonly Entrant[] {
  return run.entrants ?? hedraHeistModels;
}

export function hedraClubMatch(
  run: Match,
  watch: boolean,
  kind: Kind,
  chips: number,
  profiles: number[],
  stake: number,
  seed = Math.floor(Math.random() * 2147483646) + 1,
  entrants = hedraHeistModels,
): Match {
  if (!validEntrants(entrants) || !entrants.every((e) => hedraModels.some((m) => m.id === e.id && m.short === e.short)))
    throw Error('Invalid club roster');
  if (run.game || run.receipt || chips < 10 || (watch && (run.pick === undefined || chips < stake)))
    throw Error('Unavailable club seat');
  const seats = watch ? 3 : 4;
  if (
    profiles.length !== seats ||
    new Set(profiles).size !== seats ||
    (!watch && profiles[0] !== 0) ||
    profiles.some((i) => !Number.isInteger(i) || i < 0 || i >= seats)
  )
    throw Error('Invalid club seats');
  const first = watch ? Math.floor(Math.random() * seats) : run.first;
  return {
    ...run,
    hedra: true,
    entrants: entrants.map(({ id, short }) => ({ id, short })),
    profiles,
    stake,
    game: createClub(kind, seats, seed, first, kind === 'dice' ? 10 : watch ? 97 : Math.min(97, chips)),
  };
}

export function clubModelSeat(game: Club, profiles: number[]) {
  const offset = game.paid.length === 4 ? 1 : 0;
  const model = profiles[game.actor] - offset;
  if (game.pause || game.winners.length || game.actor < offset || !Number.isInteger(model) || model < 0 || model >= 3)
    throw Error('Not an active AI seat');
  return model;
}
