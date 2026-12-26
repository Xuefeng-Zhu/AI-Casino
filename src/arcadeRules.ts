import deck from './derby.json';
import { begin, step, moves, guards, forecast, maps, suggest, type Run, type Power } from './heist';

export const names = ['Opus', 'Sonnet', 'Kimi'];
export const crews = ['Dash', 'Ghost', 'Atlas'];
export const baseline = [0, 1, 2, 3].map((t) => {
  const group = deck.filter((q) => q.type === t);
  return names.map((_, s) => group.reduce((n, q) => n + q.runs[s].ms, 0) / group.length);
});
export function shuffled<T>(list: T[], random = Math.random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export function points(id: number, handicap: boolean) {
  const q = deck[id];
  const times = q.runs.map(({ answer, ms }, i) =>
    answer !== q.answer ? Infinity : ms / (handicap ? baseline[q.type][i] : 1),
  );
  return times.map((t) => (isFinite(t) ? 3 - times.filter((x) => x < t).length : 0));
}
export const top = (scores: number[]) => scores.flatMap((v, i) => (v === Math.max(...scores) ? [i] : []));
export function heat() {
  return shuffled([0, 1, 2, 3]).map((t) => shuffled(deck.flatMap((q, i) => (q.type === t ? [i] : [])))[0]);
}
export function score(ids: number[], handicap: boolean, sprint: number) {
  return ids.reduce((s, id, k) => points(id, handicap).map((v, i) => s[i] + v * (k === sprint ? 2 : 1)), [0, 0, 0]);
}

// Floor distance to the next objective, ignoring patrols.
export function distances(r: Run) {
  const map = maps[r.level];
  const goal = !r.key ? map.key : !r.jewel ? map.jewel : map.exit;
  const queue = [goal],
    d: number[] = [];
  d[goal] = 0;
  for (const pos of queue)
    for (const next of moves({ ...r, pos, status: 'live' })) {
      if (d[next] === undefined) {
        d[next] = d[pos] + 1;
        queue.push(next);
      }
    }
  return d;
}
export function chase(level: number, clock: number, seat: number) {
  let r = { ...begin(level), clock };
  const path = [r];
  while (r.status === 'live') {
    const d = distances(r);
    const danger = (tile: number) => !r.hidden && (guards(r).includes(tile) || forecast(r).includes(tile));
    let dest = moves(r).sort((a, b) => d[a] - d[b] || Number(danger(a)) - Number(danger(b)))[0];
    let power: Power = 'none';
    if (seat === 2) {
      const hint = suggest(r);
      if (hint) {
        dest = hint.dest;
        power = hint.power;
      }
    } else if (danger(dest)) {
      if (seat === 0 && r.freeze && !guards(r).includes(dest)) power = 'freeze';
      else if (r.cloak) power = 'cloak';
      else if (r.freeze && !guards(r).includes(dest)) power = 'freeze';
      else if (seat === 1 || r.hp === 1)
        dest =
          moves(r)
            .filter((t) => !danger(t))
            .sort((a, b) => d[a] - d[b])[0] ?? dest;
    }
    r = step(r, dest, power);
    path.push(r);
  }
  return path;
}
export function chaseResult(paths: Run[][]) {
  const ends = paths.map((p) => p[p.length - 1]);
  const scores = ends.map((r) => (r.status === 'won' ? 100 - r.turn - 4 * (2 - r.hp) : -1));
  return Math.max(...scores) === -1 ? [] : top(scores);
}
