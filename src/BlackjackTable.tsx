import { ModelPicker, useLineup } from './ModelPicker';
import { hedraEnabled } from './hedraGames';
import { beginTrial, isTrial } from './hostedAccess';
import { playHedraTable, useBjRequest, recordDuel } from './blackjackLive';
import { HallLink } from './HallLink';
import { SeatHint } from './SeatHint';
import { Modes } from './Modes';
import type { Assignment } from './identityRules';
import { useIdentity, IdentityBar, IdentityReveal } from './identity';
import './table.css';
import './blackjack.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { DealerReplay } from './DealerReplay';
import { done, resolve, value, visible } from './blackjack';
import type { Card, Move } from './blackjack';
import type { Lang, Text } from './lab';
import { usePurse } from './parlor';
import { beep, calm, celebrate } from './tableFx';

import {
  beginRound,
  newHedraTable,
  blackjackRoster,
  rivals,
  checkSeats,
  preferences,
  remember,
  type Round,
  type Seating,
} from './blackjackSeats';
type Suit = 'S' | 'H' | 'D' | 'C';
type Tone = 'win' | 'loss' | 'tie';
type Layout = { id: string; first: 0 | 1 };
type SavedRound = Round & { layout?: Layout; assignment?: Assignment };
const freshLayout = (): Layout => ({ id: 'duel-' + crypto.randomUUID(), first: Math.random() < 0.5 ? 0 : 1 });

const STAKES = [10, 20, 50];
const SAVE_KEY = 'ai-casino:blackjack';
const BACKS = [null, null];
const MOVES: Move[] = ['hit', 'stand', 'double'];
const KEYS: Record<string, Move> = { h: 'hit', s: 'stand', d: 'double' };
const moveNames: Record<Move, Text> = {
  hit: { en: 'Hit', zh: '要牌' },
  stand: { en: 'Stand', zh: '停牌' },
  double: { en: 'Double', zh: '加倍' },
};
const suitNames: Record<Suit, Text> = {
  S: { en: 'spades', zh: '黑桃' },
  H: { en: 'hearts', zh: '红心' },
  D: { en: 'diamonds', zh: '方块' },
  C: { en: 'clubs', zh: '梅花' },
};

const pixels = (rows: string[]) =>
  rows.flatMap((row, y) => [...row].map((dot, x) => (dot === '#' ? `M${x} ${y}h1v1h-1z` : ''))).join('');
const pips: Record<Suit, string> = {
  S: pixels([
    '....#....',
    '...###...',
    '..#####..',
    '.#######.',
    '#########',
    '#########',
    '.##.#.##.',
    '....#....',
    '...###...',
  ]),
  H: pixels([
    '.##...##.',
    '####.####',
    '#########',
    '#########',
    '#########',
    '.#######.',
    '..#####..',
    '...###...',
    '....#....',
  ]),
  D: pixels([
    '....#....',
    '...###...',
    '..#####..',
    '.#######.',
    '#########',
    '.#######.',
    '..#####..',
    '...###...',
    '....#....',
  ]),
  C: pixels([
    '...###...',
    '..#####..',
    '..#####..',
    '.##.#.##.',
    '#########',
    '#########',
    '.##.#.##.',
    '....#....',
    '...###...',
  ]),
};
const crown = pixels(['#...#...#', '##.###.##', '#########', '#########']);

const signed = (n: number, digits = 0) => {
  const text = Math.abs(n).toFixed(digits);
  return Number(text) === 0 ? text : `${n < 0 ? '−' : '+'}${text}`;
};
const toneOf = (n: number): Tone => (n > 0 ? 'win' : n < 0 ? 'loss' : 'tie');

