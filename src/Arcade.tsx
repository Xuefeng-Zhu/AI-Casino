import { useRef, useEffect, useState } from 'react';
import type { Lang, Text } from './lab';
import { arcadeTitle, type ArcadeMode } from './games';
import { usePurse } from './parlor';
import { beep, celebrate } from './tableFx';
import { raceDelta } from './raceRules';
import {
  chase,
  chaseResult,
  crews as localCrews,
  heat,
  names,
  points,
  baseline,
  score,
  top,
  shuffled,
} from './arcadeRules';
import deck from './derby.json';
import { begin, suggest, forecast, guards, maps, step, moves, type Power, type Run } from './heist';
import { speak, ask, vote, nextRound, startSpy, word, pairs, valid, type Spy } from './undercover';
import './arcade.css';

type Props = { mode: ArcadeMode; lang: Lang; toggle: () => void };
const colors = ['#ff7068', '#62e4dd', '#ffcd54', '#c4a2ff', '#95db78', '#ff9ec8'];
const label = (en: string, zh: string): Text => ({ en, zh });
const plus = (n: number) => (n > 0 ? '+' + n : String(n));
function useGame<T extends { id: string; stake: number }>(props: Props) {
  const { mode, lang } = props,
    zh = lang === 'zh';
  const { chips, refill, settleArcade } = usePurse();
  const key = 'casino:arcade:1:' + mode;
  const [run, setRun] = useState<T | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) || 'null');
    } catch {
      return null;
    }
  });
  const [size, setSize] = useState(10);
  const stake = size > chips ? 10 : size;
  function update(next: T | null) {
    try {
      if (next) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {}
    setRun(next);
  }
  function start(data: Omit<T, 'id' | 'stake'>) {
    if (chips < stake) return;
    beep(440, 660, 880);
    update({ ...data, id: mode + '-' + crypto.randomUUID(), stake } as T);
  }
  function finish(delta: number, left: Text, right: Text) {
    if (!run) return null;
    const ticket = settleArcade(run.id, mode, run.stake, delta, left, right);
    update(null);
    beep(...(ticket && ticket.delta > 0 ? [520, 660, 780, 1040] : [360, 250]));
    if (ticket && ticket.delta > 0) celebrate();
    return ticket?.delta ?? null;
  }
  function bet(title: string, go: () => void, enabled = true) {
    return (
      <div className="ac-row ac-bet">
        {chips < 10 ? (
          <button className="ac-go" onClick={refill}>
            {zh ? '补充筹码' : 'Refill chips'}
          </button>
        ) : (
          <>
            {zh ? '筹码' : 'Stake'}
            {[10, 20, 50].map((n) => (
              <button key={n} aria-pressed={stake === n} disabled={n > chips} onClick={() => setSize(n)}>
                {n}
              </button>
            ))}
            <button className="ac-go" disabled={!enabled} onClick={go}>
              {title} ▸
            </button>
          </>
        )}
      </div>
    );
  }
  return { run, update, start, finish, bet, zh };
}
function Outcome({ zh, delta, reset, title }: { zh: boolean; delta: number | null; reset: () => void; title: string }) {
  return (
    <div className="ac-row ac-result" role="status">
      <strong>{title}</strong>
      <span>
        {delta === null
          ? zh
            ? '余额不足，未结算'
            : 'Insufficient chips'
          : plus(delta) + ' ' + (zh ? '筹码' : 'chips')}
      </span>
      <button className="ac-go" onClick={reset}>
        {zh ? '再来一局' : 'Again'} ↻
      </button>
    </div>
  );
}
function useClock(active: boolean, delay: number, advance: () => void, zh: boolean) {
  const [paused, pause] = useState(false);
  useEffect(() => {
    if (!active || paused) return;
    const timer = setTimeout(advance, delay);
    return () => clearTimeout(timer);
  }, [advance, active, delay, paused]);
  return (
    <div className="ac-row">
      <button onClick={() => pause(!paused)}>{paused ? (zh ? '继续' : 'Resume') : zh ? '暂停' : 'Pause'}</button>
      <button
        onClick={() => {
          pause(true);
          advance();
        }}
      >
        {zh ? '单步' : 'Step'} ▸
      </button>
    </div>
  );
}
function payout(zh: boolean) {
  return zh
    ? '独赢净赚两倍，押中并列退回筹码，押错输掉下注。'
    : 'Solo win +2× stake. Shared win refunds your pick. Miss loses the stake.';
}
export default function Arcade(props: Props) {
  const { mode, lang, toggle } = props,
    zh = lang === 'zh',
    purse = usePurse();
  const [round, reset] = useState(0);
  const Game = mode === 'undercover' ? Undercover : mode === 'derby' ? Derby : Vault;
  return (
    <main className={'ac ac-' + mode}>
      <header>
        <a href="#lobby">‹ {zh ? '大厅' : 'Lobby'}</a>
        <h1>{arcadeTitle(mode)[lang]}</h1>
        <strong>◉ {purse.chips.toLocaleString('en-US')}</strong>
        <button onClick={toggle}>{zh ? 'EN' : '中文'}</button>
      </header>
      <div className="ac-wrap">
        <Game {...props} key={round} again={() => reset(round + 1)} />
      </div>
      <footer>{zh ? '单人游戏 · 虚拟筹码无现金价值' : 'Solo game · Virtual chips have no cash value'}</footer>
    </main>
  );
}
type TableProps = Props & { again: () => void };
function Horse({ i }: { i: number }) {
  const body = ['#b95029', '#e3e1d0', '#70404a'][i],
    trim = ['#51223c', '#8895ae', '#271530'][i];
  return (
    <svg className="ac-horse" viewBox="0 0 46 32" shapeRendering="crispEdges" aria-hidden="true">
      <path fill={trim} d="M13 15H6v2H2v4H0v4h5v-4h4v-2h4zM24 16v-5h3V8h7v7z" />
      <g className="ac-leg" fill={trim}>
        <path d="M15 20v5h-5v3H5v3h7v-2h3v-3h4v-6zM27 20v6h4v3h5v2h4v-4h-6v-3h-3v-4z" />
      </g>
      <path fill={body} d="M10 17h3v-2h15v-3h3V9h4V5h2v4h3v3h2v2h3v5h-6v-2h-4v4h-4v3H13v-2h-3z" />
      <path fill={trim} d="M37 11h2v2h-2zM40 16h5v2h-5zM16 15h11v6H16z" />
      <g className="ac-leg ac-other" fill={body}>
        <path d="M13 21v5h4v3h-2v2h5v-5h-3v-5zM26 20v6h-4v5h4v-3h4v-8z" />
      </g>
      <g className="ac-rider">
        <path fill={colors[i]} d="M16 14v-4h3V8h3V3h2V1h7v2h2v5h-6v3h-2v2h5v2h-8v4h-5v-4z" />
        <path fill="#241533" d="M24 4h9v4h-9zM20 14h5v5h3v2h-6v-5h-2z" />
        <path fill="#adfff7" d="M26 5h2v2h-2zM30 5h2v2h-2z" />
      </g>
    </svg>
  );
}
type RaceRun = {
  id: string;
  stake: number;
  ids: number[];
  pick: number;
  sprint: number;
  handicap: boolean;
  pos: number;
};
function Derby(props: TableProps) {
  const { again, lang } = props;
  const { run, start, finish, update, bet, zh } = useGame<RaceRun>(props);
  const [end, setEnd] = useState<{ game: RaceRun; delta: number | null }>();
  const current = run ?? end?.game;
  const [ids] = useState(() => current?.ids ?? heat());
  const [handicap, setHandicap] = useState(current?.handicap ?? true);
  const [sprint, setSprint] = useState(current?.sprint ?? 3);
  const [pick, setPick] = useState(current?.pick ?? -1);
  const pos = current?.pos ?? 0;
  const scores = score(ids.slice(0, pos), handicap, sprint);
  const winners = top(scores);
  const cat = zh ? ['换杯', '翻骰', '算筹码', '倒牌'] : ['Cups', 'Cube', 'Chips', 'Cards'];
  const q = deck[ids[pos - 1]];
  const category = deck[ids[sprint]].type;
  const form = deck.flatMap((item, j) => (item.type === category ? [top(points(j, handicap))] : []));

  const controls = useClock(
    !!run,
    pos === 0 ? 1000 : 1950,
    () => {
      if (!run) return;
      if (pos < 4) {
        update({ ...run, pos: pos + 1 });
        beep(pos === sprint ? 980 : 600);
        return;
      }
      const who = winners.map((i) => names[i]).join(' / ');
      setEnd({
        game: run,
        delta: finish(
          raceDelta(winners, pick, run.stake),
          label('Pick ' + names[pick], '押 ' + names[pick]),
          label('Top ' + who, '冠军 ' + who),
        ),
      });
    },
    zh,
  );
  const title = winners.map((i) => names[i]).join(' / ');
  return (
    <>
      <div className="ac-stadium">
        <h2>
          {!current
            ? zh
              ? '点选赛马，指定双倍赛段'
              : 'Back a horse. Pick a double leg.'
            : !pos
              ? zh
                ? '各就各位'
                : 'At the gates'
              : end
                ? '★ ' + title
                : pos + ' / 4 · ' + cat[q.type] + (pos - 1 === sprint ? ' ×2' : '')}
        </h2>
        <span>
          NEON · {zh ? '实测回放' : 'RECORDED RACE'} ·{' '}
          {handicap ? (zh ? '让分' : 'Handicap') : zh ? '原速' : 'Raw speed'}
        </span>
      </div>
      <section className={'ac-track' + (run ? ' racing' : '')}>
        {names.map((n, i) => {
          const lead = Math.max(...scores);
          const distance = pos === 4 && lead ? scores[i] / lead : scores[i] / 15;
          const gain = q ? points(ids[pos - 1], handicap)[i] * (sprint === pos - 1 ? 2 : 1) : 0;
          return (
            <button
              key={n}
              className="ac-lane"
              aria-pressed={pick === i}
              aria-disabled={!!current}
              onClick={() => {
                if (!current) {
                  setPick(i);
                  beep(510);
                }
              }}
            >
              <span className="ac-name" style={{ color: colors[i] }}>
                {pick === i ? '★ ' : ''}
                {n}
                <small>
                  {current
                    ? scores[i] + (zh ? ' 分' : ' pts')
                    : (zh ? '均速 ' : 'Avg ') + (baseline.reduce((sum, a) => sum + a[i], 0) / 4000).toFixed(2) + 's'}
                </small>
              </span>
              <span className="ac-course">
                <span className="ac-runner" style={{ left: distance * 100 + '%' }}>
                  <Horse i={i} />
                </span>
              </span>
              <span className="ac-times">
                {q ? (
                  <>
                    {plus(gain)}
                    <small>{q.runs[i].ms} ms</small>
                  </>
                ) : (
                  <>
                    {form.filter((w) => w.includes(i)).length}/{form.length}
                    <small>
                      {cat[category]}
                      {zh ? '夺冠' : ' wins'}
                    </small>
                  </>
                )}
              </span>
            </button>
          );
        })}
      </section>
      <div className="ac-panel">
        {!current && (
          <div className="ac-row">
            {[true, false].map((v) => (
              <button key={String(v)} aria-pressed={v === handicap} onClick={() => setHandicap(v)}>
                {v ? (zh ? '让分赛' : 'Handicap') : zh ? '原速赛' : 'Raw speed'}
              </button>
            ))}
          </div>
        )}
        <div className="ac-row ac-legs">
          {ids.map((id, k) => (
            <button
              key={k}
              aria-pressed={sprint === k}
              aria-current={k === pos - 1 ? 'step' : undefined}
              aria-disabled={!!current}
              onClick={() => !current && setSprint(k)}
            >
              {cat[deck[id].type]}
              {sprint === k ? ' ×2' : ''}
            </button>
          ))}
        </div>
        {!current ? (
          <>
            <p>
              {handicap
                ? zh
                  ? '用时除以各自在同类题的平均用时，比值越低越快。'
                  : 'Time is divided by each model’s average for that category. Lower wins. '
                : zh
                  ? '直接比响应时间。'
                  : 'Fastest response wins. '}
              {zh
                ? '答对按快慢得 3、2、1 分，答错 0 分。点一个赛段让三匹马该段得分翻倍。'
                : 'Correct finishes earn 3, 2, 1. Errors earn 0. Tap one leg to double points for all three.'}
            </p>
            {bet(
              pick < 0 ? (zh ? '先选马' : 'Pick a horse') : zh ? '开跑' : 'Start race',
              () => start({ ids, pick, sprint, handicap, pos: 0 }),
              pick >= 0,
            )}
            <small>{payout(zh)}</small>
          </>
        ) : run ? (
          controls
        ) : (
          <Outcome title={'★ ' + title} delta={end!.delta} reset={again} zh={zh} />
        )}
        {end &&
          ids.map((id, k) => {
            const q = deck[id];
            return (
              <details key={id}>
                <summary>
                  {k + 1} · {cat[q.type]} · {zh ? '答案' : 'Answer'} {q.answer}
                </summary>
                <p>
                  {q[lang]} {q.data}
                </p>
                {q.runs.map((r, i) => (
                  <p key={i}>
                    {names[i]} → {r.answer} · {r.ms} ms{' '}
                    {handicap
                      ? '÷ ' + baseline[q.type][i].toFixed(1) + ' ms = ' + (r.ms / baseline[q.type][i]).toFixed(3)
                      : ''}{' '}
                    · +{points(id, handicap)[i] * (k === sprint ? 2 : 1)}
                  </p>
                ))}
              </details>
            );
          })}
      </div>
      <p className="ac-note">
        {zh
          ? '赛前战绩统计双倍赛段的全部样本。16 道实测题，三家全部答对。用时含网络延迟，不能代表模型综合能力。'
          : 'Form covers all samples of the double leg. All three solved all 16 questions. Times include network latency and measure this run only.'}
      </p>
    </>
  );
}
import { Snowflake, Ghost, ChevronRight, ChevronLeft, Lightbulb, Hourglass, Check, ArrowRight } from 'lucide-react';
import './vault.css';
type Token = 'key' | 'gem' | 'exit' | 'lock' | 'guard' | 'player' | 'heart';
function Piece({ kind }: { kind: Token }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" shapeRendering="crispEdges" className={'vh-icon vh-' + kind}>
      {kind === 'player' ? (
        <>
          <path fill="#110f27" d="M5 1h10v2h2v3h2v6h-2v3h-2v4H5v-4H3v-3H1V6h2V3h2z" />
          <path fill="#504676" d="M6 2h8v1h2v2H4V3h2zM3 5h14v2H3zM4 10h12v2h-2v2H6v-2H4zM6 15h8v3h-3v-2H9v2H6z" />
          <path fill="#968aca" d="M6 2h6v1H6zM5 5h8v1H5zM5 11h2v1H5z" />
          <path fill="#6dfff9" d="M5 8h3v3H5zM12 8h3v3h-3z" />
          <path fill="#bf50fa" d="M5 13h10v2H5v2H1v-2h3v-1h1z" />
          <path fill="#ff96fb" d="M5 13h7v1H5z" />
        </>
      ) : kind === 'guard' ? (
        <>
          <path fill="#300d29" d="M7 1h6v3h3v2h3v7h-3v3h-3v2H7v-2H4v-3H1V6h3V4h3z" />
          <path fill="#ff5158" d="M8 1h4v3H8zM5 4h10v2h2v2H3V6h2zM2 8h2v5H2zm14 0h2v5h-2zM5 12h10v3H5zM8 15h4v2H8z" />
          <path fill="#ffbeb4" d="M5 5h8v1H5zM8 1h3v1H8zM6 12h6v1H6z" />
          <path fill="#fff49b" d="M6 9h3v2H6zm5 0h3v2h-3z" />
        </>
      ) : kind === 'key' ? (
        <>
          <path fill="#e28325" d="M11 2h6v2h2v7h-2v2h-6v-1h-1v2H8v3H6v2H1v-5l7-7V4h3z" />
          <path fill="#ffcd43" d="M11 1h6v2h2v6h-2v2h-6V9H9V3h2zM1 14l8-8 3 3-6 6v2H1z" />
          <path fill="#fff8ad" d="M11 1h6v2h-6zM1 14l8-8 1 1-8 8zM9 3h2v3H9z" />
          <path fill="#563039" d="M12 4h4v4h-4zM5 13h2v2H5z" />
        </>
      ) : kind === 'gem' ? (
        <>
          <path fill="#0981d3" d="M1 8l4-5h10l4 5-9 10z" />
          <path fill="#30f2fc" d="M5 3h10l4 5H1zM6 8h8l-4 10z" />
          <path fill="#b1ffff" d="M5 3h5L6 8H1zM10 3l4 5h-4v10L6 8h4z" />
          <path fill="#fff" d="M2 7h16v1H2zM5 3h10v1H5zM15 1h1v5h-1zM13 3h5v1h-5z" />
        </>
      ) : kind === 'lock' ? (
        <>
          <path fill="#c4cbda" d="M7 2h6v2h2v6h-2V5H7v5H5V4h2z" />
          <path fill="#de9440" d="M3 8h14v10H3z" />
          <path fill="#fee07c" d="M3 8h14v7H3z" />
          <path fill="#582a38" d="M8 10h4v3h-1v2H9v-2H8z" />
        </>
      ) : kind === 'heart' ? (
        <>
          <path fill="#a92449" d="M1 5h2V3h5v2h4V3h5v2h2v6l-9 8-9-8z" />
          <path fill="#ff5662" d="M1 5h2V3h5v2h4V3h5v2h2v4l-9 7-9-7z" />
          <path fill="#ffceaf" d="M4 5h3v2H4z" />
        </>
      ) : (
        <>
          <path fill="#5de8a5" d="M3 2h12v5h-2V4H5v12h8v-3h2v5H3zM8 9h7V6l5 4-5 4v-3H8z" />
        </>
      )}
    </svg>
  );
}
const goals = ['key', 'gem', 'exit'] as const;
const mapNames = ['天鹅绒金库', '齿轮密室', '皇冠展厅'];
const powers = ['cloak', 'freeze'] as const;
import heistRecords from './heistReplay.json';
import { seats, events, finishHeist, replay, type RaceLog, type HeistReply, type HeistCommand } from './neonHeist';
import { patrols } from './heist';

