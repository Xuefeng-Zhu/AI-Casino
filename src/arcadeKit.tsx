import { useEffect, useState } from 'react';
import type { Lang, Text } from './lab';
import type { ArcadeMode } from './games';
import { usePurse, type DerbyGuess } from './parlor';
import { beep, celebrate } from './tableFx';

export type Props = { mode: ArcadeMode; lang: Lang; toggle: () => void };
export { colors } from './CasinoArt';
export const label = (en: string, zh: string): Text => ({ en, zh });
const plus = (n: number) => (n > 0 ? '+' + n : String(n));
export function useGame<T extends { id: string; stake: number }>(props: Props) {
  const { mode, lang } = props,
    zh = lang === 'zh';
  const { chips, refill, settleArcade } = usePurse();
  const key = 'casino:arcade:' + (mode === 'derby' ? 2 : 1) + ':' + mode;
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
  function finish(delta: number, left: Text, right: Text, guess?: DerbyGuess, count?: number) {
    if (!run) return null;
    const ticket = settleArcade(run.id, mode, run.stake, delta, left, right, guess, count);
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
  return { run, update, start, finish, bet, zh, stake };
}
export function Outcome({
  zh,
  delta,
  reset,
  title,
}: {
  zh: boolean;
  delta: number | null;
  reset: () => void;
  title: string;
}) {
  return (
    <div className="ac-row ac-result" role="status">
      <strong>{title}</strong>
      <span data-negative={delta !== null && delta < 0}>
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
export function useClock(active: boolean, delay: number, advance: () => void, zh: boolean) {
  const [paused, pause] = useState(false);
  useEffect(() => {
    if (!active) {
      if (paused) pause(false);
      return;
    }
    if (paused) return;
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
export type TableProps = Props & { again: () => void };