function load(): SavedRound | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null');
    const valid =
      typeof saved?.deal?.id === 'string' &&
      // checkSeats validates all piles, including compact multi-seat lanes.
      Array.isArray(saved.deal.lane) &&
      Array.isArray(saved.deal.dealer) &&
      STAKES.includes(saved.stake) &&
      typeof saved.canDouble === 'boolean' &&
      Array.isArray(saved.moves) &&
      saved.moves.every((move: Move) => MOVES.includes(move));
    if (!valid || saved.moves.length > 9 || (!saved.canDouble && saved.moves.includes('double'))) return null;
    // Earlier saves used the same hand for both seats.
    if (!saved.other && saved.rival === undefined) Object.assign(saved, { other: saved.deal, same: true, rival: -1 });
    if (!checkSeats(saved)) return null;
    if (saved.layout && (typeof saved.layout.id !== 'string' || ![0, 1].includes(saved.layout.first))) return null;
    // Only legal prefixes can be resumed. A completed hand may still be revealing.
    for (let i = 0; i < saved.moves.length; i++) {
      if (done(saved.deal, saved.moves.slice(0, i)) || (i > 0 && saved.moves[i] === 'double')) return null;
    }
    return saved;
  } catch {
    return null;
  }
}

function save(round: SavedRound | null) {
  try {
    if (round) sessionStorage.setItem(SAVE_KEY, JSON.stringify(round));
    else sessionStorage.removeItem(SAVE_KEY);
  } catch {
    // Without storage the hand lasts until the player leaves the table.
  }
}

export function Fan({
  cards,
  id,
  seat,
  label,
  lang,
}: {
  cards: (Card | null)[];
  id: string;
  seat: number;
  label: string;
  lang: Lang;
}) {
  const spoken = cards.map((card) => {
    if (!card) return lang === 'zh' ? '暗牌' : 'face-down card';
    const rank = card.slice(0, -1);
    const suit = suitNames[card.slice(-1) as Suit][lang];
    return lang === 'zh' ? `${suit}${rank}` : `${rank} of ${suit}`;
  });
  return (
    <div className="bj-fan" role="img" aria-label={`${label}: ${spoken.join(', ')}`}>
      {cards.map((card, i) => {
        const turned = seat === 2 && i === 1 && card !== null;
        const style = {
          '--o': i - (cards.length - 1) / 2,
          '--n': cards.length,
          animationDelay: i < 2 && !turned ? `${(i * 3 + seat) * 90}ms` : '0s',
        } as CSSProperties;
        const key = `${id}-${i}-${card ? 'face' : 'back'}`;
        if (!card) return <i key={key} className="bj-card back" style={style} />;
        const rank = card.slice(0, -1);
        const suit = card.slice(-1) as Suit;
        return (
          <i
            key={key}
            className={`bj-card ${suit === 'H' || suit === 'D' ? 'red' : 'ink'}${turned ? ' flip' : ''}`}
            style={style}
          >
            <b>
              {rank}
              <svg viewBox="0 0 9 9">
                <path d={pips[suit]} />
              </svg>
            </b>
            {'JQK'.includes(rank) && (
              <svg className="bj-crown" viewBox="0 0 9 4">
                <path d={crown} />
              </svg>
            )}
            <svg className="bj-pip" viewBox="0 0 9 9">
              <path d={pips[suit]} />
            </svg>
          </i>
        );
      })}
    </div>
  );
}

