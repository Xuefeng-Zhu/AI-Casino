import { describe, expect, it } from 'vitest';
import { holdemPrompt } from '../operator/hedraHoldem';
import { hedraModels } from '../src/hedraRoster';
import { assign } from '../src/identityRules';
import { act, legal, startTableHand, type Action } from '../src/holdemGame';
import {
  advance,
  applyHedra,
  canContinue,
  cancelHand,
  deal,
  dealHedra,
  fresh,
  holdemEntrants,
  holdemModel,
  holdemView,
  net,
  openingStacks,
  prepareNextHand,
  restoreHand,
  seatPosition,
  winningSeats,
  type HandRun,
} from '../src/holdemRun';
import { createPurse } from '../src/parlor';

const entrants = hedraModels.slice(-3);
const watchProfiles = [2, 0, 1],
  playProfiles = [0, 3, 1, 2];
const names = watchProfiles.map((i) => entrants[i].short);
const playNames = ['You', ...names];
const assignment = assign(3, true, false, () => 0.4);
function pickHand() {
  return dealHedra({ ...fresh(), button: 0, pick: 1, assignment }, 100, names, watchProfiles, 20, entrants);
}
function move(run: HandRun, move: Action) {
  const seat = holdemModel(run),
    id = holdemEntrants(run)[seat].id;
  return applyHedra(run, { move, model: id, ms: 13 }, id);
}
function settle(run: HandRun): HandRun {
  const g = run.game!;
  expect(g.street).toBe('done');
  const bank = createPurse(() => ({ getItem: () => null, setItem: () => {} }));
  const receipt = bank.settlePoker(
    run.key,
    g.seats.map((s) => s.name),
    net(g),
    run.stake ?? run.buy,
    run.pick,
    { kind: 'holdem', stacks: openingStacks(g) },
  )!;
  return { ...run, receipt };
}
function restore(run: HandRun, watch = true) {
  const loaded = restoreHand(JSON.parse(JSON.stringify(run)), watch);
  expect(loaded).toBeDefined();
  return loaded!;
}
describe('Same Hold’em table', () => {
  it('only starts a new hand on a settled table and retains the lineup after refresh', () => {
    const settled = settle(move(move(pickHand(), 'fold'), 'fold'));
    const pending = { ...settled, receipt: undefined };
    expect(canContinue(pending, 300)).toBe(false);
    expect(() => prepareNextHand(pending)).toThrow();
    expect(canContinue(settled, 9)).toBe(false);
    expect(canContinue(settled, 10)).toBe(true);
    const next = restore(prepareNextHand(restore(settled)));
    expect(next.key).not.toBe(settled.key);
    expect(next).toMatchObject({
      button: 1,
      handNo: 2,
      stacks: [200, 195, 205],
      profiles: watchProfiles,
      assignment,
      notes: [],
      stake: 20,
    });
    for (const k of ['game', 'receipt', 'comments', 'pick'] as const) expect(next[k]).toBeUndefined();
    expect(holdemEntrants(next).map((m) => m.id)).toEqual(entrants.map((m) => m.id));
    expect(() => dealHedra(next, 100, names, watchProfiles, 20)).toThrow();
    expect(() => dealHedra({ ...next, pick: 0 }, 100, names, watchProfiles, 20, [...entrants].reverse())).toThrow();
    expect(() =>
      dealHedra({ ...next, pick: 0 }, 100, [...names].reverse(), [...watchProfiles].reverse(), 20),
    ).toThrow();
    const current = dealHedra({ ...next, pick: 2 }, 100, names, watchProfiles, 10);
    expect(restore(current).game).toEqual(current.game);
    expect(openingStacks(current.game!)).toEqual(next.stacks);
    expect(current.game!.log.map((l) => l.seat)).toEqual([2, 0]);
    expect(holdemModel(current)).toBe(watchProfiles[current.game!.actor]);
    const before = JSON.stringify(current);
    const cancelled = restore(cancelHand(move(current, 'call')));
    expect(cancelled).toMatchObject({
      button: 1,
      handNo: 2,
      stacks: next.stacks,
      profiles: watchProfiles,
      assignment,
      notes: [],
    });
    expect(cancelled.key).not.toBe(current.key);
    expect(cancelled.pick).toBeUndefined();
    expect(cancelHand(settled)).toBe(settled);
    expect(JSON.stringify(current)).toBe(before);
    expect(fresh(current)).toMatchObject({ handNo: 1, buy: 0 });
    expect(fresh(current).stacks).toBeUndefined();
  });

  it('reconstructs a pre-series local save and never spends more than the player wallet', () => {
    const original = deal({ ...fresh(), button: 1 }, 100, playProfiles);
    const legacy = { ...original, handNo: undefined, stacks: undefined, source: undefined };
    const restored = restore(legacy, false);
    expect(restored.stacks).toEqual([100, 100, 100, 100]);
    const cancelled = cancelHand(advance(restored, 'call'));
    expect(cancelled.source).toBe('classic');
    expect(() => deal(cancelled, 99)).toThrow();
    expect(deal(cancelled, 600).stacks).toEqual([100, 100, 100, 100]);
    expect(() => deal(cancelled, 600, [0, 1, 2, 3])).toThrow();
    expect(restoreHand({ ...original, stacks: [100, 99, 101, 100] }, false)).toBeUndefined();
    expect(restoreHand({ ...original, receipt: { id: 'elsewhere' } }, false)).toBeUndefined();
    expect(restoreHand(pickHand(), false)).toBeUndefined();
  });

  it('moves a surviving big blind to D/SB, ignores eliminated seats and supports a raised pot above 200', () => {
    const hand = pickHand(),
      g = hand.game!;
    g.seats[0].hole = ['2D', '3D'];
    g.seats[2].hole = ['AS', 'AH'];
    g.deck = ['XX', '6S', '8D', '4D', 'XX', '7H', 'XX', '9S'];
    const finished = settle(move(move(move(hand, 'allin'), 'fold'), 'call'));
    const next = prepareNextHand(finished);
    expect(next.stacks).toEqual([0, 195, 405]);
    expect(next.button).toBe(2);
    expect(names.map((_, i) => seatPosition(next.stacks!, next.button, i))).toEqual(['', 'BB', 'D/SB']);
    expect(() => dealHedra({ ...next, pick: 0 }, 100, names, watchProfiles, 20)).toThrow();
    const run = dealHedra({ ...next, pick: 2 }, 100, names, watchProfiles, 20);
    expect(run.game!.seats[0]).toMatchObject({ hole: [], folded: true, paid: 0 });
    expect(run.game!.deck).toHaveLength(48);
    expect(run.game!.actor).toBe(2);
    const called = move(run, 'call');
    const flop = move(called, 'check');
    expect(flop.game!).toMatchObject({ actor: 1, street: 'flop' });
    const pushed = move(run, 'allin');
    expect(holdemPrompt(holdemView(pushed.game!)).data).toMatchObject({
      actor: 1,
      call: 185,
      pot: 415,
      seats: [{ stack: 0, folded: true }, { stack: 185 }, { stack: 0 }],
    });
    const over = settle(move(pushed, 'fold'));
    expect(over.receipt?.delta).toBe(20);
    expect(prepareNextHand(over).button).toBe(1);
  });
  it('preserves a short player below one big blind and closes the table on bust or a sole survivor', () => {
    const short = dealHedra(
      { ...fresh(), source: 'hedra', stacks: [6, 0, 794, 0], button: 0 },
      6,
      playNames,
      playProfiles,
      undefined,
      entrants,
    );
    expect(short.game!.actor).toBe(0);
    expect(legal(short.game!).call).toBe(1);
    const end = settle(advance(short, 'fold'));
    expect(end.receipt?.delta).toBe(-5);
    expect(canContinue(end, 1)).toBe(true);
    const next = prepareNextHand(end);
    expect(next).toMatchObject({ buy: 1, stacks: [1, 0, 799, 0], button: 2 });
    const tiny = dealHedra(next, 1, playNames, playProfiles);
    expect(tiny.game!.street).toBe('done');
    expect(tiny.game!.log).toHaveLength(2);
    expect(restore(settle(tiny), false).buy).toBe(1);
    for (const winner of [0, 2]) {
      const run = dealHedra(
        { ...fresh(), stacks: [400, 0, 400, 0], button: 0 },
        400,
        playNames,
        playProfiles,
        undefined,
        entrants,
      );
      const hand = run.game!;
      hand.deck = ['XX', '6S', '8D', '4D', 'XX', '7H', 'XX', '9S'];
      hand.seats[winner].hole = ['AS', 'AH'];
      hand.seats[2 - winner].hole = ['2D', '3D'];
      const closed = settle(move(advance(run, 'allin'), 'call'));
      expect(closed.game!.seats[winner].stack).toBe(800);
      expect(canContinue(closed, 1000)).toBe(false);
      expect(() => prepareNextHand(closed)).toThrow();
    }
  });

  it('calls only the outstanding short big blind and excludes a dead seat on a split board', () => {
    const game = startTableHand(names, 1, () => 0, [0, 100, 7]);
    expect(legal(game)).toMatchObject({ call: 2, moves: ['fold', 'call'] });
    game.deck = ['XX', '10H', 'JH', 'QH', 'XX', 'KH', 'XX', 'AH'];
    game.seats[1].hole = ['2C', '3S'];
    game.seats[2].hole = ['4S', '5S'];
    const over = act(game, 'call');
    expect(over.pot).toBe(14);
    expect(net(over)).toEqual([0, 0, 0]);
    expect(winningSeats(over)).toEqual([1, 2]);
  });

  it('rejects forged starting chip arrays and actors who have no cards', () => {
    const game = startTableHand(names, 2, () => 0, [0, 195, 405]);
    const req = holdemView(game);
    expect(holdemPrompt(req).data.actor).toBe(2);
    for (const patch of [
      { actor: 0 },
      { button: 0 },
      { stacks: [0, 0, 600] },
      { stacks: [0, -5, 605] },
      { stacks: [0, 195, 405.5] },
      { stacks: [0, 195, 406] },
      { stacks: [0, 195] },
      { buy: 200 },
    ]) {
      expect(() => holdemPrompt({ ...req, ...patch })).toThrow();
    }
    expect(() => startTableHand(names, 1, () => 0, [0, 0, 600])).toThrow();
  });

  it('keeps pots, actor order and server views consistent after skipped seats across varied deals', () => {
    let seed = 8050;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let n = 0; n < 120; n++) {
      const four = n % 2 === 0;
      const stacks = four
        ? [1 + Math.floor(random() * 390), 0, 1 + Math.floor(random() * 200), n % 4 === 0 ? 0 : 100]
        : [0, 1 + Math.floor(random() * 300), 1 + Math.floor(random() * 200)];
      let g = startTableHand(four ? playNames : names, n, random, stacks);
      while (g.actor !== -1) {
        expect(stacks[g.actor]).toBeGreaterThan(0);
        const options = legal(g);
        if (!four || g.actor !== 0)
          expect(holdemPrompt(holdemView(g)).data).toMatchObject({ ...options, actor: g.actor, pot: g.pot });
        g = act(g, options.moves[Math.floor(random() * options.moves.length)]);
      }
      expect(openingStacks(g)).toEqual(stacks);
      expect(net(g).reduce((n, x) => n + x, 0)).toBe(0);
    }
  });
});

