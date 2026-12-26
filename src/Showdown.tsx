import './showdown.css';
import { useIdentity, ArenaIdentity } from './identity';
import { useEffect, useRef, useState } from 'react';
import type { Lang } from './lab';
import { usePurse } from './parlor';
import type { Ticket } from './parlor';
import { dealBout, stakeHand } from './showdown';
import { beep, calm, celebrate, loudBeep } from './tableFx';

const STAKES = [10, 25, 50];
const FLIPS = 5;
const SETTLED = FLIPS + 1; // one extra step lets the last answer land before the verdict

const caseHref = (id: string) => `#case/${encodeURIComponent(id)}`;

/** Study both records, back a side, then watch five stored answers each, one pair at a time. */
export function Showdown({ lang, toggle }: { lang: Lang; toggle: () => void }) {
  const { chips, history, settle, refill } = usePurse();
  const [bout, setBout] = useState(() => dealBout(history));
  const [pick, setPick] = useState<0 | 1 | null>(null);
  const [bold, setBold] = useState(false);
  const [wanted, setWanted] = useState(25);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [step, setStep] = useState(0);
  const question = useRef<HTMLDialogElement>(null);
  const book = useRef<HTMLDialogElement>(null);
  const replay = useRef<HTMLDialogElement>(null);
  const action = useRef<HTMLButtonElement>(null); // the rail's main button in every phase
  const corners = useRef<(HTMLButtonElement | null)[]>([]);
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);

  const { hand, challenge, form } = bout;
  const done = ticket !== null && step >= SETTLED;
  const mask=useIdentity(hand.key,bout.sides.map(s=>s.name),lang,{pick,demo:true});
  const order=mask.order as (0|1)[];
  const sides=bout.sides.map((s,i)=>({...s,name:done?s.name:mask.name(i)}));
  const ordered=order.map(i=>sides[i]);
  const flipped = Math.min(step, FLIPS);
  const score = sides.map((side) => side.hits.slice(0, flipped).filter(Boolean).length);
  const broke = chips < STAKES[0];
  const stake = wanted <= chips ? wanted : (STAKES.filter((s) => s <= chips).at(-1) ?? STAKES[0]);
  // The purse settles on lock, so hide the change until the verdict.
  const balance = ticket && !done ? chips - ticket.delta : chips;
  const tone = !ticket || ticket.delta === 0 ? 'tie' : ticket.delta > 0 ? 'win' : 'loss';

  const focusAction = () => requestAnimationFrame(() => action.current?.focus());

  const choose = (side: 0 | 1) => {
    if (ticket) return;
    beep(392);
    setPick(side);
  };
  const lock = () => {
    if (ticket || pick === null || broke) return;
    beep(220, 330);
    setStep(0);
    setTicket(settle(stakeHand(bout, bold), pick, stake));
    focusAction();
  };
  const nextBout = () => {
    if (!done) return;
    beep(440);
    setBout(dealBout(history));
    setPick(null);
    setBold(false);
    setTicket(null);
    setStep(0);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.sd-ring .sd-side')?.focus());
  };

  useEffect(() => {
    if (!ticket || step >= SETTLED) return;
    const still = calm();
    const timer = setTimeout(() => {
      if (!still && step < FLIPS) {
        const sound = step === FLIPS - 1 ? loudBeep : beep;
        sound(...sides.map((side, i) => (side.hits[step] ? [620, 780][i] : [200, 170][i])));
        sides.forEach((side, i) => {
          if (!side.hits[step]) return;
          corners.current[i]?.animate(
            { transform: ['translateY(0)', 'translateY(-10px)', 'translateY(0)'] },
            { duration: 280, easing: 'steps(4)', composite: 'add' },
          );
        });
      }
      setStep(still ? SETTLED : step + 1);
    }, still ? 300 : step === FLIPS ? 900 : 600);
    return () => clearTimeout(timer);
  }, [ticket, step, sides]);

  useEffect(() => {
    if (!done || !ticket) return;
    if (!document.querySelector('dialog[open]')) action.current?.focus();
    if (ticket.delta > 0) {
      beep(523, 659, 784, 1047);
      return celebrate();
    }
    beep(...(ticket.delta < 0 ? [330, 247, 165] : [440, 440]));
  }, [done, ticket]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A held Enter must not run through lock, skip and next.
      if (e.repeat) return void (e.key === 'Enter' && e.preventDefault());
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      const side = e.key === '1' || e.key === 'ArrowLeft' ? 0 : e.key === '2' || e.key === 'ArrowRight' ? 1 : null;
      if (side !== null) {
        if (ticket) return;
        e.preventDefault();
        choose(order[side]);
        focusAction();
      } else if (e.key === 'Enter') {
        const control = (e.target as Element).closest?.('a, button');
        // Enter on a choice that is already made moves on instead of choosing it again.
        if (control && !control.matches('.sd-side.picked, .pt-chip.chosen')) return;
        e.preventDefault();
        action.current?.click();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const verdict = () => {
    if (!ticket) return '';
    const { winner, margin } = ticket.hand;
    const delta = `${ticket.delta < 0 ? '−' : '+'}${Math.abs(ticket.delta)}`;
    if (winner === null) {
      const tie = t(`Tie ${score[0]}–${score[1]}`, `平局 ${score[0]}–${score[1]}`);
      return margin === undefined
        ? t(`${tie} · Chips back`, `${tie} · 退回筹码`)
        : t(`${tie} · Need 2 · ${delta}`, `${tie} · 需净胜 2 · ${delta}`);
    }
    const name = sides[winner].name;
    if (ticket.pick === winner && ticket.delta < 0) {
      return t(`${name} by ${margin} · Need 2 · ${delta}`, `${name} 仅胜 ${margin} · 需净胜 2 · ${delta}`);
    }
    const result = `${score[winner]}–${score[1 - winner]}`;
    return t(`${name} wins ${result} · ${delta}`, `${name} ${result} 获胜 · ${delta}`);
  };

  const formTile = (side: 0 | 1, scores: [number, number]) => {
    const gap = scores[side] - scores[1 - side];
    if (gap > 0) return { kind: 'w', text: t('W', '胜') };
    return gap < 0 ? { kind: 'l', text: t('L', '负') } : { kind: 'd', text: t('D', '平') };
  };
  const spoken = (side: 0 | 1) =>
    sides[side].answers
      .map((answer, i) => (i >= flipped ? t('hidden', '未揭晓') : `${answer} ${sides[side].hits[i] ? t('correct', '正确') : t('wrong', '错误')}`))
      .join(t(', ', '，'));

  return (
    <main className="pt sd" lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a className="pt-lobby" href="#lobby">‹ {t('Lobby', '大厅')}</a>
      <button className="pt-lang" type="button" onClick={toggle} lang={lang === 'zh' ? 'en' : 'zh'}>
        {t('中文', 'English')}
      </button>
      <h1 className="pt-title">{t('Model Showdown', '模型对决')}</h1>
      <div className="pt-wallet" role="group" aria-label={t(`${balance} chips`, `${balance} 筹码`)}>
        <i className="pt-coin" aria-hidden="true" />
        <strong>{balance.toLocaleString('en-US')}</strong>
      </div>
      <small className="pt-demo" title={t('Results are synthetic', '结果为合成数据')}>{t('Demo', '演示')}</small>

      <ArenaIdentity mask={mask} locked={!!ticket} revealed={done} reset={()=>{setBout(dealBout(history));setPick(null);}}/>
      <button className="sd-bill" type="button" aria-haspopup="dialog" onClick={() => question.current?.showModal()}>
        <small>{challenge.category[lang]}</small>
        <strong>{challenge.title[lang]}</strong>
        <span>{challenge.change[lang]}</span>
        <em>{t('Read question ›', '查看题目 ›')}</em>
      </button>

      <div className="sd-ring" role="group" aria-label={t('Who gets more right?', '谁答对更多？')}>
        {order.flatMap((side,position) => {
          const fighter = sides[side];
          const state = `${(ticket ? ticket.pick : pick) === side ? ' picked' : ''}${done && hand.winner === side ? ' victor' : ''}`;
          const corner = (
            <button
              key={fighter.name}
              ref={(el) => { corners.current[side] = el; }}
              className={`sd-side${state}`}
              type="button"
              aria-pressed={(ticket ? ticket.pick : pick) === side}
              disabled={ticket !== null}
              aria-keyshortcuts={position === 0 ? '1 ArrowLeft' : '2 ArrowRight'}
              onClick={() => choose(side)}
            >
              <strong>{fighter.name}</strong>
              {ticket ? (
                <span key="race" className="sd-form" role="img" aria-label={spoken(side)}>
                  {fighter.answers.map((answer, i) => (
                    <i key={i} className={i >= flipped ? 'hidden' : fighter.hits[i] ? 'hit' : 'miss'}>
                      {i >= flipped ? '?' : answer}
                    </i>
                  ))}
                </span>
              ) : (
                <span key="form" className="sd-form">
                  {form.map(({ challenge: past, scores }) => {
                    const { kind, text } = formTile(side, scores);
                    return <i key={past.id} className={kind}>{text}</i>;
                  })}
                </span>
              )}
              <small>
                {ticket
                  ? flipped === 0
                    ? t('Ready', '就绪')
                    : t(`${score[side]}/${flipped} correct`, `答对 ${score[side]}/${flipped}`)
                  : t(`Original ${fighter.before}/${FLIPS}`, `原题 ${fighter.before}/${FLIPS}`)}
              </small>
            </button>
          );
          if (position === 1) return [corner];
          return [
            corner,
            <button key="scout" className="sd-scout" type="button" aria-haspopup="dialog" onClick={() => book.current?.showModal()}>
              <strong>VS</strong>
              <small>{t('Records', '战绩')}</small>
            </button>,
          ];
        })}
      </div>

      <div className="sd-rail">
        {!ticket && (
          <>
            <button
              className="sd-bold"
              type="button"
              aria-pressed={bold}
              onClick={() => { beep(bold ? 330 : 660); setBold(!bold); }}
            >
              {t('Win by 2+', '净胜 2+')} <small>{t('2× profit', '双倍收益')}</small>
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
              <button ref={action} className="pt-primary" type="button" onClick={() => { beep(440, 660); refill(); }}>
                {t('Refill chips', '补充筹码')}
              </button>
            ) : (
              <button ref={action} className="pt-primary" type="button" disabled={pick === null} onClick={lock}>
                {pick === null
                  ? t('Pick a side', '选择一方')
                  : t(`Back ${sides[pick].name} +${bold ? stake * 2 : stake}`, `押 ${sides[pick].name} +${bold ? stake * 2 : stake}`)}
                <small style={{ display: 'block', fontSize: 'max(14px, .5em)' }}>
                  {bold ? t('Tie or by 1: you lose', '平局或仅胜 1：算输') : t('Tie: chips back', '平局：退回筹码')}
                </small>
              </button>
            )}
          </>
        )}
        {ticket && (
          <>
            {/* One element throughout, so screen readers hear each score and the verdict. */}
            <strong role="status" className={done ? `sd-verdict ${tone}` : 'sd-live'}>
              {done ? verdict() : `${ordered[0].name} ${score[order[0]]}–${score[order[1]]} ${ordered[1].name}`}
            </strong>
            {done ? (
              <>
                <button className="sd-review" type="button" aria-haspopup="dialog" onClick={() => replay.current?.showModal()}>
                  {t('Replay', '回看')}
                </button>
                <button key="next" ref={action} className="pt-primary" type="button" onClick={nextBout}>{t('Next bout', '下一场')}</button>
              </>
            ) : (
              <button key="skip" ref={action} className="sd-skip" type="button" onClick={() => setStep(SETTLED)}>{t('Skip', '跳过')}</button>
            )}
          </>
        )}
      </div>

      <dialog className="pt-dialog" ref={question} aria-labelledby="sd-question-title">
        <h2 id="sd-question-title">{challenge.title[lang]}</h2>
        <p><strong>{t('Original', '原题')}</strong><br />{challenge.original[lang]}</p>
        <p><strong>{t('Changed', '改后')}</strong><br />{challenge.modified[lang]}</p>
        <p>
          <strong>{t('Rules', '规则')}</strong><br />
          {t(
            'Each side answers the changed question 5 times. More correct answers wins. A tie returns your chips.',
            '双方各回答改后的题目 5 次，答对更多者胜。平局退回筹码。',
          )}<br />
          {t(
            'Win by 2+: pays double if your side leads by 2 or more. Anything else loses your stake, ties included.',
            '净胜 2+：所选一方至少多对 2 题，收益翻倍。其他结果都输掉下注，平局也算输。',
          )}
        </p>
        <button className="pt-primary" type="button" onClick={() => question.current?.close()}>{t('Close', '关闭')}</button>
      </dialog>

      <dialog className="pt-dialog" ref={book} aria-labelledby="sd-book-title">
        <h2 id="sd-book-title">{t('Records', '战绩')}</h2>
        <p>{t('Correct answers on 3 other changed questions (synthetic).', '另外 3 道改后题的答对次数（合成数据）。')}</p>
        <table className="sd-book">
          <thead>
            <tr>
              <th scope="col">{t('Challenge', '题目')}</th>
              {ordered.map(({ name, wins, draws, losses }) => (
                <th key={name} scope="col">
                  {name}<br />
                  <small>{t(`${wins}W ${draws}D ${losses}L`, `${wins}胜 ${draws}平 ${losses}负`)}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {form.map(({ challenge: past, scores }) => (
              <tr key={past.id}>
                <th scope="row">
                  {past.title[lang]}
                  {past.kind === challenge.kind && (
                    <small className="sd-same"><b>{t('Same type', '同类题')}</b> {past.change[lang]}</small>
                  )}
                </th>
                {order.map((side) => (
                  <td key={side} className={scores[side] > scores[1 - side] ? 'hot' : undefined}>{scores[side]}/{FLIPS}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          <strong>{t('This question, original version', '本题原题')}</strong><br />
          {ordered.map(({ name, before }) => `${name} ${before}/${FLIPS}`).join(' · ')}
        </p>
        <button className="pt-primary" type="button" onClick={() => book.current?.close()}>{t('Close', '关闭')}</button>
      </dialog>

      {done && (
        <dialog className="pt-dialog" ref={replay} aria-labelledby="sd-replay-title">
          <h2 id="sd-replay-title">{t('Replay', '回看')}</h2>
          <p>
            {challenge.change[lang]}<br />
            <strong>{t(`Correct answer: ${challenge.truth[1]}`, `正确答案：${challenge.truth[1]}`)}</strong>
            {t(` (was ${challenge.truth[0]})`, `（原为 ${challenge.truth[0]}）`)}
          </p>
          <p className="sd-shift">
            <strong>{t('Correct answers, original → changed', '答对次数，原题 → 改后')}</strong><br />
            {order.map((i) => {const {name,before}=sides[i];return (
              <span key={name}>{name} {before}/{FLIPS} → {score[i]}/{FLIPS}</span>
            );})}
          </p>
          <table className="sd-book">
            <thead>
              <tr>
                <th scope="col">{t('Answer', '回答')}</th>
                {ordered.map(({ name }) => <th key={name} scope="col">{name}</th>)}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: FLIPS }, (_, i) => (
                <tr key={i}>
                  <th scope="row">{i + 1}</th>
                  {ordered.map(({ name, answers, hits }) => (
                    <td key={name} className={hits[i] ? 'hot' : undefined}>{answers[i]} {hits[i] ? '✓' : '×'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {order.map((i,position)=>{const id=hand.sampleIds[i];return (
              <span key={id}>
                {position > 0 && ' · '}
                <a href={caseHref(id)} target="_blank" rel="noopener"><u>{t(`${sides[i].name} evidence ↗`, `${sides[i].name} 证据 ↗`)}</u></a>
              </span>
            );})}
          </p>
          <button className="pt-primary" type="button" onClick={() => replay.current?.close()}>{t('Close', '关闭')}</button>
        </dialog>
      )}
    </main>
  );
}
