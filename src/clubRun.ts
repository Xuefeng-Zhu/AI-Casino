import { createClub, apply, type Kind, type Club } from './clubGame';
import dice from './diceReplays.json';
import flower from './flowerReplays.json';
import type { Ticket } from './parlor';
const data = { dice, flower };
export function movie(kind: Kind, index: number) {
  const row = data[kind][index];
  let g = createClub(kind, 3, row.seed, row.button);
  const frames = [g];
  for (const { move, en, zh } of row.steps) {
    if (g.pause) {
      g = apply(g, 'roll');
      frames.push(g);
    }
    g = apply(g, move, { zh, en });
    frames.push(g);
  }
  if (!g.winners.length) throw Error('Incomplete replay');
  return { frames, result: g };
}
export type Match = {
  id: string;
  order: number[];
  at: number;
  game?: Club;
  pick?: number;
  receipt?: Ticket;
  stake: number;
  first: number;
};
export function nextMatch(kind: Kind, prev?: Match): Match {
  const id = kind + '-' + crypto.randomUUID(),
    first = prev ? (prev.first + 1) % 4 : 0,
    stake = prev?.stake ?? 20;
  if (prev && prev.at + 1 < prev.order.length) return { id, order: prev.order, at: prev.at + 1, first, stake };
  const order = data[kind].map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (prev && order[0] === prev.order[prev.at]) [order[0], order[1]] = [order[1], order[0]];
  return { id, order, at: 0, first, stake };
}
export function restore(kind: Kind, key: string) {
  try {
    const r: Match = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (
      r?.id.startsWith(kind + '-') &&
      r.order.length === data[kind].length &&
      r.order.every((i) => data[kind][i]) &&
      Number.isInteger(r.at) &&
      r.order[r.at] !== undefined &&
      (!r.game || r.game.kind === kind)
    )
      return r;
  } catch {}
  return nextMatch(kind);
}
