import { useEffect, useEffectEvent, useRef, useState } from 'react';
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
  const current = useRef(run);
  const [size, setSize] = useState(10);
  const stake = size > chips ? 10 : size;
  function update(next: T | null) {
    current.current = next;
    try {
      if (next) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {}
    setRun(next);
  }
  // The race clock and background replies can both update the saved hand
  // before React renders. Merge against the latest write, never an old render.
  function patch(id: string, fields: Partial<T>) {
    const last = current.current;
    if (last?.id === id) update({ ...last, ...fields });
  }
  function start(data: Omit<T, 'id' | 'stake'>, roundId = crypto.randomUUID()) {
    if (chips < stake) return;
    beep(440, 660, 880);
    const next = { ...data, id: mode + '-' + roundId, stake } as T;
    update(next);
    return next;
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
  return { run, update, patch, start, finish, bet, zh, stake };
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
export function useClock(
  active: boolean,
  delay: number,
  advance: () => void,
  zh: boolean,
  stage?: { index: number; ready: boolean },
) {
  const [paused, pause] = useState(false);
  const tick = useEffectEvent(advance);
  const ready = stage?.ready ?? true;
  const cursor = stage?.index ?? advance;
  const staged = stage !== undefined;
  const since = useRef(0);
  // A new answer or countdown must not restart an animation already playing.
  useEffect(() => {
    since.current = performance.now();
  }, [cursor, active, paused]);
  useEffect(() => {
    if (!active) {
      if (paused) pause(false);
      return;
    }
    if (paused || !ready) return;
    const remaining = staged ? Math.max(0, delay - (performance.now() - since.current)) : delay;
    const timer = setTimeout(() => tick(), remaining);
    return () => clearTimeout(timer);
  }, [cursor, active, delay, paused, ready, staged]);
  return (
    <div className="ac-row">
      <button onClick={() => pause(!paused)}>{paused ? (zh ? '继续' : 'Resume') : zh ? '暂停' : 'Pause'}</button>
      <button
        disabled={!ready}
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
