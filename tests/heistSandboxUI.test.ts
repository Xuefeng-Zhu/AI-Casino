import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { hedraHeistModels } from '../src/hedraRoster';
import { HeistSandbox, SandboxResults } from '../src/HeistSandbox';
import { useIdentity } from '../src/identity';
import {
  testTrials,
  trainingTrials,
  inferenceCalls,
  maxTasks,
  repairRounds,
  type BenchmarkResult,
  type StrategyRound,
} from '../src/heistBenchmark';

const roster = hedraHeistModels.map((m) => m.short);
function render(zh: boolean, result?: Parameters<typeof SandboxResults>[0]['result']) {
  function Panel() {
    const mask = useIdentity('test-sandbox', roster, zh ? 'zh' : 'en');
    const props = { zh, mask, pick: 0, setBoard: vi.fn() };
    return result
      ? createElement(SandboxResults, { ...props, result, reset: vi.fn() })
      : createElement(HeistSandbox, {
          ...props,
          level: 0,
          vault: 'Vault',
          alert: false,
          choose: vi.fn(),
          lock: vi.fn(),
        });
  }
  return renderToStaticMarkup(createElement(Panel));
}
afterEach(() => vi.unstubAllGlobals());
it('only requests a private key on the local HTTP game server and requires explicit consent', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  for (const origin of [
    'https://play.invalid',
    'http://localhost.malicious:5191',
    'http://192.168.0.5:5191',
    'http://localhost:5191',
    'http://127.0.0.1:5191',
  ]) {
    vi.stubGlobal('window', { location: { origin } });
    for (const zh of [false, true]) {
      const html = render(zh);
      for (const name of roster) expect(html).not.toContain(name);
      if (!origin.endsWith('localhost:5191') && !origin.endsWith('127.0.0.1:5191')) {
        expect(html).not.toContain('<input');
        continue;
      }
      expect(html).toContain('type="password"');
      expect(html.toLowerCase()).toContain('autocomplete="off"');
      expect(html).toMatch(/class="ac-go" disabled/);
      expect(html).toContain('chat:write · sandboxes:read · sandboxes:write');
      expect(html).not.toContain('sandboxes:exec');
      expect(html).toContain('$0.50');
      expect(html).toContain(String(inferenceCalls));
      expect(html).toContain(zh ? '最多修复 ' + repairRounds + ' 轮' : 'Up to ' + repairRounds + ' revisions');
      expect(html).toContain(zh ? '语法未通过时只修语法' : 'Fix syntax before practice');
      expect(html).toContain(zh ? '3/3 全胜即停' : 'Stop at 3/3 escapes');
      expect(html).toContain(zh ? maxTasks + ' 次 CPU 沙箱任务' : maxTasks + ' CPU tasks');
    }
  }
  expect(fetch).not.toHaveBeenCalled();
});
it('reveals both sets of scores, including unusable sandbox outputs, without inventing fallback moves', () => {
  const score = { trials: testTrials, directWins: 0, sandboxWins: 0, deltaPP: 0, directOnly: 0, sandboxOnly: 0 };
  const rows = hedraHeistModels.map(({ id }) => ({
    ...score,
    model: id,
    trainingTrials,
    trainingWins: 0,
    trainingInvalid: trainingTrials,
    sandboxInvalid: testTrials,
  }));
  const trials = Array.from({ length: testTrials }, (_, clock) => ({ level: 0, clock, alert: false }));
  const result = {
    level: 0,
    alert: false,
    rows,
    total: { ...score, trials: testTrials * rows.length },
    direct: trials.map((t) => ({
      ...t,
      lanes: rows.map((r) => [{ model: r.model, ms: 10, plan: { route: [28], cloak: 0, freeze: 0 } }]),
    })),
    sandbox: trials.map((t) => ({ ...t, lanes: rows.map(() => []) })),
  };
  for (const zh of [false, true]) {
    const html = render(zh, result);
    for (const name of roster) expect(html).toContain(name);
    expect(html).toContain(zh ? '无效策略' : 'Invalid strategy');
    expect(html).toContain(zh ? '本次没有模型提升' : 'No model improved');
    expect(html).toContain('0.0% → 0.0%');
    expect(html).not.toContain(zh ? '原稿' : 'Draft');
    expect(html).not.toContain('<input');
  }
});
it('compares a matched draft and repair on the same test clocks and hides untrusted diagnostics', () => {
  const trials = Array.from({ length: testTrials }, (_, clock) => ({ level: 0, clock, alert: false }));
  const rows: BenchmarkResult['rows'] = hedraHeistModels.map((m) => ({
    model: m.id,
    trials: testTrials,
    directWins: 0,
    directOnly: 0,
    sandboxWins: 2,
    sandboxOnly: 2,
    deltaPP: 66.7,
    trainingTrials,
    trainingWins: 1,
    trainingInvalid: 1,
    sandboxInvalid: 0,
    draftWins: 1,
    draftInvalid: 1,
    repairDeltaPP: 33.3,
    trainingIssues: ['runtime', 'illegal', 'sensitive details' as 'runtime', '__proto__' as 'runtime'],
    sandboxIssues: ['turns'],
  }));
  const logs = trials.map((t) => ({
    ...t,
    lanes: rows.map((r) => [{ model: r.model, ms: 10, plan: { route: [28], cloak: 0, freeze: 0 } }]),
  }));
  const report: BenchmarkResult = {
    level: 0,
    alert: false,
    rows,
    direct: logs,
    sandbox: logs,
    draft: logs,
    total: {
      trials: testTrials * rows.length,
      directWins: 0,
      sandboxWins: 2 * rows.length,
      directOnly: 0,
      sandboxOnly: 2 * rows.length,
      deltaPP: 66.7,
    },
  };
  for (const zh of [false, true]) {
    const html = render(zh, report);
    expect(html).toContain('33.3% → 66.7%');
    expect(html).toContain('+33.3');
    expect(html).toContain('0.0% → 66.7%');
    expect(html).toContain(zh ? '原稿' : 'Draft');
    expect(html).toContain(zh ? '运行出错' : 'Runtime error');
    expect(html).toContain(zh ? '步数耗尽' : 'Turn limit');
    expect(html).not.toMatch(/sensitive details|__proto__/);
    const unpaired = render(zh, { ...report, draft: [...logs].reverse() });
    expect(unpaired).not.toContain(zh ? '原稿' : 'Draft');
    expect(unpaired).not.toContain('33.3% → 66.7%');
    expect(html).not.toContain(zh ? '首修' : 'First fix');
  }
  const draft: StrategyRound = {
    round: 0,
    syntax: 'passed',
    mode: 'draft',
    wins: 1,
    invalid: 0,
    turns: 28,
    issues: ['caught'],
    retained: true,
  };
  const revised: StrategyRound = {
    round: 1,
    syntax: 'passed',
    mode: 'optimize',
    wins: 2,
    invalid: 0,
    turns: 42,
    issues: ['incomplete'],
    retained: true,
  };
  const blocked: StrategyRound = {
    ...draft,
    syntax: 'failed',
    wins: 0,
    turns: 0,
    issues: ['syntax', 'raw stderr' as 'runtime'],
    retained: false,
  };
  const multi: BenchmarkResult = {
    ...report,
    first: logs,
    rows: [
      { ...rows[0], firstWins: 1, bestRound: 0, history: [{ ...draft, wins: 3, turns: 66, issues: [] }] },
      { ...rows[1], firstWins: 0, bestRound: -1, history: [blocked, { ...blocked, round: 1, mode: 'syntax' }] },
      {
        ...rows[2],
        firstWins: 2,
        bestRound: 1,
        history: [
          draft,
          revised,
          { ...revised, round: 2, retained: false },
          { ...revised, round: 3, wins: 1, retained: false },
        ],
      },
    ],
  };
  for (const zh of [false, true]) {
    const html = render(zh, multi);
    expect(html).toContain(zh ? '首修' : 'First fix');
    expect(html).toContain(zh ? '练习全胜，提前结束' : 'Perfect practice, stopped early');
    expect(html).toContain(zh ? '无有效版本' : 'No valid version');
    expect(html).toContain(zh ? '未进入练习局' : 'Practice skipped');
    expect(html).toContain(zh ? '仅修语法' : 'Syntax only');
    expect(html).toContain(zh ? '本局保留 · 第 1 轮' : 'Kept · Revision 1');
    expect(html).toContain(zh ? '42 步（成功局合计）' : '42 turns across escapes');
    expect(html).not.toContain('raw stderr');
    const changed = render(zh, {
      ...multi,
      rows: multi.rows.map((r, i) => ({ ...r, draftWins: i === 0 ? 2 : 3, repairDeltaPP: i === 0 ? 0 : -33.3 })),
    });
    expect(changed).toContain(zh ? '持平' : 'No change');
    expect(changed).toContain(zh ? '-33.3 个百分点' : '-33.3 pp');
    expect(changed).toContain('data-loss="true"');
    const mismatch = render(zh, { ...multi, first: logs.slice().reverse() });
    expect(mismatch).not.toContain(zh ? '首修' : 'First fix');
  }
});
