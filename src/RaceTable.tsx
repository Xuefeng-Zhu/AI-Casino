import { hosted } from './hostedAccess';
import type { HedraModel } from './hedraRoster';
import { ModelPicker, useLineup } from './ModelPicker';
import { hedraEnabled } from './hedraGames';
import { beginTrial, isTrial } from './hostedAccess';
import { hedraRace, runHedraRace, useBjRequest, raceRoster, recordRace, type HedraRace } from './blackjackLive';
import { HallLink } from './HallLink';
import { usePlayback } from './Playback';
import { SeatHint } from './SeatHint';
import { Modes } from './Modes';
import { RaceNotes, openingOdds } from './RaceNotes';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Lang } from './lab';
import { Fan } from './BlackjackTable';
import { value, visible, type Card, type Move } from './blackjack';
import { finishRace } from './raceRules';
import { raceName, usePurse, type Ticket } from './parlor';
import type { Assignment } from './identityRules';
import { useIdentity, IdentityBar, IdentityReveal } from './identity';
import { beatsInOrder } from './raceSeats';
import { beep, celebrate } from './tableFx';
import './race.css';

const storage = 'ai-casino:champ-v1';
type Run = { key: string; hedra: HedraRace; receipt?: Ticket; assignment?: Assignment };
const freshLive = (models: HedraModel[]): Run => ({
  key: crypto.randomUUID(),
  hedra: hedraRace(models),
});
function resume(): Run | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(storage) ?? 'null');
    if (
      r?.hedra &&
      typeof r.hedra.id === 'string' &&
      r.hedra.id.startsWith('hedra-') &&
      typeof r.key === 'string' &&
      r.receipt?.id === 'race-' + r.key + '-0' &&
      r.receipt?.hand.race?.fixture === r.hedra.id
    ) {
      raceRoster(r.hedra);
      finishRace(r.hedra);
      return r;
    }
  } catch {}
  return null;
}
const sign = (n: number) => (n > 0 ? '+' + n : String(n));
type Props = { lang: Lang; toggle: () => void };
export function RaceTable({ lang, toggle }: Props) {
  const [saved] = useState(resume);
  if (!hedraEnabled && !saved) {
    const zh = lang === 'zh';
    return (
      <main className="pt bj race" lang={lang}>
        <div className="pt-scene" aria-hidden="true" />
        <a href="#lobby" className="pt-lobby">
          ‹ {zh ? '大厅' : 'Lobby'}
        </a>
        <button className="pt-lang" onClick={toggle}>
          {zh ? 'English' : '中文'}
        </button>
        <Modes game="blackjack" lang={lang} watch={true} />
        <section className="bj-dealer">
          <Fan cards={[null, null]} id="offline" seat={2} label={zh ? '庄家' : 'Dealer'} lang={lang} />
        </section>
        <p className="bj-banner bj-error" role="status">
          <strong>{zh ? 'Hedra 未启用' : 'Hedra is offline'}</strong>
          <small>
            {hosted ? (
              <a href="#connect">{zh ? '连接 Hedra 后开始实时对局' : 'Connect Hedra to play live'}</a>
            ) : zh ? (
              '押冠军需要至少三位在线模型。可先和本地策略 AI 练习。'
            ) : (
              'Pick the Champ needs at least three live models. Practice against the local EV Bot instead.'
            )}
          </small>
        </p>
        <div className="bj-rail">
          <a className="pt-primary" href="#table/blackjack/play">
            {zh ? '本地练习' : 'Play locally'}
          </a>
        </div>
      </main>
    );
  }
  return <RaceBoard lang={lang} toggle={toggle} saved={saved} />;
}

