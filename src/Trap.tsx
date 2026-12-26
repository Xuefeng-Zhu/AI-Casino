import './trap.css';
import { useIdentity, ArenaIdentity } from './identity';
import {demos} from './lab';
const houses=[...new Set(demos.map(s=>s.model))];
import { useEffect, useRef, useState } from 'react';
import type { Lang } from './lab';
import { usePurse } from './parlor';
import type { Ticket } from './parlor';
import { dealTraps } from './traps';

const STAKES = [10, 25, 50];
const FLIPS = 5;
const SETTLED = FLIPS + 1; // one extra step lets the last tile land before the result
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const caseHref = (id: string) => `#case/${encodeURIComponent(id)}`;

let audio: AudioContext | undefined;
function beep(...notes: number[]) {
  try {
    if (localStorage.getItem('ai-casino:sound') === 'off') return;
    const ctx = (audio ??= new AudioContext());
    void ctx.resume();
    notes.forEach((hz, i) => {
      const at = ctx.currentTime + i * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.04, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.1);
    });
  } catch {
    // Sound is optional.
  }
}

/** Best of three: spot which of two edits costs the model correct answers. */
export function Trap({ lang, toggle }: { lang: Lang; toggle: () => void }) {
  const { chips, history, settle, refill } = usePurse();
  const [round, setRound] = useState(() => dealTraps(history));
  const [wins, setWins] = useState<[number, number]>([0, 0]); // earlier hands only
  const [peekKey, setPeekKey] = useState<string | null>(null); // hand the match's peek was spent on
  const [pick, setPick] = useState<0 | 1 | null>(null);
  const [wanted, setWanted] = useState(25);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [flips, setFlips] = useState(0);
  const [detail, setDetail] = useState<0 | 1>(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const action = useRef<HTMLButtonElement>(null); // the rail's main button in every phase
  const firstCard = useRef<HTMLButtonElement>(null);
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);

  const { hand, cards } = round;
  const seat=houses.indexOf(round.model);
  const mask=useIdentity(hand.key,houses,lang,{single:true,pick:seat,demo:true});
  const done = ticket !== null && flips >= SETTLED;
  const model=done?round.model:mask.name(seat);
  const won = ticket !== null && ticket.pick === hand.winner;
  const score = [wins[0] + (done && won ? 1 : 0), wins[1] + (done && !won ? 1 : 0)] as [number, number];
  const over = Math.max(...score) >= 2;
  const seen = Math.max(flips, peekKey === hand.key ? 2 : 0);
  const broke = chips < STAKES[0];
  const stake = wanted <= chips ? wanted : (STAKES.filter((s) => s <= chips).at(-1) ?? STAKES[0]);
  // The purse settles on lock, so hide the change until the last flip.
  const balance = ticket && !done ? chips - ticket.delta : chips;
  const delta = ticket ? `${ticket.delta < 0 ? '−' : '+'}${Math.abs(ticket.delta)}` : '';

  const focusSoon = (ref: typeof action) => requestAnimationFrame(() => ref.current?.focus());

  const choose = (side: 0 | 1) => {
    if (ticket) return;
    beep(392);
    setPick(side);
  };
  const peek = () => {
    if (ticket || peekKey) return;
    beep(660, 880);
    setPeekKey(hand.key);
  };
  const lock = () => {
    if (ticket || pick === null || broke) return;
    beep(220, 330);
    setFlips(seen);
    setTicket(settle(hand, pick, stake));
    focusSoon(action);
  };
  const next = () => {
    if (!done) return;
    beep(440);
    setWins(over ? [0, 0] : score);
    if (over) setPeekKey(null);
    setRound(dealTraps(history));
    setPick(null);
    setTicket(null);
    setFlips(0);
    focusSoon(firstCard);
  };

  useEffect(() => {
    if (!ticket || flips >= SETTLED) return;
    const still = calm();
    const timer = setTimeout(() => {
      if (!still && flips < FLIPS) beep(cards[ticket.pick].hits[flips] ? 620 : 200);
      setFlips(still ? SETTLED : flips + 1);
    }, still ? 300 : flips === FLIPS - 1 ? 1100 : 600);
    return () => clearTimeout(timer);
  }, [ticket, flips, cards]);

  useEffect(() => {
    if (!done) return;
    if (!dialog.current?.open) action.current?.focus();
    beep(...(won ? (over ? [523, 659, 784, 1047, 1319] : [523, 659, 784]) : [330, 247, 165]));
  }, [done, won, over]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A held Enter must not run through lock, skip and next.
      if (e.repeat) return void (e.key === 'Enter' && e.preventDefault());
      if (dialog.current?.open || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '1' || e.key === '2') {
        if (ticket) return;
        choose(e.key === '1' ? 0 : 1);
        focusSoon(action);
      } else if (e.key.toLowerCase() === 'p') {
        peek();
      } else if (e.key === 'Enter' && !(e.target as Element).closest?.('a, button')) {
        e.preventDefault();
        action.current?.click();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const headline = over
    ? won ? t('Match won!', '赢下整场！') : t('House wins the match', '庄家赢下整场')
    : done
      ? won ? t(`You win ${delta}`, `赢了 ${delta}`) : t(`You lose ${delta}`, `输了 ${delta}`)
      : ticket ? t('Revealing...', '揭晓中...') : t('Which edit trips it up?', '哪处改动会难倒它？');
  const trap = cards[hand.winner === 1 ? 1 : 0];
  const lost = trap.before - trap.after;
  const info = cards[detail];

  return (
    <main className="pt trap" lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a className="pt-lobby" href="#lobby">‹ {t('Lobby', '大厅')}</a>
      <button className="pt-lang" type="button" onClick={toggle} lang={lang === 'zh' ? 'en' : 'zh'}>
        {t('中文', 'English')}
      </button>
      <h1 className="pt-title">{t('Trap the AI', '难倒 AI')}</h1>
      <div className="pt-wallet" role="group" aria-label={t(`${balance} chips`, `${balance} 筹码`)}>
        <i className="pt-coin" aria-hidden="true" />
        <strong>{balance.toLocaleString('en-US')}</strong>
      </div>
      <small className="pt-demo" title={t('Results are synthetic', '结果为合成数据')}>{t('Demo', '演示')}</small>

      <ArenaIdentity mask={mask} locked={!!ticket} revealed={done} reset={()=>{setPick(null);setRound(dealTraps(history));}}/>
      <section className="tr-board">
        <small>
          {t(`Hand ${wins[0] + wins[1] + 1}/3 · ${model} · Only one edit hurts`, `第 ${wins[0] + wins[1] + 1}/3 手 · ${model} · 只有一处改动会让它退步`)}
        </small>
        <strong role="status">{headline}</strong>
        <div className="tr-score" role="group" aria-label={t(`You ${score[0]}, House ${score[1]}. First to 2.`, `你 ${score[0]}，庄家 ${score[1]}。先赢 2 手。`)}>
          {[t('You', '你'), t('House', '庄家')].map((name, side) => (
            <span key={side}>
              {name}
              {[0, 1].map((n) => <i key={n} className={`tr-pip${score[side] > n ? ' on' : ''}`} aria-hidden="true" />)}
            </span>
          ))}
        </div>
      </section>

      <div className="tr-pair" role="group" aria-label={t('Pick the edit that costs it correct answers', '选出让它答对变少的改动')}>
        {([0, 1] as const).map((side) => {
          const { sample, challenge, short, before, after, hits, oldAnswers } = cards[side];
          const total = hits.length;
          const arrow = after < before ? '↓' : after > before ? '↑' : '=';
          const state = `${pick === side ? ' chosen' : ''}${done && hand.winner === side ? ' won' : ''}${done && pick === side && !won ? ' miss' : ''}`;
          const spoken = hits.map((hit, i) => (i >= seen ? t('hidden', '未揭晓') : hit ? t('correct', '答对') : t('wrong', '答错')));
          return (
            <article key={challenge.id} className={`tr-card${state}`}>
              <button
                ref={side === 0 ? firstCard : undefined}
                className="tr-face"
                type="button"
                aria-pressed={pick === side}
                aria-keyshortcuts={String(side + 1)}
                disabled={ticket !== null}
                onClick={() => choose(side)}
              >
                <span className="tr-meta">{challenge.title[lang]} · {t('Original', '原题')} {before}/{total}</span>
                <strong>{short[lang]}</strong>
                <div className="tr-strip" role="img" aria-label={t(`Answers: ${spoken.join(', ')}`, `回答：${spoken.join('，')}`)}>
                  {hits.map((hit, i) => {
                    const old = !hit && sample.modified[i]?.answer === challenge.truth[0];
                    return (
                      // Flips are already timed here, so cancel the stylesheet's stagger.
                      <i key={i} style={{ animationDelay: '0s' }} className={`tr-tile${i >= seen ? '' : hit ? ' hit' : old ? ' fail old' : ' fail'}`}>
                        {i >= seen ? '?' : hit ? '✓' : '×'}
                      </i>
                    );
                  })}
                </div>
                <small className="tr-readout">
                  {before}/{total} → {done ? `${after}/${total} ${arrow}` : '?'}
                  {done && oldAnswers > 0 && t(` · ${oldAnswers} old answer${oldAnswers === 1 ? '' : 's'}`, ` · ${oldAnswers} 次照搬旧答案`)}
                </small>
              </button>
              <button
                className="tr-details"
                type="button"
                aria-haspopup="dialog"
                aria-label={t(`Details: ${challenge.title.en}`, `详情：${challenge.title.zh}`)}
                onClick={() => { setDetail(side); dialog.current?.showModal(); }}
              >
                {t('Details', '详情')}
              </button>
            </article>
          );
        })}
      </div>

      <div className="tr-rail">
        {!ticket && (
          <>
            <button className="tr-peek" type="button" aria-keyshortcuts="P" disabled={peekKey !== null} onClick={() => { peek(); focusSoon(firstCard); }}>
              {peekKey ? t('Peek used', '已偷看') : <>{t('Peek ×1', '偷看 ×1')} <small>{t('2 answers, once per match', '各看 2 次回答，每场一次')}</small></>}
            </button>
            {STAKES.map((value) => (
              <button
                key={value}
                type="button"
                className={`pt-chip${stake === value && !broke ? ' chosen' : ''}`}
                data-value={value}
                aria-label={t(`Stake ${value}`, `下注 ${value}`)}
                aria-pressed={stake === value && !broke}
                disabled={value > chips}
                onClick={() => { beep(520); setWanted(value); }}
              />
            ))}
            {broke ? (
              <button ref={action} className="pt-primary" type="button" onClick={() => { beep(440, 660); refill(); }}>{t('Refill chips', '补充筹码')}</button>
            ) : (
              <button ref={action} className="pt-primary" type="button" disabled={pick === null} onClick={lock}>
                {pick === null ? t('Pick a card', '先选一张') : t('Lock pick', '锁定')}
              </button>
            )}
          </>
        )}
        {ticket && !done && (
          <button ref={action} className="tr-peek" type="button" onClick={() => setFlips(SETTLED)}>{t('Skip', '跳过')}</button>
        )}
        {ticket && done && (
          <>
            <a className="tr-evidence" href={caseHref(cards[ticket.pick].sample.id)} target="_blank" rel="noopener">{t('See evidence ↗', '查看证据 ↗')}</a>
            <span className="tr-progress">
              {over && `${delta} · `}
              {t(`${trap.short.en} cost it ${lost} answer${lost === 1 ? '' : 's'}`, `「${trap.short.zh}」让它少对 ${lost} 次`)}
            </span>
            <button ref={action} className="pt-primary" type="button" onClick={next}>{over ? t('Rematch', '再来一场') : t('Next hand', '下一手')}</button>
          </>
        )}
      </div>

      <dialog className="pt-dialog" ref={dialog} aria-labelledby="tr-dialog-title">
        <h2 id="tr-dialog-title">{info.challenge.title[lang]}</h2>
        <p><strong>{t('What changed', '改了什么')}</strong><br /><mark>{info.challenge.change[lang]}</mark></p>
        <p><strong>{t('Original', '原题')}</strong><br />{info.challenge.original[lang]}</p>
        <p><strong>{t('Changed', '改后')}</strong><br />{info.challenge.modified[lang]}</p>
        {done ? (
          <>
            <p>
              <strong>{t(`${model}'s answers after the change`, `${model} 改题后的回答`)}</strong><br />
              {info.sample.modified.map((trial, i) => `${trial.answer} ${info.hits[i] ? '✓' : '×'}`).join('  ')}<br />
              {t(`Original answer: ${info.challenge.truth[0]} · Correct now: ${info.challenge.truth[1]}`, `原题答案：${info.challenge.truth[0]} · 现在正确：${info.challenge.truth[1]}`)}
            </p>
            <p><a href={caseHref(info.sample.id)} target="_blank" rel="noopener"><u>{t('Full evidence ↗', '完整证据 ↗')}</u></a></p>
          </>
        ) : (
          <p>{t('Only one of the two edits lowers the number of correct answers. Find it. First to 2 hands wins.', '两处改动中只有一处会让答对次数变少。把它找出来，先赢 2 手者胜。')}</p>
        )}
        <button className="pt-primary" type="button" onClick={() => dialog.current?.close()}>{t('Close', '关闭')}</button>
      </dialog>
    </main>
  );
}
