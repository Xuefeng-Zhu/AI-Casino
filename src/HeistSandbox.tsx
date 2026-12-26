import { gameFetch, hosted, sessionInfo } from './hostedAccess';
import { recordSandbox } from './arcadeStats';
import { EvolutionButton } from './HeistEvolution';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Pause, Play, RotateCcw, StepForward, Terminal } from 'lucide-react';
import { colors } from './arcadeKit';
import { VaultActor } from './VaultActors';
import type { Identity } from './identity';
import { hedraHeistModels, validSize } from './hedraRoster';
import type { Run } from './heist';
import { replay } from './heistRace';
import {
  sanitizePractice,
  sandboxLimits,
  trainingTrials,
  testTrials,
  type BenchmarkResult,
  type BenchmarkRow,
  type StrategyIssue,
  type StrategyRound,
  repairRounds,
} from './heistBenchmark';
import './heistSandbox.css';

export type SandboxView = { paths: Run[][]; pos: number; focus: number; playing: boolean };
type Props = {
  modelIds?: string[];
  zh: boolean;
  mask: Identity;
  level: number;
  vault: string;
  alert: boolean;
  pick: number;
  choose: (seat: number) => void;
  lock: (active: boolean) => void;
  setBoard: (frame?: SandboxView) => void;
};
const messages = {
  invalid: ['Check the key and map settings.', '请检查密钥和地图设置。'],
  key: ['Hedra rejected this key or its permissions.', 'Hedra 拒绝了密钥或权限不足。'],
  busy: ['Another run is active. Wait for it to finish.', '已有测试在进行，请等它结束。'],
  expired: [
    'The job expired. Check the Hedra console before starting over.',
    '任务已过期，请先在 Hedra 后台确认状态。',
  ],
  offline: ['Check the game server and Hedra connection.', '请检查游戏服务和 Hedra 连接。'],
  pricing: ['Hedra prices could not be verified.', '无法核实 Hedra 费率。'],
  budget: ['Check the API balance and spending limit.', '请检查预付余额和预算限制。'],
  model: ['The model did not return a usable answer.', '模型未给出可用回答。'],
  sandbox: ['Sandbox unavailable. Check permissions and capacity.', '无法使用沙箱，请检查权限和配额。'],
  timeout: ['Run timed out. Check your Hedra sandboxes.', '运行超时，请在 Hedra 后台检查沙箱。'],
  cancelled: ['Run cancelled.', '已取消测试。'],
  cleanup: ['Check Hedra now and stop any remaining sandboxes.', '请马上到 Hedra 后台停止仍在运行的沙箱。'],
};
const stages = {
  prepare: ['Starting CPU sandboxes', '准备 CPU 沙箱'],
  direct: ['Planning direct routes', '直接推理路线'],
  write: ['Writing strategies', '编写策略'],
  train: ['Checking syntax and running practice patrols', '检查语法，通过后进入练习局'],
  revise: ['Repairing code from practice errors and replays', '根据报错和失败回放自主修复策略'],
  test: ['Testing on new patrols', '测试未见过的巡逻时序'],
  cleanup: ['Stopping sandboxes', '关闭沙箱'],
};
type Result =
  | { status: 'running'; stage: keyof typeof stages; round?: number; completed?: number; total?: number }
  | { status: 'failed'; issue: keyof typeof messages }
  | { status: 'ready'; result: BenchmarkResult };
type Request =
  | { kind: 'start'; modelIds?: string[]; limitCents: number; key: string; level: number; alert: boolean; id: string }
  | { kind: 'poll' | 'cancel'; id: string };

