import { describe, expect, it } from 'vitest';
import { begin, forecast, guards, maps, moves, step, suggest } from '../src/heist';
import type { Power, Run } from '../src/heist';

const levels = maps.map((map, level) => ({ name: map.name, level, map }));

/** Plays a written route, where "33c" cloaks and "3f" freezes on that move. */
function play(run: Run, route: string): Run {
  return route.split(' ').reduce((r, move) => {
    const power: Power = move.endsWith('c') ? 'cloak' : move.endsWith('f') ? 'freeze' : 'none';
    return step(r, parseInt(move, 10), power);
  }, run);
}

// Crown Gallery's lower guard reaches tile 38 on clock 4, two turns after this.
const nearGuard = () => play(begin(2), '36 37');

describe('heist boards', () => {
  it('has at least three differently laid out boards', () => {
    expect(maps.length).toBeGreaterThanOrEqual(3);
    expect(new Set(maps.map((m) => [m.walls, m.gates].join('|'))).size).toBe(maps.length);
  });

  it.each(levels)('$name keeps every piece on open floor and both patrols walkable', ({ map }) => {
    const solid = [...map.walls, ...map.gates];
    expect(map.gates.length).toBeGreaterThan(0);
    expect(map.routes).toHaveLength(2);
    expect(new Set([map.exit, map.key, map.jewel]).size).toBe(3);
    for (const tile of [...solid, map.exit, map.key, map.jewel, ...map.routes.flat()]) {
      expect(Number.isInteger(tile) && tile >= 0 && tile < 42).toBe(true);
    }
    for (const tile of [map.exit, map.key, map.jewel, ...map.routes.flat()]) expect(solid).not.toContain(tile);
    for (const route of map.routes) {
      route.forEach((tile, i) => {
        const next = route[(i + 1) % route.length];
        const dx = Math.abs((tile % 7) - (next % 7));
        const dy = Math.abs(Math.floor(tile / 7) - Math.floor(next / 7));
        expect(dx + dy).toBe(1);
      });
    }
  });
});