describe('Variable Hedra lineups', () => {
  for (const watch of [true, false]) {
    it.each([4, 5, 6])(
      `keeps %i models in ${watch ? 'Pick' : 'Play'} through showdown, settlement and continuation`,
      (n) => {
        const roster = hedraModels.slice(0, n);
        const mapping = assign(n, true, false, () => 0.37);
        const profiles = watch ? mapping.order : [0, ...mapping.order.map((p) => p + 1)];
        const names = profiles.map((p) => (!watch && !p ? 'You' : roster[p - (watch ? 0 : 1)].short));
        let run = dealHedra(
          { ...fresh(), button: names.length - 3, pick: watch ? n - 1 : undefined, assignment: mapping },
          1000,
          names,
          profiles,
          watch ? 20 : undefined,
          roster,
        );
        const seen = new Set<number>();
        expect(run.game!.actor).toBe(0);
        expect(restoreHand(run, !watch)).toBeUndefined();
        expect(restoreHand({ ...run, entrants: roster.slice(1) }, watch)).toBeUndefined();
        expect(restoreHand({ ...run, assignment }, watch)).toBeUndefined();
        if (watch) {
          expect(() => advance(run, 'call')).toThrow();
          expect(() => holdemPrompt({ ...holdemView(run.game!), watch: false })).toThrow();
        } else {
          expect(() => holdemPrompt(holdemView(run.game!))).toThrow();
        }
        while (run.game!.actor >= 0) {
          const g = run.game!;
          const options = legal(g);
          const action = options.call ? 'call' : 'check';
          if (!watch && !g.actor) {
            run = advance(run, action);
          } else {
            const model = holdemModel(run);
            seen.add(model);
            expect(g.seats[g.actor].name).toEqual(roster[model].short);
            const state = holdemView(g);
            const prompt = holdemPrompt(state);
            expect(prompt.data).toMatchObject({ ...options, actor: g.actor, hole: g.seats[g.actor].hole });
            expect(prompt.data.seats).toHaveLength(names.length);
            expect(prompt.data.seats.every((s) => !('hole' in s))).toBe(true);
            run = move(run, action);
          }
          run = restore(run, watch);
        }
        expect(seen.size).toBe(n);
        const settled = restore(settle(run), watch);
        const stacks = settled.game!.seats.map((s) => s.stack);
        expect(stacks.reduce((a, b) => a + b, 0)).toBe(200 * names.length);
        const next = restore(prepareNextHand(settled), watch);
        expect(next).toMatchObject({ assignment: mapping, profiles, stacks, handNo: 2, button: names.length - 2 });
        expect(canContinue(settled, 1000)).toBe(true);
        expect(next.pick).toBeUndefined();
        const replay = dealHedra(
          { ...next, pick: watch ? 0 : undefined },
          1000,
          names,
          profiles,
          watch ? 20 : undefined,
        );
        expect(restore(cancelHand(replay), watch)).toMatchObject({ stacks, profiles, handNo: 2 });
      },
    );
  }

  it.each([
    [[200, 200, 200, 200, 200, 200], 5],
    [[0, 300, 300, 0, 300, 300], 3],
    [[0, 600, 0, 0, 0, 600], 1],
  ] as const)('pays one stake per funded rival for opening stacks %j', (opening, multiplier) => {
    const entrants = hedraModels.slice(0, 6);
    const names = entrants.map((m) => m.short);
    const profiles = names.map((_, i) => i);
    const seed = { ...fresh(), button: opening.findIndex(Boolean), stacks: [...opening] };
    const pick = opening.filter(Boolean).length === 2 ? 5 : opening[0] ? 2 : 4;
    let run = dealHedra({ ...seed, pick }, 1000, names, profiles, 20, entrants);
    expect(run.game!.log[1].seat).toBe(pick);
    if (!opening[0]) {
      expect(() => dealHedra({ ...seed, pick: 0 }, 1000, names, profiles, 20, entrants)).toThrow();
    }
    while (run.game!.actor !== -1) {
      expect(holdemPrompt(holdemView(run.game!)).data.seats).toHaveLength(6);
      run = move(run, 'fold');
    }
    expect(winningSeats(run.game!)).toEqual([pick]);
    expect(settle(run).receipt?.delta).toBe(multiplier * 20);
  });

  it('settles a 1400-chip showdown against six opponents and prevents a seventh AI', () => {
    const entrants = hedraModels.slice(0, 6);
    const names = ['You', ...entrants.map((m) => m.short)];
    const profiles = names.map((_, i) => i);
    let run = dealHedra({ ...fresh(), button: 4 }, 1000, names, profiles, undefined, entrants);
    const g = run.game!;
    g.seats[0].hole = ['AS', 'AH'];
    g.seats.slice(1).forEach((s, i) => {
      const face = ['2', '3', 'J', 'Q', 'K', '10'][i];
      s.hole = [face + 'C', face + 'H'];
    });
    g.deck = ['XX', '6S', '8D', '4D', 'XX', '7H', 'XX', 'AD'];
    run = advance(run, 'allin');
    while (run.game!.actor >= 0) run = move(run, 'call');
    expect(run.game!.seats[0].stack).toBe(1400);
    expect(settle(run).receipt?.delta).toBe(1200);
    const seven = hedraModels.slice(0, 7);
    expect(() =>
      dealHedra(
        { ...fresh(), pick: 0 },
        1000,
        seven.map((m) => m.short),
        profiles,
        20,
        seven,
      ),
    ).toThrow();
    expect(() => holdemPrompt({ ...holdemView(g), watch: true })).toThrow();
  });
});