function RaceBoard({ lang, toggle, saved }: Props & { saved: Run | null }) {
  const { chips, settleRace, refill } = usePurse();
  const trial = isTrial();
  const [entrants, setEntrants] = useLineup('race', 3);
  const [run, setRun] = useState(() => saved ?? freshLive(entrants));
  const [pick, setPick] = useState<number | null>(null);
  const [stake, wager] = useState(20);
  const [step, setStep] = useState<number | null>(null);
  const notes = useRef<HTMLDialogElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const t = (a: string, b: string) => (lang === 'zh' ? b : a);
  const words = { hit: t('Hit', '要牌'), stand: t('Stand', '停牌'), double: t('Double', '加倍') };
  const request = useBjRequest(lang === 'zh');
  const pending = useRef<HedraRace | null>(null);
  const race = run.hedra;
  const roster = race.seats.map((seat) => seat.name);
  const multiple = roster.length - 1;
  const id = 'race-' + run.key + '-0';
  const ticket = run.receipt;
  const out = ticket ? finishRace(race) : { dealer: [], results: [], winners: [] };
  const chosen = ticket?.hand.race?.seat ?? pick;
  const amount = ticket?.stake ?? (chips >= stake ? stake : chips >= 20 ? 20 : 10);
  const mask = useIdentity(id, roster, lang, { pick: chosen, assignment: run.assignment });
  const beats = beatsInOrder(race, mask.order);
  const end = beats.length + out.dealer.length;
  const pos = ticket ? (step ?? end) : 0;
  const playback = usePlayback(lang, pos, end, setStep);
  const over = !!ticket && pos >= end,
    running = !!ticket && !over;
  const balance = running ? chips - ticket.delta : chips;
  const shown: (Card | null)[] =
    pos > beats.length ? out.dealer.slice(0, pos - beats.length + 1) : [race.dealer[0], null];
  const name = (i: number) => (over ? race.seats[i].name : mask.name(i));
  const champions =
    out.winners.length > 2
      ? t(`${out.winners.length} tied for first`, `${out.winners.length} 位并列冠军`)
      : mask.order
          .filter((i) => out.winners.includes(i))
          .map(name)
          .join(' + ');
  const score = (cards: Card[]) => {
    const v = value(cards);
    return v.total > 21 ? t('Bust', '爆牌') : (v.soft && v.total < 21 ? t('Soft ', '软 ') : '') + v.total;
  };
  const announce = () => {
    if (request.busy) return t('Hedra is playing…', 'Hedra 正在决策…');
    if (request.error) return t('No chips lost', '未扣筹码');
    if (!ticket)
      return chosen === null
        ? t(`Pick a model · ${multiple} to 1`, `选一家押冠军 · 1 赔 ${multiple}`)
        : t('Back ', '押 ') + name(chosen) + ' · ' + t('Win ', '独赢赚 ') + sign(amount * multiple);
    if (over)
      return (
        (champions || t('All bust', '全部爆牌')) +
        ' · ' +
        (ticket.hand.winner === null ? t('Refund', '退回筹码') : t('You ', '你 ') + sign(ticket.delta))
      );
    if (!pos) return t('Bet locked', '已封盘') + ' · ' + name(chosen!);
    if (pos > beats.length) return t('Dealer', '庄家') + ' · ' + score(shown as Card[]);
    const b = beats[pos - 1];
    return name(b.i) + ' · ' + words[b.m];
  };
  useEffect(() => {
    try {
      if (run.receipt) sessionStorage.setItem(storage, JSON.stringify(run));
      else sessionStorage.removeItem(storage);
    } catch {}
  }, [run]);
  useEffect(() => {
    if (!running || playback.paused) return;
    const timer = setTimeout(() => {
      beep(425, 560);
      setStep(pos + 1);
    }, 1150);
    return () => clearTimeout(timer);
  }, [running, pos, end, playback.paused]);
  useEffect(() => {
    if (over && ticket.delta > 0 && step !== null) {
      beep(523, 659, 784);
      return celebrate();
    }
  }, [over, ticket, step]);
  const lock = () => {
    if (ticket || pick === null || amount > chips || request.busy) return;
    function settle(completed: HedraRace, seat: number) {
      const receipt = settleRace(id, completed, seat, amount);
      if (!receipt) return;
      pending.current = null;
      setRun({ ...run, hedra: completed, receipt, assignment: mask.assignment });
      recordRace(completed, receipt);
      beep(330, 480);
      playback.start();
    }
    if (!pending.current && !beginTrial('blackjack')) return;
    const hand = pending.current ?? structuredClone(race);
    pending.current = hand;
    void request.run(
      (signal) => runHedraRace(hand, signal),
      () => settle(hand, pick),
    );
  };
  function reset(to: Run) {
    pending.current = null;
    request.clear();
    setRun(to);
    setStep(null);
    setPick(null);
  }
  const next = () => reset(freshLive(entrants));
  return (
    <main className="pt bj race" lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a href="#lobby" className="pt-lobby">
        ‹ {t('Lobby', '大厅')}
      </a>
      <button className="pt-lang" onClick={toggle}>
        {t('中文', 'English')}
      </button>
      <Modes game="blackjack" lang={lang} watch={true} />
      <div className="pt-wallet">
        <i className="pt-coin" />
        {balance.toLocaleString('en-US')}
      </div>
      <button className="bj-rules" onClick={() => help.current?.showModal()} aria-label={t('Rules', '规则')}>
        ? <span>{t('Rules', '规则')}</span>
      </button>
      {!ticket && !request.busy && (
        <div className="bj-identities">
          <IdentityBar mask={mask} onChange={next} />
          <div className="bj-setup">
            <ModelPicker
              game="blackjack"
              mode="pick"
              zh={lang === 'zh'}
              models={entrants}
              onChange={(chosen) => {
                setEntrants(chosen);
                reset(freshLive(chosen));
              }}
            />
          </div>
        </div>
      )}
      {over && mask.blind && (
        <div className="bj-identities">
          <IdentityReveal mask={mask} />
        </div>
      )}
      <section className="bj-dealer">
        <Fan cards={shown} id={id} seat={2} label={t('Dealer', '庄家')} lang={lang} />
        <p className="bj-ribbon">
          {t('Dealer', '庄家')} ·{' '}
          {shown.includes(null) ? value([race.dealer[0]]).total + ' + ?' : score(shown as Card[])}
        </p>
      </section>
      <p className={request.error ? 'bj-banner bj-error' : 'bj-banner'} role="status">
        <strong>{announce()}</strong>
        <small>
          {request.error ||
            (ticket
              ? t('Hedra live', 'Hedra 实时')
              : trial
                ? t('Hedra · Free trial', 'Hedra · 免费体验')
                : t('Hedra · Uses prepaid credit', 'Hedra · 消耗预付额度'))}
        </small>
      </p>
      <div className="rc-seats" data-count={roster.length} style={{ '--count': roster.length } as CSSProperties}>
        {mask.order.map((i, position) => {
          const s = race.seats[i];
          const moves = beats
            .slice(0, pos)
            .filter((b) => b.i === i)
            .map((b) => b.m);
          const cards = visible({ ...race, lane: s.lane }, moves);
          const won = over && out.winners.includes(i);
          return (
            <button
              className={'rc-seat ' + (chosen === i ? 'backed ' : '') + (won ? 'champ' : '')}
              key={s.name}
              aria-pressed={chosen === i}
              aria-disabled={!!ticket || request.busy}
              onClick={() => {
                if (ticket || request.busy) return;
                beep(510);
                setPick(i);
              }}
            >
              <SeatHint
                lang={lang}
                name={name(i)}
                action={moves.map((m) => words[m]).join(' › ') || score(cards)}
                note={
                  over && moves.length
                    ? t('Opening EV · ', '首步预期收益 · ') +
                      openingOdds(race, i)
                        .map((v, j) => words[(['hit', 'stand', 'double'] as Move[])[j]] + ' ' + v.toFixed(2))
                        .join(' / ')
                    : t(
                        'Only this seat’s cards and the dealer upcard are sent to Hedra.',
                        '仅发送本座手牌和庄家明牌给 Hedra。',
                      )
                }
              />
              <Fan cards={cards} id={id} seat={position === 2 ? 1 : position} label={name(i)} lang={lang} />
              <span className="bj-ribbon">
                {name(i)} <strong>{score(cards)}</strong>
              </span>
              <span className="rc-form">
                {!ticket ? t('Hedra live', 'Hedra 实时') : moves.map((m) => words[m]).join(' › ') || '···'}
              </span>
              {over && (
                <b className="rc-tag">
                  {won ? t('Top ', '冠军 ') : ''}
                  {sign(out.results[i].net)}
                </b>
              )}
            </button>
          );
        })}
      </div>
      <div className="bj-rail">
        {!ticket &&
          chips >= 10 &&
          [10, 20, 50].map((n) => (
            <button
              key={n}
              aria-label={t('Stake ', '下注 ') + n}
              className={'pt-chip ' + (n === amount ? 'chosen' : '')}
              data-value={n}
              disabled={request.busy || n > chips}
              aria-pressed={amount === n}
              onClick={() => {
                beep(420);
                wager(n);
              }}
            />
          ))}
        {ticket && (
          <span className="rc-slip">
            {t('Your pick', '你押了')} · {name(chosen!)} · {amount}
          </span>
        )}
        {over && (
          <HallLink
            zh={lang === 'zh'}
            model={out.winners.length === 1 ? raceRoster(race)[out.winners[0]].id : undefined}
          />
        )}
        {over && (
          <button className="bj-review" onClick={() => notes.current?.showModal()}>
            {t('Decisions', '决策解读')}
          </button>
        )}
        {over && !hedraEnabled ? (
          <a className="pt-primary" href="#table/blackjack/play">
            {t('Play locally', '本地练习')}
          </a>
        ) : over ? (
          <button className="pt-primary" onClick={next}>
            {t('Next hand', '下一局')}
          </button>
        ) : running ? (
          playback.controls
        ) : chips < 10 ? (
          <button className="pt-primary" onClick={refill}>
            {t('Refill', '补充筹码')}
          </button>
        ) : (
          <button className="pt-primary" disabled={chosen === null || request.busy} onClick={lock}>
            {request.busy
              ? t('Waiting…', '等待中…')
              : request.error
                ? trial
                  ? t('Retry', '重试')
                  : t('Retry · Paid', '付费重试')
                : trial
                  ? t('Lock pick', '确认下注')
                  : t('Lock · Paid', '付费开局')}
          </button>
        )}
      </div>
      {over && (
        <dialog className="pt-dialog" ref={notes}>
          <button className="bj-close" aria-label={t('Close', '关闭')} onClick={() => notes.current?.close()}>
            ×
          </button>
          <RaceNotes race={race} lang={lang} order={mask.order} />
        </dialog>
      )}
      <dialog className="pt-dialog" ref={help}>
        <button className="bj-close" onClick={() => help.current?.close()} aria-label={t('Close', '关闭')}>
          ×
        </button>
        <h2>{raceName[lang]}</h2>
        <p>
          {t(
            `${roster.length} Hedra models play a fresh single deck. Naturals are redrawn so every seat gets a decision. Each sees only its cards and the dealer upcard.`,
            `${roster.length} 位 Hedra 模型从同一副牌独立发牌，遇到起手 21 点重发，确保每家都有决策机会。各自只看到自己的牌和庄家明牌。`,
          )}{' '}
          {trial
            ? t('Play and Pick share three free hands.', '亲自上桌和押冠军共用 3 局免费体验。')
            : t(
                'Locking in uses prepaid credit. A failed hand costs no chips but completed calls can still be billed.',
                '确认开局后使用预付额度。失败不扣筹码，已调用部分仍可能计费。',
              )}
        </p>
        <p>
          {t(
            'Highest net against the dealer wins. Each model stakes one unit and can double. If nets tie, highest total under 22 wins. Bust counts as zero. A model can win by losing less.',
            '每家底注 1，可加倍。先比较对庄家的净收益，打平再比点数，爆牌按 0 点算。即使都输给庄家，亏得少也能夺冠。',
          )}
        </p>
        <p>
          {t(
            `A solo win earns ${multiple} times your stake. A shared win for your pick or all seats busting returns your stake. Otherwise you lose your stake. Chips have no cash value.`,
            `押中独赢净赚 ${multiple} 倍下注。押中并列冠军或全部爆牌，退回筹码。其余扣除下注。筹码没有现金价值。`,
          )}
        </p>
      </dialog>
    </main>
  );
}