type Source = 'live' | 'replay' | 'local';
type VaultRun = {
  id: string;
  stake: number;
  run: Run;
  pick: number;
  paths: Run[][];
  pos: number;
  source?: Source;
  log?: RaceLog;
};
function fromLog(log: RaceLog) {
  return log.lanes.map((lane) => replay(log.level, log.clock, lane, log.alert).path);
}
function Planning({
  game,
  zh,
  accept,
  cancel,
}: {
  game: VaultRun;
  zh: boolean;
  accept: (log: RaceLog) => void;
  cancel: () => void;
}) {
  const [result, setResult] = useState<Exclude<HeistReply, { status: 'ready' }>>({
    status: 'running',
    counts: [],
    done: [],
  });
  const [retry, setRetry] = useState(0);
  const [time, tick] = useState(Date.now);
  const callback = useRef(accept);
  useEffect(() => {
    callback.current = accept;
  }, [accept]);
  useEffect(() => {
    let closed = false,
      timer = 0;
    async function ask(kind: HeistCommand['kind']) {
      try {
        const cmd: HeistCommand = {
          kind,
          id: game.id,
          level: game.run.level,
          clock: game.run.clock,
          alert: !!game.run.alert,
        };
        const response = await fetch('/api/heist', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'X-Casino-Table': 'heist' },
          redirect: 'error',
          body: JSON.stringify(cmd),
          signal: AbortSignal.timeout(12500),
        });
        if (response.status === 429) {
          if (!closed) setResult({ status: 'failed', counts: [], done: [], issue: 'busy' });
          return;
        }
        if (!response.ok) throw Error('Offline');
        const answer: HeistReply = await response.json();
        if (closed) return;
        if (answer.status === 'ready') {
          callback.current(answer.log);
          return;
        }
        setResult(answer);
        if (answer.status === 'running') timer = window.setTimeout(() => ask('poll'), 1300);
      } catch {
        if (!closed) setResult({ status: 'failed', counts: [], done: [], issue: 'offline' });
      }
    }
    ask(retry && result.issue !== 'offline' ? 'retry' : 'start');
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [game.id, retry]);
  useEffect(() => {
    if (!result.retryAt) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [result.retryAt]);
  const remaining = Math.max(0, Math.ceil(((result.retryAt ?? 0) - time) / 1000));
  const issues = {
    pricing: zh ? '未能确认零单价，已暂停。' : 'Zero pricing unconfirmed. Calls paused.',
    offline: zh ? '本机 Neon 服务暂不可用。' : 'Local Neon service unavailable.',
    expired: zh ? '对局已过期，未扣筹码。' : 'Game expired. No chips charged.',
    rate: zh ? 'Neon 限流，请稍后继续。' : 'Neon rate limit. Resume after cooldown.',
    model: zh ? '未获取有效路线。继续只补未完成的规划。' : 'Missing plan. Resume to request only missing plans.',
    busy: zh ? '另一桌正在规划，稍后继续。' : 'Another race is planning. Try again shortly.',
  };
  return (
    <section className="vh-planning">
      <h2>{zh ? '独立规划中' : 'Planning routes'}</h2>
      {seats.map((name, i) => (
        <div key={name} className="vh-progress">
          <strong style={{ color: colors[i] }}>{name}</strong>
          <span>
            {result.done[i]
              ? '✓ ' + (zh ? '已提交' : 'Locked')
              : result.failed?.includes(i)
                ? zh
                  ? '待重试'
                  : 'Pending'
                : result.counts[i]
                  ? zh
                    ? '重新规划…'
                    : 'Replanning…'
                  : zh
                    ? '规划中…'
                    : 'Planning…'}
          </span>
        </div>
      ))}
      {result.status === 'failed' && result.issue ? (
        <p role="alert">{issues[result.issue]}</p>
      ) : (
        <p role="status">
          {zh
            ? '三个模型同时看同一张地图，各自选择路线和技能。收到全部方案后同步起跑。'
            : 'Each model chooses its own route and powers. All three start together once plans are in.'}
        </p>
      )}
      <div className="ac-row">
        {result.status === 'failed' && result.issue !== 'expired' && (
          <button
            className="ac-go"
            disabled={!!remaining}
            onClick={() => {
              setResult({ ...result, status: 'running' });
              setRetry(retry + 1);
            }}
          >
            {remaining ? remaining + ' s' : zh ? '继续' : 'Resume'}
          </button>
        )}
        <button onClick={cancel}>{zh ? '取消本局' : 'Cancel hand'}</button>
      </div>
    </section>
  );
}
function RaceReview({ game, zh }: { game: VaultRun; zh: boolean }) {
  const { paths, log } = game;
  if (!log) return null;
  const first = finishHeist(paths);
  return (
    <section className="vh-report">
      <h2>{zh ? '路线复盘' : 'Route review'}</h2>
      <div>
        {paths.map((path, i) => {
          const final = path[path.length - 1];
          const result =
            final.status === 'won'
              ? final.turn + (zh ? ' 步' : ' turns')
              : final.status === 'live'
                ? zh
                  ? '路线未完成'
                  : 'Incomplete'
                : final.hp === 0
                  ? zh
                    ? '被捕'
                    : 'Caught'
                  : zh
                    ? '超时'
                    : 'Time up';
          const lane = log.lanes[i];
          return (
            <article key={i}>
              <div>
                <strong style={{ color: colors[i] }}>
                  {first.includes(i) ? '★ ' : ''}
                  {seats[i]}
                </strong>
                <span>{result}</span>
              </div>
              <p>
                {events(path, zh)
                  .map((e) => e.turn + ' ' + e.event)
                  .join(' · ') || '—'}
              </p>
              <details>
                <summary>{zh ? '走法与用时' : 'Moves & time'}</summary>
                <p>
                  {path
                    .slice(1)
                    .map(
                      (s, k) =>
                        (({ 1: '→', [-1]: '←', 7: '↓', [-7]: '↑', 0: '·' }) as Record<number, string>)[
                          s.pos - path[k].pos
                        ],
                    )
                    .join(' ')}
                </p>
                <small>
                  {lane[0].model} · {lane.length} {zh ? '次规划' : 'plans'} ·{' '}
                  {(lane.reduce((n, x) => n + x.ms, 0) / 1000).toFixed(1)} s
                </small>
              </details>
            </article>
          );
        })}
      </div>
      <small>
        {zh
          ? '数字表示技能和事件发生的步数。规划耗时包含网络延迟，不计入名次。'
          : 'Numbers are move indices. Planning times include network latency and do not affect placings.'}
      </small>
    </section>
  );
}
function Vault(props: TableProps) {
  const { mode, again } = props,
    watch = mode === 'heistRace';
  const { run: match, update, start, bet, finish, zh } = useGame<VaultRun>(props);
  const [end, setEnd] = useState<{ game: VaultRun; title: string; delta: number | null }>();
  const current = match ?? end?.game;
  const [level, change] = useState(current?.run.level ?? 0);
  const [clock] = useState(() => current?.run.clock ?? (watch ? Math.floor(Math.random() * 24) : 0));
  const [pick, choose] = useState(current?.pick ?? -1);
  const [power, arm] = useState<Power>('none');
  const [tip, hint] = useState<ReturnType<typeof suggest>>();
  const [msg, say] = useState('');
  const [choice, setChoice] = useState<Source>(current?.source ?? 'live');
  const [hard, setHard] = useState(current?.run.alert ?? true);
  const source = watch ? (current ? (current.source ?? 'local') : choice) : 'local';
  const crews = source === 'local' ? localCrews : seats;
  const records: RaceLog[] = heistRecords.map((j) => ({ ...j, alert: !!(j as Partial<RaceLog>).alert }));
  const alert =
    source !== 'local' &&
    (current ? !!current.run.alert : hard && (source === 'live' || records.some((j) => j.alert && j.level === level)));
  const log = source === 'replay' ? records.find((j) => j.level === level && j.alert === alert) : undefined;
  const planning = match?.source === 'live' && !match.log;
  const [following, follow] = useState<number>();
  const focus = following ?? pick;
  const r = current?.run ?? { ...begin(level), clock: log?.clock ?? clock, alert };
  const sources = {
    live: zh ? 'Neon 实时' : 'Neon Live',
    replay: zh ? '实测回放' : 'Replay',
    local: zh ? '本地' : 'Local',
  };
  const difficulty = alert
    ? zh
      ? '高警戒 · 3 守卫'
      : 'High alert · 3 guards'
    : zh
      ? '普通 · 2 守卫'
      : 'Normal · 2 guards';
  function startRace() {
    const paths = source === 'local' ? crews.map((_, i) => chase(level, clock, i)) : log ? fromLog(log) : [];
    start({ run: r, paths, pos: 0, pick, source, log });
  }
  const paths = current?.paths ?? [],
    pos = current?.pos ?? 0;
  const racers = paths.map((path) => path[Math.min(path.length - 1, pos)]);
  const map = maps[level],
    title = zh ? mapNames[level] : map.name;
  const view = watch ? (racers[focus] ?? r) : r;
  const future = forecast(view, power),
    now = guards(view);
  const controls = useClock(
    !!match && watch && !planning,
    420,
    () => {
      if (!match) return;
      if (paths.some((p) => pos < p.length - 1)) {
        update({ ...match, pos: pos + 1 });
        return;
      }
      const winners = source === 'local' ? chaseResult(paths) : finishHeist(paths);
      const title = winners.length ? winners.map((s) => crews[s]).join(' / ') : zh ? '全部失手' : 'No escape';
      const delta = finish(
        raceDelta(winners, pick, match.stake),
        label(sources[source] + ' · ' + crews[pick], sources[source] + ' · ' + crews[pick]),
        label('Top ' + (winners.length ? title : '—'), '冠军 ' + (winners.length ? title : '—')),
      );
      setEnd({ delta, title, game: match });
    },
    zh,
  );
  function walk(dest: number, skill = power) {
    if (!match || watch) return;
    const next = step(r, dest, skill),
      game = { ...match, run: next };
    arm('none');
    hint(undefined);
    const hit = next.hp < r.hp;
    say(
      hit
        ? zh
          ? '触发警报！失去一颗心'
          : 'Alarm! Lost a heart'
        : next.key && !r.key
          ? zh
            ? '已开闸，去拿钻石'
            : 'Gates open. Get the jewel'
          : next.jewel && !r.jewel
            ? zh
              ? '拿到了！返回出口'
              : 'Got it! Head back'
            : '',
    );
    if (next.status === 'live') {
      beep(...(hit ? [240, 110] : [500]));
      update(game);
      return;
    }
    const won = next.status === 'won';
    const title = won
      ? zh
        ? '成功撤离'
        : 'Escaped'
      : next.hp === 0
        ? zh
          ? '被捕'
          : 'Caught'
        : zh
          ? '超时'
          : 'Time up';
    setEnd({
      game,
      title,
      delta: finish(
        won ? match.stake : -match.stake,
        label(map.name, mapNames[level]),
        label(next.turn + ' turns', next.turn + ' 步'),
      ),
    });
  }
  const legal = moves(r);
  const styles = zh ? ['抢时间', '绕警卫', '先规划'] : ['Rush', 'Dodge', 'Plan'];
  const phase = view.status === 'won' ? 3 : view.jewel ? 2 : view.key ? 1 : 0;
  const tasks = zh ? ['取钥匙', '拿钻石', '回出口'] : ['Get key', 'Grab gem', 'Escape'];
  const playable = !!match && !watch;
  const protectedNow = !!view.hidden || power === 'cloak';
  const stopped = !!view.frozen || power === 'freeze';
  const navMap = (by: number) => {
    change((level + maps.length + by) % maps.length);
    beep(450);
  };
  const moveKey = (key: string) =>
    (
      ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, a: -1, d: 1, w: -7, s: 7, '.': 0 }) as Record<
        string,
        number
      >
    )[key];
  useEffect(() => {
    if (!playable) return;
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.repeat) return;
      const delta = moveKey(e.key);
      if (delta === undefined) return;
      e.preventDefault();
      if (legal.includes(r.pos + delta)) walk(r.pos + delta);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const special = (i: number) =>
    i === map.exit
      ? 'exit'
      : i === map.key && !view.key
        ? 'key'
        : i === map.jewel && !view.jewel
          ? 'gem'
          : map.gates.includes(i) && !view.key
            ? 'lock'
            : undefined;
  const hintText =
    tip === null
      ? zh
        ? '队友没找到出路'
        : 'No route found'
      : tip
        ? tip.dest === r.pos
          ? zh
            ? '建议原地等一回合'
            : 'Wait here for one turn'
          : zh
            ? '建议走金色格'
            : 'Take the golden tile'
        : msg;
  return (
    <div className="vh">
      <nav className="vh-nav" aria-label={zh ? '玩法' : 'Mode'}>
        <a aria-current={!watch ? 'page' : undefined} href="#table/heist/play">
          {zh ? '亲自上桌' : 'Play'}
        </a>
        <a aria-current={watch ? 'page' : undefined} href="#table/heist/champ">
          {zh ? '押冠军' : 'Pick the Champ'}
        </a>
      </nav>
      <div className="vh-layout">
        <section className={'vh-board vh-stage-' + level}>
          <div className="vh-hud">
            <div className="vh-head">
              <b>0{level + 1}</b> {title}
            </div>
            <div className="vh-lives" aria-label={(zh ? '生命 ' : 'Lives ') + view.hp}>
              {[0, 1].map((i) => (
                <span key={i} className={i >= view.hp ? 'empty' : ''}>
                  <Piece kind="heart" />
                </span>
              ))}
            </div>
            <div className="vh-turns">
              <Hourglass aria-hidden="true" />
              {zh ? '步数' : 'Turn'} <b>{watch ? pos : r.turn}</b>/{map.limit}
            </div>
          </div>
          <div className="vh-map" aria-label={zh ? '金库地图' : 'Vault map'}>
            {Array.from({ length: 42 }, (_, i) => {
              const solid = map.walls.includes(i);
              const danger = now.includes(i);
              const warn = future.includes(i);
              const onRoute = patrols(view).some((p) => p.includes(i));
              const available = playable && legal.includes(i);
              const here =
                watch && racers.length
                  ? racers.flatMap((a, j) => (a.pos === i ? [j] : []))
                  : r.pos === i
                    ? [watch && pick >= 0 ? pick : 0]
                    : [];
              const tile = special(i);
              const item = tile
                ? (zh
                    ? { key: '钥匙', gem: '钻石', exit: '出口', lock: '闸门' }
                    : { key: 'Key', gem: 'Jewel', exit: 'Exit', lock: 'Gate' })[tile]
                : '';
              const dir = warn ? i - now[future.indexOf(i)] : 0;
              const arrow = dir === 1 ? 0 : dir === -1 ? 180 : dir === 7 ? 90 : -90;
              return (
                <button
                  key={i}
                  disabled={!available}
                  className={[
                    'vh-tile',
                    solid ? 'wall' : '',
                    danger ? 'patrol' : '',
                    warn && !danger ? 'incoming' : '',
                    available ? 'move' : '',
                    tip?.dest === i ? 'hint' : '',
                    tile === 'lock' ? 'shutter' : '',
                    phase !== 3 && tile === goals[phase] ? 'goal' : '',
                    protectedNow ? 'cloaked' : '',
                  ].join(' ')}
                  aria-label={[
                    (i % 7) + 1 + ',' + (Math.floor(i / 7) + 1),
                    item,
                    danger || warn ? (zh ? '危险' : 'Danger') : '',
                    i === r.pos ? (zh ? '等待' : 'Wait') : '',
                  ].join(' ')}
                  onClick={() => walk(i)}
                >
                  {!solid && (
                    <>
                      {onRoute && !warn && !danger && !here.length && <span className="vh-dot" />}
                      {tile && (
                        <span className={'vh-item' + (here.length || danger ? ' shared' : '')}>
                          <Piece kind={tile} />
                        </span>
                      )}
                      {danger && (
                        <span className={'vh-sentry' + (here.length ? ' shared' : '') + (stopped ? ' frozen' : '')}>
                          <Piece kind="guard" />
                        </span>
                      )}
                      {warn && !danger && !here.length && (
                        <span className="vh-next" style={{ transform: 'rotate(' + arrow + 'deg)' }}>
                          <ArrowRight strokeWidth={3} />
                        </span>
                      )}
                      {available && !here.length && !warn && !danger && !tile && <span className="vh-target" />}
                      {!!here.length && (
                        <span className={'vh-actors' + (here.length > 1 ? ' multiple' : '')}>
                          {here.map((j) =>
                            watch && current ? (
                              <b key={j} className={j === pick ? 'chosen' : ''} style={{ background: colors[j] }}>
                                {j + 1}
                              </b>
                            ) : (
                              <Piece kind="player" key={j} />
                            ),
                          )}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>
          <div className={'vh-legend' + (watch && !current ? ' vh-selecting' : '')}>
            <span>
              {watch && current ? (
                <b className="vh-badge" style={{ background: colors[focus] }}>
                  {focus + 1}
                </b>
              ) : (
                <Piece kind="player" />
              )}
              {watch ? (current ? crews[focus] : zh ? '起点' : 'Start') : zh ? '你' : 'You'}
            </span>
            <span>
              <Piece kind="guard" />
              {zh ? '守卫' : 'Guard'}
            </span>
            <span>
              <ArrowRight /> {zh ? '下一步' : 'Next'}
            </span>
            {!watch && (
              <span>
                <i />
                {zh ? '可移动' : 'Move'}
              </span>
            )}
          </div>
        </section>
        <section className="vh-side">
          <img className="vh-cover" src="/vault.png" alt="" />
          <div className="vh-body">
            {!current && (
              <div className="vh-maps">
                <button aria-label={zh ? '上一张地图' : 'Previous map'} onClick={() => navMap(-1)}>
                  <ChevronLeft />
                </button>
                <div>
                  <small>
                    {zh ? '选择金库' : 'SELECT VAULT'} · 0{level + 1} / 03
                  </small>
                  <h2>{title}</h2>
                </div>
                <button aria-label={zh ? '下一张地图' : 'Next map'} onClick={() => navMap(1)}>
                  <ChevronRight />
                </button>
              </div>
            )}
            <div className="vh-steps">
              {goals.map((g, i) => (
                <div key={g} className={i < phase ? 'done' : i === phase ? 'active' : ''}>
                  {i < phase ? <Check /> : <Piece kind={g} />}
                  <span>{tasks[i]}</span>
                </div>
              ))}
            </div>
            {watch && !current && (
              <div className="vh-options">
                <div className="vh-source">
                  {(['live', 'replay', 'local'] as const).map((s) => (
                    <button
                      key={s}
                      aria-pressed={s === source}
                      onClick={() => {
                        if (s !== source) {
                          setChoice(s);
                          choose(-1);
                        }
                      }}
                    >
                      {sources[s]}
                    </button>
                  ))}
                </div>
                {source !== 'local' && (source === 'live' || records.some((j) => j.alert && j.level === level)) && (
                  <button className="vh-alert" aria-pressed={alert} onClick={() => setHard(!hard)}>
                    <Piece kind="guard" />
                    {difficulty} <span>{zh ? '切换' : 'Switch'} ↔</span>
                  </button>
                )}
              </div>
            )}
            {watch && current && (
              <strong className="vh-mode">
                {sources[source]} · {difficulty}
              </strong>
            )}
            {watch ? (
              planning && match ? (
                <Planning
                  game={match}
                  zh={zh}
                  accept={(log) => update({ ...match, log, paths: fromLog(log) })}
                  cancel={() => {
                    update(null);
                    again();
                  }}
                />
              ) : (
                <>
                  <div className={current ? 'vh-teams' : 'vh-teams vh-pick'}>
                    {crews.map((name, i) => {
                      const a = racers[i];
                      return (
                        <button
                          className="vh-crew"
                          key={name}
                          aria-pressed={focus === i}
                          onClick={() => {
                            if (!current) {
                              choose(i);
                              beep(510);
                            } else follow(i);
                          }}
                        >
                          <b style={{ background: colors[i] }}>{i + 1}</b>
                          <strong>
                            {current && i === pick ? '◆ ' : ''}
                            {name}
                          </strong>
                          <span>
                            {!a
                              ? source === 'local'
                                ? styles[i]
                                : ['5.6', '5.6', 'K3.1 Pro'][i]
                              : a.status === 'won'
                                ? '★ ' + (source === 'local' ? a.turn + 4 * (2 - a.hp) : a.turn)
                                : a.status === 'lost' || pos >= paths[i].length - 1
                                  ? zh
                                    ? '失手'
                                    : 'Out'
                                  : (a.hidden
                                      ? zh
                                        ? '隐身'
                                        : 'Cloak'
                                      : a.frozen
                                        ? zh
                                          ? '冻结'
                                          : 'Freeze'
                                        : a.jewel
                                          ? tasks[2]
                                          : a.key
                                            ? tasks[1]
                                            : tasks[0]) +
                                    ' ' +
                                    '♥'.repeat(a.hp)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {!end && (
                    <p>
                      {current
                        ? zh
                          ? '◆ 为你的选择。点击选手切换守卫和任务视角。'
                          : '◆ marks your pick. Tap a racer to follow their guards and goals.'
                        : source !== 'local'
                          ? (source === 'live'
                              ? zh
                                ? '模型独立规划路线、隐身和冻结。'
                                : 'Models plan their routes, cloak and freeze. '
                              : zh
                                ? '回放已录制的 Neon 对局。'
                                : 'Recorded Neon race. ') +
                            (zh
                              ? '先带钻石撤离者胜，警报只扣生命。'
                              : 'First out with the gem wins. Alarms cost HP only.')
                          : zh
                            ? '本地小队竞速，每次警报加 4 步。步数最少者胜。'
                            : 'Local crews race to escape. Lowest turn count wins, plus 4 per alarm. Patrols and objectives follow your pick.'}
                    </p>
                  )}
                  {match
                    ? controls
                    : !end &&
                      bet(
                        pick === -1 ? (zh ? '选择冠军' : 'Pick a winner') : zh ? '开始竞速' : 'Race',
                        startRace,
                        pick >= 0,
                      )}
                  {!current && (
                    <small>
                      {payout(zh)} {zh ? '全败也退回。' : 'All fail refunds.'}
                    </small>
                  )}
                </>
              )
            ) : (
              <>
                {!current && (
                  <>
                    <p>
                      {zh
                        ? '点击青色格移动，点自己原地等一回合。进入守卫或红色箭头所在格会失去一颗心。'
                        : 'Tap a lit tile to move or tap yourself to wait. A guard or a red arrow costs one heart.'}
                    </p>
                    <div className="vh-kit">
                      <span>
                        <Ghost />
                        {zh ? '隐身' : 'Cloak'} ×1
                      </span>
                      <span>
                        <Snowflake />
                        {zh ? '冻结' : 'Freeze'} ×1
                      </span>
                    </div>
                    {bet(zh ? '潜入金库' : 'Enter vault', () => start({ run: r, paths: [], pos: 0, pick: -1 }))}
                    <small>
                      {zh
                        ? '本地队友提供路线提示 · 带钻石撤离赢一倍，失败输掉下注。'
                        : 'Local route hints · Escape pays 1 to 1. Failure loses the stake.'}
                    </small>
                  </>
                )}
                {match && (
                  <>
                    <div className="vh-tools">
                      {powers.map((p) => {
                        const cloak = p === 'cloak',
                          left = cloak ? r.hidden : r.frozen;
                        return (
                          <button
                            key={p}
                            disabled={!r[p]}
                            className={left ? 'running' : ''}
                            aria-pressed={power === p}
                            onClick={() => {
                              arm(power === p ? 'none' : p);
                              hint(undefined);
                              say('');
                            }}
                          >
                            {cloak ? <Ghost /> : <Snowflake />}
                            <span>
                              {cloak ? (zh ? '隐身' : 'Cloak') : zh ? '冻结' : 'Freeze'} {r[p] ? '×1' : ''}
                              <small>
                                {power === p
                                  ? zh
                                    ? '已选中'
                                    : 'Armed'
                                  : left
                                    ? zh
                                      ? '生效中 · 1 步'
                                      : '1 turn left'
                                    : !r[p]
                                      ? zh
                                        ? '已用完'
                                        : 'Used'
                                      : cloak
                                        ? zh
                                          ? '免伤两步'
                                          : 'Safe 2 turns'
                                        : zh
                                          ? '停巡两步'
                                          : 'Stop 2 turns'}
                              </small>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p aria-live="polite">
                      {hintText ||
                        (power !== 'none'
                          ? zh
                            ? '下一步发动技能，再点一次技能可取消。'
                            : 'Move to use the power. Tap again to disarm.'
                          : zh
                            ? '点击亮格或用方向键移动。避开守卫和红色箭头。'
                            : 'Tap lit tiles or use arrow keys. Avoid guards and red arrows.')}
                    </p>
                    <div className="vh-tools vh-help">
                      <button onClick={() => walk(r.pos)}>
                        <Hourglass />
                        {zh ? '原地等' : 'Wait'}
                      </button>
                      {tip ? (
                        <button className="ac-go" onClick={() => walk(tip.dest, tip.power)}>
                          {zh ? '走这步' : 'Take step'} ▸
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            const a = suggest(r);
                            hint(a);
                            arm(a?.power ?? 'none');
                          }}
                        >
                          <Lightbulb />
                          {zh ? '队友提示' : 'Crew hint'}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {end && <Outcome {...end} zh={zh} reset={again} />}
          </div>
        </section>
      </div>
      {end?.game.log && <RaceReview game={end.game} zh={zh} />}
    </div>
  );
}
import { lineup, type SpyView, type SpyAction, type SpyError, type SpyCommand } from './spyProtocol';
type GameState = Spy | SpyView;
function isLive(s: GameState): s is SpyView {
  return 'mine' in s;
}
function card(s: GameState, i: number) {
  return isLive(s) ? (s.words?.[i] ?? s.mine) : word(s, i).name;
}
type SpyRun = { id: string; stake: number; state: GameState; pending?: SpyAction };
function problemText(issue: SpyError, zh: boolean) {
  const errors = {
    pricing: label('Could not verify zero prices. No new requests sent.', '无法确认零单价，已暂停发起新请求。'),
    offline: label('Local Neon service unavailable.', '本机 Neon 服务暂不可用。'),
    invalidClue: label('Avoid secret words and repeated clues.', '请换个说法，避开密词和重复线索。'),
    invalid: label('This move is no longer available.', '本次操作已失效。'),
    expired: label('Table expired. No chips charged.', '牌局已过期，未扣筹码。'),
    limited: label('Neon rate limit. Other seats are saved.', 'Neon 限流，其他座位的回答已保留。'),
    busy: label('Table busy. Try again shortly.', '牌桌繁忙，请稍后重试。'),
    model: label(
      'Missing or invalid response. Only these seats need a retry.',
      '未收到有效回答。重试只会请求未完成的座位。',
    ),
  };
  return [issue.seats?.join(' / '), errors[issue.error]?.[zh ? 'zh' : 'en']].filter(Boolean).join(' · ');
}
async function tableRequest(cmd: SpyCommand): Promise<SpyView | SpyError> {
  try {
    const res = await fetch('/api/undercover', {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-Casino-Table': 'undercover' },
      body: JSON.stringify(cmd),
      signal: AbortSignal.timeout(55000),
    });
    const data = await res.json();
    if (data?.error || (data?.mine && data?.id)) return data;
  } catch {}
  return { error: 'offline' };
}
function Portrait({ seat }: { seat: number }) {
  return (
    <svg className="ac-face" viewBox="0 0 24 22" shapeRendering="crispEdges" aria-hidden="true">
      <path fill={colors[seat]} d="M2 10h20v7h-3v3H5v-3H2zM5 4h14v3h2v4H3V7h2z" />
      <path fill="#160f2b" d="M5 9h14v6H5zM8 20h8v2H8z" />
      <path fill="#fff4b6" d={seat % 2 ? 'M7 11h3v2H7zm7 0h3v2h-3z' : 'M8 10h2v4H8zm6 0h2v4h-2z'} />
      {seat % 3 === 0 ? (
        <path fill="#60306e" d="M6 1h12v5h5v2H1V6h5z" />
      ) : seat % 3 === 1 ? (
        <path fill="#ffda53" d="M6 1l4 2 2-3 2 3 4-2v5H6z" />
      ) : (
        <path fill="#eef" d="M11 0h2v5h-2z" />
      )}
    </svg>
  );
}
function Undercover(props: TableProps) {
  const { lang, again } = props;
  const { run, update, bet, finish, start, zh } = useGame<SpyRun>(props);
  const [role, select] = useState(-1);
  const [end, setEnd] = useState<{ state: GameState; delta: number | null }>();
  const [input, type] = useState('');
  const [suspect, mark] = useState(-1);
  const r = run?.state ?? end?.state;
  const [pair] = useState(() => shuffled(pairs.map((_, i) => i))[0]);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState<SpyAction['kind'] | 'start' | null>(null);
  const [error, fail] = useState<SpyError>();
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const live = r ? isLive(r) : online;
  const [quick, setQuick] = useState(true);
  const [time, tick] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil(((error?.retryAt ?? 0) - time) / 1000));
  useEffect(() => {
    if (!error?.retryAt) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [error]);
  const opponents = live
    ? r && isLive(r)
      ? r.names
      : lineup.slice(0, quick ? 3 : 4)
    : ['Jade', 'Ace', 'Ruby', 'Ash', 'Nova'];
  const players = [zh ? '你' : 'You', ...opponents];
  const roles = zh ? ['平民', '卧底'] : ['Citizen', 'Spy'];
  const job = (s: GameState, i: number) => roles[Number(i === s.spy)];
  const pending = run?.pending;
  async function deal() {
    if (busy) return;
    fail(undefined);
    if (!online) {
      start({
        state: startSpy(
          pair,
          role === 1 ? 0 : shuffled(role === 0 ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5])[0],
          Math.random() < 0.5 ? 0 : 1,
        ),
      });
      return;
    }
    setBusy('start');
    const res = await tableRequest({ kind: 'start', role, lang, quick });
    if (!active.current) return;
    setBusy(null);
    if ('error' in res) fail(res);
    else start({ state: res });
  }
  async function send(a: SpyAction) {
    if (busy || !run || !r) return;
    fail(undefined);
    if (!isLive(r)) {
      if (a.kind === 'speak') act(speak(r, a.clue));
      else if (a.kind === 'next') act(nextRound(r));
      else act(a.kind === 'ask' ? ask(r, a.seat) : vote(r, a.seat));
      return;
    }
    setBusy(a.kind);
    update({ ...run, pending: a });
    const res = await tableRequest({ kind: 'act', id: r.id, revision: r.revision, action: a });
    if (!active.current) return;
    setBusy(null);
    if ('error' in res) {
      if (res.error === 'invalidClue') update({ ...run, pending: undefined });
      fail(res);
      return;
    }
    act(res);
  }
  const waitText =
    busy === 'vote'
      ? zh
        ? '模型正在独立投票…'
        : 'Collecting secret ballots…'
      : busy === 'ask'
        ? zh
          ? '对方正在回应追问…'
          : 'Waiting for the reply…'
        : busy === 'speak'
          ? zh
            ? '模型正在写线索…'
            : 'Models are writing clues…'
          : zh
            ? '正在发牌…'
            : 'Dealing…';
  function act(next: GameState) {
    if (!run) return;
    if (next.phase !== 'vote') mark(-1);
    type('');
    if (next.phase === 'won' || next.phase === 'lost') {
      const spy = next.spy === 0 ? label('You', '你') : label(players[next.spy], players[next.spy]);
      const prefix = isLive(next) ? 'Neon · ' : '';
      setEnd({
        state: next,
        delta: finish(
          next.phase === 'won' ? run.stake : -run.stake,
          card(next, 0),
          label(prefix + 'Spy · ' + spy.en, prefix + '卧底 · ' + spy.zh),
        ),
      });
    } else {
      update({ ...run, state: next, pending: undefined });
      beep(650);
    }
  }
  const ready = !busy && !pending;
  const voting = r?.phase === 'vote' && ready;
  const canSpeak = r && r.phase === 'speak' && (isLive(r) ? input.trim().length >= 2 : valid(r, input));
  const action = busy
    ? waitText
    : pending
      ? zh
        ? '本轮待完成'
        : 'Action pending'
      : r?.phase === 'speak'
        ? zh
          ? '描述你的词'
          : 'Describe your word'
        : voting
          ? zh
            ? '点选一名嫌疑人'
            : 'Pick a suspect'
          : r
            ? players[r.out] + (zh ? ' 出局' : ' is out')
            : zh
              ? '谁拿了不同的词？'
              : 'Who has the odd word?';
  return (
    <div className={'ac-salon' + (live ? ' ac-live' : '')}>
      <div className="ac-row ac-hud">
        <h2>{action}</h2>
        <span className="ac-flag">{live ? (zh ? 'Neon · 实时' : 'Neon · Live') : zh ? '本地练习' : 'Local'}</span>
        {r && (
          <b>
            {zh ? '第 ' : 'Round '}
            {r.round}/{opponents.length === 3 ? 2 : 3}
          </b>
        )}
      </div>
      <div className={'ac-seats' + (opponents.length === 3 ? ' quick' : '')}>
        {[...opponents.map((_, i) => i + 1), 0].map((i) => {
          const out = r && !r.alive.includes(i);
          const lines = r?.clues[i] ?? [];
          return (
            <button
              key={i}
              className={'ac-seat' + (out ? ' ac-out' : '')}
              aria-pressed={suspect === i}
              aria-disabled={!voting || !!out || i === 0}
              onClick={() => {
                if (voting && !out && i) mark(i);
              }}
            >
              <span>
                <Portrait seat={i} />
                <strong style={{ color: colors[i] }}>{players[i]}</strong>
                {out ? ' ×' : ''}
              </span>
              {!r ? (
                <b>?</b>
              ) : (
                <>
                  {end && (
                    <strong>
                      {job(r, i)} · {card(r, i)[lang]}
                    </strong>
                  )}
                  <span>
                    {lines.map((line, k) => (
                      <span key={k}>
                        {k ? ' · ' : ''}
                        {line[lang]}
                      </span>
                    ))}
                    {!lines.length ? '…' : ''}
                    {busy &&
                      i > 0 &&
                      !out &&
                      (busy === 'vote' ||
                        busy === 'speak' ||
                        (busy === 'ask' && pending && 'seat' in pending && pending.seat === i)) && (
                        <small className="ac-thinking">
                          {busy === 'vote' ? (zh ? '投票中' : 'Voting') : zh ? '发言中' : 'Writing'}
                        </small>
                      )}
                  </span>
                  {r.votes[i] >= 0 && (
                    <em>
                      {zh ? '投给 ' : 'Voted '}
                      {players[r.votes[i]]} · {zh ? '得票 ' : 'Received '}
                      {r.votes.filter((v) => v === i).length}
                    </em>
                  )}
                </>
              )}
            </button>
          );
        })}
      </div>
      <section className="ac-panel">
        {!r ? (
          <>
            <div className="ac-row">
              <button
                disabled={!!busy}
                aria-pressed={online}
                onClick={() => {
                  setOnline(true);
                  fail(undefined);
                }}
              >
                {zh ? 'Neon · 实时' : 'Neon · Live'}
              </button>
              <button
                disabled={!!busy}
                aria-pressed={!online}
                onClick={() => {
                  setOnline(false);
                  fail(undefined);
                }}
              >
                {zh ? '本地练习' : 'Local practice'}
              </button>
            </div>
            {live && (
              <div className="ac-row">
                <button aria-pressed={quick} disabled={!!busy} onClick={() => setQuick(true)}>
                  {zh ? '快速 · 3 模型' : 'Quick · 3 models'}
                </button>
                <button aria-pressed={!quick} disabled={!!busy} onClick={() => setQuick(false)}>
                  + DeepSeek
                </button>
              </div>
            )}
            <p>
              {live
                ? zh
                  ? '仅卧底拿不同的词。你的发言会发送给桌上的 Neon 模型，请勿输入隐私信息。'
                  : 'Only the spy has a different word. Your clues go to the seated models via Neon. Keep personal details out.'
                : zh
                  ? '五名本地对手，无需联网。'
                  : 'Five local bots play offline.'}
            </p>
            <div className="ac-row">
              {[zh ? '随机' : 'Random', ...roles].map((name, i) => (
                <button disabled={!!busy} key={name} onClick={() => select(i - 1)} aria-pressed={role === i - 1}>
                  {name}
                </button>
              ))}
            </div>
            {!busy && bet(zh ? '发身份牌' : 'Deal roles', deal)}
          </>
        ) : (
          <>
            {!end && (
              <div className="ac-secret">
                {job(r, 0)} · {card(r, 0)[lang]}{' '}
                <small>
                  {r.spy === 0
                    ? zh
                      ? '别暴露，撑到最后'
                      : 'Stay hidden until the end'
                    : zh
                      ? '抓住拿不同词的人'
                      : 'Find the odd word'}
                </small>
              </div>
            )}
            {ready && r.phase === 'speak' && (
              <form
                className="ac-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (canSpeak) send({ kind: 'speak', clue: input.trim() });
                }}
              >
                <input
                  value={input}
                  aria-label={zh ? '你的描述' : 'Your clue'}
                  onChange={(e) => type(e.target.value)}
                  placeholder={zh ? '至少两字，别说出词名或重复线索' : '2+ characters. No secret words or repeats.'}
                  maxLength={64}
                />
                <button className="ac-go" disabled={!canSpeak}>
                  {zh ? '发言' : 'Speak'}
                </button>
              </form>
            )}
            {voting && (
              <div className="ac-row">
                <button disabled={suspect < 1 || r.asked !== -1} onClick={() => send({ kind: 'ask', seat: suspect })}>
                  {r.asked === -1 ? (zh ? '追问一次' : 'Ask for more') : (zh ? '已追问 ' : 'Asked ') + players[r.asked]}
                </button>
                <button className="ac-go" disabled={suspect < 1} onClick={() => send({ kind: 'vote', seat: suspect })}>
                  {zh ? '投票' : 'Vote'} {players[suspect]}
                </button>
              </div>
            )}
            {ready && r.phase === 'count' && (
              <button className="ac-go" onClick={() => send({ kind: 'next' })}>
                {zh ? '下一轮' : 'Next round'} ▸
              </button>
            )}
            {end && (
              <Outcome
                zh={zh}
                title={
                  (r.phase === 'won' ? (zh ? '胜利' : 'You win') : zh ? '落败' : 'You lose') +
                  ' · ' +
                  (zh ? '卧底 ' : 'Spy ') +
                  players[r.spy]
                }
                delta={end.delta}
                reset={again}
              />
            )}
          </>
        )}
        {busy && (
          <div className="ac-thinking" role="status">
            {waitText}
          </div>
        )}
        {error && <p role="alert">{problemText(error, zh)}</p>}
        {pending && !busy && (
          <div className="ac-row">
            {!error && <span>{zh ? '有一步尚未确认' : 'One action pending'}</span>}
            {error?.error !== 'expired' && (
              <button disabled={remaining > 0} className="ac-go" onClick={() => send(pending)}>
                {remaining ? remaining + ' s' : zh ? '继续这步' : 'Resume action'}
              </button>
            )}
            <button
              onClick={() => {
                update(null);
                again();
              }}
            >
              {zh ? '取消本局' : 'Cancel hand'}
            </button>
          </div>
        )}
        <small>
          {zh
            ? '平民要活着揪出卧底，快速局 2 轮，其他局 3 轮。最高票出局，平票优先采用你的选择，其余抽签。胜负各一倍。'
            : 'Catch the spy or stay hidden for 2 rounds in Quick, 3 otherwise. Most votes goes out. You break ties if possible, then lots. Pays 1 to 1.'}
        </small>
        {r && isLive(r) && r.receipts.length > 0 && (
          <details>
            <summary>
              {zh ? 'Neon 实时记录' : 'Neon activity'} · {r.receipts.length}
            </summary>
            {r.receipts.map((e) => (
              <p key={[e.round, e.seat, e.kind].join('-')}>
                {e.round} · {e.model} · {zh ? { speak: '发言', ask: '追问', vote: '投票' }[e.kind] : e.kind} · {e.ms} ms
              </p>
            ))}
          </details>
        )}
      </section>
    </div>
  );
}
