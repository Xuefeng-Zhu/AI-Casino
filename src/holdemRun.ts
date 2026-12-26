import { hedraHeistModels, hedraModels, validSize } from './hedraRoster';
import { act, isPickHand, startTableHand, tablePositions, type Game, type Action } from './holdemGame';
import { chooseBot, type BotChoice } from './holdemBot';
import type { Ticket } from './parlor';
import { validAssignment, type Assignment } from './identityRules';

export const locals = ['You', 'Jade', 'Ash', 'Ruby'];
export const net = (game: Game) => game.seats.map((s, i) => game.payouts[i] - s.paid);

type Entrant = { id: string; short: string };
export type HandRun = {
  key: string;
  button: number;
  buy: number;
  handNo?: number;
  stacks?: number[]; // Chips before this hand's blinds, fixed seat order
  game?: Game;
  profiles?: number[];
  assignment?: Assignment;
  notes: (BotChoice | null)[];
  source?: 'hedra' | 'classic';
  entrants?: Entrant[];
  comments?: (HedraAction | null)[];
  pick?: number;
  stake?: number;
  receipt?: Ticket;
};
export function fresh(last?: HandRun): HandRun {
  return {
    key: 'holdem-' + crypto.randomUUID(),
    button: last ? (last.button + 1) % (last.game?.seats.length ?? last.stacks?.length ?? 4) : 1,
    buy: 0,
    handNo: 1,
    notes: [],
    source: last?.source,
  };
}
export function openingStacks(game: Game) {
  return game.seats.map((s, i) => s.stack + s.paid - game.payouts[i]);
}

export function winningSeats(game: Game) {
  if (game.street !== 'done') return [];
  const gains = net(game);
  const active = game.seats.flatMap((seat, i) => (seat.hole.length ? [i] : []));
  const best = Math.max(...active.map((i) => gains[i]));
  return active.filter((i) => gains[i] === best);
}

export function seatPosition(stacks: number[], button: number, i: number) {
  const { dealer, small, big } = tablePositions(stacks, button);
  return i === dealer ? (small === dealer ? 'D/SB' : 'D') : i === small ? 'SB' : i === big ? 'BB' : '';
}

function nextStacks(run: HandRun) {
  const g = run.game;
  if (!g || g.street !== 'done' || run.receipt?.id !== run.key) return;
  const stacks = g.seats.map((s) => s.stack);
  if (stacks.filter((x) => x > 0).length < 2 || (!isPickHand(g) && stacks[0] === 0)) return;
  return stacks;
}

export function canContinue(run: HandRun, chips: number) {
  const stacks = nextStacks(run);
  return !!stacks && chips >= (isPickHand(run.game!) ? 10 : stacks[0]);
}

// A new hand ID isolates settlement from the previous ticket. This only
// prepares the table; no cards, model requests or wagers are generated.
function pendingHand(run: HandRun, stacks: number[], button: number, handNo: number): HandRun {
  const source = run.source ?? 'classic';
  const watch = isPickHand(run.game!);
  return {
    ...fresh(),
    source,
    handNo,
    stacks,
    button,
    buy: watch ? 200 : stacks[0],
    profiles: run.profiles ?? stacks.map((_, i) => i),
    assignment: run.assignment,
    ...(source === 'hedra' && { entrants: holdemEntrants(run) }),
    ...(watch && { stake: run.stake }),
  };
}

export function prepareNextHand(run: HandRun): HandRun {
  const stacks = nextStacks(run),
    game = run.game;
  if (!stacks || !game) throw Error('Cannot continue this table');
  let { dealer, funded } = tablePositions(stacks, game.button + 1);
  // At the transition to heads-up the surviving big blind becomes
  // the button, so they never post a second consecutive big blind.
  const previousBig = game.log[1].seat;
  if (funded.length === 2 && stacks[previousBig] > 0) dealer = previousBig;
  return pendingHand(run, stacks, dealer, (run.handNo ?? 1) + 1);
}

export function cancelHand(run: HandRun): HandRun {
  if (!run.game || run.game.street === 'done' || run.receipt) return run;
  return pendingHand(run, openingStacks(run.game), run.game.button, run.handNo ?? 1);
}

function validProfiles(profiles: number[], count: number, watch: boolean) {
  return (
    profiles.length === count &&
    new Set(profiles).size === count &&
    profiles.every((p) => Number.isInteger(p) && p >= 0 && p < count) &&
    (watch || profiles[0] === 0)
  );
}

