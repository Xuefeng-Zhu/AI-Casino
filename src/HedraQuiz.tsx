import { isTrial } from './hostedAccess';
import { useEffect, useRef, useState } from 'react';
import { maxEntrants } from './hedraRoster';
import { requestMove, hedraError, type ModelMove, type PaidGame } from './hedraGames';

export type QuizTask = { modelId?: string; seat: number; id: string; side?: 'original' | 'modified'; lookup?: boolean };
export type QuizAnswer = ModelMove & { seat: number; id: string };
export type QuizJob = { tasks: QuizTask[]; done: Map<number, QuizAnswer>; tools: Map<number, ModelMove> };

// Keep successful lanes across explicit retries, including the first stage of Treg.
// Do not launch billable requests during render or on restore.
export async function runQuiz(
  game: PaidGame,
  job: QuizJob,
  signal: AbortSignal,
  progress: (n: number) => void,
  ask = requestMove,
) {
  const { tasks, done, tools } = job;
  signal.throwIfAborted();
  let stopped = false;
  // A rejected checkpoint must not leave a bad answer in the paid retry queue.
  function publish<T>(map: Map<number, T>, index: number, value: T) {
    map.set(index, value);
    try {
      progress(done.size + tools.size);
    } catch (error) {
      map.delete(index);
      throw error;
    }
  }
  async function solve(index: number) {
    const { id, seat, lookup, side, modelId } = tasks[index];
    if (done.has(index)) return;
    if (lookup && !tools.has(index)) {
      const choice = await ask(game, seat, { id }, signal, modelId);
      publish(tools, index, choice);
    }
    signal.throwIfAborted();
    if (stopped) return;
    const tool = tools.get(index);
    if (game === 'derby' && tool?.status === 'limit') {
      publish(done, index, { ...tool, id, seat });
    } else {
      const answer = await ask(game, seat, { id, side, lookup: tool?.move }, signal, modelId);
      publish(done, index, { ...answer, ms: answer.ms + (tool?.ms ?? 0), id, seat });
    }
  }
  if (game === 'derby') {
    // Keep model/leg indices fixed even when replies finish out of order.
    // One slow lane must not block other runners or monopolize the six slots.
    const pending = tasks.flatMap((_, i) => (done.has(i) ? [] : [i]));
    const running = new Map<number, number>();
    async function worker() {
      while (!stopped && pending.length) {
        signal.throwIfAborted();
        const next = pending.findIndex((i) => (running.get(tasks[i].seat) ?? 0) < 2);
        if (next === -1) return;
        const [index] = pending.splice(next, 1);
        const { seat } = tasks[index];
        running.set(seat, (running.get(seat) ?? 0) + 1);
        try {
          await solve(index);
        } catch (error) {
          stopped = true;
          throw error;
        } finally {
          running.set(seat, running.get(seat)! - 1);
        }
      }
    }
    // Drain in-flight calls before enabling Retry. Never resend their successes.
    const workers = await Promise.allSettled(Array.from({ length: Math.min(maxEntrants, pending.length) }, worker));
    const failure = workers.find((x) => x.status === 'rejected');
    if (failure) throw failure.reason;
  } else {
    const width = Math.min(4, new Set(tasks.map((t) => t.seat)).size);
    for (let i = 0; i < tasks.length; i += width) {
      signal.throwIfAborted();
      const batch = await Promise.allSettled(tasks.slice(i, i + width).map((_, j) => solve(i + j)));
      const failure = batch.find((x) => x.status === 'rejected');
      if (failure) throw failure.reason;
    }
  }
  signal.throwIfAborted();
  return tasks.map((_, index) => done.get(index)!);
}

// Reserve a slot before starting a call. Count from completion (slightly
// conservative) so network latency cannot put the next batch over 60/min.
// Other tabs/tables can still use the server's allowance. A server rejection
// is surfaced like any other failure and never causes an automatic retry.
export function quizWindow(ask: typeof requestMove) {
  const key = 'casino:quiz:completed:1';
  let times: number[] = [];
  let active = 0;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    if (Array.isArray(saved)) times = saved.filter((t) => Number.isSafeInteger(t) && t <= Date.now()).slice(-60);
  } catch {
    /* Optional tab storage. */
  }
  return (waiting: (seconds: number) => void): typeof requestMove =>
    async (...args) => {
      const signal = args[3];
      for (;;) {
        signal?.throwIfAborted();
        const now = Date.now();
        times = times.filter((t) => t + 60001 > now);
        if (times.length + active < 60) break;
        const delay = Math.max(1, times[0] + 60001 - now);
        waiting(Math.ceil(delay / 1000));
        await new Promise((resolve) => setTimeout(resolve, Math.min(1000, delay)));
      }
      active++;
      waiting(0);
      try {
        return await ask(...args);
      } finally {
        active--;
        times.push(Date.now());
        try {
          sessionStorage.setItem(key, JSON.stringify(times));
        } catch {
          /* Memory-only if storage is unavailable. */
        }
      }
    };
}
const queuedAsk = quizWindow(requestMove);
type Pending = QuizJob & { finish: (results: QuizAnswer[]) => void; checkpoint?: (state: QuizJob) => void };
export function useQuiz(game: 'derby' | 'arena', zh: boolean) {
  const [job, setJob] = useState<Pending>();
  const [progress, update] = useState(0);
  const [wait, countdown] = useState(0);
  const [error, fail] = useState<unknown>();
  const active = useRef<AbortController | null>(null);
  const stop = () => {
    active.current?.abort();
    active.current = null;
  };
  useEffect(() => stop, []);
  function cancel() {
    stop();
    setJob(undefined);
    fail(undefined);
    update(0);
    countdown(0);
  }
  async function execute(batch: Pending) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    fail(undefined);
    try {
      const result = await runQuiz(
        game,
        batch,
        controller.signal,
        (n) => {
          if (!controller.signal.aborted) {
            batch.checkpoint?.(batch);
            update(n);
          }
        },
        queuedAsk((n) => {
          if (!controller.signal.aborted) countdown(n);
        }),
      );
      if (controller.signal.aborted) return;
      batch.finish(result);
      cancel();
    } catch (e) {
      if (!controller.signal.aborted) fail(e);
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  function begin(source: QuizTask[] | QuizJob, finish: Pending['finish'], checkpoint?: Pending['checkpoint']) {
    if (job || active.current) return;
    const state = Array.isArray(source) ? { tasks: source, done: new Map(), tools: new Map() } : source;
    const pending = { ...state, finish, checkpoint };
    update(pending.done.size + pending.tools.size);
    setJob(pending);
    void execute(pending);
  }
  const total = job ? job.tasks.length + job.tasks.filter((t) => t.lookup).length : 0;
  const panel = job && (
    <div className="ac-row hq-status" role="status">
      <span>
        Hedra · {progress}/{total}{' '}
        {error
          ? hedraError(error, zh)
          : wait
            ? zh
              ? `每分钟限 60 次 · ${wait} 秒后继续`
              : `60 calls/min · resuming in ${wait}s`
            : zh
              ? '正在答题…'
              : 'Answering…'}
      </span>
      {!!error && (
        <button onClick={() => execute(job)}>
          {zh ? '仅重试缺失回答' : 'Retry missing'}
          {!isTrial() && (zh ? ' · 付费' : ' · Paid')}
        </button>
      )}
      <button onClick={cancel}>{zh ? '取消 · 不扣筹码' : 'Cancel · No chips'}</button>
    </div>
  );
  return { begin, panel, busy: !!job, wait, error, cancel, retry: () => job && execute(job) };
}