function sandboxAvailable() {
  if (hosted) return sessionInfo()?.kind === 'key';
  return typeof window !== 'undefined' && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(window.location.origin);
}
// No persisted job or credential. A failed POST can only be checked by its id.
function post(cmd: Request) {
  if (!sandboxAvailable()) return Promise.reject();
  return gameFetch('/api/heist-sandbox', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Casino-Table': 'heist-sandbox' },
    credentials: 'omit',
    redirect: 'error',
    mode: 'same-origin',
    cache: 'no-store',
    referrerPolicy: 'origin',
    keepalive: cmd.kind === 'cancel',
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify(cmd),
  }).then(async (r) => {
    if (r.status === 429) {
      if (cmd.kind === 'start') return { status: 'failed', issue: 'busy' } as const;
      throw Error('Busy');
    }
    const data: Result = await r.json();
    if (data?.status === 'running' && Object.hasOwn(stages, data.stage)) return data;
    if (data?.status === 'failed' && Object.hasOwn(messages, data.issue)) return data;
    if (
      data?.status === 'ready' &&
      validSize(data.result?.rows.length) &&
      data.result.direct.length === testTrials &&
      data.result.sandbox.length === testTrials
    )
      return data;
    throw Error();
  });
}
const delta = (n: number) => (n > 0 ? '+' : '') + n;
const issueLabels: Record<StrategyIssue, [string, string]> = {
  syntax: ['Syntax error', '语法错误'],
  runtime: ['Runtime error', '运行出错'],
  timeout: ['Execution timeout', '执行超时'],
  output: ['Invalid plan format', '路线格式错误'],
  truncated: ['Code cut short', '代码截断'],
  illegal: ['Illegal move or skill', '走法或技能违规'],
  caught: ['Caught', '被捕'],
  turns: ['Turn limit', '步数耗尽'],
  incomplete: ['Incomplete route', '路线未完成'],
};
function issueCodes(value: unknown): StrategyIssue[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((k): k is StrategyIssue => typeof k === 'string' && Object.hasOwn(issueLabels, k)))];
}
function issues(value: unknown, zh: boolean) {
  const codes = issueCodes(value);
  return codes.map((k) => issueLabels[k][zh ? 1 : 0]).join(zh ? '、' : ', ') || (zh ? '无' : 'None');
}

// Older comparisons recorded only the direct and final runs.
type RepairStats = Pick<
  BenchmarkRow,
  'draftWins' | 'draftInvalid' | 'repairDeltaPP' | 'trainingIssues' | 'sandboxIssues'
>;
type Report = Omit<BenchmarkResult, 'draft' | 'rows'> & {
  draft?: BenchmarkResult['draft'];
  rows: (Omit<BenchmarkRow, keyof RepairStats> & Partial<RepairStats>)[];
};
type Arm = 'direct' | 'draft' | 'first' | 'sandbox';
type Row = Report['rows'][number];
const modes = { draft: ['Draft', '原稿'], syntax: ['Syntax only', '仅修语法'], optimize: ['Optimize', '优化策略'] };
const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;

