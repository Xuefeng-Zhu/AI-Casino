/// <reference types="vite/client" />
import { useSyncExternalStore } from 'react';
import { reportProblem } from './monitor';
import { ConvexClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { ConvexError } from 'convex/values';
import { admit, score } from '../convex/schema';
import { demos, parseBatches } from './lab';
import type { Batch, Outcome, Round, Sample } from './lab';

type Data = { samples: Sample[]; rounds: Round[] }; // samples excludes demos
type Snapshot = Data & {
  balance: number;
  ready: boolean;
  online: boolean;
  busy: boolean;
  error: string;
};
type Actions = {
  play: (id: string, pick: Outcome) => Promise<Round>;
  ingest: (batches: Batch[]) => Promise<number>;
};
type Disk = Pick<Storage, 'getItem' | 'setItem'>;

const DATA_KEY = 'ai-casino:lab';
const PLAYER_KEY = 'ai-casino:player';
const OUTCOMES: Outcome[] = ['Regression', 'Stable', 'Improved', 'Inconclusive'];

const stateRef = makeFunctionReference<'query', { player: string }, Data>('lab:state');
const playRef = makeFunctionReference<
  'mutation', { player: string; sampleId: string; pick: Outcome }, Round
>('lab:play');
const ingestRef = makeFunctionReference<
  'mutation', { player: string; batches: Batch[] }, number
>('lab:ingest');

function message(cause: unknown): string {
  if (cause instanceof ConvexError) return String(cause.data);
  return cause instanceof Error ? cause.message : String(cause);
}

function playerKey(disk: Disk): string {
  const saved = disk.getItem(PLAYER_KEY);
  if (saved && /^[0-9a-f]{64}$/.test(saved)) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  disk.setItem(PLAYER_KEY, key);
  return key;
}

function localScore(samples: Sample[], id: string, pick: Outcome, at: number): Round | undefined {
  const sample = [...demos, ...samples].find((s) => s.id === id);
  return sample ? score(sample, pick, at) : undefined;
}

/** Revalidates saved data and recomputes every score, so edited rewards are ignored. */
function readLocal(disk: Disk): Data {
  const data: Data = { samples: [], rounds: [] };
  try {
    const raw = JSON.parse(disk.getItem(DATA_KEY) ?? '{}');
    const saved: unknown[] = Array.isArray(raw.samples) ? raw.samples : [];
    for (let i = 0; i < saved.length; i += 50) {
      const batches = parseBatches({ version: 1, batches: saved.slice(i, i + 50) });
      data.samples.push(...admit(batches, 'import', [...demos, ...data.samples], data.samples.length));
    }
    for (const round of Array.isArray(raw.rounds) ? raw.rounds : []) {
      if (typeof round?.sampleId !== 'string' || !OUTCOMES.includes(round.pick) || !Number.isFinite(round.at)) continue;
      if (data.rounds.some((r) => r.sampleId === round.sampleId)) continue;
      const scored = localScore(data.samples, round.sampleId, round.pick, round.at);
      if (scored) data.rounds.push(scored);
    }
  } catch {
    // Unreadable data keeps whatever was valid before the failure.
  }
  return data;
}

export function createLab(getDisk: () => Disk, url?: string) {
  const listeners = new Set<() => void>();
  let pending = 0;
  let snapshot: Snapshot = {
    samples: demos, rounds: [], balance: 0, ready: false, online: false, busy: false, error: '',
  };
  const set = (patch: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
  };
  const show = ({ samples, rounds }: Data) =>
    set({
      samples: [...demos, ...samples],
      rounds,
      balance: rounds.reduce((sum, round) => sum + round.delta, 0),
      ready: true,
    });
  const run = async <T>(work: () => T | Promise<T>): Promise<T> => {
    pending += 1;
    set({ busy: true, error: '' });
    try {
      return await work();
    } catch (cause) {
      set({ error: message(cause) });
      throw new Error(message(cause));
    } finally {
      pending -= 1;
      set({ busy: pending > 0 });
    }
  };

  const connect = (address: string): Actions => {
    const player = playerKey(getDisk());
    const client = new ConvexClient(address);
    const unreachable = 'Cannot reach Convex. Retrying.';
    client.subscribeToConnectionState(({ isWebSocketConnected, connectionRetries }) => {
      if (isWebSocketConnected) {
        set({ online: true, error: snapshot.error === unreachable ? '' : snapshot.error });
      } else {
        set({ online: false, error: connectionRetries > 0 ? unreachable : snapshot.error });
      }
    });
    client.onUpdate(stateRef, { player }, show, (cause) => {
      reportProblem('lab-sync', cause);
      set({ error: message(cause) });
    });
    // Convex queues mutations while disconnected, which would leave the UI waiting.
    const requireOnline = () => {
      if (!snapshot.online) throw new Error(unreachable);
    };
    return {
      play: (sampleId, pick) => run(() => {
        requireOnline();
        return client.mutation(playRef, { player, sampleId, pick }).catch((error) => {
          reportProblem('lab-play', error);
          throw error;
        });
      }),
      ingest: (batches) => run(() => {
        requireOnline();
        return client.mutation(ingestRef, { player, batches: parseBatches({ version: 1, batches }) }).catch((error) => {
          reportProblem('lab-import', error);
          throw error;
        });
      }),
    };
  };

  const local = (): Actions => {
    const disk = getDisk();
    const save = (data: Data) => {
      disk.setItem(DATA_KEY, JSON.stringify(data));
      show(data);
    };
    show(readLocal(disk));
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key === DATA_KEY || event.key === null) show(readLocal(disk));
      });
    }
    // Each action rereads storage first so another tab's records are kept.
    return {
      play: (id, pick) => run(() => {
        const data = readLocal(disk);
        const prior = data.rounds.find((r) => r.sampleId === id);
        if (prior) return prior;
        const round = localScore(data.samples, id, pick, Date.now());
        if (!round) throw new Error('Unknown sample.');
        save({ ...data, rounds: [...data.rounds, round] });
        return round;
      }),
      ingest: (batches) => run(() => {
        const data = readLocal(disk);
        const parsed = parseBatches({ version: 1, batches });
        const fresh = admit(parsed, 'import', [...demos, ...data.samples], data.samples.length);
        if (fresh.length) save({ ...data, samples: [...data.samples, ...fresh] });
        return fresh.length;
      }),
    };
  };

  let actions: Actions;
  try {
    actions = url ? connect(url) : local();
  } catch (cause) {
    reportProblem('lab-connect', cause);
    const reason = `Storage or Convex setup failed: ${message(cause)}`;
    const fail = () => Promise.reject(new Error(reason));
    actions = { play: fail, ingest: fail };
    set({ ready: true, error: reason });
  }

  return {
    ...actions,
    get: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

// One store, and so one Convex subscription, per page.
let shared: ReturnType<typeof createLab> | undefined;

export function useLab(): Snapshot & Actions {
  const lab = (shared ??= createLab(() => window.localStorage, import.meta.env.VITE_CONVEX_URL));
  const snapshot = useSyncExternalStore(lab.subscribe, lab.get);
  return { ...snapshot, play: lab.play, ingest: lab.ingest };
}
