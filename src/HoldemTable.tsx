import { HallLink } from './HallLink';
import { recordLiveMatch } from './liveStats';
import { ClubUnavailable } from './ClubUnavailable';
import { IdentityBar, IdentityReveal } from './identity';
import { pokerResults, usePokerSeats } from './pokerSeats';
import { SeatHint } from './SeatHint';
import { useState, useRef, useEffect } from 'react';
import { Fan } from './BlackjackTable';
import { Modes } from './Modes';
import type { Lang } from './lab';
import { usePurse } from './parlor';
import { beep } from './tableFx';
import { legal, type Action } from './holdemGame';
import { rank } from './holdem';
import {
  advance,
  deal,
  fresh,
  net,
  type HandRun,
  applyHedra,
  dealHedra,
  holdemModel,
  holdemEntrants,
  holdemView,
  prepareNextHand,
  canContinue,
  cancelHand,
  openingStacks,
  winningSeats,
  seatPosition,
  restoreHand,
} from './holdemRun';
import { hedraEnabled, hedraError, requestMove } from './hedraGames';
import { beginTrial, isTrial } from './hostedAccess';
import { ModelPicker, useLineup } from './ModelPicker';
import './holdem.css';

function resume(key: string, watch: boolean, modelCount: number): HandRun {
  try {
    const saved = restoreHand(JSON.parse(sessionStorage.getItem(key) ?? 'null'), watch);
    if (saved) return saved;
  } catch {}
  const run = fresh();
  return watch && hedraEnabled ? { ...run, button: Math.floor(Math.random() * modelCount) } : run;
}
const sign = (n: number) => (n > 0 ? '+' + n : String(n));
const pct = (x: number) => Math.round(x * 100) + '%';
export function HoldemTable({ lang, toggle, watch }: { lang: Lang; toggle: () => void; watch: boolean }) {
  const storage = 'ai-casino:holdem-v1-' + watch;
  const [entrants, chooseEntrants] = useLineup(watch ? 'pokerRace' : 'holdem');
  const [run, setRun] = useState(() => resume(storage, watch, entrants.length));
  const [size, resize] = useState(0);
  const { chips, settlePoker, history, refill } = usePurse();
  const help = useRef<HTMLDialogElement>(null),
    review = useRef<HTMLDialogElement>(null);
  const [active, enable] = useState(false);
  const [issue, fail] = useState<unknown>(null);
  const ticket = run.receipt ?? history.find((t) => t.id === run.key);
  const g = run.game;
  const locked = !!(g || run.stacks || ticket);
  const live = locked ? run.source === 'hedra' : hedraEnabled && (watch || run.source !== 'classic');
  const handNo = run.handNo ?? 1;
  const trial = isTrial();
  const lineup = locked ? holdemEntrants(run) : entrants;
  const done = g?.street === 'done';
  const picking = watch && !ticket && !run.game;
  const actor = g?.actor ?? -1;
  const { mask, profiles, names, name, style, opponents } = usePokerSeats(
    run.key,
    lang,
    watch,
    run.pick,
    locked,
    done || handNo > 1,
    run.profiles,
    live,
    lineup,
    run.assignment,
  );
  const { moves, call, minRaise, maxRaise } = g ? legal(g) : { moves: [], call: 0, minRaise: 0, maxRaise: 0 };
  const target = Math.min(maxRaise, Math.max(minRaise, size));
  const stake = ticket?.stake ?? Math.min(run.stake ?? 20, chips >= 50 ? 50 : chips >= 20 ? 20 : 10);
  const buy = run.buy || (watch ? 200 : Math.min(200, chips));
  const choosing = !run.game && !ticket;
  const between = (choosing && !!run.stacks) || !!run.receipt;
  const stacks = g ? openingStacks(g) : (run.stacks ?? names.map(() => buy));
  const playerCount = stacks.filter((n) => n > 0).length;
  const multiple = playerCount - 1;
  const available = !live || hedraEnabled;
  const enough = !watch && run.stacks ? stacks[0] > 0 && chips >= stacks[0] : chips >= 10;
  const cannotSettle = watch && done && !ticket && chips < (run.stake ?? 0);
  const continuing = done && canContinue(run, chips) && available;
  const pending = live && !!g && !done && (watch || actor > 0);
  const t = (a: string, b: string) => (lang === 'zh' ? b : a);
  const hedraLabel = trial ? t('Hedra · Trial', 'Hedra · 体验') : t('Hedra · Paid', 'Hedra · 付费');
  const streets: Record<string, string> = {
    preflop: t('Preflop', '翻牌前'),
    flop: t('Flop', '翻牌'),
    turn: t('Turn', '转牌'),
    river: t('River', '河牌'),
    done: t('Result', '结算'),
  };
  const actions: Record<string, string> = {
    bb: t('Big blind', '大盲'),
    sb: t('Small blind', '小盲'),
    check: t('Check', '过牌'),
    call: t('Call', '跟注'),
    fold: t('Fold', '弃牌'),
    raise: t('Raise to', '加至'),
    allin: t('All in', '全下'),
  };
  const categories =
    lang === 'zh'
      ? ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']
      : ['High card', 'Pair', 'Two pair', 'Trips', 'Straight', 'Flush', 'Full house', 'Quads', 'Straight flush'];
  const profits = done ? net(g) : [];
  const leaders = done ? winningSeats(g) : [];
  const winners = leaders.map(name).join(' + ');
  const results =
    live && done && run.comments?.some(Boolean) ? pokerResults(watch, profiles, lineup, leaders, stacks) : undefined;
  const left = g?.seats.flatMap((s, i) => (s.stack > 0 ? [i] : [])) ?? [];
  const endMessage = cannotSettle
    ? t('Wallet changed. No bet settled.', '余额已变动，本手未结算。')
    : !done || !run.receipt
      ? ''
      : left.length === 1
        ? name(left[0]) + t(' wins the table', ' 赢下整桌')
        : !watch && !g.seats[0].stack
          ? t('You are out. Start a new table.', '你的筹码已用完，可另开新桌。')
          : !available
            ? t('Hedra is unavailable.', 'Hedra 不可用。')
            : !continuing
              ? t('Not enough chips to continue.', '余额不足，无法续局。')
              : '';
  const describe = (j: number) => {
    const r = g!.log[j];
    const n =
      r.action === 'raise'
        ? g!.log.slice(0, j + 1).reduce((s, a) => (a.street === r.street && a.seat === r.seat ? s + a.amount : s), 0)
        : r.amount;
    return name(r.seat) + ' · ' + actions[r.action] + (n ? ' ' + n : '');
  };
  useEffect(() => {
    try {
      sessionStorage.setItem(storage, JSON.stringify(run));
    } catch {}
  }, [run, storage]);
  useEffect(() => {
    if (run.receipt || run.game?.street !== 'done' || cannotSettle) return;
    const receipt =
      ticket ??
      settlePoker(run.key, names, net(run.game), watch ? run.stake! : run.buy, watch ? run.pick : undefined, {
        kind: 'holdem',
        stacks: openingStacks(run.game),
      });
    if (!receipt) return;
    if (results) recordLiveMatch({ id: run.key, game: 'holdem', mode: watch ? 'pick' : 'play', results });
    setRun({ ...run, receipt });
  }, [watch, run, ticket, settlePoker, names, results, cannotSettle]);
  useEffect(() => {
    if (live || watch || actor <= 0) return;
    const timer = setTimeout(() => {
      beep(400, 480);
      setRun(advance(run));
    }, 1020);
    return () => clearTimeout(timer);
  }, [live, actor, run, watch]);
  // Never resume paid calls automatically on refresh or on a failed turn.
  useEffect(() => {
    if (!pending || !active || !hedraEnabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const model = holdemModel(run);
        const entrant = holdemEntrants(run)[model];
        if (!entrant || entrant.short !== run.game!.seats[run.game!.actor].name) throw Error('invalid');
        const reply = await requestMove('holdem', model, holdemView(run.game!), signal, entrant.id);
        if (signal.aborted) return;
        const next = applyHedra(run, reply, entrant.id);
        setRun(next);
        beep(400, 480);
      } catch (e) {
        if (!signal.aborted) {
          fail(e);
          enable(false);
        }
      }
    }, 320);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, pending, run]);
  function ready(next: HandRun) {
    enable(false);
    fail(null);
    resize(0);
    setRun(next);
  }
  function newTable() {
    ready(fresh(run));
  }
  function leave() {
    if (!between) return;
    try {
      sessionStorage.removeItem(storage);
    } catch {
      /* Already settled, no wallet changes. */
    }
  }
  function startHand(prepared: HandRun) {
    if (!available || (live && !beginTrial('holdem', prepared.key.slice('holdem-'.length)))) return;
    const base = { ...prepared, assignment: prepared.assignment ?? mask.assignment };
    const next = live
      ? dealHedra(base, chips, names, profiles, watch ? stake : undefined, lineup)
      : deal({ ...base, source: 'classic' }, chips, profiles);
    fail(null);
    resize(0);
    setRun(next);
    enable(live);
    beep(440, 600);
  }
  function start() {
    if (!choosing || !enough || (watch && (run.pick === undefined || !stacks[run.pick] || stake > chips))) return;
    startHand(run);
  }
  function nextHand() {
    if (!continuing) return;
    const next = prepareNextHand({ ...run, assignment: run.assignment ?? mask.assignment });
    if (watch) ready(next);
    else startHand(next);
  }
  function move(action: Action) {
    setRun(advance(run, action, target));
    resize(0);
    beep(455);
  }
  const seat = (i: number) => {
    const s = g?.seats[i];
    const out = locked && stacks[i] === 0;
    const busted = done && s?.stack === 0;
    const show = s && !out && (watch || !i || (done && !s.folded && g.seats.filter((x) => !x.folded).length > 1));
    const label = show && g.board.length >= 3 && !s.folded ? categories[rank([...s.hole, ...g.board]).category] : '';
    const position = out || !stacks[i] ? '' : seatPosition(stacks, g?.button ?? run.button, i);
    const active = !!g && !picking && actor === i;
    const chosen = watch && run.pick === i;
    const cls =
      'ht-seat' +
      (active ? ' active' : '') +
      (out ? ' eliminated' : s?.folded ? ' folded' : '') +
      (chosen ? ' chosen' : '') +
      (leaders.includes(i) ? ' won' : '');
    const last = g?.log.map((v) => v.seat).lastIndexOf(i) ?? -1;
    const bot = run.notes[last - 2];
    const comment = done && last >= 2 ? run.comments?.[last - 2]?.[lang] : undefined;
    const content = (
      <>
        {!out && (watch || i > 0) && (
          <SeatHint
            lang={lang}
            name={name(i)}
            action={last >= 0 ? describe(last) : t('Waiting', '尚未行动')}
            model={!!comment}
            note={
              comment ??
              (position
                ? (
                    {
                      D: t('Dealer · ', '庄位 · '),
                      'D/SB': t('Dealer and small blind · ', '庄位兼小盲 · '),
                      SB: t('Small blind · ', '小盲 · '),
                      BB: t('Big blind · ', '大盲 · '),
                    } as Record<string, string>
                  )[position]
                : '') +
                (done && bot
                  ? t('Estimated equity ', '模拟权益 ') +
                    pct(bot.equity) +
                    t(' · Call threshold ', ' · 跟注门槛 ') +
                    pct(bot.price)
                  : g
                    ? t('In pot ', '累计已投 ') + s!.paid + t(' · Stack ', ' · 筹码 ') + s!.stack
                    : live
                      ? t('Hedra · private hand', 'Hedra · 独立底牌')
                      : t('Local strategy · ', '本地策略 · ') + style(i))
            }
          />
        )}
        {out ? (
          <span className="ht-out" aria-hidden="true">
            ×
          </span>
        ) : (
          <Fan id={run.key + '-' + i} seat={0} lang={lang} cards={show ? s.hole : [null, null]} label={name(i)} />
        )}
        <span className="bj-ribbon">
          {position && <i>{position}</i>}
          {name(i)} <strong>{s?.stack ?? stacks[i]}</strong>
        </span>
        <span className="ht-detail">
          {done && !out && <b className={profits[i] > 0 ? 'gain' : profits[i] < 0 ? 'loss' : ''}>{sign(profits[i])}</b>}
          {out || busted
            ? t('Out', '出局')
            : s?.folded
              ? t('Folded', '已弃牌')
              : label ||
                (done && leaders.includes(i) ? t('Top', '本手领先') : '') ||
                (picking
                  ? chosen
                    ? t('Your pick', '已选中')
                    : t('Pick', '选我')
                  : s
                    ? s.stack === 0 && !done
                      ? actions.allin
                      : t('In ', '已投 ') + s.paid
                    : style(i))}
        </span>
      </>
    );
    return picking ? (
      <button
        className={cls}
        key={i}
        aria-pressed={chosen}
        disabled={out}
        onClick={() => {
          setRun({ ...run, pick: i });
          beep(535);
        }}
      >
        {content}
      </button>
    ) : (
      <div className={cls} key={i} tabIndex={watch || i > 0 ? 0 : undefined}>
        {content}
      </div>
    );
  };
  const message = done
    ? (winners === name(0) && !watch ? '' : t('Top · ', '本手领先 · ') + winners + ' · ') +
      t('You ', '你 ') +
      (ticket ? sign(ticket.delta) : watch ? '…' : sign(profits[0]))
    : picking
      ? run.pick === undefined
        ? t('Who will win the most?', '谁能赢最多筹码？')
        : t('Backing ', '押 ') + name(run.pick) + ' · ' + sign(multiple * stake)
      : !g
        ? locked
          ? t('Blinds 5 / 10 · Same table', '盲注 5 / 10 · 原桌继续')
          : t('Blinds 5 / 10 · Stack ', '盲注 5 / 10 · 每人 ') + buy
        : watch || g.log.length > 2
          ? describe(g.log.length - 1)
          : t('Blinds posted', '盲注已下');
  if (watch && !g && !hedraEnabled) return <ClubUnavailable game="holdem" lang={lang} toggle={toggle} />;
  return (
    <main className="pt bj hold" lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a href="#lobby" className="pt-lobby" onClick={leave}>
        ‹ {between ? t('Leave', '离桌') : t('Lobby', '大厅')}
      </a>
      <button className="pt-lang" onClick={toggle}>
        {t('中文', 'English')}
      </button>
      <Modes game="holdem" lang={lang} watch={watch} />
      <div className="pt-wallet">
        <i className="pt-coin" />
        {chips.toLocaleString('en-US')}
      </div>
      <button className="bj-rules" aria-label={t('Rules', '规则')} onClick={() => help.current?.showModal()}>
        ? <span>{t('Rules', '规则')}</span>
      </button>
      <section className={opponents.length > 3 ? 'ht-room ht-wide' : 'ht-room'} data-opponents={opponents.length}>
        <div className={watch ? 'ht-heading' : 'ht-heading local'}>
          {!locked && (
            <IdentityBar
              mask={mask}
              onChange={() => {
                if (watch) setRun({ ...run, pick: undefined });
              }}
            />
          )}
          {locked && (
            <div className="ht-round">
              {t('Hand ' + handNo, '第 ' + handNo + ' 手')}{' '}
              <span>
                · {playerCount}
                {t(' players', ' 人')}
              </span>
            </div>
          )}
          {!locked && !watch && hedraEnabled ? (
            <div className="ht-provider" role="group" aria-label={t('AI source', 'AI 来源')}>
              {[true, false].map((paid) => (
                <button
                  key={String(paid)}
                  aria-pressed={live === paid}
                  onClick={() => {
                    if (paid !== live)
                      setRun({
                        ...run,
                        key: 'holdem-' + crypto.randomUUID(),
                        source: paid ? 'hedra' : 'classic',
                        pick: undefined,
                      });
                  }}
                >
                  {paid ? hedraLabel : t('Local bots', '本地 AI')}
                </button>
              ))}
            </div>
          ) : (
            <div className="ht-source">{live ? hedraLabel : t('Local bots · No limit', '本地 AI · 无限注')}</div>
          )}
          {live && !locked && (
            <ModelPicker
              game="holdem"
              mode={watch ? 'pick' : 'play'}
              zh={lang === 'zh'}
              models={entrants}
              onChange={(next) => {
                chooseEntrants(next);
                setRun({
                  ...run,
                  key: 'holdem-' + crypto.randomUUID(),
                  button: Math.floor(Math.random() * (next.length + (watch ? 0 : 1))),
                  pick: undefined,
                });
              }}
            />
          )}
          {locked && (choosing || continuing) && (
            <button type="button" className="ht-new" onClick={newTable}>
              {t('New table', '新桌')}
            </button>
          )}
          {live && choosing && (
            <div className="ht-fees">
              <span>
                {trial
                  ? t('One trial per hand, including all AI moves.', '每手计 1 局体验，包含所有 AI 行动。')
                  : t(
                      'Each AI turn and retry uses prepaid Hedra credit.',
                      '每个 AI 回合和重试都会消耗 Hedra 预付余额。',
                    )}
              </span>
            </div>
          )}
        </div>
        <div className="ht-rivals">{opponents.map(seat)}</div>
        <div className="ht-pot">
          <span>{g ? streets[g.street] : 'TEXAS HOLD’EM'}</span>
          {!locked && live && (
            <span>
              {' '}
              · {names.length}
              {t(' players', ' 人')}
            </span>
          )}{' '}
          <b>
            {t('Pot', '底池')} {g?.pot ?? 0}
          </b>
        </div>
        <div className="ht-board">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i}>
              {g?.board[i] && (
                <Fan
                  id={run.key + '-board-' + i}
                  seat={0}
                  lang={lang}
                  cards={[g.board[i]]}
                  label={t('Board', '公共牌')}
                />
              )}
            </div>
          ))}
        </div>
        <div className="ht-player">
          {!watch && seat(0)}
          <div role="status" className="ht-announcement">
            <strong>{message}</strong>
            {g && !picking && !done && (
              <span>{!watch && actor === 0 ? t('Your turn', '轮到你了') : name(actor) + t(' to act', ' 行动')}</span>
            )}
            {done && endMessage && <span>{endMessage}</span>}
            {done && continuing && <span>{t('Stacks carry over · Button moves', '筹码延续 · 庄位轮换')}</span>}
            {watch && (!done || !endMessage) && (
              <span>
                {!picking
                  ? t('Your pick · ', '你押了 ') + name(run.pick!) + ' · ' + stake
                  : playerCount === 2
                    ? t('Heads-up · Even money', '单挑 · 独赢净赚一倍')
                    : t(`Sole winner pays ${multiple} to 1`, `押中独赢净赚 ${multiple} 倍`)}
              </span>
            )}
          </div>
        </div>
        {done && handNo === 1 && <IdentityReveal mask={mask} />}
        {pending && !active && (
          <div className="ht-source" role="status">
            {!hedraEnabled
              ? t('Hedra is unavailable.', 'Hedra 不可用。')
              : issue
                ? hedraError(issue, lang === 'zh')
                : trial
                  ? t('Hand paused.', '牌局已暂停。')
                  : t('Paid hand paused.', '付费牌局已暂停。')}
          </div>
        )}
        <div className="ht-controls">
          {done ? (
            <>
              {ticket && results && (
                <HallLink zh={lang === 'zh'} model={results.find((r) => r.outcome === 'win')?.model} />
              )}
              <button className="bj-review" onClick={() => review.current?.showModal()}>
                {t('Decisions', '决策解读')}
              </button>
              {continuing ? (
                <button key="continue" className="pt-primary" onClick={nextHand}>
                  {live && !watch && !trial ? t('Next hand · Paid', '下一手 · 付费') : t('Next hand', '下一手')}
                </button>
              ) : (
                <button key="restart" className="pt-primary" disabled={!ticket && !cannotSettle} onClick={newTable}>
                  {t('New table', '新桌')}
                </button>
              )}
            </>
          ) : choosing && !available ? (
            <span>
              {t(
                'Hedra is unavailable. Start a new table to practice locally.',
                'Hedra 不可用，可开新桌与本地 AI 练习。',
              )}
            </span>
          ) : choosing && !enough && chips >= 10 ? (
            <span>{t('Not enough chips to restore this stack.', '余额不足，无法恢复本桌筹码。')}</span>
          ) : choosing && !enough ? (
            <button className="pt-primary" onClick={refill}>
              {t('Refill', '补充筹码')}
            </button>
          ) : picking ? (
            <>
              {[10, 20, 50].map((n) => (
                <button
                  key={n}
                  className={'pt-chip ' + (stake === n ? 'chosen' : '')}
                  aria-label={t('Stake ', '下注 ') + n}
                  data-value={n}
                  disabled={chips < n}
                  aria-pressed={stake === n}
                  onClick={() => setRun({ ...run, stake: n })}
                />
              ))}
              <button className="pt-primary" onClick={start} disabled={run.pick === undefined || !stacks[run.pick]}>
                {trial ? t('Lock pick', '确认下注') : t('Bet · Paid', '付费开局')}
              </button>
            </>
          ) : !g ? (
            <button className="pt-primary" onClick={start}>
              {live && !trial ? t('Deal · Paid', '付费发牌') : t('Deal', '发牌')}
            </button>
          ) : pending ? (
            <>
              {active ? (
                <span>{t('Waiting for ', '等待 ') + name(actor)} …</span>
              ) : (
                hedraEnabled && (
                  <button
                    className="pt-primary"
                    onClick={() => {
                      if (!issue && !beginTrial('holdem', run.key.slice('holdem-'.length))) return;
                      fail(null);
                      enable(true);
                    }}
                  >
                    {trial
                      ? issue
                        ? t('Retry', '重试')
                        : t('Resume', '继续')
                      : issue
                        ? t('Retry · Paid', '付费重试')
                        : t('Resume · Paid', '付费继续')}
                  </button>
                )
              )}
              <button className="bj-review" onClick={() => ready(cancelHand(run))}>
                {t('Cancel hand', '取消本手')}
              </button>
            </>
          ) : actor === 0 ? (
            <>
              {maxRaise > 0 && (
                <input
                  type="range"
                  min={minRaise}
                  max={maxRaise}
                  value={target}
                  aria-label={actions.raise}
                  onChange={(e) => resize(Number(e.target.value))}
                />
              )}
              {moves
                .filter((m) => m !== 'allin' || call < g.seats[0].stack)
                .map((m) => (
                  <button key={m} className={'ht-move ' + m} onClick={() => move(m)}>
                    {actions[m]}
                    {m === 'call' ? ' ' + call : m === 'raise' ? ' ' + target : ''}
                  </button>
                ))}
            </>
          ) : (
            <span>{t('Waiting for ', '等待 ') + name(actor)} …</span>
          )}
        </div>
      </section>
      <dialog ref={help} className="pt-dialog">
        <button className="bj-close" onClick={() => help.current?.close()}>
          ×
        </button>
        <h2>{t('Texas Hold’em', '德州扑克')}</h2>
        <p>
          {t(
            'D is the dealer. SB and BB post 5 and 10. Make the best five-card hand with two private cards and five community cards, or make everyone else fold.',
            'D 为庄位，SB 小盲 5，BB 大盲 10。用两张底牌和五张公共牌组成最强的五张牌，或让其他人全部弃牌。',
          )}
        </p>
        <p>
          {t(
            'Each seat starts with up to 200 chips. The next hand keeps seats and stacks, rotates the dealer and skips players who busted. Heads-up, the dealer posts the small blind. Leave ends your table. New table resets seats and stacks. Your wallet keeps all settled results.',
            '每人起始最多 200 枚筹码。下一手保留座位和剩余筹码，庄位顺延，跳过已出局玩家。只剩两人时，庄位兼小盲。离桌结束本桌对局，新桌重新安排座位和起始筹码，钱包余额保留。',
          )}
        </p>
        <p>
          {watch
            ? t(
                'Pick the player who earns the most this hand. Re-pick each hand. A sole win earns one stake per other player dealt in this hand. Six players pay 5 to 1, heads-up pays 1 to 1. Backing a joint winner returns your stake. Only spectators see all hole cards.',
                '每手重新押冠军，按本手净收益排名。押中独赢，每多一位参加本手的对手就多赚一倍下注，六人局净赚五倍，单挑净赚一倍。押中并列冠军退还下注。只有观众能看全场底牌。',
              )
            : live
              ? t(
                  'Choose 3 to 6 Hedra opponents. Each sees its own cards and the public table. Raise to a total for this street. Your net chips settle when the hand ends.',
                  '可选 3 至 6 位 Hedra 对手，每位只看自己的底牌和牌桌公开信息。滑杆设置本轮加注后的总额，每手结束按个人净输赢结算。',
                )
              : t(
                  'Local bots estimate their chances against random hands. The slider sets your total bet for this street. Your balance reflects your net result each hand.',
                  '本地 AI 用随机模拟估算胜率。滑杆设置本轮加注后的总额，每手按个人净输赢结算。',
                )}
        </p>
        <p>
          {t(
            'Blind play reveals opponents after the first hand. Their names stay visible for the rest of the table. Open play shows names from the start.',
            '盲选模式在第一手结束时揭晓对手，续局会一直显示名字。明牌模式从开局就显示名字。',
          )}
        </p>
        {live && (
          <p>
            {trial
              ? t(
                  'Play and Pick share three free hands. Continuing with the same stacks starts a new hand.',
                  '亲自上桌和押冠军共用 3 局免费体验。带着原有筹码续局也算新的一手。',
                )
              : t(
                  'Each AI move and retry uses prepaid credit. Cancelling stops further turns without settling chips. Prior or in-flight requests may still cost credit.',
                  'AI 每步行动和重试消耗预付余额。取消只会停止后续行动，不结算筹码，已发出的请求仍可能计费。',
                )}
          </p>
        )}
        <p>{t('Virtual chips only. No cash value.', '仅限虚拟筹码，无现金价值。')}</p>
      </dialog>
      {done && (
        <dialog ref={review} className="pt-dialog ht-notes">
          <button className="bj-close" onClick={() => review.current?.close()}>
            ×
          </button>
          <h2>{t('Decisions', '决策解读')}</h2>
          <p>
            {live
              ? t(
                  'Short comments supplied by each model at play time. They may be wrong.',
                  '各模型出牌时提供的简短说明，可能有误。',
                )
              : t(
                  'Local estimates from 50 simulations. Equity is the expected pot share against random hands. Price is the call cost divided by the pot after calling.',
                  '本地 AI 每步模拟 50 次。权益是对随机手牌的预期底池份额，跟注门槛是跟注额占跟注后底池的比例。',
                )}
          </p>
          {g.log.slice(2).map((entry, i) => {
            const bot = run.notes[i];
            return (
              <p key={i}>
                <b>
                  {streets[entry.street]} · {describe(i + 2)}
                </b>
                <br />
                {live
                  ? run.comments?.[i]
                    ? (run.comments[i]?.[lang] ?? t('No public comment', '无公开说明')) +
                      ' · ' +
                      run.comments[i]?.ms +
                      ' ms'
                    : ''
                  : bot
                    ? t('Equity ', '权益 ') + pct(bot.equity) + t(' · Price ', ' · 跟注门槛 ') + pct(bot.price)
                    : ''}
              </p>
            );
          })}
        </dialog>
      )}
    </main>
  );
}
