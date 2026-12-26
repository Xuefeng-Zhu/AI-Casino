// Server only. One conservative, non-refundable reservation per inference attempt.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hedraSpyModels, hedraHeistModels } from '../src/hedraRoster';
import { HedraGuardError, HedraOutputLimit } from './hedraGuard';
import { vaultPlan, verifyCatalog } from './hedraCatalog';
import { readHedraStream } from './hedraStream';

const base = 'https://api.hedra.com/v3';
const local = fileURLToPath(new URL('../.private/', import.meta.url));
const ledger = join(local, 'hedra-reservations');
const limit = 5_000_000; // micro-USD, shared by operator-funded live games
type Model = (typeof hedraSpyModels)[number];
export type Connection = {
  key: string;
  dir: string;
  fetcher: typeof fetch;
  // Hosted sessions inject either an in-memory personal cap or a shared durable judge account.
  account?: { remaining(): number; reserve(micros: number): void };
};

function connection(): Connection {
  let key: string;
  try {
    key = process.env.HEDRA_API_KEY?.trim() || readFileSync(join(local, 'hedra-api-key'), 'utf8').trim();
  } catch {
    throw Error('Unconfigured');
  }
  if (!key || /\s/.test(key)) throw Error('Unconfigured');
  return { key, dir: ledger, fetcher: fetch };
}

// Every process competes for the same next index with exclusive creation. If it
// loses the race, or sees an incomplete write after a crash, it sends nothing.
function budget(dir: string, amount?: number, cap = limit) {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const count = readdirSync(dir).length;
    const path = (i: number) => join(dir, i + '.usd-micros');
    let total = 0;
    for (let i = 0; i < count; i++) {
      const entry = readFileSync(path(i), 'utf8');
      if (!/^[1-9]\d{0,6}\n$/.test(entry)) throw Error();
      total += Number(entry);
    }
    if (total > cap) throw Error();
    if (amount !== undefined) {
      if (!Number.isSafeInteger(amount) || amount < 1) throw Error();
      if (amount + total > cap) throw new HedraGuardError('budget');
      writeFileSync(path(count), amount + '\n', { flag: 'wx', mode: 0o600, flush: true });
    }
    return total;
  } catch (error) {
    if (error instanceof HedraGuardError) throw error;
    throw new HedraGuardError('ledger');
  }
}
export function diskAccount(dir: string, cap: number) {
  if (!Number.isSafeInteger(cap) || cap < 1 || cap > limit) throw new HedraGuardError('budget');
  return {
    remaining: () => cap - budget(dir, undefined, cap),
    reserve: (micros: number) => {
      budget(dir, micros, cap);
    },
  };
}

export function hedraReserved(dir = ledger) {
  return budget(dir);
}

// Concurrent checks can share a pending public catalog read. Never reuse a
// completed price list or share a chat response, budget reservation or permit.
const catalogReads = new WeakMap<typeof fetch, Promise<unknown>>();
function currentCatalog(fetcher: typeof fetch) {
  let read = catalogReads.get(fetcher);
  if (!read) {
    read = fetcher(base + '/models', { redirect: 'error', signal: AbortSignal.timeout(10000) })
      .then(async (res) => {
        if (!res.ok) throw Error();
        return (await res.json()).data;
      })
      .finally(() => catalogReads.delete(fetcher));
    catalogReads.set(fetcher, read);
  }
  return read;
}