function seatsFor(run: HandRun, chips: number, profiles: number[], watch: boolean) {
  const count = profiles.length;
  const buy = watch ? 200 : Math.min(chips, 200);
  const stacks = run.stacks ?? profiles.map(() => buy);
  if (
    run.game ||
    run.receipt ||
    !validSize(count - (watch ? 0 : 1)) ||
    !validProfiles(profiles, count, watch) ||
    (run.profiles && run.profiles.some((v, i) => v !== profiles[i])) ||
    stacks.length !== count ||
    stacks.reduce((sum, n) => sum + n, 0) > 200 * count ||
    (!watch && (!stacks[0] || stacks[0] > chips)) ||
    (!run.stacks && buy < 10)
  )
    throw Error('Invalid table');
  return stacks;
}

export function deal(run: HandRun, chips: number, profiles = run.profiles ?? locals.map((_, i) => i)): HandRun {
  if (profiles.length !== 4 || run.source === 'hedra') throw Error('Invalid local table');
  const stacks = seatsFor(run, chips, profiles, false);
  const game = startTableHand(
    profiles.map((i) => locals[i]),
    run.button,
    Math.random,
    stacks,
  );
  return { ...run, source: 'classic', buy: stacks[0], profiles, stacks, button: game.button, game };
}

export function advance(run: HandRun, human?: Action, raiseTo?: number): HandRun {
  const { game } = run;
  if (!game || game.actor < 0 || Boolean(human) !== (game.actor === 0)) return run;
  if (run.source === 'hedra') {
    if (!human || isPickHand(game)) throw Error('Hedra decision required');
    return {
      ...run,
      game: act(game, human, raiseTo),
      notes: [...run.notes, null],
      comments: [...(run.comments ?? []), null],
    };
  }
  const bot = human ? null : chooseBot(game, Math.random, run.profiles?.[game.actor]);
  return { ...run, game: act(game, human ?? bot!.move, human ? raiseTo : bot!.raiseTo), notes: [...run.notes, bot] };
}

export type HedraAction = { model: string; move: string; ms: number; raiseTo?: number; en?: string; zh?: string };

// The preference can change while a hand is saved. Old paid hands used the original fixed trio.
export function holdemEntrants(run: HandRun): Entrant[] {
  return run.entrants ?? hedraHeistModels;
}

export function dealHedra(
  run: HandRun,
  chips: number,
  names: string[],
  profiles: number[],
  stake?: number,
  entrants: readonly Entrant[] = holdemEntrants(run),
): HandRun {
  const watch = names.length === entrants.length;
  const stacks = seatsFor(run, chips, profiles, watch);
  if (
    run.source === 'classic' ||
    !validSize(entrants.length) ||
    (!watch &&
      (names.length !== entrants.length + 1 ||
        names[0] !== locals[0] ||
        stake !== undefined ||
        run.pick !== undefined)) ||
    (run.entrants && run.entrants.length !== entrants.length) ||
    (run.assignment && !validAssignment(run.assignment, entrants.length)) ||
    new Set(entrants.map((m) => m.id)).size !== entrants.length ||
    entrants.some(
      (m, i) =>
        !hedraModels.some((known) => known.id === m.id && known.short === m.short) ||
        (run.entrants && run.entrants[i]?.id !== m.id),
    ) ||
    profiles.length !== names.length ||
    names.some((name, i) => (watch || i !== 0) && name !== entrants[profiles[i] - (watch ? 0 : 1)]?.short)
  )
    throw Error('Invalid Hedra entrants');
  if (
    watch &&
    (run.pick === undefined || !stacks[run.pick] || !stake || ![10, 20, 50].includes(stake) || stake > chips)
  )
    throw Error('Invalid bet');
  const game = startTableHand(names, run.button, Math.random, stacks);
  game.watch = watch;
  return {
    ...run,
    source: 'hedra',
    entrants: entrants.map(({ id, short }) => ({ id, short })),
    profiles,
    buy: watch ? 200 : stacks[0],
    button: game.button,
    stacks,
    stake,
    comments: [],
    notes: [],
    game,
  };
}

