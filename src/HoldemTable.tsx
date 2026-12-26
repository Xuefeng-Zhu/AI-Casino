import { usePlayback } from './Playback';
import { SeatHint } from './SeatHint';
import { useState, useRef, useEffect, useMemo } from 'react';
import { Fan } from './BlackjackTable';
import { Modes } from './Modes';
import type { Lang } from './lab';
import { usePurse } from './parlor';
import { beep } from './tableFx';
import { legal, type Action } from './holdemGame';
import { rank } from './holdem';
import { advance, deal, fresh, locals, models, net, replay, total, type HandRun } from './holdemRun';
import './holdem.css';

function resume(key: string, watch: boolean) {
  try {
    const r: HandRun = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (
      r?.key?.startsWith('holdem-') &&
      Array.isArray(r.notes) &&
      Number.isInteger(r.index) &&
      r.index >= 0 &&
      r.index < total &&
      (!r.game || (!watch && r.game.seats.length === 4 && r.game.log.length === r.notes.length + 2))
    )
      return r;
  } catch {}
  return fresh();
}
const sign = (n: number) => (n > 0 ? '+' + n : String(n));
const pct = (x: number) => Math.round(x * 100) + '%';
export function HoldemTable({ lang, toggle, watch }: { lang: Lang; toggle: () => void; watch: boolean }) {
  const storage = 'ai-casino:holdem-v1-' + watch;
  const [run, setRun] = useState(() => resume(storage, watch));
  const [step, setStep] = useState<number | null>(null);
  const [size, resize] = useState(0);
  const { chips, settlePoker, history, refill } = usePurse();
  const help = useRef<HTMLDialogElement>(null),
    review = useRef<HTMLDialogElement>(null);
  const film = useMemo(() => replay(run.index), [run.index]);
  const ticket = run.receipt ?? history.find((t) => t.id === run.key);
  const end = film.steps.length;
  const pos = ticket ? (step ?? end) : 0;
  const playback = usePlayback(lang, pos, end, setStep);
  const g = watch ? film.frames[pos] : run.game;
  const done = g?.street === 'done',
    running = watch && !!ticket && !done;
  const picking = watch && !ticket;
  const actor = g?.actor ?? -1;
  const names = watch ? models : locals;
  const { moves, call, minRaise, maxRaise } = g ? legal(g) : { moves: [], call: 0, minRaise: 0, maxRaise: 0 };
  const target = Math.min(maxRaise, Math.max(minRaise, size));
  const stake = ticket?.stake ?? Math.min(run.stake ?? 20, chips >= 50 ? 50 : chips >= 20 ? 20 : 10);
  const buy = run.buy || Math.min(200, chips);
  const t = (a: string, b: string) => (lang === 'zh' ? b : a);
  const name = (i: number) => (!watch && i === 0 ? t('You', '你') : names[i]);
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
  const top = Math.max(...profits);
  const winners = names.flatMap((_, i) => (profits[i] === top ? [name(i)] : [])).join(' + ');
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
    if (run.receipt) return;
    const receipt =
      ticket ?? (!watch && run.game?.street === 'done' ? settlePoker(run.key, locals, net(run.game), run.buy) : null);
    if (receipt) setRun({ ...run, receipt });
  }, [watch, run, ticket, settlePoker]);
  useEffect(() => {
    if (running && playback.paused) return;
    if (!running && (watch || actor <= 0)) return;
    const timer = setTimeout(
      () => {
        beep(400, 480);
        if (running) setStep(pos + 1);
        else setRun(advance(run));
      },
      running ? 1400 : 1020,
    );
    return () => clearTimeout(timer);
  }, [running, actor, run, watch, pos, end, playback.paused]);
  function lock() {
    if (!picking || run.pick === undefined || stake > chips) return;
    if (settlePoker(run.key, models, net(film.result), stake, run.pick)) {
      playback.start();
      beep(350, 510);
    }
  }
  function move(action: Action) {
    setRun(advance(run, action, target));
    resize(0);
    beep(455);
  }
  const seat = (i: number) => {
    const s = g?.seats[i];
    const show = s && (watch || !i || (done && !s.folded && g.seats.filter((x) => !x.folded).length > 1));
    const label = show && g.board.length >= 3 && !s.folded ? categories[rank([...s.hole, ...g.board]).category] : '';
    const button = (i - (g?.button ?? run.button) + names.length) % names.length;
    const position = ['D', 'SB', 'BB', ''][button];
    const active = !!g && !picking && actor === i;
    const chosen = watch && run.pick === i;
    const cls =
      'ht-seat' +
      (active ? ' active' : '') +
      (s?.folded ? ' folded' : '') +
      (chosen ? ' chosen' : '') +
      (done && profits[i] === top ? ' won' : '');
    const last = g?.log.map((v) => v.seat).lastIndexOf(i) ?? -1;
    const bot = run.notes[last - 2];
    const comment = done && watch && last >= 2 ? film.steps[last - 2][lang] : undefined;
    const content = (
      <>
        {(watch || i > 0) && (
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
                    : t('Local strategy · ', '本地策略 · ') +
                      [t('Player', '玩家'), t('Tight', '谨慎'), t('Balanced', '均衡'), t('Bold', '激进')][i])
            }
          />
        )}
        <Fan id={run.key + '-' + i} seat={0} lang={lang} cards={show ? s.hole : [null, null]} label={name(i)} />
        <span className="bj-ribbon">
          {position && <i>{position}</i>}
          {name(i)} <strong>{done ? sign(profits[i]) : (s?.stack ?? buy)}</strong>
        </span>
        <span className="ht-detail">
          {s?.folded
            ? t('Folded', '已弃牌')
            : label ||
              (picking
                ? chosen
                  ? t('Your pick', '已选中')
                  : t('Pick', '选我')
                : s
                  ? s.stack === 0 && !done
                    ? actions.allin
                    : t('In ', '已投 ') + s.paid
                  : [t('Player', '玩家'), t('Tight', '谨慎'), t('Balanced', '均衡'), t('Bold', '激进')][i])}
        </span>
      </>
    );
    return picking ? (
      <button
        className={cls}
        key={i}
        aria-pressed={chosen}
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
    ? (winners === name(0) && !watch ? '' : winners + ' · ') + t('You ', '你 ') + sign(ticket?.delta ?? profits[0])
    : picking
      ? run.pick === undefined
        ? t('Who will win the most?', '谁能赢最多筹码？')
        : t('Backing ', '押 ') + name(run.pick) + ' · ' + sign(2 * stake)
      : !g
        ? t('Blinds 5 / 10 · Stack ', '盲注 5 / 10 · 每人 ') + buy
        : watch || g.log.length > 2
          ? describe(g.log.length - 1)
          : t('Blinds posted', '盲注已下');
  return (
    <main className="pt bj hold" lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a href="#lobby" className="pt-lobby">
        ‹ {t('Lobby', '大厅')}
      </a>
      <button className="pt-lang" onClick={toggle}>
        {t('中文', 'English')}
      </button>
      <Modes game="holdem" lang={lang} watch={watch} />
      <div className="pt-wallet">
        <i className="pt-coin" />
        {(running ? chips - ticket!.delta : chips).toLocaleString('en-US')}
      </div>
      <button className="bj-rules" aria-label={t('Rules', '规则')} onClick={() => help.current?.showModal()}>
        ? <span>{t('Rules', '规则')}</span>
      </button>
      <section className="ht-room">
        <div className="ht-source">
          {watch
            ? 'Neon ' + t('replay', '回放') + ' · ' + (1 + ((run.index + 1) % total)) + ' / ' + total
            : t('Local bots · No limit', '本地 AI · 无限注')}
        </div>
        <div className="ht-rivals">{(watch ? [0, 1, 2] : [1, 2, 3]).map(seat)}</div>
        <div className="ht-pot">
          <span>{g ? streets[g.street] : 'TEXAS HOLD’EM'}</span>{' '}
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
            {watch && (
              <span>
                {ticket
                  ? t('Your pick · ', '你押了 ') + name(run.pick!) + ' · ' + stake
                  : t('Sole winner pays 2 to 1', '押中独赢净赚两倍')}
              </span>
            )}
          </div>
        </div>
        <div className="ht-controls">
          {done ? (
            <>
              <button className="bj-review" onClick={() => review.current?.showModal()}>
                {t('Decisions', '决策解读')}
              </button>
              <button
                className="pt-primary"
                disabled={!ticket}
                onClick={() => {
                  setRun(fresh(run));
                  setStep(null);
                  resize(0);
                }}
              >
                {t('Next hand', '下一局')}
              </button>
            </>
          ) : (!g || picking) && chips < 10 ? (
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
              <button className="pt-primary" onClick={lock} disabled={run.pick === undefined}>
                {t('Lock bet', '确认下注')}
              </button>
            </>
          ) : running ? (
            playback.controls
          ) : !g ? (
            <button
              className="pt-primary"
              onClick={() => {
                setRun(deal(run, chips));
                beep(440, 600);
              }}
            >
              {t('Deal', '发牌')}
            </button>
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
          {watch
            ? t(
                'Nine recorded Neon hands. Only spectators see all hole cards. Back the highest net profit. A sole win earns twice your stake, a shared win refunds your pick, otherwise you lose your stake.',
                '9 局 Neon 实测回放。只有观众能看全场底牌。按净收益排名，押中独赢净赚两倍，押中并列冠军退注，否则扣除下注。',
              )
            : t(
                'Three local bots estimate their chances against random hands. Equal stacks reset every hand, up to 200. The slider sets your total bet for this street. Only your net result changes your balance.',
                '三位本地 AI 用随机模拟估算胜率。每局筹码相等，上限 200。滑杆设置本轮加注后的总额。结算时只计净输赢。',
              )}
        </p>
        <p>{t('Virtual chips only. No cash value.', '仅限虚拟筹码，无现金价值。')}</p>
      </dialog>
      {done && (
        <dialog ref={review} className="pt-dialog ht-notes">
          <button className="bj-close" onClick={() => review.current?.close()}>
            ×
          </button>
          <h2>{t('Decisions', '决策解读')}</h2>
          <p>
            {watch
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
                {watch
                  ? film.steps[i][lang]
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
