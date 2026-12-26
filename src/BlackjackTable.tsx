import { SeatHint } from './SeatHint';
import { Modes } from './Modes';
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

import { NeonSeats } from './NeonSeats';
import {
  beginRound,
  rivalMoves,
  checkSeats,
  recordings,
  preferences,
  remember,
  rivals,
  nextSeat,
  type Round,
  type Seating,
} from './blackjackSeats';
type Suit = 'S' | 'H' | 'D' | 'C';
type Tone = 'win' | 'loss' | 'tie';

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

function load(): Round | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null');
    const valid =
      typeof saved?.deal?.id === 'string' &&
      [saved.deal.lane, saved.deal.dealer].every(
        (pile) =>
          Array.isArray(pile) &&
          pile.length === 11 &&
          pile.every((card) => typeof card === 'string' && /^([2-9]|10|[JQKA])[SHDC]$/.test(card)),
      ) &&
      new Set([...saved.deal.lane, ...saved.deal.dealer]).size === 22 &&
      STAKES.includes(saved.stake) &&
      typeof saved.canDouble === 'boolean' &&
      Array.isArray(saved.moves) &&
      saved.moves.every((move: Move) => MOVES.includes(move));
    if (!valid || saved.moves.length > 9 || (!saved.canDouble && saved.moves.includes('double'))) return null;
    // Earlier saves used the same hand for both seats.
    if (!saved.other && saved.rival === undefined)
      Object.assign(saved, { other: saved.deal, same: true, rival: -1, hand: 0 });
    if (!checkSeats(saved)) return null;
    // Only legal prefixes can be resumed. A completed hand may still be revealing.
    for (let i = 0; i < saved.moves.length; i++) {
      if (done(saved.deal, saved.moves.slice(0, i)) || (i > 0 && saved.moves[i] === 'double')) return null;
    }
    return saved;
  } catch {
    return null;
  }
}

