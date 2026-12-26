import { HedraArena } from './HedraArena';
import { hedraEnabled } from './hedraGames';
import './table.css';
import { useEffect, useRef, useState } from 'react';
import { useIdentity, ArenaIdentity } from './identity';
import { assess, challenges, demos } from './lab';
import type { Lang, Text } from './lab';
import { deal, usePurse } from './parlor';
import type { Mode, Ticket } from './parlor';
// Resolves to Showdown.tsx. Without the extension, macOS would load showdown.ts instead.
import { Showdown } from './Showdown.jsx';
import { beep, calm, celebrate } from './tableFx';
import { Trap } from './Trap';

type Props = { lang: Lang; toggle: () => void; mode: Mode };

const STAKES = [10, 25, 50];
const names: Record<Mode, Text> = {
  showdown: { en: 'Model Showdown', zh: '模型对决' },
  trap: { en: 'Trap the AI', zh: '难倒 AI' },
  blind: { en: 'Blind Bet', zh: '盲猜' },
};
const duelRule: Text = {
  en: 'Both answer the changed question several times. More correct answers wins. A tie returns your chips.',
  zh: '双方多次回答改后的题目，答对更多者胜。平局退回筹码。',
};
const rules: Record<Mode, Text> = {
  showdown: duelRule,
  blind: duelRule,
  trap: {
    en: 'Drops: fewer correct answers after the change. Holds: the same or more.',
    zh: '下滑：改题后答对次数变少。守住：不变或更多。',
  },
};

