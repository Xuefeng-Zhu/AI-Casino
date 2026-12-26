import { hedraHeistModels, hedraModels, validSize } from './hedraRoster';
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
    first: prev ? (prev.first + 1) % (prev.game?.paid.length ?? 4) : 0,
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
      r.game.paid.length === (r.hedra ? clubEntrants(r).length : 3) + (watch ? 0 : 1) &&
      (r.entrants === undefined || validEntrants(r.entrants)) &&
      (!r.hedra || (r.profiles && validProfiles(r.profiles, r.game.paid.length, watch))) &&
      (!watch || (Number.isInteger(r.pick) && r.pick! >= 0 && r.pick! < r.game.paid.length))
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
    validSize(list.length) &&
    list.every((e) => hedraModels.some((m) => !!e && m.id === e.id && m.short === e.short)) &&
    new Set(list.map((e) => e.id)).size === list.length
  );
}

// Saved Hedra hands from before roster selection used the original three seats.
// A changed picker preference only applies to a future hand.
export function clubEntrants(run: Match): readonly Entrant[] {
  return run.entrants ?? hedraHeistModels;
}

function validProfiles(profiles: number[], seats: number, watch: boolean) {
  return (
    Array.isArray(profiles) &&
    profiles.length === seats &&
    new Set(profiles).size === seats &&
    (watch || profiles[0] === 0) &&
    profiles.every((i) => Number.isInteger(i) && i >= 0 && i < seats)
  );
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
  if (!validEntrants(entrants)) throw Error('Invalid club roster');
  if (
    run.game ||
    run.receipt ||
    chips < 10 ||
    (watch &&
      (run.pick === undefined ||
        !Number.isInteger(run.pick) ||
        run.pick < 0 ||
        run.pick >= entrants.length ||
        chips < stake ||
        ![10, 20, 50].includes(stake)))
  )
    throw Error('Unavailable club seat');
  const seats = entrants.length + (watch ? 0 : 1);
  if (!validProfiles(profiles, seats, watch)) throw Error('Invalid club seats');
  const first = watch ? Math.floor(Math.random() * seats) : run.first % seats;
  return {
    ...run,
    first,
    hedra: true,
    entrants: entrants.map(({ id, short }) => ({ id, short })),
    profiles,
    stake,
    game: createClub(kind, seats, seed, first, kind === 'dice' ? 10 : watch ? 97 : Math.min(97, chips)),
  };
}

export function clubModelSeat(game: Club, profiles: number[], watch: boolean) {
  const offset = watch ? 0 : 1;
  const model = profiles[game.actor] - offset;
  if (
    game.pause ||
    game.winners.length ||
    game.actor < offset ||
    !Number.isInteger(model) ||
    model < 0 ||
    model >= game.paid.length - offset
  )
    throw Error('Not an active AI seat');
  return model;
}