// The network only sees the current seat's cards, board and public chip movements.
// Model indices are zero-based. During Play, profile 0 belongs to the human.
export function holdemView(game: Game) {
  if (game.actor < 0) throw Error('Hand finished');
  const stacks = openingStacks(game);
  return {
    count: game.seats.length,
    ...(game.seats.length > 3 && isPickHand(game) && { watch: true }),
    button: game.button,
    buy: stacks[0],
    ...(stacks.some((x) => x !== stacks[0]) && { stacks }),
    actor: game.actor,
    hole: game.seats[game.actor].hole,
    board: game.board,
    actions: game.log.slice(2).map(({ action, amount }) => [action, amount] as const),
  };
}
export function holdemModel(run: HandRun) {
  const game = run.game;
  if (!game || run.source !== 'hedra' || game.actor < 0) throw Error('Inactive hand');
  const watch = isPickHand(game);
  const profile = run.profiles?.[game.actor] ?? (watch && !run.profiles ? game.actor : -1);
  const model = profile - (watch ? 0 : 1);
  if ((!watch && !game.actor) || !Number.isInteger(model) || model < 0 || model >= holdemEntrants(run).length)
    throw Error('No AI actor');
  return model;
}
export function applyHedra(run: HandRun, reply: HedraAction, expected: string): HandRun {
  const game = run.game;
  if (
    !game ||
    run.source !== 'hedra' ||
    reply.model !== expected ||
    reply.model !== holdemEntrants(run)[holdemModel(run)]?.id ||
    (reply.move === 'raise' && !Number.isSafeInteger(reply.raiseTo))
  )
    throw Error('Invalid decision');
  return {
    ...run,
    game: act(game, reply.move as Action, reply.raiseTo),
    notes: [...run.notes, null],
    comments: [...(run.comments ?? []), reply],
  };
}

// Restore settled, playing and between-hand states. Ignore uncommitted
// first-hand picks, invalid seat maps or a stale receipt from another hand.
export function restoreHand(data: unknown, watch: boolean): HandRun | undefined {
  const r = data as HandRun;
  if (
    !r ||
    typeof r.key !== 'string' ||
    !r.key.startsWith('holdem-') ||
    !Array.isArray(r.notes) ||
    !Number.isSafeInteger(r.button) ||
    (r.handNo !== undefined && (!Number.isSafeInteger(r.handNo) || r.handNo < 1)) ||
    (r.source !== 'hedra' && (watch || (r.source !== undefined && r.source !== 'classic')))
  )
    return;
  const g = r.game;
  if (!g && !r.stacks) {
    if (!watch && !r.receipt && r.source === 'classic')
      return { key: r.key, source: 'classic', notes: [], button: r.button, buy: 0, handNo: 1 };
    return;
  }
  const roster = holdemEntrants(r);
  if (
    r.source === 'hedra' &&
    (!Array.isArray(roster) ||
      !validSize(roster.length) ||
      roster.some((m) => !m || !hedraModels.some((known) => m.id === known.id && m.short === known.short)) ||
      new Set(roster.map((m) => m.id)).size !== roster.length)
  )
    return;
  const models = r.source === 'hedra' ? roster.length : locals.length - 1;
  const count = models + (watch ? 0 : 1);
  const profiles = r.profiles ?? Array.from({ length: count }, (_, i) => i);
  if (
    !Array.isArray(profiles) ||
    !validProfiles(profiles, count, watch) ||
    (r.assignment && !validAssignment(r.assignment, models))
  )
    return;
  if (
    g &&
    (!Array.isArray(g.seats) ||
      g.seats.length !== count ||
      isPickHand(g) !== watch ||
      !Array.isArray(g.payouts) ||
      g.payouts.length !== count ||
      !Array.isArray(g.log) ||
      g.log.length !== r.notes.length + 2 ||
      g.button !== r.button ||
      !g.seats.every(
        (s, i) =>
          s &&
          Array.isArray(s.hole) &&
          s.name ===
            (r.source !== 'hedra' || (!watch && !i)
              ? locals[profiles[i]]
              : roster[profiles[i] - (watch ? 0 : 1)].short),
      ))
  )
    return;
  if (r.receipt && (g?.street !== 'done' || r.receipt.id !== r.key)) return;
  const dealt = g && openingStacks(g);
  const stacks = r.stacks ?? dealt;
  if (
    !Array.isArray(stacks) ||
    stacks.length !== count ||
    !stacks[r.button] ||
    !stacks.every(
      (s, i) =>
        Number.isSafeInteger(s) &&
        s >= 0 &&
        (!dealt || dealt[i] === s) &&
        (!g || g.seats[i].hole.length === (s ? 2 : 0)),
    ) ||
    stacks.filter((s) => s > 0).length < 2 ||
    stacks.reduce((n, s) => n + s, 0) > 200 * count ||
    (!watch && (r.buy !== stacks[0] || !stacks[0])) ||
    (watch && g && (r.pick === undefined || !stacks[r.pick] || ![10, 20, 50].includes(r.stake!)))
  )
    return;
  return { ...r, stacks, profiles, handNo: r.handNo ?? 1, ...(!g && { pick: undefined }) };
}