function Game({ lang, toggle, mode }: Props) {
  const { chips, history, settle, refill } = usePurse();
  const [hand, setHand] = useState(() => deal(mode, history));
  const [pick, setPick] = useState<0 | 1>(0);
  const [wanted, setWanted] = useState(25);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [shown, setShown] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const spinner = useRef<HTMLElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const firstZone = useRef<HTMLButtonElement>(null);
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);

  const broke = chips < STAKES[0];
  const stake = wanted <= chips ? wanted : (STAKES.filter((s) => s <= chips).at(-1) ?? STAKES[0]);
  const sample = demos.find((s) => s.id === hand.sampleIds[0]);
  const participants = hand.sampleIds.map((id) => demos.find((d) => d.id === id)!);
  const mask = useIdentity(
    hand.key,
    participants.map((s) => s.model),
    lang,
    { pick, demo: true },
  );
  const order = mask.order as (0 | 1)[];
  const scores = participants.map(assess);
  const challenge = challenges.find((c) => c.id === sample?.challengeId);
  // The purse settles at once, so hide the change until the reveal.
  const balance = ticket && !shown ? chips - ticket.delta : chips;

  useEffect(() => {
    if (!ticket) return;
    const still = calm();
    if (!still) {
      spinner.current?.animate(
        { scale: ['1 1', '0 1', '1 1'] },
        { duration: 300, iterations: Infinity, easing: 'steps(6)' },
      );
    }
    const timer = setTimeout(() => setShown(true), still ? 300 : 1500);
    return () => clearTimeout(timer);
  }, [ticket]);

  useEffect(() => {
    if (!shown || !ticket) return;
    if (!dialog.current?.open) next.current?.focus();
    if (ticket.delta > 0) {
      beep(523, 659, 784, 1047);
      return celebrate();
    }
    beep(...(ticket.delta < 0 ? [330, 247, 165] : [440, 440]));
  }, [shown, ticket]);

  const lock = () => {
    if (ticket || broke) return;
    beep(220, 330);
    const [left, right] = participants.map((s) => ({ en: s.model, zh: s.model }));
    setTicket(settle({ ...hand, left, right }, pick, stake));
  };
  const nextRound = () => {
    beep(440);
    setHand(deal(mode, history));
    setPick(0);
    setTicket(null);
    setShown(false);
    requestAnimationFrame(() => firstZone.current?.focus());
  };

  const tone = !ticket || ticket.delta === 0 ? 'tie' : ticket.delta > 0 ? 'win' : 'loss';
  const headline = {
    win: t(`You win +${ticket?.delta}`, `赢了 +${ticket?.delta}`),
    loss: t(`You lose −${Math.abs(ticket?.delta ?? 0)}`, `输了 −${Math.abs(ticket?.delta ?? 0)}`),
    tie: t('Tie, chips back', '平局，退回筹码'),
  }[tone];

  return (
    <main className="pt arena-blind" lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a className="pt-lobby" href="#lobby">
        ‹ {t('Lobby', '大厅')}
      </a>
      <button className="pt-lang" type="button" onClick={toggle} lang={lang === 'zh' ? 'en' : 'zh'}>
        {t('中文', 'English')}
      </button>
      <h1 className="pt-title">{names[mode][lang]}</h1>
      <div className="pt-wallet" role="group" aria-label={t(`${balance} chips`, `${balance} 筹码`)}>
        <i className="pt-coin" aria-hidden="true" />
        <strong>{balance.toLocaleString('en-US')}</strong>
      </div>
      <small className="pt-demo" title={t('Results are synthetic', '结果为合成数据')}>
        {t('Demo', '演示')}
      </small>

      <ArenaIdentity
        mask={mask}
        locked={!!ticket}
        revealed={shown}
        reset={() => {
          setHand(deal(mode, history));
          setPick(0);
        }}
      />
      <button className="pt-ticket" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <strong>{hand.title[lang]}</strong>
        <span>
          {t('Before', '改题前')} · {order.map((i) => scores[i].before + '/' + scores[i].total).join(' vs ')}
        </span>
        <em>{t('Read question', '查看题目')}</em>
      </button>
      <h2 className="pt-question">{hand.question[lang]}</h2>

      {!ticket && (
        <>
          <div className="pt-zones" role="group" aria-label={hand.question[lang]}>
            {order.map((side, position) => (
              <button
                key={side}
                ref={position === 0 ? firstZone : undefined}
                type="button"
                className={`pt-zone${pick === side ? ' chosen' : ''}`}
                aria-pressed={pick === side}
                onClick={() => {
                  beep(392);
                  setPick(side);
                }}
              >
                {pick === side && !broke && <i className="pt-chip" data-value={stake} aria-hidden="true" />}
                <strong>{mask.name(side)}</strong>
              </button>
            ))}
          </div>
          <div className="pt-controls" role="group" aria-label={t('Stake', '下注')}>
            {STAKES.map((value) => (
              <button
                key={value}
                type="button"
                className={`pt-chip${stake === value && !broke ? ' chosen' : ''}`}
                data-value={value}
                aria-label={t(`Stake ${value}`, `下注 ${value}`)}
                aria-pressed={stake === value && !broke}
                disabled={value > chips}
                onClick={() => {
                  beep(520);
                  setWanted(value);
                }}
              />
            ))}
            {broke ? (
              <button
                className="pt-primary"
                type="button"
                onClick={() => {
                  beep(440, 660);
                  refill();
                }}
              >
                {t('Refill chips', '补充筹码')}
              </button>
            ) : (
              <button className="pt-primary" type="button" onClick={lock}>
                {t('Lock pick', '锁定')}
              </button>
            )}
          </div>
        </>
      )}

      {ticket && !shown && (
        <div className="pt-reveal" role="status">
          <i ref={spinner} className="pt-chip" data-value={ticket.stake} aria-hidden="true" />
          <strong>{t('Revealing...', '揭晓中...')}</strong>
        </div>
      )}

      {ticket && shown && (
        <>
          <section className={`pt-result ${tone}`} id="pt-result">
            <strong>{headline}</strong>
            <p>
              {order.map((i) => participants[i].model + ' ' + scores[i].after + '/' + scores[i].total).join(' · ')}
              {hand.winner === null ? t(' · Tie', ' · 平局') : ''}
            </p>
          </section>
          <div className="pt-actions">
            {order.map((i) => (
              <a key={i} href={`#case/${encodeURIComponent(hand.sampleIds[i])}`}>
                {hand.sampleIds.length === 1
                  ? t('See evidence', '查看证据')
                  : t(`${participants[i].model} evidence`, `${participants[i].model} 证据`)}
              </a>
            ))}
            <button ref={next} className="pt-primary" type="button" aria-describedby="pt-result" onClick={nextRound}>
              {t('Next round', '下一局')}
            </button>
          </div>
        </>
      )}

      <dialog className="pt-dialog" ref={dialog} aria-labelledby="pt-dialog-title">
        <h2 id="pt-dialog-title">{hand.title[lang]}</h2>
        {challenge && (
          <p>
            <strong>{t('Original', '原题')}</strong>
            <br />
            {challenge.original[lang]}
          </p>
        )}
        <p>
          <strong>{t('Changed', '改后')}</strong>
          <br />
          {hand.prompt[lang]}
        </p>
        <p>
          <strong>{t('Rules', '规则')}</strong>
          <br />
          {rules[mode][lang]}
        </p>
        <button className="pt-primary" type="button" onClick={() => dialog.current?.close()}>
          {t('Close', '关闭')}
        </button>
      </dialog>
    </main>
  );
}

/** Switching tables starts a fresh hand. */
export function Table(props: Props) {
  const [demo, useDemoMode] = useState(false);
  if (hedraEnabled && !demo)
    return <HedraArena key={props.mode} {...props} title={names[props.mode]} demo={() => useDemoMode(true)} />;
  if (props.mode === 'trap') return <Trap lang={props.lang} toggle={props.toggle} />;
  if (props.mode === 'showdown') return <Showdown lang={props.lang} toggle={props.toggle} />;
  return <Game key={props.mode} {...props} />;
}
