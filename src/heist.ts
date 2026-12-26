export type Power = 'none' | 'cloak' | 'freeze';
export type MapSpec = {
  name: string;
  walls: number[];
  gates: number[]; // clockwork shutters, solid until the key is taken
  exit: number;
  key: number;
  jewel: number;
  routes: number[][]; // one looping patrol per guard, one tile per clock tick
  limit: number;
};
export type Run = {
  alert?: boolean;
  level: number;
  pos: number;
  turn: number;
  clock: number; // patrol time, which stands still while the guards are frozen
  hp: number;
  key: boolean;
  jewel: boolean;
  cloak: boolean; // still available
  freeze: boolean; // still available
  hidden: number; // protected turns left after this one
  frozen: number; // frozen turns left after this one
  status: 'live' | 'won' | 'lost';
};

const COLS = 7;
const ROWS = 6;

/** Walks a path to its end and back, ready to loop. */
const beat = (...path: number[]) => [...path, ...path.slice(1, -1).reverse()];

/** Reads a drawn board: # wall, G gate, E exit, K key, J jewel. */
function chart(name: string, limit: number, rows: string[], routes: number[][]): MapSpec {
  const tiles = [...rows.join('')];
  const all = (mark: string) => tiles.flatMap((tile, i) => (tile === mark ? [i] : []));
  const [exit, key, jewel] = ['E', 'K', 'J'].map((mark) => tiles.indexOf(mark));
  return { name, walls: all('#'), gates: all('G'), exit, key, jewel, routes, limit };
}

export const maps: MapSpec[] = [
  chart(
    'Velvet Vault',
    36,
    ['......K', '.##.##.', '.......', '.##G##.', '.#J....', 'E.#.##.'],
    [beat(1, 2, 3, 4), beat(16, 17, 18, 19, 20)],
  ),
  chart(
    'Gearworks',
    34,
    ['E...#..', '.##.#.#', '.......', '.#.###.', '.#.G...', '..K#J#.'],
    [beat(14, 21, 28, 35, 36), beat(16, 17, 18, 19, 20)],
  ),
  chart(
    'Crown Gallery',
    36,
    ['J..K...', '.#.#.#.', '.#.#.#.', '.......', '#G###.#', 'E......'],
    [beat(26, 33, 40, 39, 38), beat(1, 2, 3, 4, 5)],
  ),
];

export function begin(level: number): Run {
  const map = maps[level];
  if (!map) throw new Error(`Unknown heist level: ${level}`);
  return {
    level,
    pos: map.exit,
    turn: 0,
    clock: 0,
    hp: 2,
    key: false,
    jewel: false,
    cloak: true,
    freeze: true,
    hidden: 0,
    frozen: 0,
    status: 'live',
  };
}

// Extra patrols on the same walkable floor for the high-alert model race.
const extra = [
  beat(6, 13, 20, 27, 34),
  beat(31, 32, 33, 34),
  beat(5, 12, 19, 26),
];
export function patrols(r: Run) {
  const base = maps[r.level].routes;
  return r.alert ? [...base, extra[r.level]] : base;
}
const patrol = (r: Run, clock: number) => patrols(r).map((route) => route[clock % route.length]);

const nextClock = (r: Run, power: Power) => r.clock + (power === 'freeze' || r.frozen > 0 ? 0 : 1);

export function guards(r: Run): number[] {
  return patrol(r, r.clock);
}

export function forecast(r: Run, power: Power = 'none'): number[] {
  return patrol(r, nextClock(r, power));
}

export function moves(r: Run): number[] {
  if (r.status !== 'live') return [];
  const { walls, gates } = maps[r.level];
  const x = r.pos % COLS;
  const near = [r.pos, r.pos - COLS, r.pos + COLS];
  if (x > 0) near.push(r.pos - 1);
  if (x < COLS - 1) near.push(r.pos + 1);
  return near.filter(
    (tile) => tile >= 0 && tile < COLS * ROWS && !walls.includes(tile) && (r.key || !gates.includes(tile)),
  );
}

export function step(r: Run, dest: number, power: Power = 'none'): Run {
  if (!moves(r).includes(dest)) throw new Error(`Illegal move to tile ${dest}`);
  if (power !== 'none' && !r[power]) throw new Error(`Power already used: ${power}`);
  const map = maps[r.level];
  const hidden = power === 'cloak' ? 2 : r.hidden;
  const frozen = power === 'freeze' ? 2 : r.frozen;
  const caught = hidden === 0 && [...guards(r), ...forecast(r, power)].includes(dest);
  const hp = r.hp - (caught ? 1 : 0);
  const turn = r.turn + 1;
  const key = r.key || dest === map.key;
  const jewel = r.jewel || (key && dest === map.jewel);
  let status: Run['status'] = 'live';
  if (hp <= 0) status = 'lost';
  else if (jewel && dest === map.exit) status = 'won';
  else if (turn >= map.limit) status = 'lost';
  return {
    level: r.level,
    alert: r.alert,
    pos: dest,
    turn,
    clock: nextClock(r, power),
    hp,
    key,
    jewel,
    cloak: r.cloak && power !== 'cloak',
    freeze: r.freeze && power !== 'freeze',
    hidden: Math.max(0, hidden - 1),
    frozen: Math.max(0, frozen - 1),
    status,
  };
}

type Action = { dest: number; power: Power };

const POWER_COST = 5; // turns a power must save before the planner spends it

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const cycles = maps.map(({ routes }) => routes.reduce((n, { length }) => (n * length) / gcd(n, length), 1));

/** First action of the cheapest route to the current target that never drops below minHp. */
function plan(start: Run, minHp: number): Action | null {
  const map = maps[start.level];
  const target = !start.key ? map.key : !start.jewel ? map.jewel : map.exit;
  const seen = new Set<string>();
  const queue: { run: Run; first: Action | null }[][] = [[{ run: start, first: null }]];
  for (let cost = 0; cost < queue.length; cost++) {
    for (const { run, first } of queue[cost] ?? []) {
      if (run.status === 'lost') continue;
      if (first && run.pos === target) return first;
      const id = [run.pos, run.clock % cycles[run.level], run.hp, run.cloak, run.freeze, run.hidden, run.frozen].join();
      if (seen.has(id)) continue;
      seen.add(id);
      const powers: Power[] = ['none'];
      if (run.cloak) powers.push('cloak');
      if (run.freeze) powers.push('freeze');
      for (const power of powers) {
        for (const dest of moves(run)) {
          const next = step(run, dest, power);
          if (next.hp < minHp) continue;
          (queue[cost + (power === 'none' ? 1 : POWER_COST)] ??= []).push({
            run: next,
            first: first ?? { dest, power },
          });
        }
      }
    }
  }
  return null;
}

/** Plans one leg at a time, accepting a hit only when no clean route exists. */
export function suggest(r: Run): Action | null {
  if (r.status !== 'live') return null;
  return plan(r, r.hp) ?? (r.hp > 1 ? plan(r, 1) : null);
}
