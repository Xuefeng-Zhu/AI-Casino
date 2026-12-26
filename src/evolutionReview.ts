import { guards, maps, type Run } from './heist';
import { replay, type Plan } from './heistRace';
import { trainingTrials, type PracticeCase, type PracticeFault, type StrategyRound } from './heistBenchmark';

export type Evolution = {
  level: number;
  alert: boolean;
  rows: { model: string; bestRound?: number; history: StrategyRound[] }[];
};

export function tracePractice(level: number, alert: boolean, sample?: PracticeCase) {
  if (!sample?.plan) return;
  return replay(level, sample.clock, [{ plan: sample.plan, model: '', ms: 0 }], alert);
}
export type Trace = ReturnType<typeof tracePractice>;

const faults: Record<PracticeFault, [string, string]> = {
  truncated: ['The program was cut off before it was complete.', '代码生成到一半被截断，程序不完整。'],
  syntax: ['The program failed the syntax check.', '代码没通过语法检查。'],
  entry: ['Expected a single synchronous decide function.', '程序入口不合规，只能声明一个同步的 decide 函数。'],
  reference: ['A variable was missing or used before initialization.', '变量未定义或尚未初始化。'],
  property: ['The program tried to access a property on a missing value.', '程序在空值上访问了属性。'],
  timeout: ['The program ran out of time before returning a route.', '程序超时，没能及时给出路线。'],
  route: ['The returned route had an invalid format or length.', '返回的路线格式或长度不合要求。'],
  powers: ['The skill timings were invalid.', '技能时机格式不合要求。'],
  runtime: ['Execution stopped with a program error.', '程序运行时报错，未能返回路线。'],
  output: ['The program returned an invalid plan.', '程序返回的方案格式无效。'],
};
export function faultText(round: StrategyRound, sample: PracticeCase | undefined, zh: boolean) {
  const fault =
    sample?.fault ?? (round.syntax === 'truncated' ? 'truncated' : round.syntax === 'failed' ? 'syntax' : undefined);
  if (!fault) return zh ? '这版没有可回放的路线。' : 'No route recorded for this version.';
  const where = sample?.line
    ? (zh ? '第 ' + sample.line + ' 行' : 'Line ' + sample.line) +
      (sample.column !== undefined ? (zh ? '，第 ' + sample.column + ' 列' : ', column ' + sample.column) : '') +
      ' · '
    : '';
  return where + faults[fault][zh ? 1 : 0];
}

export function outcome(trace: NonNullable<Trace>, plan: Plan, zh: boolean) {
  const { last: r, issue, path } = trace;
  const turn = r.turn;
  if (r.status === 'won') return zh ? `第 ${turn} 步带钻石逃脱` : `Escaped with the diamond on turn ${turn}`;
  if (!r.hp) {
    const hits = path
      .filter((p, i) => i > 0 && p.hp < path[i - 1].hp)
      .map((p) => p.turn)
      .join(zh ? '、' : ' & ');
    return zh ? `第 ${hits} 步撞上守卫，被捕` : `Hit on turns ${hits}. Caught.`;
  }
  if (r.status === 'lost') return zh ? `${turn} 步用尽，未能撤离` : `Out of time after ${turn} turns`;
  if (issue.startsWith('Illegal power'))
    return zh ? `第 ${turn + 1} 步同时用了两种技能` : `Two skills on turn ${turn + 1}`;
  if (issue.startsWith('Illegal destination')) {
    const map = maps[r.level],
      dest = plan.route[turn];
    const why = map.walls.includes(dest)
      ? zh
        ? '撞墙'
        : 'walked into a wall'
      : map.gates.includes(dest) && !r.key
        ? zh
          ? '闸门还没开'
          : 'locked gate'
        : zh
          ? '目标格不可达'
          : 'unreachable tile';
    return zh ? `第 ${turn + 1} 步无效，${why}` : `Turn ${turn + 1} rejected · ${why}`;
  }
  if (path.every((p) => p.pos === path[0].pos))
    return zh
      ? `原地等了 ${turn} 步，路线就结束了`
      : `Waited at the start for ${turn} ${turn === 1 ? 'turn' : 'turns'}, then stopped`;
  const missing = !r.key
    ? zh
      ? '没拿到钥匙'
      : 'no key'
    : !r.jewel
      ? zh
        ? '没拿到钻石'
        : 'no diamond'
      : zh
        ? '没回到出口'
        : 'short of the exit';
  return zh ? `路线在第 ${turn} 步结束，${missing}` : `Plan ended on turn ${turn} · ${missing}`;
}

