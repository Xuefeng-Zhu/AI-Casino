import { HallLink } from './HallLink';
import {
  hedraHeistModels,
  resolveEntrants,
  resolveLineup,
  sandboxModels,
  hedraModels,
  hedraSpyModels,
} from './hedraRoster';
import { ModelPicker, useLineup } from './ModelPicker';
import { HeistSandbox, type SandboxView } from './HeistSandbox';
import { reportProblem, tableFetch } from './monitor';
import { flaskIcon, Portrait } from './CasinoArt';
import { openReview } from './clueReview';
import './arcade.css';
import { useRef, useEffect, useState } from 'react';
import { colors, label, useGame, useClock, Outcome, type Props, type TableProps } from './arcadeKit';
import Derby from './DerbyTable';
import { useIdentity, IdentityBar, IdentityReveal, type Identity } from './identity';
import { arcadeTitle } from './games';
import { usePurse } from './parlor';
import { beep } from './tableFx';
import { raceDelta } from './raceRules';
import { chase, chaseResult, crews as localCrews, shuffled } from './arcadeRules';

import { begin, suggest, forecast, guards, maps, step, moves, type Power, type Run } from './heist';
import { speak, ask, vote, nextRound, startSpy, word, pairs, valid, type Spy } from './undercover';

function payout(zh: boolean, count: number) {
  return zh
    ? `独赢净赚 ${count - 1} 倍，押中并列退回筹码，押错输掉下注。`
    : `Solo win +${count - 1}× stake. Shared win refunds your pick. Miss loses the stake.`;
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
import { Snowflake, Ghost, ChevronRight, ChevronLeft, Lightbulb, Hourglass, Check, ArrowRight } from 'lucide-react';
import './vault.css';
import { VaultActor } from './VaultActors';
import { Piece, mapNames } from './VaultPieces';
import { EvolutionButton } from './HeistEvolution';
const goals = ['key', 'gem', 'exit'] as const;
const powers = ['cloak', 'freeze'] as const;
import { recordUndercover, recordRace, verifiedRace } from './arcadeStats';
import { events, finishHeist, replay, type RaceLog, type HeistReply, type HeistCommand } from './heistRace';
import { patrols } from './heist';

import { guardMessages, hedraEnabled } from './hedraGames';
function tableHeaders(game: 'heist' | 'undercover', ids?: string[]) {
  if (!hedraEnabled) throw Error('Hedra unavailable');
  return {
    'Content-Type': 'application/json',
    'X-Casino-Table': game,
    'X-Casino-Provider': 'hedra',
    ...(ids && { 'X-Casino-Models': ids.join(',') }),
  };
}
function paidNotice(zh: boolean) {
  return zh ? '本局和重试会消耗 Hedra API 预付余额。' : 'Games and retries use prepaid Hedra API credit.';
}

type Source = 'hedra' | 'local' | 'sandbox';
const vaultSources: Source[] = hedraEnabled ? ['hedra', 'sandbox', 'local'] : ['local', 'sandbox'];
type VaultRun = {
  assignment?: Identity['assignment'];
  modelIds?: string[];
  id: string;
  stake: number;
  run: Run;
  pick: number;
  paths: Run[][];
  pos: number;
  source?: Source;
  log?: RaceLog;
  draw?: string;
};
function fromLog(log: RaceLog) {
  return log.lanes.map((lane) => replay(log.level, log.clock, lane, log.alert).path);
}
function Planning({
  fresh,
  mask,
  game,
  zh,
  accept,
  cancel,
}: {
  game: VaultRun;
  fresh: boolean;
  mask: Identity;
  zh: boolean;
  accept: (log: RaceLog) => void;
  cancel: () => void;
}) {
  const provider = 'Hedra';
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
        const response = await tableFetch('heist', kind, {
          method: 'POST',
          headers: tableHeaders('heist', game.modelIds),
          redirect: 'error',
          body: JSON.stringify(cmd),
          signal: AbortSignal.timeout(12500),
        });
        if (response.status === 429) {
          if (!closed) setResult({ status: 'failed', counts: [], done: [], issue: 'busy' });
          return;
        }
        if (!response.ok) throw Error('Offline');
        const answer: HeistReply = await response.json().catch((error) => {
          reportProblem('table-response', error, 'heist');
          throw error;
        });
        if (closed) return;
        if (answer.status === 'ready') {
          if (!verifiedRace(answer.log, game.modelIds)) throw Error('Invalid roster');
          callback.current(answer.log);
          return;
        }
        setResult(answer);
        if (answer.status === 'running') timer = window.setTimeout(() => ask('poll'), 1300);
      } catch {
        if (!closed) setResult({ status: 'failed', counts: [], done: [], issue: 'offline' });
      }
    }
    // Restoring a paid game after a server restart must not launch a second batch.
    // StrictMode can replace the initial effect immediately. Only the surviving one should start a job.
    queueMicrotask(() => {
      if (closed) return;
      void ask(retry ? 'retry' : fresh ? 'start' : 'poll');
    });
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [game.id, retry, fresh]);
  useEffect(() => {
    if (!result.retryAt) return;
    tick(Date.now());
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [result.retryAt]);
  const remaining = Math.max(0, Math.ceil(((result.retryAt ?? 0) - time) / 1000));
  const paused = result.status === 'failed' && result.issue === 'budget';
  const issues = {
    pricing: guardMessages.pricing[zh ? 1 : 0],
    budget: guardMessages.budget[zh ? 1 : 0],
    ledger: guardMessages.ledger[zh ? 1 : 0],
    offline: zh ? '本机 ' + provider + ' 服务暂不可用。' : 'Local ' + provider + ' service unavailable.',
    expired: zh ? '对局已过期，未扣筹码。' : 'Game expired. No chips charged.',
    rate: zh ? provider + ' 限流，请稍后继续。' : provider + ' rate limit. Resume after cooldown.',
    model: zh ? '未获取有效路线。继续只补未完成的规划。' : 'Missing plan. Resume to request only missing plans.',
    busy: zh ? '另一桌正在规划，稍后继续。' : 'Another race is planning. Try again shortly.',
  };
  return (
    <section className="vh-planning">
      <h2>{paused ? (zh ? '规划已暂停' : 'Planning paused') : zh ? '独立规划中' : 'Planning routes'}</h2>
      {!paused && <small>{paidNotice(zh)}</small>}
      {mask.order.map((i) => (
        <div key={i} className="vh-progress">
          <strong style={{ color: colors[mask.color(i)] }}>
            <span className="vh-mini">
              <VaultActor seat={mask.color(i)} />
            </span>
            {mask.name(i)}
          </strong>
          <span>
            {result.done[i]
              ? '✓ ' + (zh ? '已提交' : 'Locked')
              : paused
                ? zh
                  ? '已暂停'
                  : 'Paused'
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
            ? '所有模型同时看同一张地图，各自选择路线和技能。收到全部方案后同步起跑。'
            : 'Each model chooses its own route and powers. All start together once plans are in.'}
        </p>
      )}
      <div className="ac-row">
        {result.status === 'failed' && result.issue !== 'expired' && !paused && (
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
function RaceReview({ game, zh, mask }: { game: VaultRun; zh: boolean; mask: Identity }) {
  const { paths, log } = game;
  if (!log) return null;
  const first = finishHeist(paths);
  return (
    <section className="vh-report">
      <div className="hall-report-title">
        <h2>{zh ? '路线复盘' : 'Route review'}</h2>
        <HallLink zh={zh} model={first.length === 1 ? log.lanes[first[0]][0]?.model : undefined} />
      </div>
      <div>
        {mask.order.map((i) => {
          const path = paths[i];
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
                <strong style={{ color: colors[mask.color(i)] }}>
                  <span className="vh-mini">
                    <VaultActor seat={mask.color(i)} carrying={final.jewel} />
                  </span>
                  {first.includes(i) ? '★ ' : ''}
                  {mask.roster[i]}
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
  const { run: saved, update, start, bet, finish, zh } = useGame<VaultRun>(props);
  // Never resume a retired provider's match using another roster or a paid request.
  const match =
    saved &&
    (((!saved.source || saved.source === 'local') && !saved.log) ||
      (saved.source === 'hedra' &&
        (saved.modelIds === undefined || resolveLineup(saved.modelIds)) &&
        (!saved.log || verifiedRace(saved.log, saved.modelIds))))
      ? saved
      : null;
  const [end, setEnd] = useState<{ game: VaultRun; title: string; delta: number | null }>();
  const current = match ?? end?.game;
  const [level, change] = useState(current?.run.level ?? 0);
  const [clock] = useState(() => current?.run.clock ?? (watch ? Math.floor(Math.random() * 24) : 0));
  const [pick, choose] = useState(current?.pick ?? -1);
  const [power, arm] = useState<Power>('none');
  const [tip, hint] = useState<ReturnType<typeof suggest>>();
  const [msg, say] = useState('');
  const [choice, setChoice] = useState<Source>(current?.source ?? vaultSources[0]);
  const [hard, setHard] = useState(current?.run.alert ?? true);
  const source = watch ? (current ? (current.source ?? 'local') : choice) : 'local';
  const [draw] = useState(() => current?.draw ?? crypto.randomUUID());
  const local = watch && source === 'local';
  const paid = source === 'hedra';
  const sandbox = source === 'sandbox';
  const [locked, lock] = useState(false);
  const [board, setBoard] = useState<SandboxView>();
  const [entrants, setEntrants] = useLineup('heist', 3);
  const [lab, setLab] = useLineup('heistSandbox', 3, sandboxModels);
  const team = sandbox
    ? lab
    : current?.source === 'hedra'
      ? (resolveLineup(current.modelIds) ?? hedraHeistModels)
      : entrants;
  const crews = source === 'local' ? localCrews : team.map((m) => m.short);
  const fresh = useRef(false);
  const mask = useIdentity((watch ? 'vault-race:' : 'vault-solo:') + draw, crews, props.lang, {
    local,
    single: !watch,
    ...(watch ? { pick: pick >= 0 ? pick : null } : {}),
    assignment: current?.assignment,
    legacy: !!current && !current.draw,
  });
  const crewName = (i: number) => (end || board ? crews[i] : mask.name(i));
  const alert = source !== 'local' && (current ? !!current.run.alert : hard);
  const planning = !!match && paid && !match.log;
  const [following, follow] = useState<number>();
  const focus = board?.focus ?? following ?? pick;
  const r = current?.run ?? { ...begin(level), clock, alert };
  const sources = {
    hedra: zh ? 'Hedra 付费' : 'Hedra Paid',
    sandbox: zh ? 'Hedra 沙箱 · 自备密钥' : 'Hedra Sandbox · BYOK',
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
    fresh.current = true;
    const paths = source === 'local' ? crews.map((_, i) => chase(level, clock, i)) : [];
    start({
      run: r,
      paths,
      pos: 0,
      pick,
      source,
      draw,
      ...(paid && { assignment: mask.assignment, modelIds: team.map((m) => m.id) }),
    });
  }
  const paths = board?.paths ?? current?.paths ?? [],
    pos = board?.pos ?? current?.pos ?? 0;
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
      const title = winners.length
        ? mask.order
            .filter((i) => winners.includes(i))
            .map((s) => crews[s])
            .join(' / ')
        : zh
          ? '全部失手'
          : 'No escape';
      const delta = finish(
        raceDelta(winners, pick, match.stake, crews.length),
        label(sources[source] + ' · ' + crews[pick], sources[source] + ' · ' + crews[pick]),
        label('Top ' + (winners.length ? title : '—'), '冠军 ' + (winners.length ? title : '—')),
        undefined,
        crews.length,
      );
      if (source === 'hedra' && match.log) recordRace(match.id, match.log, match.modelIds, winners);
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
  const displaySeats = watch ? mask.order : [0];
  const actors = watch ? (racers.length ? racers : crews.map(() => r)) : [r];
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
      <div className="vh-controls">
        <nav className="vh-nav" aria-label={zh ? '玩法' : 'Mode'}>
          <a aria-current={!watch ? 'page' : undefined} href="#table/heist/play">
            {zh ? '亲自上桌' : 'Play'}
          </a>
          <a aria-current={watch ? 'page' : undefined} href="#table/heist/champ">
            {zh ? '押冠军' : 'Pick the Champ'}
          </a>
        </nav>
        {!current && !locked && <EvolutionButton zh={zh} />}
        {watch && !current && !locked && <IdentityBar mask={mask} onChange={() => choose(-1)} />}
      </div>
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
              const here = displaySeats.filter((j) => actors[j].pos === i);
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
                    watch ? here.map(crewName).join(' / ') : i === r.pos ? (zh ? '等待' : 'Wait') : '',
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
                          <VaultActor seat="guard" frozen={stopped} />
                        </span>
                      )}
                      {warn && !danger && !here.length && (
                        <span className="vh-next" style={{ transform: 'rotate(' + arrow + 'deg)' }}>
                          <ArrowRight strokeWidth={3} />
                        </span>
                      )}
                      {available && !here.length && !warn && !danger && !tile && <span className="vh-target" />}
                    </>
                  )}
                </button>
              );
            })}
            <div className="vh-cast" aria-hidden="true">
              {displaySeats.map((j) => {
                const a = actors[j];
                const group = displaySeats.filter((k) => actors[k].pos === a.pos);
                const slot = group.indexOf(j);
                const last = paths[j]?.[Math.min(pos, paths[j].length - 1) - 1];
                const down =
                  a.status === 'lost' || (watch && !!paths[j] && a.status === 'live' && pos >= paths[j].length - 1);
                const active = (!!match || board?.playing) && !planning && !down && a.status === 'live';
                return (
                  <span
                    key={j}
                    className="vh-cell"
                    style={{ left: ((a.pos % 7) * 100) / 7 + '%', top: (Math.floor(a.pos / 7) * 100) / 6 + '%' }}
                  >
                    <span
                      data-size={group.length}
                      data-slot={slot}
                      className={'vh-figure' + (down ? ' out' : '') + (now.includes(a.pos) ? ' conflict' : '')}
                    >
                      <VaultActor
                        seat={watch ? mask.color(j) : 'player'}
                        selected={watch && focus === j}
                        moving={active && watch && !!last && last.pos !== a.pos}
                        facingLeft={!!last && last.pos - a.pos === 1}
                        cloaked={!!a.hidden || (!watch && power === 'cloak')}
                        carrying={a.jewel}
                      />
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
          <div className={'vh-legend' + (watch && !current ? ' vh-selecting' : '')}>
            <span>
              <span className="vh-mini">
                <VaultActor seat={watch ? mask.color(focus >= 0 ? focus : mask.order[0]) : 'player'} />
              </span>
              {watch ? (focus >= 0 ? crewName(focus) : zh ? '起点' : 'Start') : zh ? '你' : 'You'}
            </span>
            <span>
              <span className="vh-mini">
                <VaultActor seat="guard" />
              </span>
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
            {!current && !locked && (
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
            {watch && !current && !locked && (
              <div className="vh-options">
                <div className="vh-source">
                  {vaultSources.map((s) => (
                    <button
                      key={s}
                      className={s === 'sandbox' ? 'vh-sandbox-option' : undefined}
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
                {(paid || sandbox) && (
                  <ModelPicker
                    game="heist"
                    mode={sandbox ? 'sandbox' : 'pick'}
                    zh={zh}
                    models={team}
                    pool={sandbox ? sandboxModels : hedraModels}
                    onChange={(next) => {
                      (sandbox ? setLab : setEntrants)(next);
                      choose(-1);
                    }}
                  />
                )}
                {paid && <small>{paidNotice(zh)}</small>}
                {source !== 'local' && (
                  <button className="vh-alert" aria-pressed={alert} onClick={() => setHard(!hard)}>
                    <span className="vh-mini">
                      <VaultActor seat="guard" />
                    </span>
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
            {sandbox ? (
              <HeistSandbox
                key={lab.map((m) => m.id).join(',')}
                modelIds={lab.map((m) => m.id)}
                zh={zh}
                mask={mask}
                level={level}
                vault={title}
                alert={alert}
                pick={pick}
                choose={choose}
                lock={lock}
                setBoard={setBoard}
              />
            ) : watch ? (
              planning && match ? (
                <Planning
                  fresh={fresh.current}
                  game={match}
                  mask={mask}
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
                    {mask.order.map((i) => {
                      const name = crewName(i);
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
                          <span className="vh-portrait">
                            <VaultActor seat={mask.color(i)} carrying={a?.jewel} cloaked={!!a?.hidden} />
                          </span>
                          <strong>
                            {current && i === pick ? '◆ ' : ''}
                            {name}
                          </strong>
                          <span>
                            {!a
                              ? source === 'local'
                                ? styles[i]
                                : mask.blind
                                  ? '—'
                                  : 'Hedra'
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
                          ? zh
                            ? '模型独立规划路线、隐身和冻结。先带钻石撤离者胜。'
                            : 'Models plan their routes, cloak and freeze. First out with the gem wins.'
                          : zh
                            ? '本地小队竞速，每次警报加 4 步。步数最少者胜。'
                            : 'Local crews race to escape. Fewest turns wins, with 4 extra turns per alarm.'}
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
                      {payout(zh, crews.length)} {zh ? '全败也退回。' : 'All fail refunds.'}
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

                    {bet(zh ? '潜入金库' : 'Enter vault', () => start({ run: r, paths: [], pos: 0, pick: -1, draw }))}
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
            {end && (
              <>
                {watch && <IdentityReveal mask={mask} />}
                <Outcome {...end} zh={zh} reset={again} />
              </>
            )}
          </div>
        </section>
      </div>
      {end?.game.log && <RaceReview game={end.game} zh={zh} mask={mask} />}
    </div>
  );
}
import { repliesPerRound, type SpyView, type SpyAction, type SpyError, type SpyCommand } from './spyProtocol';
type GameState = Spy | SpyView;
function isLive(s: GameState): s is SpyView {
  return 'mine' in s;
}
function card(s: GameState, i: number) {
  return isLive(s) ? (s.words?.[i] ?? s.mine) : word(s, i).name;
}
type SpyRun = {
  assignment?: Identity['assignment'];
  id: string;
  stake: number;
  state: GameState;
  pending?: SpyAction;
  budgetBlocked?: boolean;
  draw?: string;
};
function problemText(issue: SpyError, zh: boolean, mask: Identity, provider: string) {
  const errors = {
    pricing: label(...guardMessages.pricing),
    budget: label(...guardMessages.budget),
    ledger: label(...guardMessages.ledger),
    offline: label('Local ' + provider + ' service unavailable.', '本机 ' + provider + ' 服务暂不可用。'),
    topic: label(
      'Could not generate a usable pair. Try again or choose local practice. No chips charged.',
      'AI 暂时没出好题，未扣筹码。请重试或切换本地练习。',
    ),
    invalidMessage: label(
      'Use 2–96 characters. Avoid secret words and repeats.',
      '请写 2–96 个字，避开密词和重复发言。',
    ),
    invalidClue: label('Avoid secret words and repeated clues.', '请换个说法，避开密词和重复线索。'),
    invalid: label('This move is no longer available.', '本次操作已失效。'),
    expired: label('Table expired. No chips charged.', '牌局已过期，未扣筹码。'),
    limited: label(provider + ' rate limit. Other seats are saved.', provider + ' 限流，其他座位的回答已保留。'),
    busy: label('Table busy. Try again shortly.', '牌桌繁忙，请稍后重试。'),
    model: label(
      'Missing or invalid response. Only these seats need a retry.',
      '未收到有效回答。重试只会请求未完成的座位。',
    ),
  };
  const failed = mask.order.filter((i) => issue.seats?.includes(mask.roster[i - 1])).map((i) => mask.name(i));
  return [failed.join(' / '), errors[issue.error]?.[zh ? 'zh' : 'en']].filter(Boolean).join(' · ');
}
async function tableRequest(cmd: SpyCommand, modelIds?: string[]): Promise<SpyView | SpyError> {
  try {
    const res = await tableFetch('undercover', cmd.kind === 'act' ? cmd.action.kind : cmd.kind, {
      method: 'POST',
      redirect: 'error',
      headers: tableHeaders('undercover', modelIds),
      body: JSON.stringify(cmd),
      signal: AbortSignal.timeout(55000),
    });
    const data = await res.json().catch((error) => {
      reportProblem('table-response', error, 'undercover');
      throw error;
    });
    if (data?.error) return data;
    if (data?.mine && data?.id && data.provider === 'hedra') {
      if (!modelIds) return data;
      const expected = resolveEntrants(modelIds, data.names?.length);
      if (expected && expected.every((m, i) => m.short === data.names[i])) return { ...data, modelIds };
    }
    reportProblem('table-response', new Error('Unexpected table response'), 'undercover');
  } catch {}
  return { error: 'offline' };
}
function BallotNotes({
  state,
  players,
  mask,
  revealed,
}: {
  state: SpyView;
  players: string[];
  mask: Identity;
  revealed: boolean;
}) {
  const zh = mask.lang === 'zh';
  const last = state.phase === 'speak' || state.phase === 'vote' ? state.round - 1 : state.round;
  const votes = (state.ballots ?? []).filter((v) => v.round <= last);
  const rounds = [...new Set(votes.map((v) => v.round))].sort((a, b) => a - b);
  const [selected, select] = useState<number>();
  if (!rounds.length) return null;
  const round = selected ?? rounds[rounds.length - 1];
  const label = (n: number) => (zh ? '第 ' + n + ' 轮' : 'Round ' + n);
  const title = zh ? 'AI 投票理由' : 'Why they voted';
  // Keep the order and portrait colors consistent with the shuffled seats.
  const rows = votes
    .filter((v) => v.round === round)
    .sort((a, b) => mask.order.indexOf(a.seat) - mask.order.indexOf(b.seat));
  const portrait = (seat: number) => (seat === 0 ? 0 : mask.color(seat) + 1);
  return (
    <section className="ac-ballots" aria-label={title}>
      <div className="ac-ballot-head">
        <h3>{title}</h3>
        {rounds.length === 1 ? (
          <small>{label(round)}</small>
        ) : (
          <div role="group" aria-label={zh ? '回顾投票' : 'Review votes'}>
            {rounds.map((n) => (
              <button type="button" key={n} aria-pressed={round === n} onClick={() => select(n)}>
                {label(n)}
              </button>
            ))}
          </div>
        )}
      </div>
      <ul aria-live="polite" aria-label={label(round)}>
        {rows.map(({ seat, target, reason }) => (
          <li key={seat}>
            <span>
              <Portrait seat={portrait(seat)} />
              <strong style={{ color: colors[portrait(seat)] }}>{players[seat]}</strong>
              <span aria-hidden="true">→</span>
              <span className="ac-voted-for">{zh ? '投给' : 'voted for'}</span>
              <strong style={{ color: colors[portrait(target)] }}>{players[target]}</strong>
            </span>
            <p>{revealed ? reason : mask.scrub(reason)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Debate({
  state,
  players,
  mask,
  revealed,
  select,
  selected,
}: {
  state: SpyView;
  players: string[];
  mask: Identity;
  revealed: boolean;
  select?: (seat: number) => void;
  selected: number;
}) {
  const zh = mask.lang === 'zh';
  const log = useRef<HTMLUListElement>(null);
  const lines = state.debate ?? [];
  const live = state.phase === 'vote';
  const current = lines.filter((line) => line.round === state.round);
  useEffect(() => {
    const node = log.current;
    if (node && live) node.scrollTop = current.length > state.alive.length - 1 ? node.scrollHeight : 0;
  }, [current.length, live, state.alive.length]);
  if (!lines.length) return null;
  const title = zh ? '自由辩论' : 'Open debate';
  const room = zh ? '全桌' : 'Everyone';
  const portrait = (seat: number) => (seat === 0 ? 0 : mask.color(seat) + 1);
  const transcript = (round: number, active: boolean) => (
    <ul ref={active ? log : undefined} role={active ? 'log' : undefined} aria-label={title}>
      {lines
        .filter((line) => line.round === round)
        .map(({ seat, target, text }, idx) => {
          const author = (
            <>
              <Portrait seat={portrait(seat)} />
              <strong style={{ color: colors[portrait(seat)] }}>{players[seat]}</strong>
            </>
          );
          const clickable = active && select && seat !== 0 && state.alive.includes(seat);
          return (
            <li key={idx} className={seat === 0 ? 'ac-own' : target === 0 ? 'ac-challenged' : undefined}>
              <div>
                {clickable ? (
                  <button
                    type="button"
                    aria-pressed={selected === seat}
                    aria-label={(zh ? '回应 ' : 'Respond to ') + players[seat]}
                    onClick={() => select(seat)}
                  >
                    {author}
                  </button>
                ) : (
                  <span>{author}</span>
                )}
                <span className="ac-address">→ {target === null ? room : players[target]}</span>
              </div>
              <p>{revealed ? text : mask.scrub(text)}</p>
            </li>
          );
        })}
    </ul>
  );
  return (
    <section className="ac-debate" aria-label={title}>
      {live && current.length > 0 && (
        <>
          <div className="ac-ballot-head">
            <h3>{title}</h3>
            <small>{zh ? '点头像选人 · 质疑不算投票' : 'Pick a portrait · Votes are separate'}</small>
          </div>
          {transcript(state.round, true)}
        </>
      )}
      {[...new Set(lines.map((line) => line.round))]
        .filter((round) => !live || round !== state.round)
        .map((round) => (
          <details key={round}>
            <summary>{zh ? '第 ' + round + ' 轮辩论回顾' : 'Review round ' + round + ' debate'}</summary>
            {transcript(round, false)}
          </details>
        ))}
    </section>
  );
}

function Undercover(props: TableProps) {
  const { lang, again } = props;
  const { run: saved, update, bet, finish, start, zh } = useGame<SpyRun>(props);
  const run = saved && (!isLive(saved.state) || saved.state.provider === 'hedra') ? saved : null;

  const [end, setEnd] = useState<{ state: GameState; delta: number | null }>();
  const [draw] = useState(() => run?.draw ?? crypto.randomUUID());
  const [input, type] = useState('');
  const [suspect, mark] = useState(-1);
  const r = run?.state ?? end?.state;
  const [pair] = useState(() => shuffled(pairs.map((_, i) => i))[0]);
  const [source, chooseSource] = useState<'hedra' | 'local'>(hedraEnabled ? 'hedra' : 'local');
  const online = source !== 'local';
  const service = 'Hedra';
  const [spyModels, setSpyModels] = useLineup('undercover');
  const quick = spyModels.length === 3;
  const [reviewError, setReviewError] = useState(false);
  const [busy, setBusy] = useState<SpyAction['kind'] | 'start' | null>(null);
  const [error, fail] = useState<SpyError | undefined>(
    run?.pending && run.budgetBlocked ? { error: 'budget' } : undefined,
  );
  const budgetBlocked = error?.error === 'budget';
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const live = r ? isLive(r) : online;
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
      : spyModels.map((m) => m.short)
    : ['Jade', 'Ace', 'Ruby', 'Ash', 'Nova'];
  const mask = useIdentity('undercover:' + draw, opponents, lang, {
    local: !live,
    offset: 1,
    pick: null,
    assignment: run?.assignment,
    legacy: !!run && !run.draw,
  });
  const players = [zh ? '你' : 'You', ...opponents.map((name, i) => (end ? name : mask.name(i + 1)))];
  // The server records each simultaneous batch by model ID. Show it in seat order instead.
  const signals =
    r && isLive(r)
      ? [...r.receipts].sort((a, b) => {
          const order = { speak: 0, ask: 1, debate: 2, reply: 3, vote: 4 };
          return (
            a.round - b.round ||
            order[a.kind] - order[b.kind] ||
            mask.order.indexOf(a.seat) - mask.order.indexOf(b.seat)
          );
        })
      : [];
  const hidden = mask.blind && !end;
  const roles = zh ? ['平民', '卧底'] : ['Citizen', 'Spy'];
  const job = (s: GameState, i: number) => roles[Number(i === s.spy)];
  const pending = run?.pending;
  async function deal() {
    if (busy) return;
    fail(undefined);
    if (!online) {
      start({
        draw,
        state: startSpy(pair, shuffled([0, 1, 2, 3, 4, 5])[0], Math.random() < 0.5 ? 0 : 1),
      });
      return;
    }
    setBusy('start');
    const res = await tableRequest(
      { kind: 'start', lang, quick },
      spyModels.map((m) => m.id),
    );
    if (!active.current) return;
    setBusy(null);
    if ('error' in res) fail(res);
    else start({ state: res, draw, assignment: mask.assignment });
  }
  async function send(a: SpyAction) {
    if (busy || !run || !r) return;
    fail(undefined);
    if (!isLive(r)) {
      if (a.kind === 'speak') act(speak(r, a.clue));
      else if (a.kind === 'next') act(nextRound(r));
      else if (a.kind === 'ask' || a.kind === 'vote') act(a.kind === 'ask' ? ask(r, a.seat) : vote(r, a.seat));
      return;
    }
    setBusy(a.kind);
    update({ ...run, pending: a });
    const res = await tableRequest({ kind: 'act', id: r.id, revision: r.revision, action: a }, r.modelIds);
    if (!active.current) return;
    setBusy(null);
    if ('error' in res) {
      if (res.error === 'budget') update({ ...run, pending: a, budgetBlocked: true });
      if (res.error === 'invalidMessage' || res.error === 'invalidClue') update({ ...run, pending: undefined });
      fail(res);
      return;
    }
    act(res, a.kind === 'reply' && a.text === '');
  }
  const waitText =
    busy === 'vote'
      ? zh
        ? '模型正在独立投票…'
        : 'Collecting secret ballots…'
      : busy === 'debate'
        ? zh
          ? '大家正在提出质疑…'
          : 'Collecting suspicions…'
        : busy === 'reply'
          ? zh
            ? '正在回应…'
            : 'Waiting for replies…'
          : busy === 'ask'
            ? zh
              ? '对方正在回应追问…'
              : 'Waiting for the reply…'
            : busy === 'speak'
              ? zh
                ? '模型正在写线索…'
                : 'Models are writing clues…'
              : zh
                ? '正在准备 AI 词对…'
                : 'Preparing the AI word pair…';
  function act(next: GameState, keepDraft = false) {
    if (!run) return;
    if (next.phase !== 'vote') mark(-1);
    if (!keepDraft) type('');
    update({ ...run, state: next, pending: undefined, budgetBlocked: undefined });
    if (next.phase !== 'won' && next.phase !== 'lost') beep(650);
  }
  // A final vote immediately settles the round, including saved games from the previous reveal screen.
  const settled = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!run || settled.current === run.id) return;
    const next = run.state;
    if (next.phase !== 'won' && next.phase !== 'lost') return;
    settled.current = run.id;
    if (isLive(next)) recordUndercover(next);
    const spy = next.spy === 0 ? label('You', '你') : label(opponents[next.spy - 1], opponents[next.spy - 1]);
    const prefix = isLive(next) ? service + ' · ' : '';
    setEnd({
      state: next,
      delta: finish(
        next.phase === 'won' ? run.stake : -run.stake,
        card(next, 0),
        label(prefix + 'Spy · ' + spy.en, prefix + '卧底 · ' + spy.zh),
      ),
    });
  }, [run, finish, opponents, service]);
  const ready = !busy && !pending;

  const currentDebate = r && isLive(r) ? r.debate?.filter((line) => line.round === r.round) : undefined;
  const hasOpening = !!currentDebate?.length;
  const repliesLeft = repliesPerRound - (currentDebate?.filter((line) => line.seat === 0).length ?? 0);
  const opening = r && isLive(r) && r.phase === 'vote' && currentDebate && !hasOpening ? r.id + '/' + r.revision : null;
  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!opening || !ready || requested.current === opening) return;
    requested.current = opening;
    void send({ kind: 'debate' });
  }, [opening, ready]);
  const voting = r?.phase === 'vote' && ready && !opening;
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
        : opening
          ? zh
            ? '自由辩论'
            : 'Open debate'
          : voting && hasOpening && repliesLeft > 0
            ? zh
              ? '质疑、辩护或投票'
              : 'Debate or vote'
            : voting
              ? zh
                ? '点选一名嫌疑人'
                : 'Pick a suspect'
              : r
                ? players[r.out] + (zh ? ' 出局' : r.out === 0 ? ' are out' : ' is out')
                : zh
                  ? '谁拿了不同的词？'
                  : 'Who has the odd word?';
  return (
    <div className={'ac-salon' + (live ? ' ac-live' : '')}>
      {!r && !busy && <IdentityBar mask={mask} onChange={() => fail(undefined)} />}
      <div className="ac-row ac-hud">
        <h2>{action}</h2>
        <span className="ac-flag">{live ? service + (zh ? ' · 实时' : ' · Live') : zh ? '本地练习' : 'Local'}</span>
        {r && (
          <b>
            {zh ? '第 ' : 'Round '}
            {r.round}/{opponents.length === 3 ? 2 : 3}
          </b>
        )}
      </div>
      <div className={'ac-seats' + (opponents.length !== 4 ? ' quick' : '')}>
        {[...mask.order, 0].map((i) => {
          const portrait = i === 0 ? 0 : mask.color(i) + 1;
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
                <Portrait seat={portrait} />
                <strong style={{ color: colors[portrait] }}>{players[i]}</strong>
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
                        {hidden && i > 0 ? mask.scrub(line[lang]) : line[lang]}
                      </span>
                    ))}
                    {!lines.length ? '…' : ''}
                    {busy &&
                      i > 0 &&
                      !out &&
                      (busy === 'vote' ||
                        busy === 'speak' ||
                        busy === 'debate' ||
                        (busy === 'reply' && pending?.kind === 'reply' && (!pending.seat || pending.seat === i)) ||
                        (busy === 'ask' && pending && 'seat' in pending && pending.seat === i)) && (
                        <small className="ac-thinking">
                          {busy === 'vote' ? (zh ? '投票中' : 'Voting') : zh ? '发言中' : 'Writing'}
                        </small>
                      )}
                  </span>
                  {r.votes[i] >= 0 && (
                    <em>
                      {zh ? '投给 ' : 'Voted for '}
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
              {hedraEnabled && (
                <button
                  disabled={!!busy}
                  aria-pressed={source === 'hedra'}
                  onClick={() => {
                    chooseSource('hedra');
                    fail(undefined);
                  }}
                >
                  {zh ? 'Hedra · 付费' : 'Hedra · Paid'}
                </button>
              )}
              <button
                disabled={!!busy}
                aria-pressed={!online}
                onClick={() => {
                  chooseSource('local');
                  fail(undefined);
                }}
              >
                {zh ? '本地练习' : 'Local practice'}
              </button>
            </div>
            {live && (
              <div className="ac-row">
                {[3, 4, 5, 6].map((n) => (
                  <button
                    key={n}
                    aria-pressed={spyModels.length === n}
                    disabled={!!busy}
                    onClick={() => {
                      if (n === spyModels.length) return;
                      setSpyModels([...new Set([...spyModels, ...hedraSpyModels, ...hedraModels])].slice(0, n));
                      fail(undefined);
                    }}
                  >
                    {zh ? (n === 3 ? '快速 · ' : '') + n + ' 模型' : (n === 3 ? 'Quick · ' : '') + n + ' models'}
                  </button>
                ))}
                {!busy && (
                  <ModelPicker
                    game="undercover"
                    mode="play"
                    zh={zh}
                    models={spyModels}
                    onChange={(next) => {
                      setSpyModels(next);
                      fail(undefined);
                    }}
                  />
                )}
              </div>
            )}
            <p>
              {live
                ? zh
                  ? `没人知道自己的阵营。只有一人拿到不同的词。亮线索后自由辩论，再投票。${service} 模型会看到发言，请勿输入隐私信息。`
                  : `One word is different. Nobody knows their role. Give clues, debate and vote. ${service} models see your messages. Keep personal details out.`
                : zh
                  ? '内置题库，五名本地对手，无需联网。'
                  : 'Play offline with five bots and a built-in word list.'}
            </p>
            {live && !budgetBlocked && <strong>{paidNotice(zh)}</strong>}
            {!busy && budgetBlocked ? (
              <>
                <p role="alert">
                  {guardMessages.budget[zh ? 1 : 0]}
                  {zh ? '未扣筹码。' : ' No chips charged.'}
                </p>
                <div className="ac-row">
                  <button
                    className="ac-go"
                    onClick={() => {
                      chooseSource('local');
                      fail(undefined);
                    }}
                  >
                    {zh ? '切换到本地练习' : 'Switch to local practice'}
                  </button>
                </div>
              </>
            ) : (
              !busy && bet(remaining ? remaining + ' s' : zh ? '领取密词' : 'Deal words', deal, remaining === 0)
            )}
            {!busy && (
              <a className="ac-lab-entry" href="#clues">
                {flaskIcon}
                {zh ? '实验室 · 复盘上局' : 'Lab · Review last game'}
              </a>
            )}
          </>
        ) : (
          <>
            {!end && (
              <div className="ac-secret">
                {zh ? '你的词' : 'Your word'} · {card(r, 0)[lang]}
                <small>{zh ? '阵营保密，结算揭晓' : 'Roles stay hidden until the end'}</small>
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
            {live && ready && r.phase === 'speak' && (
              <small className="ac-sealed">
                {zh
                  ? '独立写线索，一起亮出。座号随机，不标注真人。'
                  : 'Write independently. Clues appear together. Random seat numbers hide who is human.'}
              </small>
            )}
            {r && isLive(r) && (
              <Debate
                state={r}
                players={players}
                mask={mask}
                revealed={!!end}
                selected={suspect}
                select={voting ? mark : undefined}
              />
            )}
            {voting && live && hasOpening && (
              <div className="ac-dialogue">
                {repliesLeft > 0 && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (input.trim().length >= 2)
                        send({ kind: 'reply', seat: Math.max(0, suspect), text: input.trim() });
                    }}
                  >
                    <div className="ac-audience">
                      <button type="button" onClick={() => mark(-1)} aria-pressed={suspect < 1}>
                        {zh ? '全桌' : 'Everyone'}
                      </button>
                      {mask.order
                        .filter((i) => r?.alive.includes(i))
                        .map((i) => (
                          <button key={i} type="button" aria-pressed={suspect === i} onClick={() => mark(i)}>
                            {players[i]}
                          </button>
                        ))}
                    </div>
                    <div className="ac-composer">
                      <input
                        aria-label={zh ? '辩论发言' : 'Debate message'}
                        maxLength={96}
                        value={input}
                        onChange={(e) => type(e.target.value)}
                        placeholder={
                          suspect > 0
                            ? (zh ? '追问或回应 ' : 'Challenge or answer ') + players[suspect]
                            : zh
                              ? '向全桌辩护或提出质疑'
                              : 'Make your case to everyone'
                        }
                      />
                      <button disabled={input.trim().length < 2}>{zh ? '发送' : 'Send'}</button>
                    </div>
                  </form>
                )}
                <div className="ac-row">
                  <small>
                    {repliesLeft > 0
                      ? zh
                        ? '本轮还能发言 ' + repliesLeft + ' 次'
                        : repliesLeft === 1
                          ? '1 message left'
                          : repliesLeft + ' messages left'
                      : zh
                        ? '本轮发言已用完，点选嫌疑人'
                        : 'No messages left. Pick a suspect.'}
                  </small>
                  {isLive(r) && r.listenedRound !== r.round && (
                    <button onClick={() => send({ kind: 'reply', seat: 0, text: '' })}>
                      {zh ? '听他们辩一轮' : 'Let them debate'}
                    </button>
                  )}
                  <button
                    className="ac-go"
                    disabled={suspect < 1}
                    onClick={() => send({ kind: 'vote', seat: suspect })}
                  >
                    {zh ? '投票' : 'Vote'} {suspect > 0 ? players[suspect] : ''}
                  </button>
                </div>
              </div>
            )}
            {voting && !hasOpening && (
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
            {end && <IdentityReveal mask={mask} />}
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
            {end && (
              <>
                <div className="ac-row">
                  {isLive(r) && r.ballots?.length ? (
                    <button className="ac-lab-entry" onClick={() => setReviewError(!openReview(r))}>
                      {flaskIcon}
                      {zh ? '在实验室复盘本局' : 'Review this game in Lab'}
                    </button>
                  ) : null}
                  {isLive(r) && <HallLink zh={zh} model={r.receipts.find((v) => v.seat === r.spy)?.model} />}
                </div>
                {isLive(r) && !!r.ballots?.length && (
                  <small>
                    {zh
                      ? '打开复盘后，本标签页仅保留最后一局的词、线索和 AI 选票。'
                      : 'Opening a review keeps the latest words, clues and AI votes in this tab only.'}
                  </small>
                )}
                {reviewError && (
                  <p role="alert">{zh ? '本标签页无法保存复盘。' : 'Could not save the review in this tab.'}</p>
                )}
              </>
            )}
          </>
        )}
        {busy && (
          <div className="ac-thinking" role="status">
            {waitText}
          </div>
        )}
        {error && (r || !budgetBlocked) && <p role="alert">{problemText(error, zh, mask, service)}</p>}
        {pending && !busy && (
          <div className="ac-row">
            {live && !budgetBlocked && <small>{paidNotice(zh)}</small>}
            {!error && <span>{zh ? '有一步尚未确认' : 'One action pending'}</span>}
            {error?.error !== 'expired' && !budgetBlocked && (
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
        {r && isLive(r) && (
          <BallotNotes key={r.ballots?.length} state={r} players={players} mask={mask} revealed={!!end} />
        )}
        <small>
          {zh
            ? '平民要活着揪出卧底，快速局 2 轮，其他局 3 轮。最高票出局，平票优先采用你的选择，其余抽签。胜负各一倍。'
            : 'Catch the spy or stay hidden for 2 rounds in Quick, 3 otherwise. Whoever gets the most votes is out. Your vote breaks ties when possible, then a random draw. Pays 1 to 1.'}
        </small>
        {r && isLive(r) && r.receipts.length > 0 && (
          <details>
            <summary>
              {service + (zh ? ' 实时记录' : ' activity')} · {r.receipts.length}
            </summary>
            {end && r.author && (
              <p>
                {zh ? '出题' : 'Author'} · {r.author.model} · {r.author.ms} {zh ? 'ms/批' : 'ms/batch'}
              </p>
            )}
            {signals.map((e, index) => (
              <p key={[e.round, e.seat, e.kind, index].join('-')}>
                {e.round} · {hidden ? players[e.seat] : e.model} ·{' '}
                {zh ? { speak: '发言', ask: '追问', debate: '质疑', reply: '回应', vote: '投票' }[e.kind] : e.kind} ·{' '}
                {e.ms} ms
              </p>
            ))}
          </details>
        )}
      </section>
    </div>
  );
}