/** All players face the same dealer. The highest net result wins. */
export function BlackjackTable({ lang, toggle }: { lang: Lang; toggle: () => void }) {
  const { chips, history, settleDuel, refill } = usePurse();
  const [round, setRound] = useState(load);
  const trial = isTrial();
  const [seatPrefs, setSeatPrefs] = useState<Seating>(() =>
    round ? { rival: round.rival, same: round.same } : preferences(),
  );
  // In-progress hands keep their original provider. A saved local seat stays local after settlement.
  const live = round ? !!round.hedra : hedraEnabled && seatPrefs.rival !== -1;
  const [entrants, setEntrants] = useLineup('blackjack', 3, undefined, 1);
  const pool = round?.hedra ? blackjackRoster(round.hedra.ids) : entrants;
  const roster = pool.map((m) => m.short);
  const request = useBjRequest(lang === 'zh');
  const pending = useRef<Round | null>(null);
  const [layout, setLayout] = useState(() => round?.layout ?? freshLayout());
  const multi = live && (round ? !!round.hedra?.extra?.length : pool.length > 1);
  const mask = useIdentity(layout.id, roster, lang, {
    single: !multi,
    pick: multi ? null : round?.rival,
    assignment: round?.assignment,
  });
  const [step, setStep] = useState(0);
  const [wanted, setWanted] = useState(20);
  const rules = useRef<HTMLDialogElement>(null);
  const review = useRef<HTMLDialogElement>(null);
  const action = useRef<HTMLButtonElement>(null); // the rail's main button in every phase
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);

  const { same } = seatPrefs;
  const rival = round?.rival ?? (live ? 0 : -1);
  const order = multi ? mask.order : [rival];
  const bots = useMemo(() => (round ? rivals(round) : []), [round]);
  const show = useMemo(() => {
    if (!round || !done(round.deal, round.moves)) return null;
    const mine = resolve(round.deal, round.moves);
    const results = bots.map(({ deal, moves }) => resolve(deal, moves));
    const best = Math.max(...results.map((r) => r.net));
    const leaders = results.flatMap((r, i) => (r.net === best ? [bots[i].index] : []));
    // Replay one decision per rival per beat, then the dealer's full hand.
    const dealer = results.reduce((a, r) => (r.dealer.length > a.length ? r.dealer : a), mine.dealer);
    const turns = Math.max(...bots.map((b) => b.moves.length));
    return { mine, results, best, leaders, dealer, turns, beats: turns + dealer.length };
  }, [round, bots]);

  // Read the ticket from history, so a reload or a skipped reveal can never pay twice.
  const ticket = (round && history.find((entry) => entry.hand.key === round.deal.id)) || null;
  const paid = ticket !== null;
  const over = show !== null && paid && step >= show.beats;
  const playing = round !== null && show === null;
  const nameFor = (index: number) => (live ? (over ? roster[index] : mask.name(index)) : t('EV Bot', '策略 AI'));
  const rivalName = multi ? t(`${pool.length} opponents`, `${pool.length} 位对手`) : nameFor(rival);
  const firstLeader = show?.leaders[0] ?? rival;
  const creditedLeader = show?.leaders.find((i) => bots.some((b) => b.index === i && b.moves.length));
  const handNet = round && show ? show.mine.net * round.stake : 0;
  const balance = ticket && !over ? chips - ticket.delta : chips;
  const outcome: Tone = !ticket || ticket.hand.winner === null ? 'tie' : ticket.hand.winner === 0 ? 'win' : 'loss';
  const broke = chips < STAKES[0];
  const stake = wanted <= chips ? wanted : (STAKES.filter((s) => s <= chips).at(-1) ?? STAKES[0]);
  const mayDouble = playing && round.canDouble && round.moves.length === 0;

  const duels = history.filter((entry) => entry.hand.mode === 'blackjack' && (over || entry !== ticket));
  const [wins, draws, losses] = [0, null, 1].map((side) => duels.filter((entry) => entry.hand.winner === side).length);

  const beat = show ? step - show.turns : 0; // above zero once the dealer plays
  const myCards = round ? visible(round.deal, round.moves) : BACKS;
  const dealerCards = !round ? BACKS : show && beat > 0 ? show.dealer.slice(0, beat + 1) : [round.deal.dealer[0], null];

  const focusAction = () => requestAnimationFrame(() => action.current?.focus());

  const changeSeat = (change: Partial<Seating>) => {
    if (request.busy || (round && !over)) return;
    request.clear();
    pending.current = null;
    if (over) setLayout(freshLayout());
    const next = { ...seatPrefs, ...change };
    setRound(null);
    setStep(0);
    setSeatPrefs(next);
    remember(next);
  };
  const start = () => {
    if (over) return changeSeat({});
    if (round || broke || request.busy) return;
    const current = { ...seatPrefs, rival };
    function deal(hand: Round) {
      pending.current = null;
      beep(330, 440, 550);
      setSeatPrefs(current);
      const next = { ...hand, layout, assignment: mask.assignment };
      save(next);
      setRound(next);
      setStep(0);
      focusAction();
    }
    if (!live) return deal(beginRound(current.same, stake, chips));
    const old = pending.current;
    const canDouble = chips >= 2 * stake;
    const retry =
      old &&
      old.rival === rival &&
      old.hedra?.ids?.join() === pool.map((m) => m.id).join() &&
      old.stake === stake &&
      old.same === same &&
      old.canDouble === canDouble;
    if (!retry && !beginTrial('blackjack')) return;
    const hand = retry ? old : newHedraTable(current.same, stake, chips, pool);
    pending.current = hand;
    void request.run(
      (signal) => playHedraTable(hand, signal),
      () => deal(hand),
    );
  };
  const act = (move: Move) => {
    if (!round || !playing || (move === 'double' && !mayDouble)) return;
    beep(...{ hit: [520], stand: [330, 247], double: [440, 660] }[move]);
    const next = { ...round, moves: [...round.moves, move] };
    save(next);
    setRound(next);
    if (done(next.deal, next.moves)) focusAction();
  };
  const skip = () => {
    if (show) setStep(show.beats);
  };

  const opponentName = round?.hedra && show ? show.leaders.map((i) => roster[i]).join(' + ') : 'EV Bot';
  useEffect(() => {
    if (!round || !show || paid) return;
    const receipt = settleDuel(round.deal.id, round.stake, show.mine.net, show.best, opponentName, round.same);
    recordDuel(round, receipt);
  }, [round, show, paid, settleDuel, opponentName]);

  useEffect(() => {
    if (!show || !paid || over) return;
    const still = calm();
    const timer = setTimeout(
      () => {
        if (!still && step < show.beats - 1) beep(...(step < show.turns ? [480, 640] : [300, 420]));
        setStep(still ? show.beats : step + 1);
      },
      still ? 300 : step === 0 ? 1100 : 800,
    );
    return () => clearTimeout(timer);
  }, [show, paid, over, step]);

  useEffect(() => {
    if (!over) return;
    remember(seatPrefs);
    save(null);
    if (!document.querySelector('dialog[open]')) action.current?.focus();
    beep(...{ win: [523, 659, 784, 1047], loss: [330, 247, 165], tie: [440, 440] }[outcome]);
    if (outcome === 'win') return celebrate();
  }, [over, outcome, seatPrefs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A held Enter must not run through deal, hit and skip.
      if (e.repeat) return void (e.key === 'Enter' && e.preventDefault());
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      const move = KEYS[e.key.toLowerCase()];
      if (move) return act(move);
      if (e.key !== 'Enter' || (live && !round)) return;
      const control = (e.target as Element).closest?.('a, button');
      if (control && !control.matches('.pt-chip.chosen')) return;
      e.preventDefault();
      action.current?.click();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const score = (cards: Card[]) => {
    const { total, soft, natural } = value(cards);
    if (natural) return t('Blackjack', '黑杰克');
    if (total > 21) return t(`${total} Bust`, `${total} 爆牌`);
    return soft && total < 21 ? t(`Soft ${total}`, `软 ${total}`) : String(total);
  };
  const headline = {
    win: t('You win!', '你赢了！'),
    loss:
      multi && show && show.leaders.length > 1
        ? t(`${show.leaders.length} rivals tied for first`, `${show.leaders.length} 位对手并列第一`)
        : t(nameFor(firstLeader) + ' wins', nameFor(firstLeader) + ' 赢了'),
    tie: multi ? t('Tied for first', '并列第一') : t('Duel tied', '对决平手'),
  }[outcome];

  const banner = (): [string, string?] => {
    if (request.busy) return [t('Hedra is playing…', 'Hedra 正在决策…'), rivalName];
    if (request.error) return [t('No chips lost', '未扣筹码'), request.error];
    if (!round)
      return [
        same ? t('Same cards', '同牌对照') : t('Separate hands', '各自发牌'),
        live
          ? trial
            ? t(`${pool.length} AI · Free trial`, `${pool.length} 位 AI · 免费体验`)
            : t(`${pool.length} AI · Paid per move`, `${pool.length} 位 AI · 每次决策计费`)
          : t('Local EV Bot', '本地策略 AI'),
      ];
    if (!show) return [t('Your move', '轮到你了'), t("Bot's choice is hidden", 'AI 的选择暂不公开')];
    if (over) {
      if (multi)
        return [
          headline,
          t('You ', '你 ') +
            signed(ticket!.delta) +
            ' · ' +
            t('Best AI ', 'AI 最高 ') +
            signed(show.best * round.stake),
        ];
      if (!round.same)
        return [
          headline,
          t('You ', '你 ') + signed(ticket!.delta) + ' · ' + rivalName + ' ' + signed(show.best * round.stake),
        ];
      const same = round.moves.join() === bots[0].moves.join();
      const play = !round.moves.length
        ? t('Natural', '起手 21 点')
        : same
          ? t('Same moves', '打法相同')
          : t('Different moves', '打法不同');
      return [headline, t(`${play} · You ${signed(ticket!.delta)}`, `${play} · 你 ${signed(ticket!.delta)}`)];
    }
    if (beat > 0) {
      const total = value(show.dealer.slice(0, beat + 1)).total;
      if (total > 21) return [t('Dealer busts!', '庄家爆牌！')];
      return [t(`Dealer: ${score(show.dealer.slice(0, beat + 1))}`, `庄家：${score(show.dealer.slice(0, beat + 1))}`)];
    }
    if (step > 0) {
      if (multi) return [t('Revealing moves', '揭晓行动'), step + ' / ' + show.turns];
      const move = moveNames[bots[0].moves[step - 1]];
      return [rivalName + ' · ' + move[lang]];
    }
    if (round.moves.length > 0) return [t("Locked. Bot's turn.", '已锁定，轮到 AI。')];
    return [
      value(myCards as Card[]).natural ? t('Blackjack!', '黑杰克！') : t('Dealer checks the hole card', '庄家查看暗牌'),
    ];
  };
  const [headlineText, detail] = banner();

  const seats = [
    { name: t('You', '你'), cards: myCards, net: handNet, moves: round?.moves ?? [] },
    ...order.map((index) => {
      const j = bots.findIndex((b) => b.index === index);
      const bot = bots[j];
      return {
        name: nameFor(index),
        cards: bot ? visible(bot.deal, bot.moves.slice(0, step)) : BACKS,
        net: show && ticket ? show.results[j].net * ticket.stake : 0,
        moves: bot?.moves ?? [],
      };
    }),
  ];
  const seat = (side: number) => {
    const { name, cards, net, moves: botMoves } = seats[side];
    const winner = over && (multi ? net === Math.max(...seats.map((s) => s.net)) : ticket!.hand.winner === side);
    const state = winner ? ' victor' : playing && side === 0 ? ' turn' : '';
    return (
      <section key={side} className={`bj-hand${state}`} aria-label={name} tabIndex={side > 0 ? 0 : undefined}>
        {side > 0 && (
          <SeatHint
            lang={lang}
            name={name}
            action={
              botMoves
                .slice(0, step)
                .map((m) => moveNames[m][lang])
                .join(' › ') || (round ? score(cards as Card[]) : t('Waiting for deal', '等待发牌'))
            }
            note={
              over && show
                ? t('Final total: ', '最终点数 ') + score(cards as Card[]) + t(' · Net ', ' · 净收益 ') + signed(net)
                : round
                  ? t('Dealer shows ', '庄家明牌 ') +
                    round.deal.dealer[0].slice(0, -1) +
                    t('. Actions appear after your turn.', '。你的回合结束后才揭晓对手行动。')
                  : live
                    ? t(
                        'Hedra plays a fresh hand using its cards and the dealer upcard.',
                        'Hedra 仅根据自己的手牌和庄家明牌做决策。',
                      )
                    : t('Local bot estimates expected returns.', '本地 AI 比较各个动作的预期收益。')
            }
          />
        )}
        <Fan
          cards={cards}
          id={round?.deal.id ?? 'ready'}
          seat={side === layout.first ? 0 : 1}
          label={name}
          lang={lang}
        />
        <p className="bj-ribbon">
          {name}
          {round && <strong>{score(cards as Card[])}</strong>}
        </p>
        {multi && side > 0 && show && !over && step > 0 && (
          <span className="bj-last">
            {botMoves.length ? moveNames[botMoves[Math.min(step, botMoves.length) - 1]][lang] : t('Natural', '黑杰克')}
          </span>
        )}
        {playing && side > 0 && (
          <span className="bj-secret" aria-hidden="true">
            ?
          </span>
        )}
        {over && (
          <p className={`bj-net ${toneOf(net)}`}>
            <strong>{signed(net)}</strong>
            <small>
              {
                {
                  win: t('Beat dealer', '赢庄家'),
                  loss: t('Lost to dealer', '输给庄家'),
                  tie: t('Push', '与庄家平'),
                }[toneOf(net)]
              }
            </small>
          </p>
        )}
      </section>
    );
  };

  return (
    <main className="pt bj" lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a className="pt-lobby" href="#lobby">
        ‹ {t('Lobby', '大厅')}
      </a>
      <button className="pt-lang" type="button" onClick={toggle} lang={lang === 'zh' ? 'en' : 'zh'}>
        {t('中文', 'English')}
      </button>
      <Modes game="blackjack" lang={lang} watch={false} />
      <div className="pt-wallet" role="group" aria-label={t(`${balance} chips`, `${balance} 筹码`)}>
        <i className="pt-coin" aria-hidden="true" />
        <strong>{balance.toLocaleString('en-US')}</strong>
      </div>
      <button
        className="bj-rules"
        type="button"
        aria-haspopup="dialog"
        aria-label={t('Rules', '规则')}
        onClick={() => rules.current?.showModal()}
      >
        ?<span> {t('Rules', '规则')}</span>
      </button>

      {!round && !request.busy && (
        <div className="bj-identities">
          {live && <IdentityBar mask={mask} onChange={() => changeSeat({})} />}
          <div className="bj-setup">
            {hedraEnabled && (
              <button
                type="button"
                onClick={() => {
                  changeSeat({ rival: live ? -1 : 0 });
                  setLayout(freshLayout());
                }}
              >
                {!live
                  ? t('Local EV Bot', '本地策略 AI')
                  : trial
                    ? t('Hedra · Trial', 'Hedra · 体验')
                    : t('Hedra · Paid', 'Hedra · 付费')}{' '}
                ⇄
              </button>
            )}
            {live && (
              <ModelPicker
                min={1}
                game="blackjack"
                mode="play"
                zh={lang === 'zh'}
                models={entrants}
                onChange={(chosen) => {
                  changeSeat({ rival: 0 });
                  setEntrants(chosen);
                  setLayout(freshLayout());
                }}
              />
            )}
            <button type="button" aria-pressed={same} onClick={() => changeSeat({ same: !same })}>
              {same ? t('Same cards', '同牌对照') : t('Separate hands', '各自发牌')} ⇄
            </button>
          </div>
        </div>
      )}
      {over && live && mask.blind && (
        <div className="bj-identities">
          <IdentityReveal mask={mask} />
        </div>
      )}
      <section className="bj-dealer" aria-label={t('Dealer', '庄家')}>
        <Fan cards={dealerCards} id={round?.deal.id ?? 'ready'} seat={2} label={t('Dealer', '庄家')} lang={lang} />
        <p className="bj-ribbon">
          {t('Dealer', '庄家')}
          {round && (
            <strong>
              {dealerCards.includes(null) ? `${value([round.deal.dealer[0]]).total} + ?` : score(dealerCards as Card[])}
            </strong>
          )}
        </p>
      </section>

      {/* One element throughout, so screen readers hear every step and the verdict. */}
      <p className={`bj-banner${request.error ? ' bj-error' : ''}${over ? ` ${outcome}` : ''}`} role="status">
        <strong>{headlineText}</strong>
        {detail && <small>{detail}</small>}
      </p>

      {multi ? (
        <div
          className="bj-duel bj-group"
          data-count={pool.length}
          style={{ '--count': pool.length + 1 } as CSSProperties}
        >
          {seats.map((_, i) => seat(i))}
        </div>
      ) : (
        <div className="bj-duel">
          {seat(layout.first)}
          <div
            className={`bj-vs${over ? ' scored' : ''}`}
            role="img"
            aria-label={t(
              `Duels against the bot: ${wins} won, ${draws} tied, ${losses} lost`,
              `与 AI 的对决：${wins} 胜 ${draws} 平 ${losses} 负`,
            )}
          >
            <strong>VS</strong>
            <small>{t(`${wins}W ${draws}D ${losses}L`, `${wins}胜 ${draws}平 ${losses}负`)}</small>
          </div>
          {seat(layout.first === 0 ? 1 : 0)}
        </div>
      )}

      <div className="bj-rail">
        {(!round || over) && (
          <>
            {over && round?.hedra && show.turns > 0 && (
              <HallLink zh={lang === 'zh'} model={creditedLeader === undefined ? undefined : pool[creditedLeader].id} />
            )}
            {over && (
              <button
                className="bj-review"
                type="button"
                aria-haspopup="dialog"
                onClick={() => review.current?.showModal()}
              >
                {t('Review', '复盘')}
              </button>
            )}
            {!over &&
              STAKES.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className={`pt-chip${stake === amount && amount <= chips ? ' chosen' : ''}`}
                  data-value={amount}
                  aria-label={t(`Stake ${amount}`, `下注 ${amount}`)}
                  aria-pressed={stake === amount && amount <= chips}
                  disabled={request.busy || amount > chips}
                  onClick={() => {
                    beep(520);
                    setWanted(amount);
                  }}
                />
              ))}
            {!over && broke ? (
              <button
                key="refill"
                ref={action}
                className="pt-primary"
                type="button"
                onClick={() => {
                  beep(440, 660);
                  refill();
                  focusAction();
                }}
              >
                {t('Refill chips', '补充筹码')}
              </button>
            ) : (
              <button
                key="deal"
                ref={action}
                className="pt-primary"
                type="button"
                disabled={request.busy}
                onClick={start}
              >
                {request.busy
                  ? t('Waiting…', '等待中…')
                  : over
                    ? t('Next hand', '下一手')
                    : live && request.error
                      ? trial
                        ? t('Retry', '重试')
                        : t('Retry · Paid', '付费重试')
                      : live && !trial
                        ? t('Deal · Paid', '付费发牌')
                        : t('Deal', '发牌')}
              </button>
            )}
          </>
        )}
        {round && !over && (
          <span className="bj-stake" role="img" aria-label={t(`Stake ${round.stake}`, `下注 ${round.stake}`)}>
            <i className="pt-chip" data-value={round.stake} />
            {round.moves.includes('double') && <i className="pt-chip" data-value={round.stake} />}
          </span>
        )}
        {/* The buttons change under the pointer, so the second half of a double click is ignored. */}
        {playing &&
          MOVES.map((move) => (
            <button
              key={move}
              ref={move === 'hit' ? action : undefined}
              className={`bj-move ${move}`}
              type="button"
              aria-keyshortcuts={move[0].toUpperCase()}
              disabled={move === 'double' && !mayDouble}
              onClick={(e) => {
                if (e.detail < 2) act(move);
              }}
            >
              {moveNames[move][lang]}
              {move === 'double' && !round.canDouble ? (
                <small>{t(`Need ${round.stake * 2}`, `需 ${round.stake * 2}`)}</small>
              ) : (
                <kbd aria-hidden="true">{move[0].toUpperCase()}</kbd>
              )}
            </button>
          ))}
        {show && !over && (
          <button
            key="skip"
            ref={action}
            className="bj-review"
            type="button"
            onClick={(e) => {
              if (e.detail < 2) skip();
            }}
          >
            {t('Skip', '跳过')}
          </button>
        )}
      </div>

      <dialog className="pt-dialog" ref={rules} aria-labelledby="bj-rules-title">
        <button
          className="bj-close"
          type="button"
          aria-label={t('Close', '关闭')}
          onClick={() => rules.current?.close()}
        >
          ×
        </button>
        <h2 id="bj-rules-title">{t('Blackjack Duel', '21 点对决')}</h2>
        <p>
          <strong>{t('The duel', '对决')}</strong>
          <br />
          {t(
            'In Separate hands, each seat draws different cards from one deck. In Same cards, all seats get identical cards and draws. Everyone faces the same dealer. The highest net return wins the table.',
            '默认各自发牌，各座从同一副牌拿不同的牌。同牌对照时所有人起手和补牌顺序完全相同。两种玩法都共用庄家，净收益最高者获胜。',
          )}
        </p>
        <p>
          <strong>{t('Your chips', '你的筹码')}</strong>
          <br />
          {t(
            'Blackjack pays 3:2. Your hand settles against the dealer. You can win the duel and still lose chips. The Hall compares each model that took an action with you. Blind play shuffles seats and reveals identities at the end.',
            '牌局按你对庄家的结果结算，所以赢了对决也可能输筹码。黑杰克赔率 3:2。名人堂仅比较有决策的模型和你的净收益。盲选随机分配座位，结算时揭晓模型。',
          )}
        </p>
        <p>
          <strong>{t('The table', '牌桌规则')}</strong>
          <br />
          {t(
            'Single deck. Dealer checks for blackjack and stands on every 17. Double on your first two cards: double the stake, take one card, then stand. No split, no insurance.',
            '单副牌。庄家会先查看是否为黑杰克，所有 17 点均停牌。前两张牌可加倍：下注翻倍，只补一张后停牌。不可分牌，无保险。',
          )}
        </p>
        <p>
          <strong>{t('The bot', '策略 AI')}</strong>
          <br />
          {live && trial
            ? t(
                'Opponents see their own cards and the dealer upcard. Play and Pick share three free hands.',
                '对手只看到自己的牌和庄家明牌。亲自上桌和押冠军共用 3 局免费体验。',
              )
            : live
              ? t(
                  'Hedra uses prepaid API credit per decision. The opponent sees its own cards and the upcard only. No calls are made for a natural that ends the opponent’s hand. Failures leave your chips unchanged, but provider charges may still apply.',
                  'Hedra 每次决策使用预付 API 额度，只看到自己的牌和庄家明牌。若对手或庄家起手 21 点，无需调用。失败不扣筹码，服务商仍可能计费。',
                )
              : t(
                  'The local EV Bot estimates returns using only its cards and the dealer upcard. Practice hands stay out of the Hall of Fame.',
                  '本地策略 AI 根据自己的牌和庄家明牌估算收益。练习局不计入名人堂。',
                )}
        </p>
        <p>
          {t(
            'Keys: H hit, S stand, D double. Virtual chips only, no cash value.',
            '快捷键：H 要牌，S 停牌，D 加倍。仅为虚拟筹码，没有现金价值。',
          )}
        </p>
      </dialog>

      {over && (
        <dialog className="pt-dialog" ref={review} aria-labelledby="bj-review-title">
          <button
            className="bj-close"
            type="button"
            aria-label={t('Close', '关闭')}
            onClick={() => review.current?.close()}
          >
            ×
          </button>
          <h2 id="bj-review-title">{headline}</h2>
          <table className="bj-table">
            <thead>
              <tr>
                <th>{t('Seat', '座位')}</th>
                <th>{t('Moves', '动作')}</th>
                <th>{t('Total', '点数')}</th>
                <th>{t('Net', '净收益')}</th>
              </tr>
            </thead>
            <tbody>
              {seats.map(({ name, moves, net, cards }) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{moves.map((move) => moveNames[move][lang]).join(' › ') || '–'}</td>
                  <td>{score(cards as Card[])}</td>
                  <td className={toneOf(net)}>{signed(net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {t('Dealer', '庄家')} · {score(show.dealer)}
          </p>
          {round?.hedra && (
            <p>
              Hedra · {order.map((i) => pool[i].name).join(' / ')} ·{' '}
              {show.turns
                ? t(
                    bots.reduce((n, b) => n + b.moves.length, 0) + ' decisions',
                    bots.reduce((n, b) => n + b.moves.length, 0) + ' 次决策',
                  )
                : t('No decision needed. Excluded from the Hall of Fame.', '无需模型决策，本局不计入名人堂。')}
            </p>
          )}
          <DealerReplay
            deal={round!.deal}
            moves={round!.moves}
            allowDouble={round!.canDouble}
            stake={round!.stake}
            lang={lang}
          />
        </dialog>
      )}
    </main>
  );
}