function save(round: Round | null) {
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

/** Both seats play against the same dealer. The better net result wins. */
export function BlackjackTable({ lang, toggle }: { lang: Lang; toggle: () => void }) {
  const { chips, history, settleDuel, refill } = usePurse();
  const [round, setRound] = useState(load);
  const [seatPrefs, setSeatPrefs] = useState<Seating>(() =>
    round ? { rival: round.rival, same: round.same, hand: round.hand } : preferences(),
  );
  const [step, setStep] = useState(0);
  const [wanted, setWanted] = useState(20);
  const rules = useRef<HTMLDialogElement>(null);
  const review = useRef<HTMLDialogElement>(null);
  const action = useRef<HTMLButtonElement>(null); // the rail's main button in every phase
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);

  const { same, rival } = seatPrefs;
  const recorded = rival >= 0;
  const rivalName = rivals[rival]?.short ?? t('EV Bot', '策略 AI');
  const sample = round && recordings(round);
  const show = useMemo(() => {
    if (!round || !done(round.deal, round.moves)) return null;
    const botMoves = rivalMoves(round);
    const mine = resolve(round.deal, round.moves);
    const bot = resolve(round.other, botMoves);
    const dealer = mine.dealer.length >= bot.dealer.length ? mine.dealer : bot.dealer;
    // One beat per bot move, the hole card, each dealer draw, then the verdict.
    return { botMoves, mine, bot, dealer, beats: botMoves.length + dealer.length };
  }, [round]);

  // Read the ticket from history, so a reload or a skipped reveal can never pay twice.
  const ticket = (round && history.find((entry) => entry.hand.key === round.deal.id)) || null;
  const paid = ticket !== null;
  const over = show !== null && paid && step >= show.beats;
  const playing = round !== null && show === null;
  const balance = ticket && !over ? chips - ticket.delta : chips;
  const outcome: Tone = !ticket || ticket.hand.winner === null ? 'tie' : ticket.hand.winner === 0 ? 'win' : 'loss';
  const broke = chips < STAKES[0];
  const budget = recorded ? chips / 2 : chips;
  const needReserve = !broke && budget < STAKES[0];
  const stake = wanted <= budget ? wanted : (STAKES.filter((s) => s <= budget).at(-1) ?? STAKES[0]);
  const mayDouble = playing && round.canDouble && round.moves.length === 0;

  const duels = history.filter((entry) => entry.hand.mode === 'blackjack' && (over || entry !== ticket));
  const [wins, draws, losses] = [0, null, 1].map((side) => duels.filter((entry) => entry.hand.winner === side).length);

  const beat = show ? step - show.botMoves.length : 0; // above zero once the dealer plays
  const myCards = round ? visible(round.deal, round.moves) : BACKS;
  const botCards = round ? visible(round.other, show?.botMoves.slice(0, step) ?? []) : BACKS;
  const dealerCards = !round ? BACKS : show && beat > 0 ? show.dealer.slice(0, beat + 1) : [round.deal.dealer[0], null];

  const focusAction = () => requestAnimationFrame(() => action.current?.focus());

  const changeSeat = (change: Partial<Seating>) => {
    if (round && !over) return;
    const next = { ...(over ? nextSeat(seatPrefs) : seatPrefs), ...change };
    setRound(null);
    setStep(0);
    setSeatPrefs(next);
    remember(next);
  };
  const start = () => {
    if ((round && !over) || broke || needReserve) return;
    beep(330, 440, 550);
    const current = over ? nextSeat(seatPrefs) : seatPrefs;
    setSeatPrefs(current);
    const next = beginRound(current, stake, chips);
    save(next);
    setRound(next);
    setStep(0);
    focusAction();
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

  useEffect(() => {
    if (round && show && !paid)
      settleDuel(round.deal.id, round.stake, show.mine.net, show.bot.net, rivals[round.rival]?.short, round.same);
  }, [round, show, paid, settleDuel]);

  useEffect(() => {
    if (!show || !paid || over) return;
    const still = calm();
    const timer = setTimeout(
      () => {
        if (!still && step < show.beats - 1) beep(...(step < show.botMoves.length ? [480, 640] : [300, 420]));
        setStep(still ? show.beats : step + 1);
      },
      still ? 300 : step === 0 ? 1100 : 800,
    );
    return () => clearTimeout(timer);
  }, [show, paid, over, step]);

  useEffect(() => {
    if (!over) return;
    remember(nextSeat(seatPrefs));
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
      if (e.key !== 'Enter') return;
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
    loss: t(rivalName + ' wins', rivalName + ' 赢了'),
    tie: t('Duel tied', '对决平手'),
  }[outcome];

  const banner = (): [string, string?] => {
    if (!round)
      return [
        same ? t('Same cards', '同牌对照') : t('Separate hands', '各自发牌'),
        recorded ? t('Neon replay · ' + rivalName, 'Neon 回放 · ' + rivalName) : t('Local EV Bot', '本地策略 AI'),
      ];
    if (!show) return [t('Your move', '轮到你了'), t("Bot's choice is hidden", 'AI 的选择暂不公开')];
    if (over) {
      if (!round.same)
        return [
          headline,
          t('You ', '你 ') + signed(ticket!.delta) + ' · ' + rivalName + ' ' + signed(show.bot.net * round.stake),
        ];
      const same = round.moves.every((move, i) => move === show.botMoves[i]);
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
      const move = moveNames[show.botMoves[step - 1]];
      return [rivalName + ' · ' + move[lang]];
    }
    if (round.moves.length > 0) return [t("Locked. Bot's turn.", '已锁定，轮到 AI。')];
    return [
      value(myCards as Card[]).natural ? t('Blackjack!', '黑杰克！') : t('Dealer checks the hole card', '庄家查看暗牌'),
    ];
  };
  const [headlineText, detail] = banner();

  const seats = [
    { name: t('You', '你'), cards: myCards, net: ticket?.delta ?? 0 },
    { name: rivalName, cards: botCards, net: show && ticket ? show.bot.net * ticket.stake : 0 },
  ];
  const seat = (side: 0 | 1) => {
    const { name, cards, net } = seats[side];
    const state = over ? (ticket!.hand.winner === side ? ' victor' : '') : playing && side === 0 ? ' turn' : '';
    return (
      <section className={`bj-hand${state}`} aria-label={name} tabIndex={side === 1 ? 0 : undefined}>
        {side === 1 && (
          <SeatHint
            lang={lang}
            name={name}
            action={
              show?.botMoves
                .slice(0, step)
                .map((m) => moveNames[m][lang])
                .join(' › ') || (round ? score(botCards as Card[]) : t('Waiting for deal', '等待发牌'))
            }
            note={
              over && show
                ? t('Final total: ', '最终点数 ') + score(show.bot.cards) + t(' · Net ', ' · 净收益 ') + signed(net)
                : round
                  ? t('Dealer shows ', '庄家明牌 ') +
                    round.deal.dealer[0].slice(0, -1) +
                    t('. Actions appear after your turn.', '。你的回合结束后才揭晓对手行动。')
                  : recorded
                    ? t('Recorded moves from a 32-hand Neon pilot.', '来自 32 局 Neon 试赛的实际选择。')
                    : t('Local bot estimates expected returns.', '本地 AI 比较各个动作的预期收益。')
            }
          />
        )}
        <Fan cards={cards} id={round?.deal.id ?? 'ready'} seat={side} label={name} lang={lang} />
        <p className="bj-ribbon">
          {name}
          {round && <strong>{score(cards as Card[])}</strong>}
        </p>
        {playing && side === 1 && (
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

      {(!round || over) && (
        <>
          <div className="bj-setup">
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => (document.getElementById('neon-seats') as HTMLDialogElement).showModal()}
            >
              {t('Rival', '对手')} · {rivalName} ▾
            </button>
            <button type="button" aria-pressed={same} onClick={() => changeSeat({ same: !same })}>
              {same ? t('Same cards', '同牌对照') : t('Separate hands', '各自发牌')} ⇄
            </button>
          </div>
          <NeonSeats
            lang={lang}
            selected={rival}
            onSelect={(index) => {
              if (index !== rival) changeSeat({ rival: index });
            }}
          />
        </>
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
      <p className={`bj-banner${over ? ` ${outcome}` : ''}`} role="status">
        <strong>{headlineText}</strong>
        {detail && <small>{detail}</small>}
      </p>

      <div className="bj-duel">
        {seat(0)}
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
        {seat(1)}
      </div>

      <div className="bj-rail">
        {(!round || over) && (
          <>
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
            {STAKES.map((amount) => (
              <button
                key={amount}
                type="button"
                className={`pt-chip${stake === amount && amount <= budget ? ' chosen' : ''}`}
                data-value={amount}
                aria-label={t(`Stake ${amount}`, `下注 ${amount}`)}
                aria-pressed={stake === amount && amount <= budget}
                disabled={amount > budget}
                onClick={() => {
                  beep(520);
                  setWanted(amount);
                }}
              />
            ))}
            {needReserve ? (
              <button className="pt-primary" type="button" onClick={() => changeSeat({ rival: -1 })}>
                {t('Need 20 · Play EV Bot', '需 20 枚 · 切到策略 AI')}
              </button>
            ) : broke ? (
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
              <button key="deal" ref={action} className="pt-primary" type="button" onClick={start}>
                {over ? t('Next hand', '下一手') : t('Deal', '发牌')}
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
        <h2 id="bj-rules-title">{t('Same cards. Better choices win.', '同样的牌，比谁选得好。')}</h2>
        <p>
          <strong>{t('The duel', '对决')}</strong>
          <br />
          {t(
            'Separate hands uses different cards from one deck. Same cards mirrors the opening hand and draws. Both seats face the same dealer. Higher net chips wins.',
            '默认各自发牌，双方从同一副牌拿不同的牌。同牌对照时双方起手和补牌顺序完全相同。两种玩法都共用庄家，比谁的净收益更高。',
          )}
        </p>
        <p>
          <strong>{t('Your chips', '你的筹码')}</strong>
          <br />
          {t(
            'Only your result against the dealer changes your chips, so you can win the duel and still lose chips. Blackjack pays 3:2.',
            '筹码只按你对庄家的结果结算，所以赢了对决也可能输筹码。黑杰克赔率 3:2。',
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
          {t(
            'Neon opponents replay recorded moves on selected hands. Keep twice your stake available so both sides can double. EV Bot uses local probabilities on fresh hands. Neither sees future cards.',
            'Neon 对手回放精选牌局中的真实模型动作。需保留两倍底注，保证双方均可加倍。策略 AI 用本地概率计算，每手重新洗牌。双方都看不到暗牌和后续牌。',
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
                <td />
                {seats.map(({ name }) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{t('Moves', '动作')}</th>
                {[round!.moves, show.botMoves].map((moves, i) => (
                  <td key={i}>{moves.map((move) => moveNames[move][lang]).join(' › ') || '–'}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">{t('Final hand', '最终点数')}</th>
                {[show.mine, show.bot].map(({ cards }, i) => (
                  <td key={i}>{score(cards)}</td>
                ))}
              </tr>
              <tr>
                <th scope="row">{t(`Against dealer (${score(show.dealer)})`, `对庄家（${score(show.dealer)}）`)}</th>
                {seats.map(({ name, net }) => (
                  <td key={name} className={toneOf(net)}>
                    {signed(net)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          {sample && (
            <section className="bj-peers">
              <strong>
                {t('Neon replay · rival hand', 'Neon 回放 · 对手手牌')} {sample.id}
              </strong>
              <p>
                {sample.lane.slice(0, 2).join(' ')} · {t('Dealer', '庄家')} {sample.dealer[0]}
                <br />
                {t('Single-deck best opening', '单副牌最优首步')} · {moveNames[sample.best as Move][lang]}
              </p>
              {sample.moves.map((line, i) => (
                <div key={i}>
                  <span>{rivals[i].short}</span>
                  <span>{line.map((m) => moveNames[m as Move][lang]).join(' › ')}</span>
                  <span>{signed(resolve(round!.other, line as Move[]).net * round!.stake)}</span>
                </div>
              ))}
            </section>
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