describe('heist rules', () => {
  it('starts at the exit with two hearts and both powers', () => {
    expect(begin(0)).toEqual({
      level: 0, pos: maps[0].exit, turn: 0, clock: 0, hp: 2, key: false, jewel: false,
      cloak: true, freeze: true, hidden: 0, frozen: 0, status: 'live',
    });
    expect(() => begin(maps.length)).toThrow();
  });

  it('offers waiting and orthogonal floor tiles without wrapping', () => {
    const at = (pos: number) => moves({ ...begin(0), pos }).sort((a, b) => a - b);
    expect(at(6)).toEqual([5, 6, 13]);
    expect(at(14)).toEqual([7, 14, 15, 21]);
    expect(at(20)).toEqual([13, 19, 20, 27]);
    expect(at(35)).toEqual([28, 35, 36]);
  });

  it('rejects illegal moves and never changes the run it is given', () => {
    const run = Object.freeze(begin(0));
    expect(() => step(run, 34)).toThrow();
    expect(() => step(run, 21)).toThrow();
    expect(() => step({ ...run, pos: 28 }, 29)).toThrow();
    expect(step(run, 28)).toMatchObject({ pos: 28, turn: 1, clock: 1 });
    expect(run).toEqual(begin(0));
  });

  it('opens the gates on the turn the key is taken', () => {
    const before = play(begin(1), '7 14 15 16 23 30');
    expect(moves(before)).not.toContain(31);
    const after = step(before, maps[1].key);
    expect(after.key).toBe(true);
    expect(moves(step(after, 30))).toContain(31);
  });

  it('leaves the jewel in place until the key is held', () => {
    const run = { ...begin(1), pos: 32 };
    expect(step(run, maps[1].jewel).jewel).toBe(false);
    expect(step({ ...run, key: true }, maps[1].jewel).jewel).toBe(true);
  });

  it('charges one heart for a guard\'s current or next tile and ends on the second hit', () => {
    const run = play(nearGuard(), '38');
    expect([guards(run)[0], forecast(run)[0]]).toEqual([39, 38]);
    const hit = step(run, 38);
    expect(hit).toMatchObject({ hp: 1, status: 'live' });
    expect([guards(hit)[0], forecast(hit)[0]]).toEqual([38, 39]);
    const lost = step(hit, 38);
    expect(lost).toMatchObject({ hp: 0, status: 'lost' });
    expect(moves(lost)).toEqual([]);
    expect(() => step(lost, 38)).toThrow();
  });

  it('cloaks for this turn and the next, once', () => {
    const first = play(nearGuard(), '38c');
    expect(first).toMatchObject({ hp: 2, cloak: false, freeze: true, hidden: 1 });
    const second = step(first, 38);
    expect(guards(second)).toContain(38);
    expect(second).toMatchObject({ hp: 2, hidden: 0 });
    expect(step(second, 38).hp).toBe(1);
    expect(() => step(second, 38, 'cloak')).toThrow();
  });

  it('freezes both guards for this turn and the next, once, while turns still pass', () => {
    const run = nearGuard();
    expect(forecast(run, 'freeze')).toEqual(guards(run));
    expect(forecast(run)).not.toEqual(guards(run));
    const first = play(run, '38f');
    const second = step(first, 38);
    expect([guards(first), guards(second)]).toEqual([guards(run), guards(run)]);
    expect(second).toMatchObject({ turn: 4, hp: 2, freeze: false, cloak: true, frozen: 0 });
    expect(guards(step(second, 38))).toEqual(forecast(run));
    expect(() => step(second, 38, 'freeze')).toThrow();
  });

  it.each(levels)('$name is lost when the turn limit runs out', ({ level, map }) => {
    let run = begin(level);
    while (run.status === 'live') run = step(run, run.pos);
    expect(run).toMatchObject({ status: 'lost', turn: map.limit, hp: 2 });
  });
});

describe('heist routes', () => {
  const noPowers = [
    '28 21 14 15 16 17 10 10 10 10 10 3 4 5 6 13 20 27 34 33 32 31 30 31 24 17 16 15 14 21 28 35',
    '7 14 15 16 23 30 37 30 31 32 39 32 31 30 23 16 15 14 7 0',
    '35 35 35 35 36 37 38 39 40 41 41 40 33 26 25 18 11 4 3 2 1 0 7 14 21 22 29 36 35',
  ];
  const longWay = [
    '28 21 14 7 0 1 2f 3 4 5 6 13 20 27 34 33 32 31 30 31 32 33 34 27 20 19 18 17c 16 15 14 21 28 35',
    '7 14 15 16 23 30 37 30 23 16 17 18 19 20 27 34 33 32 39 32 33 34 27 20 19 18c 17 10 3 2 1 0',
    '36 37 38 39 40 33 26 25 25 25 18 11 4f 3 2 1 0 7 14 21 22 23 24 25 26 33c 40 39 38 37 36 35',
  ];

  it.each(levels)('$name can be won without powers, or without using the gate', ({ level, map }) => {
    expect(play(begin(level), noPowers[level])).toMatchObject({ status: 'won', cloak: true, freeze: true });
    expect(longWay[level].split(' ').map((move) => parseInt(move, 10))).not.toContain(map.gates[0]);
    expect(play(begin(level), longWay[level]).status).toBe('won');
  });

  it.each(levels)('following suggestions wins $name unharmed', ({ level }) => {
    let run = begin(level);
    while (run.status === 'live') {
      const tip = suggest(run);
      if (!tip) throw new Error(`No suggestion on turn ${run.turn}`);
      expect(moves(run)).toContain(tip.dest);
      run = step(run, tip.dest, tip.power);
    }
    expect(run).toMatchObject({ status: 'won', hp: 2, key: true, jewel: true });
    expect(suggest(run)).toBeNull();
  });
});