export function hedraProvider(
  planning: boolean | 'table' | 'derby' = false,
  { key, dir, fetcher, account = diskAccount(dir, limit) }: Connection = connection(),
  entrants?: Model[],
) {
  const roster = entrants ?? (planning ? hedraHeistModels : hedraSpyModels);
  const thinking = (m: Model) => m.id.startsWith('glm-');
  const low = !planning || planning === 'derby';
  function outputLimit(m: Model) {
    // Heist needs a complete route after GLM's reasoning, both under the same output cap.
    if (planning === true) return thinking(m) ? 8192 : 1024;
    return low || thinking(m) ? 2048 : 256;
  }
  function modelFor(seat: number) {
    const model = roster[seat - 1];
    if (!Number.isInteger(seat) || !model) throw Error('Invalid seat');
    return model;
  }
  const permits = new Map<number, number[]>();
  // A UTF-8 byte per possible input token, plus a margin for chat framing.
  // Use the full uncached ceiling and the entire output allowance including reasoning.
  function reserveFor(model: Model, bytes: number) {
    return Math.ceil((bytes + 1024) * model.input) + Math.ceil(outputLimit(model) * model.output);
  }
  return {
    async check(seats: number[]) {
      if (!seats.length || new Set(seats).size !== seats.length) throw Error('Invalid seats');
      const roster = seats.map(modelFor);
      if (roster.reduce((sum, m) => sum + reserveFor(m, 0), 0) > account.remaining())
        throw new HedraGuardError('budget');
      try {
        const data = await currentCatalog(fetcher);
        for (const m of roster) verifyCatalog(data, m);
      } catch {
        for (const seat of seats) permits.delete(seat);
        throw new HedraGuardError('pricing');
      }
      const now = Date.now();
      for (const seat of seats)
        permits.set(seat, [...(permits.get(seat) ?? []).filter((until) => until > now), now + 15000]);
    },

    async reply(seat: number, turn: { system: string; data: unknown; schema?: Record<string, unknown> }) {
      const model = modelFor(seat);
      if ((permits.get(seat)?.shift() ?? 0) <= Date.now()) throw new HedraGuardError('pricing');
      const stream = planning === true && thinking(model);
      const body = JSON.stringify({
        model: model.id,
        reasoning_effort: low ? 'low' : thinking(model) ? 'minimal' : 'none',
        ...(planning === 'table' || planning === 'derby'
          ? {
              response_format: {
                type: 'json_schema',
                json_schema: { name: 'table_move', strict: true, schema: turn.schema },
              },
            }
          : planning
            ? { response_format: vaultPlan }
            : {}),
        max_tokens: outputLimit(model),
        stream,
        ...(stream && { stream_options: { include_usage: true } }),
        messages: [
          { role: 'system', content: turn.system },
          { role: 'user', content: JSON.stringify(turn.data) },
        ],
      });
      account.reserve(reserveFor(model, Buffer.byteLength(body, 'utf8')));
      const start = performance.now();
      const signal = AbortSignal.timeout(planning === true ? 120000 : planning === 'derby' ? 60000 : 35000);
      let response: Response;
      try {
        response = await fetcher(base + '/chat/completions', {
          method: 'POST',
          redirect: 'error',
          signal,
          headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
          body,
        });
      } catch {
        if (signal.aborted) throw Object.assign(Error('Hedra timeout'), { name: 'TimeoutError' });
        throw Error('Hedra transport unavailable');
      }
      if (response.status === 429)
        throw Object.assign(Error('Rate limit'), {
          retrySeconds: Math.max(1, Number(response.headers.get('retry-after')) || 60),
        });
      if (!response.ok) throw Error('Hedra HTTP ' + response.status);
      const reply = stream
        ? await readHedraStream(response, model.id, signal)
        : await response.json().catch(() => null);
      if (reply?.model !== model.id) throw Error('Unverified model');
      if (reply.error || !Array.isArray(reply.choices) || reply.choices.length !== 1) throw Error('Incomplete answer');
      const choice = reply.choices?.[0];
      const ms = Math.max(1, Math.round(performance.now() - start));
      const text = choice?.message?.content;
      // Some planning responses report a full generation budget with no
      // visible answer. Keep Derby's stricter finish_reason scoring separate.
      const exhaustedPlan =
        planning === true &&
        reply.usage?.completion_tokens === outputLimit(model) &&
        (text == null || (typeof text === 'string' && !text.trim()));
      if (choice?.finish_reason === 'length' || exhaustedPlan) {
        if (planning === 'derby') throw new HedraOutputLimit(model.id, ms);
        throw Error('Truncated');
      }
      if (choice?.finish_reason !== 'stop' || typeof text !== 'string' || !text.trim())
        throw Error('Incomplete answer');
      const input = reply.usage?.prompt_tokens;
      const output = reply.usage?.completion_tokens;
      const counted = Number.isSafeInteger(input) && input >= 0 && Number.isSafeInteger(output) && output >= 0;
      return {
        model: model.id,
        ms,
        text: text.trim(),
        ...(counted ? { tokens: { input: Number(input), output: Number(output) } } : {}),
      };
    },
  };
}