// Compare submitted moves, including the part that a caught runner never reached.
// Playback itself is always clamped to the last executed move.
export function changes(before: Plan | null | undefined, after: Plan, zh: boolean, executed = after.route.length) {
  const text: string[] = [];
  const turns: number[] = [];
  const route = after.route;
  if (before) {
    const first = Array.from({ length: Math.max(route.length, before.route.length) }, (_, i) => i).find(
      (i) => route[i] !== before.route[i],
    );
    if (first !== undefined) {
      turns.push(first + 1);
      const name = (pos: number) => String.fromCharCode(65 + (pos % 7)) + (1 + Math.floor(pos / 7));
      const tile = (pos: number) => (pos >= 0 && pos < 42 ? name(pos) : zh ? '越界' : 'off board');
      if (first === Math.min(route.length, before.route.length))
        text.push(
          zh
            ? `路线从 ${before.route.length} 步改为 ${route.length} 步`
            : `Plan length ${before.route.length} → ${route.length}`,
        );
      else
        text.push(
          (zh ? `第 ${first + 1} 步改道 ` : `Turn ${first + 1} rerouted `) +
            tile(before.route[first]) +
            ' → ' +
            tile(route[first]),
        );
    } else text.push(zh ? '路线不变' : 'Same route');
  } else text.push(zh ? `规划了 ${route.length} 步` : `Planned ${route.length} turns`);
  for (const key of ['cloak', 'freeze'] as const) {
    const old = before?.[key] ?? 0,
      next = after[key];
    if (old === next) continue;
    const label = key === 'cloak' ? (zh ? '隐身' : 'Cloak') : zh ? '冻结' : 'Freeze';
    if (old) turns.push(old);
    if (next) turns.push(next);
    if (!next) text.push(zh ? '取消' + label : label + ' removed');
    else if (!old) text.push(zh ? `第 ${next} 步${label}` : `${label} on ${next}`);
    else text.push(zh ? `${label}从第 ${old} 步改到第 ${next} 步` : `${label} ${old} → ${next}`);
  }
  if (before && !turns.length)
    return { text: zh ? '路线和技能时机都没变' : 'Same route and skill timings', turn: undefined };
  if (!before && !turns.length) text.push(zh ? '未安排技能' : 'No skills planned');
  if (
    turns.some((t) => t > executed && (t === after.cloak || t === after.freeze)) ||
    (before && route.some((v, i) => i >= executed && before.route[i] !== v))
  )
    text.push(zh ? `第 ${executed} 步后未执行` : `Nothing executed after turn ${executed}`);
  return { text: text.join(zh ? '，' : ' · '), turn: turns.length ? Math.min(...turns) : undefined };
}

export function verdict(history: StrategyRound[], current: StrategyRound, zh: boolean) {
  const prev = history.filter((r) => r.round < current.round && r.retained).at(-1);
  if (current.syntax !== 'passed') return zh ? '没通过检查，跳过练习。' : 'Check failed. Practice skipped.';
  if (current.wins === trainingTrials) {
    const advantage = prev
      ? zh
        ? `比 R${prev.round} 多逃脱 ${current.wins - prev.wins} 次。`
        : `${current.wins - prev.wins} more escapes than R${prev.round}. `
      : '';
    return advantage + (zh ? '练习全胜，停止修复。' : 'All patrols beaten. Repairs complete.');
  }
  if (!prev) return zh ? '首个通过检查的版本，先保留。' : 'First version to pass the check. Kept for comparison.';
  const keep = current.retained ? 'R' + current.round : 'R' + prev.round;
  const same = current.wins === prev.wins && current.invalid === prev.invalid && current.turns === prev.turns;
  if (same) return zh ? `成绩相同，沿用较早的 ${keep}。` : `Exact tie. The earlier version, ${keep}, stays.`;
  const delta =
    current.wins !== prev.wins
      ? zh
        ? '逃脱次数更多'
        : 'more escapes'
      : current.invalid !== prev.invalid
        ? zh
          ? '无效局更少'
          : 'fewer invalid runs'
        : zh
          ? '成功局总步数更少'
          : 'fewer turns across escapes';
  return zh ? `保留 ${keep}，${delta}。` : `Kept ${keep} · ${delta}.`;
}

export function leftByGuard(run: Run, prior?: Run) {
  return !!prior && prior.hp > run.hp && guards(prior).includes(run.pos) && !guards(run).includes(run.pos);
}

// Use transitions in the replay, never scheduled actions beyond an arrest.
function milestone(run: Run | undefined, prev: Run | undefined, zh: boolean) {
  if (!run || !prev) return;
  if (!run.hp) return zh ? '被捕' : 'Caught';
  if (run.status === 'won') return zh ? '逃脱' : 'Escaped';
  if (prev.hp > run.hp) return zh ? '受伤' : 'Hit';
  if (prev.cloak && !run.cloak) return zh ? '隐身' : 'Cloak';
  if (prev.freeze && !run.freeze) return zh ? '冻结' : 'Freeze';
}
export function keyTurns(base: Trace, current: Trace, zh: boolean) {
  if (!base || !current) return [];
  const n = Math.max(base.last.turn, current.last.turn);
  return Array.from({ length: n }, (_, i) => i + 1).flatMap((turn) => {
    const a = milestone(base.path[turn], base.path[turn - 1], zh);
    const b = milestone(current.path[turn], current.path[turn - 1], zh);
    return a || b ? [{ turn, a, b }] : [];
  });
}