function historyFor(row: Row): StrategyRound[] {
  // Only known fields and diagnostic codes can appear in the report or export.
  if (!Array.isArray(row.history)) return [];
  return row.history
    .filter(
      (r) =>
        r &&
        count(r.round) &&
        r.round <= repairRounds &&
        ['passed', 'failed', 'truncated'].includes(r.syntax) &&
        typeof r.mode === 'string' &&
        Object.hasOwn(modes, r.mode) &&
        count(r.wins) &&
        count(r.invalid) &&
        count(r.turns),
    )
    .map(({ round, syntax, mode, wins, invalid, turns, issues, retained, baseRound, practice }) => ({
      baseRound: count(baseRound) && baseRound < round ? baseRound : undefined,
      practice: sanitizePractice(practice),
      round,
      syntax,
      mode,
      wins,
      invalid,
      turns,
      issues: issueCodes(issues),
      retained: retained === true,
    }));
}
function version(round: number | undefined, zh: boolean) {
  if (!count(round) || round > repairRounds) return zh ? '无有效版本' : 'No valid version';
  return round === 0 ? (zh ? '原稿' : 'Draft') : zh ? '第 ' + round + ' 轮' : 'Revision ' + round;
}
function kept(round: number | undefined, zh: boolean) {
  if (!count(round) || round > repairRounds) return version(round, zh);
  return (zh ? '本局保留' : 'Kept') + ' · ' + version(round, zh);
}
function changeLabel(points: number, zh: boolean) {
  if (points === 0) return zh ? '持平' : 'No change';
  return delta(points) + (zh ? ' 个百分点' : ' pp');
}
function SelectionRule({ zh }: { zh: boolean }) {
  return (
    <small>
      {zh
        ? '只看练习局，优先选逃脱次数多的版本。平手时依次比较无效局数和成功局总步数，越少越好。仍相同就保留较早版本。'
        : 'Practice selects the best version by most escapes, then fewest invalid runs, then fewest turns across escapes. Earlier versions win exact ties.'}
    </small>
  );
}
function Iterations({ row, zh }: { row: Row; zh: boolean }) {
  const history = historyFor(row);
  const finished = history.at(-1);
  return (
    <div className="hs-history">
      <small className="hs-kept">
        {kept(row.bestRound, zh)}
        {finished?.syntax === 'passed' &&
          finished.wins === trainingTrials &&
          finished.round < repairRounds &&
          (zh ? ' · 练习全胜，提前结束' : ' · Perfect practice, stopped early')}
      </small>
      {history.map((r) => (
        <div key={r.round} className="hs-round" data-kept={row.bestRound === r.round}>
          <small>
            <b>{r.round === 0 ? version(0, zh) : version(r.round, zh) + ' · ' + modes[r.mode][zh ? 1 : 0]}</b>
            {r.retained && (zh ? ' · 当轮最佳' : ' · New best')}
          </small>
          {r.syntax === 'passed' ? (
            <small>
              {zh ? '通过语法检查' : 'Syntax passed'} · {zh ? '逃脱' : 'Escapes'} {r.wins}/{trainingTrials} ·{' '}
              {zh ? '无效' : 'Invalid'} {r.invalid}
              {r.wins > 0 && ' · ' + r.turns + (zh ? ' 步（成功局合计）' : ' turns across escapes')}
            </small>
          ) : (
            <small>
              {r.syntax === 'truncated' ? issueLabels.truncated[zh ? 1 : 0] : issueLabels.syntax[zh ? 1 : 0]}
              {zh ? ' · 未进入练习局' : ' · Practice skipped'}
            </small>
          )}
          {r.syntax === 'passed' && r.issues.length > 0 && <small>{issues(r.issues, zh)}</small>}
        </div>
      ))}
    </div>
  );
}
export function SandboxResults({
  result,
  zh,
  mask,
  pick,
  setBoard,
  reset,
}: Pick<Props, 'zh' | 'mask' | 'pick' | 'setBoard'> & { result: Report; reset: () => void }) {
  const [seat, focus] = useState(pick < 0 ? mask.order[0] : pick);
  const [which, mode] = useState<Arm>('sandbox');
  const [index, test] = useState(0);
  const [pos, seek] = useState(0);
  const [playing, play] = useState(false);
  const { draft, first } = result;
  const matches = (logs?: BenchmarkResult['draft']) =>
    logs?.length === result.direct.length &&
    logs.every((d, i) =>
      [result.direct[i], result.sandbox[i]].every(
        (r) => r && d.level === r.level && d.clock === r.clock && d.alert === r.alert,
      ),
    );
  const paired =
    matches(draft) && result.rows.every((r) => Number.isFinite(r.draftWins) && Number.isFinite(r.repairDeltaPP));
  const multiple = paired && matches(first) && result.rows.every((r) => count(r.firstWins));
  const firstWins = result.rows.reduce((n, r) => n + (r.firstWins ?? 0), 0);
  const draftWins = result.rows.reduce((n, r) => n + (r.draftWins ?? 0), 0);
  const repairDelta = Math.round((1000 * (result.total.sandboxWins - draftWins)) / result.total.trials) / 10;
  const arms: Arm[] = multiple
    ? ['direct', 'draft', 'first', 'sandbox']
    : paired
      ? ['direct', 'draft', 'sandbox']
      : ['direct', 'sandbox'];
  const names: Record<Arm, string> = {
    direct: zh ? '直接' : 'Direct',
    draft: zh ? '原稿' : 'Draft',
    first: zh ? '首修' : 'First fix',
    sandbox: multiple ? (zh ? '最佳' : 'Best') : paired ? (zh ? '修复版' : 'Revised') : zh ? '策略' : 'Code',
  };
  const log = (result[which] ?? result.sandbox)[index];
  const focused = result.rows[seat];
  const histories = result.rows.map((r) => ({ model: r.model, bestRound: r.bestRound, history: historyFor(r) }));
  const canInspect = multiple && histories.every((r) => r.history.length && r.history.every((h) => h.practice));
  const skipped = multiple && historyFor(focused).length === 1 && focused.bestRound === 0;
  const paths = useMemo(() => log.lanes.map((l) => replay(log.level, log.clock, l, log.alert).path), [log]);
  const last = Math.max(...paths.map((p) => p.length)) - 1;
  const selected = paths[seat].at(-1)!;
  const total = result.total;
  const percent = (n: number) => ((100 * n) / total.trials).toFixed(1) + '%';
  const top = Math.max(...result.rows.map((r) => r.deltaPP));
  function saveReport() {
    const { level, alert, direct, sandbox, total } = result;
    const rows = result.rows.map((r) => ({
      model: r.model,
      trials: r.trials,
      directWins: r.directWins,
      sandboxWins: r.sandboxWins,
      directOnly: r.directOnly,
      sandboxOnly: r.sandboxOnly,
      deltaPP: r.deltaPP,
      trainingTrials: r.trainingTrials,
      trainingWins: r.trainingWins,
      trainingInvalid: r.trainingInvalid,
      sandboxInvalid: r.sandboxInvalid,
      ...(paired
        ? {
            draftWins: r.draftWins,
            draftInvalid: r.draftInvalid,
            repairDeltaPP: r.repairDeltaPP,
            trainingIssues: issueCodes(r.trainingIssues),
            sandboxIssues: issueCodes(r.sandboxIssues),
            ...(multiple
              ? {
                  firstWins: r.firstWins,
                  bestRound: Number.isSafeInteger(r.bestRound) ? r.bestRound : undefined,
                  history: historyFor(r),
                }
              : {}),
          }
        : {}),
    }));
    const json = JSON.stringify(
      {
        format: 'heist-pairs-v1',
        level,
        alert,
        direct,
        ...(paired ? { draft } : {}),
        ...(multiple ? { first } : {}),
        sandbox,
        rows,
        total,
      },
      null,
      2,
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    link.download = 'ai-casino-heist-' + (level + 1) + '-' + (alert ? 'high' : 'normal') + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  useLayoutEffect(() => {
    setBoard({ focus: seat, paths, pos, playing });
  }, [seat, paths, pos, playing, setBoard]);
  useEffect(() => {
    if (!playing) return;
    if (pos >= last) {
      play(false);
      return;
    }
    const id = setTimeout(() => seek(pos + 1), 420);
    return () => clearTimeout(id);
  }, [pos, last, playing]);
  function rewind() {
    seek(0);
    play(false);
  }
  return (
    <div className="hs-results">
      <div className="hs-totals">
        <div className="hs-total">
          <small>
            {zh ? '总逃脱率' : 'Escape rate'} · {names.direct} → {names.sandbox}
          </small>
          <strong>
            {percent(total.directWins)} → {percent(total.sandboxWins)}
          </strong>
          <b data-loss={total.deltaPP < 0}>{changeLabel(total.deltaPP, zh)}</b>
        </div>
        {paired && (
          <div className={multiple ? 'hs-total hs-repair hs-chain' : 'hs-total hs-repair'}>
            <small>
              {zh ? '同局逃脱率' : 'Same patrols'} · {names.draft} → {multiple && names.first + ' → '}
              {names.sandbox}
            </small>
            <strong>
              {percent(draftWins)} → {multiple && percent(firstWins) + ' → '}
              {percent(total.sandboxWins)}
            </strong>
            <b data-loss={repairDelta < 0}>{changeLabel(repairDelta, zh)}</b>
          </div>
        )}
      </div>
      <table className={paired ? 'hs-paired' : undefined}>
        <thead>
          <tr>
            <th>{zh ? '跟随' : 'Follow'}</th>
            {arms.map((a) => (
              <th key={a}>{names[a]}</th>
            ))}
            {!multiple && <th>{paired ? (zh ? '修复差值' : 'Repair Δ') : zh ? '百分点' : 'Δ pp'}</th>}
          </tr>
        </thead>
        <tbody>
          {mask.order.map((i) => {
            const row = result.rows[i];
            const change = paired ? row.repairDeltaPP! : row.deltaPP;
            return (
              <tr key={i}>
                <td>
                  <button aria-pressed={seat === i} onClick={() => focus(i)} style={{ color: colors[mask.color(i)] }}>
                    {pick === i ? '◆ ' : ''}
                    {mask.blind ? mask.name(i) + ' → ' : ''}
                    {mask.roster[i]}
                  </button>
                </td>
                <td>
                  {row.directWins}/{row.trials}
                </td>
                {paired && (
                  <td>
                    {row.draftWins}/{row.trials}
                  </td>
                )}
                {multiple && (
                  <td>
                    {row.firstWins}/{row.trials}
                  </td>
                )}
                <td>
                  {row.sandboxWins}/{row.trials}
                </td>
                {!multiple && (
                  <td data-gain={change > 0}>
                    {delta(change)}
                    {paired && ' pp'}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {multiple && (
        <small className="hs-selection">
          {mask.roster[seat]} · {kept(focused.bestRound, zh)}
          {' · '}
          {zh ? '对比原稿' : 'vs draft'} {changeLabel(focused.repairDeltaPP!, zh)}
        </small>
      )}
      {canInspect && (
        <EvolutionButton
          zh={zh}
          report={{ level: result.level, alert: result.alert, rows: histories }}
          initial={seat}
          colors={histories.map((_, i) => mask.color(i))}
          onOpen={() => play(false)}
        />
      )}
      <small>
        {zh ? '◆ 你的预测 · ' : '◆ Your pick · '}
        {multiple && names.direct + ' → ' + names.sandbox + ' · '}
        {top <= 0
          ? zh
            ? '本次没有模型提升'
            : 'No model improved'
          : result.rows[pick]?.deltaPP === top
            ? zh
              ? '猜中最大提升'
              : 'Top gain predicted'
            : zh
              ? '未猜中最大提升'
              : 'Missed the biggest gain'}
        {zh ? '。小样本，仅供本局比较。' : '. Small sample for this run only.'}
      </small>
      <div className="hs-switch">
        {arms.map((k) => (
          <button
            key={k}
            onClick={() => {
              rewind();
              mode(k);
            }}
            aria-pressed={k === which}
          >
            {names[k]}
          </button>
        ))}
      </div>
      <div className="hs-switch">
        {result.direct.map((_, i) => (
          <button
            key={i}
            onClick={() => {
              rewind();
              test(i);
            }}
            aria-pressed={i === index}
          >
            {zh ? '局' : '#'}
            {i + 1}
          </button>
        ))}
      </div>
      <div className="hs-controls">
        <button
          onClick={() => {
            if (pos >= last) seek(0);
            if (!playing && window.matchMedia('(max-width: 860px)').matches)
              document.querySelector('.vh-board')?.scrollIntoView({ block: 'start' });
            play(!playing);
          }}
          disabled={!last}
        >
          {playing ? <Pause /> : <Play />}
          {playing ? (zh ? '暂停' : 'Pause') : zh ? '回放' : 'Replay'}
        </button>
        <button
          disabled={pos >= last}
          onClick={() => {
            play(false);
            seek(pos + 1);
          }}
        >
          <StepForward />
          {zh ? '单步' : 'Step'}
        </button>
        <button aria-label={zh ? '回到起点' : 'Rewind'} onClick={rewind}>
          <RotateCcw />
        </button>
      </div>
      <small>
        {mask.roster[seat]} ·{' '}
        {which === 'first' && skipped && (zh ? '未首修，沿用原稿 · ' : 'No revision, using draft · ')}
        {selected.turn} {zh ? '步' : 'turns'} ·{' '}
        {!log.lanes[seat].length
          ? zh
            ? '无效策略'
            : 'Invalid strategy'
          : selected.status === 'won'
            ? zh
              ? '撤离成功'
              : 'Escaped'
            : !selected.hp
              ? zh
                ? '被捕'
                : 'Caught'
              : selected.status === 'lost'
                ? zh
                  ? '超时'
                  : 'Time up'
                : zh
                  ? '路线中断'
                  : 'Incomplete'}
      </small>
      <details>
        <summary>
          {multiple
            ? zh
              ? '查看各轮修复记录与选用依据'
              : 'View revisions & selection'
            : paired
              ? zh
                ? '查看练习反馈和正式局报错'
                : 'Practice feedback & test issues'
              : zh
                ? '查看练习与分歧'
                : 'Practice & differences'}
        </summary>
        <small>
          {zh ? '仅直接推理逃脱' : 'Direct only'} {total.directOnly} · {zh ? '仅策略逃脱' : 'Code only'}{' '}
          {total.sandboxOnly}
        </small>
        {multiple && <SelectionRule zh={zh} />}
        {mask.order.map((i) => {
          const r = result.rows[i];
          return (
            <div key={i} className="hs-feedback">
              <strong>
                {mask.roster[i]} · {names.direct} → {names.sandbox} {delta(r.deltaPP)} pp
              </strong>
              {multiple ? (
                <>
                  <small>
                    {names.draft} → {names.sandbox} · {changeLabel(r.repairDeltaPP!, zh)}
                  </small>
                  <Iterations zh={zh} row={r} />
                </>
              ) : (
                <small>
                  {zh ? '练习成功' : 'Practice wins'} {r.trainingWins}/{r.trainingTrials} · {zh ? '无效' : 'Invalid'}{' '}
                  {r.trainingInvalid}
                  {paired && ' · ' + issues(r.trainingIssues, zh)}
                </small>
              )}
              <small>
                {zh ? '正式局无效' : 'Invalid tests'} ·{' '}
                {paired && (
                  <>
                    {names.draft} {r.draftInvalid} ·{' '}
                  </>
                )}
                {names.sandbox} {r.sandboxInvalid}
              </small>
              {paired && (
                <small>
                  {multiple
                    ? zh
                      ? '最佳版正式局问题'
                      : 'Best version test issues'
                    : zh
                      ? '修复版正式局问题'
                      : 'Revised test issues'}{' '}
                  · {issues(r.sandboxIssues, zh)}
                </small>
              )}
            </div>
          );
        })}
      </details>
      <div className="hs-controls">
        <button onClick={saveReport}>{zh ? '导出战报' : 'Export report'}</button>
        <button onClick={reset}>{zh ? '结束复盘' : 'Close report'}</button>
      </div>
    </div>
  );
}

export function HeistSandbox({ zh, mask, level, alert, vault, pick, choose, lock, setBoard, modelIds }: Props) {
  const [state, show] = useState<Result>();
  const [disconnected, disconnect] = useState(false);
  const [stopping, stop] = useState(false);
  const { maxTasks, inferenceCalls, cents } = sandboxLimits(modelIds?.length);
  const price = '$' + (cents / 100).toFixed(2);
  const [accepted, approve] = useState(false);
  const [filled, fill] = useState(false);
  const key = useRef<HTMLInputElement>(null);
  const active = useRef<string | null>(null);
  const timer = useRef(0);
  const requestNumber = useRef(0);
  const lang = zh ? 1 : 0;

  const here = sandboxAvailable();
  useEffect(() => {
    function leave() {
      clearTimeout(timer.current);
      if (key.current) key.current.value = '';
      const id = active.current;
      active.current = null;
      if (id) void post({ kind: 'cancel', id }).catch(() => {});
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) {
        fill(false);
        approve(false);
        show((prev) => (prev?.status === 'running' ? { status: 'failed', issue: 'timeout' } : prev));
      }
    }
    window.addEventListener('pageshow', restore);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);
  function ask(kind: 'start' | 'poll' | 'cancel') {
    let id = active.current;
    if (kind === 'start') {
      if (id || !here || !key.current?.value.trim() || !accepted || pick < 0) return;
      active.current = id = crypto.randomUUID();
      lock(true);
      show({ status: 'running', stage: 'prepare' });
    } else if (!id) return;
    clearTimeout(timer.current);
    if (kind === 'cancel') stop(true);
    disconnect(false);
    const serial = ++requestNumber.current;
    const response = post(
      kind === 'start'
        ? { kind, id, level, alert, modelIds, limitCents: cents, key: key.current!.value.trim() }
        : { kind, id },
    );
    if (key.current) key.current.value = '';
    response
      .then((data) => {
        if (active.current !== id || serial !== requestNumber.current) return;
        if (data.status !== 'running') active.current = null;
        else timer.current = window.setTimeout(() => ask('poll'), 1500);
        const lineup = modelIds ?? hedraHeistModels.map((m) => m.id);
        if (data.status === 'ready') {
          if (data.result.rows.length !== lineup.length || data.result.rows.some((r, i) => r?.model !== lineup[i]))
            return show({ status: 'failed', issue: 'model' });
          recordSandbox(id, data.result.rows);
        }
        show(data);
      })
      .catch(() => {
        if (active.current === id && serial === requestNumber.current) disconnect(true);
      });
  }
  function reset() {
    setBoard();
    show(undefined);
    lock(false);
    choose(-1);
    approve(false);
    fill(false);
    stop(false);
    disconnect(false);
    mask.setBlind(mask.blind);
  }
  return (
    <section className="hs" aria-label="Hedra Sandbox">
      {state && (
        <strong className="hs-heading">
          <Terminal /> {vault} · {alert ? (zh ? '高警戒' : 'High alert') : zh ? '普通' : 'Normal'}
        </strong>
      )}
      {!state ? (
        <>
          <small>
            {zh
              ? `最多修复 ${repairRounds} 轮。语法未通过时只修语法，过关后再根据练习回放优化。练习 ${trainingTrials}/${trainingTrials} 全胜即停。`
              : `Up to ${repairRounds} revisions. Fix syntax before practice, then improve from replays. Stop at ${trainingTrials}/${trainingTrials} escapes.`}
          </small>
          <details>
            <summary>{zh ? '如何选出最佳版本？' : 'How is the best version chosen?'}</summary>
            <SelectionRule zh={zh} />
            <small>
              {zh
                ? `直接推理、原稿、首修与练习最佳版在同样的 ${testTrials} 组新巡逻时序上比赛。原稿全胜时，首修沿用原稿。`
                : `Direct plans, drafts, first fixes and practice winners face the same ${testTrials} new patrols. Perfect drafts stand in for the first fix.`}
            </small>
          </details>
          <strong>{zh ? '从直接推理到练习最佳版，谁提升最多？' : 'Who gains most from direct to best?'}</strong>
          <div className="hs-seats">
            {mask.order.map((i) => (
              <button key={i} aria-pressed={pick === i} onClick={() => choose(i)}>
                <span className="vh-mini">
                  <VaultActor seat={mask.color(i)} />
                </span>
                {mask.name(i)}
              </button>
            ))}
          </div>
          {here ? (
            <>
              <label className="hs-key">
                <span>
                  <KeyRound /> Hedra API Key{' '}
                  <a href="https://www.hedra.com/develop/api-keys" target="_blank" rel="noreferrer">
                    {zh ? '创建密钥 ↗' : 'Create key ↗'}
                  </a>
                </span>
                <input
                  ref={key}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  placeholder={zh ? '本次使用，不保存' : 'One run only · never saved'}
                  onChange={(e) => fill(!!e.currentTarget.value.trim())}
                />
              </label>
              <small>
                {hosted
                  ? zh
                    ? '本次单独付费。沙箱密钥经 HTTPS 交给游戏服务，仅用于本次任务。所需权限'
                    : 'Billed separately. This key goes to the game server via HTTPS for this run only. Scopes'
                  : zh
                    ? '密钥经本地服务访问 Hedra。所需权限'
                    : 'Your local server uses your key for Hedra. Scopes'}
                <br />
                chat:write · sandboxes:read · sandboxes:write
              </small>
              <label className="hs-check">
                <input type="checkbox" checked={accepted} onChange={(e) => approve(e.currentTarget.checked)} />
                <small>
                  {zh
                    ? `同意从我的 Hedra 余额付费。最多 ${inferenceCalls} 次推理、${maxTasks} 次 CPU 沙箱任务（每次最多 120 秒），预计不超过 ${price}，可能临时预扣。以账单为准，取消仍可能计费。`
                    : `Charge my Hedra wallet for up to ${inferenceCalls} calls and ${maxTasks} CPU tasks (120 s each). Estimated up to ${price} at current rates. Temporary holds and cancellation charges may apply.`}
                </small>
              </label>
              <button className="ac-go" disabled={!accepted || !filled || pick < 0} onClick={() => ask('start')}>
                {pick < 0 ? (zh ? '先选一队' : 'Pick a crew') : zh ? '付费开始对比' : 'Start paid comparison'}
              </button>
            </>
          ) : (
            <p>
              {hosted
                ? zh
                  ? '请先在大厅用自备密钥连接 Hedra。沙箱单独计费，不使用免费局或邀请额度。'
                  : 'Connect your own Hedra key in the lobby. Sandbox is billed separately. Trials and invites do not apply.'
                : zh
                  ? '请在本机 127.0.0.1 游戏服务中使用沙箱。'
                  : 'Open the local game server on 127.0.0.1 to use Sandbox.'}
            </p>
          )}
        </>
      ) : state.status === 'running' ? (
        <>
          <strong role="status">
            {disconnected ? (
              zh ? (
                '连接中断'
              ) : (
                'Connection lost'
              )
            ) : stopping ? (
              zh ? (
                '正在停止'
              ) : (
                'Stopping'
              )
            ) : (
              <>
                {count(state.round) && state.round <= repairRounds && version(state.round, zh) + ' · '}
                {stages[state.stage][lang]}
              </>
            )}
          </strong>
          <progress
            aria-label={zh ? '进度' : 'Progress'}
            max={state.total || 1}
            value={state.total ? state.completed : undefined}
          />
          <small>
            {state.total ? state.completed + ' / ' + state.total + ' · ' : ''}
            {zh
              ? '请保留此页。离开会尝试取消，已运行的任务可能计费。'
              : 'Keep this page open. Leaving requests cancellation. Used compute may be billed.'}
          </small>
          {disconnected && (
            <>
              <button onClick={() => ask('poll')}>{zh ? '只查询原任务' : 'Check existing run'}</button>
              <a href="https://www.hedra.com/develop/sandboxes" target="_blank" rel="noreferrer">
                {zh ? '检查运行中的沙箱 ↗' : 'Check active sandboxes ↗'}
              </a>
              {stopping && (
                <button
                  onClick={() => {
                    active.current = null;
                    reset();
                  }}
                >
                  {zh ? '无法确认停止，退出本页' : 'Exit without confirming stop'}
                </button>
              )}
            </>
          )}
          <button disabled={stopping && !disconnected} onClick={() => ask('cancel')}>
            {zh ? '停止测试' : 'Stop run'}
          </button>
        </>
      ) : state.status === 'failed' ? (
        <>
          <p role="alert">{messages[state.issue][lang]}</p>
          <small>
            {zh ? '未自动重试。已执行的任务可能计费。' : 'No automatic retry. Completed work may be billed.'}
          </small>
          <a href="https://www.hedra.com/develop/sandboxes" target="_blank" rel="noreferrer">
            {zh ? '管理沙箱 ↗' : 'Manage sandboxes ↗'}
          </a>
          <button onClick={reset}>{zh ? '返回设置' : 'Back to setup'}</button>
        </>
      ) : (
        <SandboxResults {...{ result: state.result, zh, mask, pick, setBoard, reset }} />
      )}
    </section>
  );
}
