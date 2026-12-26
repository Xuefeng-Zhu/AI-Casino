import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Crown, GitBranch, Pause, Play, RotateCcw, StepForward, Terminal, X } from 'lucide-react';
import { VaultActor } from './VaultActors';
import { Piece, mapNames } from './VaultPieces';
import { guards, maps, type Run } from './heist';
import { events } from './heistRace';
import { hedraModels } from './hedraRoster';
import { type PracticeCase, type StrategyRound, trainingTrials } from './heistBenchmark';
import {
  keyTurns,
  leftByGuard,
  changes,
  faultText,
  outcome,
  tracePractice,
  verdict,
  type Evolution,
  type Trace,
} from './evolutionReview';
import recorded from './heistEvolutionReplay.json';
import './heistEvolution.css';

type Revision = { round: StrategyRound; sample?: PracticeCase; trace: Trace };
type Model = Evolution['rows'][number];
function version(row: Model) {
  return row.bestRound != null && row.history.some((r) => r.round === row.bestRound) ? 'R' + row.bestRound : undefined;
}

function MiniVault({ path, pos, seat }: { path: Run[]; pos: number; seat: number }) {
  const run = path[pos],
    map = maps[run.level];
  const patrol = guards(run);
  const before = path[pos - 1];
  const ghost = leftByGuard(run, before);
  const frozen = !!(run.frozen || before?.frozen),
    hidden = !!(run.hidden || before?.hidden);
  const line = path
    .slice(0, pos + 1)
    .map((r) => [(r.pos % 7) + 0.5, Math.floor(r.pos / 7) + 0.5].join(','))
    .join(' ');
  return (
    <div className={'ev-map vh-stage-' + run.level} aria-hidden="true">
      {Array.from({ length: 42 }, (_, i) => {
        const actor = i === run.pos,
          guard = patrol.includes(i) || (actor && ghost);
        const piece =
          i === map.exit
            ? 'exit'
            : i === map.jewel && !run.jewel
              ? 'gem'
              : i === map.key && !run.key
                ? 'key'
                : map.gates.includes(i) && !run.key
                  ? 'lock'
                  : null;
        const kind = map.walls.includes(i)
          ? 'wall'
          : piece === 'lock'
            ? 'shutter'
            : actor && !run.hp
              ? 'ev-caught'
              : actor && hidden
                ? 'ev-cloak'
                : guard
                  ? 'ev-danger'
                  : '';
        return (
          <span key={i} className={'vh-tile ' + kind}>
            {piece && !actor && !guard && (
              <i>
                <Piece kind={piece} />
              </i>
            )}
            {guard && (
              <i className={actor ? (ghost ? 'ev-shared ev-ghost' : 'ev-shared') : 'ev-actor'}>
                <VaultActor seat="guard" frozen={frozen} />
              </i>
            )}
            {actor && (
              <i className={guard ? 'ev-overlap' : 'ev-actor'}>
                <VaultActor seat={seat} carrying={run.jewel} selected={!!run.hp} cloaked={hidden} />
              </i>
            )}
          </span>
        );
      })}
      <svg className="ev-trail" viewBox="0 0 7 6">
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth=".105"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function moment(run: Run, prev: Run | undefined, end: boolean, zh: boolean) {
  if (run.status === 'won') return zh ? '已逃脱' : 'Escaped';
  if (!run.hp) return zh ? '被捕' : 'Caught';
  if (prev && prev.hp > run.hp) return zh ? '受伤' : 'Hit';
  const skills = [];
  if (run.hidden || prev?.hidden) skills.push(zh ? '隐身' : 'Cloak');
  if (run.frozen || prev?.frozen) skills.push(zh ? '冻结' : 'Freeze');
  if (skills.length) return skills.join(' + ');
  if (end) return zh ? '停止' : 'Stopped';
  if (run.jewel) return zh ? '撤离' : 'Returning';
  if (run.key) return zh ? '取钻石' : 'To gem';
  return zh ? '找钥匙' : 'To key';
}

function Lane({ version: v, seat, zh, step }: { version: Revision; seat: number; zh: boolean; step: number }) {
  const { round, sample, trace } = v;
  const p = trace ? Math.min(trace.last.turn, step) : 0;
  const run = trace?.path[p],
    prev = trace?.path[p - 1];
  const now = run && moment(run, prev, p === trace?.last.turn, zh);
  const priorHit = run && leftByGuard(run, prev);
  return (
    <div className="ev-lane" data-win={trace?.last.status === 'won'}>
      <div className="ev-caption">
        <b>R{round.round}</b>
        {run ? (
          <>
            <span>{now}</span>
            <span className="ev-hearts" aria-label={(zh ? '剩余生命 ' : 'Health ') + run.hp}>
              {[1, 2].map((n) => (
                <i key={n} style={{ opacity: run.hp >= n ? 1 : 0.22 }}>
                  <Piece kind="heart" />
                </i>
              ))}
            </span>
          </>
        ) : (
          <span>{round.syntax === 'passed' ? (zh ? '无效输出' : 'Invalid run') : zh ? '未进场' : 'Skipped'}</span>
        )}
      </div>
      {trace && sample?.plan ? (
        <>
          <MiniVault {...{ path: trace.path, pos: p, seat }} />
          <p>
            {priorHit
              ? zh
                ? '踩中守卫刚离开的格子，扣 1 点生命'
                : 'Hit on the tile a guard just left. −1 HP'
              : outcome(trace, sample.plan, zh)}
          </p>
        </>
      ) : (
        <div className="ev-fault">
          <Terminal aria-hidden="true" />
          <p>{faultText(round, sample, zh)}</p>
        </div>
      )}
    </div>
  );
}

function usePlayback(current: Revision, base: Revision | undefined, zh: boolean) {
  const plan = current.sample?.plan;
  const delta = plan ? changes(base?.sample?.plan, plan, zh, current.trace?.last.turn) : undefined;
  const last = Math.max(current.trace?.last.turn ?? 0, base?.trace?.last.turn ?? 0);
  const jump = delta?.turn && delta.turn <= last ? delta.turn : last;
  const [position, seek] = useState<number>();
  const step = position ?? jump;
  const [playing, play] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (step >= last) {
      play(false);
      return;
    }
    const id = window.setTimeout(() => seek(step + 1), 460);
    return () => window.clearTimeout(id);
  }, [step, playing, last]);
  function go(to?: number) {
    play(false);
    seek(to);
  }
  return { step, go, seek, delta, last, jump, playing, play };
}
function Playback({
  current,
  base,
  seat,
  zh,
  controls,
}: {
  current: Revision;
  base?: Revision;
  seat: number;
  zh: boolean;
  controls: ReturnType<typeof usePlayback>;
}) {
  const plan = current.sample?.plan;
  const { step, go, seek, delta, last, jump, playing, play } = controls;
  const note =
    delta?.text ??
    (current.round.mode === 'syntax'
      ? zh
        ? '已通过语法检查，但没能生成有效路线。'
        : 'Syntax fixed, but the program produced no valid route.'
      : zh
        ? '程序通过检查，但没能生成有效路线。'
        : 'Program passed validation but produced no valid route.');
  const notes = events(current.trace?.path ?? [], zh);
  return (
    <>
      <div className="ev-change">
        <span>
          {base && (
            <>
              R{base.round.round} <ArrowRight />{' '}
            </>
          )}
          R{current.round.round}
        </span>
        <p>
          {current.round.mode === 'syntax' && plan && (zh ? '语法修复成功。' : 'Syntax fixed. ')}
          {note}
        </p>
        {base?.sample?.plan && delta?.turn && delta.turn <= last && (
          <button onClick={() => go(jump)}>{zh ? '看变化' : 'Jump'}</button>
        )}
      </div>
      <div className="ev-lanes">
        {base && <Lane version={base} {...{ step, seat, zh }} />}
        <Lane version={current} {...{ step, seat, zh }} />
        {!base && (
          <div className="ev-events">
            <b>{zh ? '关键回合' : 'Key turns'}</b>
            {notes.length ? (
              notes.map(({ turn, event }) => (
                <button key={turn + event} aria-pressed={step === turn} onClick={() => go(turn)}>
                  <span>{String(turn).padStart(2, '0')}</span>
                  {event}
                </button>
              ))
            ) : (
              <p>
                {current.trace
                  ? zh
                    ? '没有触发技能、警报或任务目标。'
                    : 'No skills, alarms or objectives triggered.'
                  : zh
                    ? '没有可回放的行动。'
                    : 'No moves recorded.'}
              </p>
            )}
          </div>
        )}
      </div>
      {last > 0 && (
        <div className="ev-play">
          <button aria-label={zh ? '回到起点' : 'Restart'} onClick={() => go(0)}>
            <RotateCcw />
          </button>
          <button
            className="ev-go"
            aria-label={playing ? (zh ? '暂停' : 'Pause') : zh ? '播放' : 'Play replay'}
            onClick={() => {
              if (step >= last) seek(0);
              play(!playing);
            }}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <input
            aria-label={zh ? '回放步数' : 'Replay turn'}
            type="range"
            min={0}
            max={last}
            value={step}
            onChange={(e) => go(+e.target.value)}
          />
          <output>
            {step} / {last}
          </output>
          <button aria-label={zh ? '下一步' : 'Next turn'} disabled={step === last} onClick={() => go(step + 1)}>
            <StepForward />
          </button>
        </div>
      )}
    </>
  );
}

