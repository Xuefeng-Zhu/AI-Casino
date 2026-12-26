import { useEffect, useRef, useState } from 'react';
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
  for (let i = 0; i < tasks.length; i += 3) {
    signal.throwIfAborted();
    const batch = await Promise.allSettled(
      tasks.slice(i, i + 3).map(async ({ id, seat, lookup, side, modelId }, j) => {
        const index = i + j;
        if (done.has(index)) return;
        if (lookup && !tools.has(index)) {
          const choice = await ask(game, seat, { id }, signal, modelId);
          tools.set(index, choice);
          progress(done.size + tools.size);
        }
        signal.throwIfAborted();
        const tool = tools.get(index);
        if (game === 'derby' && tool?.status === 'limit') {
          done.set(index, { ...tool, id, seat });
          progress(done.size + tools.size);
          return;
        }
        const answer = await ask(game, seat, { id, side, lookup: tool?.move }, signal, modelId);
        done.set(index, { ...answer, ms: answer.ms + (tool?.ms ?? 0), id, seat });
        progress(done.size + tools.size);
      }),
    );
    const failure = batch.find((x) => x.status === 'rejected');
    if (failure) throw failure.reason;
  }
  return tasks.map((_, index) => done.get(index)!);
}

type Pending = QuizJob & { finish: (results: QuizAnswer[]) => void };
export function useQuiz(game: 'derby' | 'arena', zh: boolean) {
  const [job, setJob] = useState<Pending>();
  const [progress, update] = useState(0);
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
  }
  async function execute(batch: Pending) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    fail(undefined);
    try {
      const result = await runQuiz(game, batch, controller.signal, (n) => {
        if (!controller.signal.aborted) update(n);
      });
      if (controller.signal.aborted) return;
      batch.finish(result);
      cancel();
    } catch (e) {
      if (!controller.signal.aborted) fail(e);
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  function begin(tasks: QuizTask[], finish: Pending['finish']) {
    if (job || active.current) return;
    const pending = { tasks, finish, done: new Map(), tools: new Map() };
    setJob(pending);
    void execute(pending);
  }
  const total = job ? job.tasks.length + job.tasks.filter((t) => t.lookup).length : 0;
  const panel = job && (
    <div className="ac-row hq-status" role="status">
      <span>
        Hedra · {progress}/{total} {error ? hedraError(error, zh) : zh ? '正在答题…' : 'Answering…'}
      </span>
      {!!error && <button onClick={() => execute(job)}>{zh ? '仅重试缺失回答 · 付费' : 'Retry missing · Paid'}</button>}
      <button onClick={cancel}>{zh ? '取消 · 不扣筹码' : 'Cancel · No chips'}</button>
    </div>
  );
  return { begin, panel, busy: !!job };
}
