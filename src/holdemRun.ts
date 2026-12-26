import { act, startGame, type Game, type Action } from './holdemGame';
import { chooseBot, type BotChoice } from './holdemBot';
import type { Ticket } from './parlor';
import records from './holdemReplays.json';

export const models = ['Opus', 'Sonnet', 'Kimi'];
export const locals = ['You', 'Jade', 'Ash', 'Ruby'];
export const total = records.length;
export const net = (game: Game) => game.seats.map((s, i) => game.payouts[i] - s.paid);

export function replay(index: number) {
  const row = records[index];
  let x = row.seed;
  const frames = [startGame(models, row.button, () => (x = (x * 16807) % 2147483647) / 2147483647)];
  for (const step of row.steps) frames.push(act(frames.at(-1)!, step.move as Action, step.raiseTo));
  const result = frames.at(-1)!;
  if (result.street !== 'done') throw Error('Incomplete hand');
  return { frames, result, steps: row.steps };
}
export type HandRun = {
  key: string;
  button: number;
  buy: number;
  game?: Game;
  notes: (BotChoice | null)[];
  index: number;
  pick?: number;
  stake?: number;
  receipt?: Ticket;
};
export function fresh(last?: HandRun): HandRun {
  return {
    key: 'holdem-' + crypto.randomUUID(),
    button: last ? (last.button + 1) % 4 : 1,
    buy: 0,
    notes: [],
    index: last ? (last.index + 1) % total : total - 1,
  };
}
export function deal(run: HandRun, chips: number): HandRun {
  const buy = Math.min(200, chips);
  return {
    ...run,
    buy,
    game: startGame(
      locals,
      run.button,
      Math.random,
      locals.map(() => buy),
    ),
  };
}
export function advance(run: HandRun, human?: Action, raiseTo?: number): HandRun {
  const { game } = run;
  if (!game || game.actor < 0 || Boolean(human) !== (game.actor === 0)) return run;
  const bot = human ? null : chooseBot(game);
  return { ...run, game: act(game, human ?? bot!.move, human ? raiseTo : bot!.raiseTo), notes: [...run.notes, bot] };
}