function Investigation({
  row,
  level,
  alert,
  zh,
  seat,
}: {
  row: Model;
  level: number;
  alert: boolean;
  zh: boolean;
  seat: number;
}) {
  const { history } = row;
  const [round, select] = useState(history.at(-1)!);
  const [trial, setTrial] = useState(0);
  const parent = history.find((r) => r.round === round.baseRound);
  function read(r: StrategyRound, i: number): Revision {
    const sample = r.practice?.[i];
    return { round: r, sample, trace: tracePractice(level, alert, sample) };
  }
  const current = read(round, trial);
  const base = parent ? read(parent, trial) : undefined;
  const kept = version(row);
  const controls = usePlayback(current, base, zh);
  const markers = keyTurns(base?.trace, current.trace, zh);
  return (
    <div className="ev-body">
      <div className="ev-timeline">
        <div className="ev-kicker">{zh ? '修复记录' : 'Revisions'}</div>
        <div className="ev-rounds">
          {history.map((r) => {
            const winner = 'R' + r.round === kept;
            const skipped = r.syntax !== 'passed';
            const action =
              r.mode === 'draft'
                ? zh
                  ? '原稿'
                  : 'Draft'
                : r.mode === 'syntax'
                  ? zh
                    ? '修语法'
                    : 'Fix syntax'
                  : zh
                    ? '优化策略'
                    : 'Optimize';
            const info =
              r.syntax === 'truncated'
                ? zh
                  ? '输出截断'
                  : 'Cut short'
                : skipped
                  ? zh
                    ? '检查失败'
                    : 'Check failed'
                  : r.invalid === trainingTrials
                    ? zh
                      ? '全部无效'
                      : 'All invalid'
                    : r.wins + '/' + trainingTrials;
            return (
              <button
                key={r.round}
                aria-pressed={r.round === round.round}
                data-best={winner}
                onClick={() => {
                  controls.go();
                  select(r);
                }}
              >
                <b>R{r.round}</b>
                <span>{action}</span>
                <span className="ev-info" data-error={skipped || r.invalid === trainingTrials}>
                  {winner && <Crown aria-label={zh ? '最终保留' : 'Final selection'} />}
                  {info}
                </span>
              </button>
            );
          })}
        </div>
        <div className="ev-verdict">
          <b>
            <Crown />
            {kept ? (zh ? '最终保留 ' : 'Kept ') + kept : zh ? '无可用版本' : 'No valid version'}
          </b>
          <p>
            R{round.round} · {verdict(history, round, zh)}
          </p>
        </div>
        {markers.length > 0 && (
          <div className="ev-jumps" aria-label={zh ? '关键回合' : 'Key turns'}>
            {markers.map(({ turn, a, b }) => (
              <button key={turn} aria-pressed={controls.step === turn} onClick={() => controls.go(turn)}>
                <b>{zh ? '第 ' + turn + ' 步' : 'Turn ' + turn}</b>
                <span>{a ?? '—'}</span>
                <ArrowRight />
                <span>{b ?? '—'}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="ev-compare">
        {round.syntax === 'passed' && round.practice && (
          <div className="ev-trials">
            <span>{zh ? '练习局' : 'Practice'}</span>
            {round.practice.map((sample, i) => {
              const win = read(round, i).trace?.last.status === 'won';
              const was = parent?.syntax === 'passed' ? read(parent, i).trace?.last.status === 'won' : undefined;
              return (
                <button
                  key={sample.clock}
                  aria-pressed={trial === i}
                  onClick={() => {
                    controls.go();
                    setTrial(i);
                  }}
                >
                  {String(i + 1).padStart(2, '0')}
                  {was !== undefined && (
                    <i>
                      {was ? (
                        <Check aria-label={zh ? '原版逃脱' : 'Previous escape'} />
                      ) : (
                        <X aria-label={zh ? '原版失败' : 'Previous failure'} />
                      )}
                      <ArrowRight />
                    </i>
                  )}
                  {win ? <Check aria-label={zh ? '逃脱' : 'Escaped'} /> : <X aria-label={zh ? '失败' : 'Failed'} />}
                </button>
              );
            })}
          </div>
        )}
        {round.syntax !== 'passed' ? (
          <div className="ev-blocked">
            <div className="ev-block-art">
              <VaultActor seat={seat} />
              <span>!</span>
            </div>
            <b>
              {base && 'R' + base.round.round + ' → '}R{round.round} ·{' '}
              {round.syntax === 'truncated'
                ? zh
                  ? '输出被截断'
                  : 'Output cut short'
                : zh
                  ? '代码检查失败'
                  : 'Code check failed'}
            </b>
            <p>{faultText(round, current.sample, zh)}</p>
            <p>
              {zh ? '未运行练习局。' : 'No practice run.'}{' '}
              {history.some((r) => r.round === round.round + 1 && r.mode === 'syntax') &&
                (zh ? '下一轮只修复代码。' : 'The next revision targets syntax only.')}
            </p>
          </div>
        ) : (
          <Playback {...{ current, base, zh, seat, controls }} />
        )}
      </div>
    </div>
  );
}

type Props = { zh: boolean; report?: Evolution; initial?: number; colors?: number[]; onOpen?: () => void };
export function EvolutionButton({ zh, report, initial = 0, colors, onOpen }: Props) {
  const [open, setOpen] = useState(false);
  const [seat, choose] = useState(initial);
  const dialog = useRef<HTMLDialogElement>(null);
  const { level, alert, rows } = report ?? (recorded as Evolution);
  const title = zh ? '策略进化' : 'Strategy evolution';
  useLayoutEffect(() => {
    if (!open) return;
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, [open]);
  return (
    <>
      <button
        type="button"
        className="ev-trigger"
        onClick={() => {
          onOpen?.();
          choose(initial);
          setOpen(true);
        }}
      >
        <GitBranch />
        {title}
        {!report && <span>{zh ? '免费回放' : 'Free replay'}</span>}
      </button>
      {open && (
        <dialog ref={dialog} className="ev" aria-label={title} onCancel={() => setOpen(false)}>
          <div className="ev-head">
            <div>
              <h2>{title}</h2>
              <small>
                Hedra Sandbox ·{' '}
                {report ? (zh ? '本局练习' : 'This practice run') : zh ? '实测回放' : 'Recorded practice'} ·{' '}
                {zh ? mapNames[level] : maps[level].name}
                {alert && (zh ? ' · 高警戒' : ' · High alert')}
              </small>
            </div>
            <button aria-label={zh ? '关闭' : 'Close'} onClick={() => setOpen(false)}>
              <X />
            </button>
          </div>
          <div className="ev-roster">
            {rows.map((row, i) => {
              const model = hedraModels.find((m) => m.id === row.model);
              return (
                <button key={row.model} onClick={() => choose(i)} aria-pressed={seat === i} title={model?.name}>
                  <i>
                    <VaultActor seat={colors?.[i] ?? i} carrying={seat === i} />
                  </i>
                  <span className="ev-name">{model?.name ?? row.model}</span>
                  <span className="ev-short">{model?.short ?? row.model}</span>
                </button>
              );
            })}
          </div>
          <Investigation key={seat} {...{ level, alert, zh, seat: colors?.[seat] ?? seat, row: rows[seat] }} />
        </dialog>
      )}
    </>
  );
}
