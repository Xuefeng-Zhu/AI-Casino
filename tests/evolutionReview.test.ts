import { expect, it } from 'vitest';
import {
  changes,
  faultText,
  keyTurns,
  leftByGuard,
  outcome,
  tracePractice,
  verdict,
  type Evolution,
} from '../src/evolutionReview';
import replay from '../src/heistEvolutionReplay.json';
import type { StrategyRound } from '../src/heistBenchmark';
import type { Plan } from '../src/heistRace';

const { level, alert, rows } = replay as Evolution;
function attempt(round: StrategyRound, index = 0) {
  const sample = round.practice![index];
  return tracePractice(level, alert, sample);
}

it('selects the first real skill change and pairs attacks at the same turn, including a guard leaving', () => {
  const [draft, repair] = rows[0].history;
  const a = attempt(draft)!,
    b = attempt(repair)!;
  const original = draft.practice![0].plan!;
  expect(changes(original, repair.practice![0].plan!, true)).toEqual({
    text: '路线不变，第 14 步隐身，第 15 步冻结',
    turn: 14,
  });
  expect(outcome(a, original, true)).toContain('7、14');
  expect(outcome(b, repair.practice![0].plan!, false)).toContain('Escaped');
  expect(keyTurns(a, b, true)).toEqual([
    { turn: 7, a: '受伤', b: '受伤' },
    { turn: 14, a: '被捕', b: '隐身' },
    { turn: 15, a: undefined, b: '冻结' },
    { turn: 28, a: undefined, b: '逃脱' },
  ]);
  expect(leftByGuard(a.path[7], a.path[6])).toBe(true);
  expect(leftByGuard(b.path[14], b.path[13])).toBe(false);
  expect(changes(draft.practice![2].plan, repair.practice![2].plan!, false).turn).toBeUndefined();
  expect(verdict(rows[0].history, repair, true)).toContain('比 R0 多逃脱 2 次');
});

it('describes why a retired draft can still beat later repairs', () => {
  const kimi = rows[1].history;
  expect(kimi[3].baseRound).toBe(0);
  expect(verdict(kimi, kimi[3], true)).toContain('沿用较早的 R0');
  expect(verdict(kimi, kimi[2], false)).toContain('fewer invalid runs');
  expect(attempt(kimi[1])).toBeUndefined();
  expect(faultText(kimi[1], kimi[1].practice![0], true)).toContain('截断');
  expect(faultText(kimi[2], kimi[2].practice![0], true)).toContain('路线格式');
  expect(outcome(attempt(kimi[3])!, kimi[3].practice![0].plan!, true)).toContain('原地等了 10 步');
  const nemotron = rows[2].history;
  expect(faultText(nemotron[2], nemotron[2].practice![0], false)).toContain('decide');
  expect(faultText(nemotron[3], nemotron[3].practice![0], true)).toContain('空值');
  expect(verdict(kimi, { ...kimi[0], round: 1, turns: 21, retained: false }, false)).toContain('fewer turns');
});

it('separates illegal moves, unfinished routes, skill conflicts and plans that could not be executed', () => {
  const route = (route: number[], cloak = 0, freeze = 0): Plan => ({ route, cloak, freeze });
  const status = (plan: Plan) => outcome(tracePractice(level, alert, { clock: 0, plan })!, plan, true);
  expect(status(route([28, 29]))).toContain('第 2 步无效，撞墙');
  expect(status(route([28, 35]))).toContain('没拿到钥匙');
  expect(status(route([28], 1, 1))).toContain('同时用了两种技能');
  expect(status(route(Array(36).fill(35)))).toContain('36 步用尽');
  expect(changes(route([28, 21]), route([28, 35]), false)).toMatchObject({ turn: 2, text: 'Turn 2 rerouted A4 → A6' });
  expect(changes(route([28]), route([28, 21]), true).text).toContain('1 步改为 2 步');
  expect(changes(route([28]), route([28, 29], 2), true, 1).text).toContain('第 1 步后未执行');
});
