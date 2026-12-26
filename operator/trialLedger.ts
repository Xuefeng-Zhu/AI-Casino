import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hedraModels } from '../src/hedraRoster';
import { HedraGuardError } from './hedraGuard';
import { isTrialGame, trialGames, trialLimit, type TrialGame, type TrialInfo } from '../src/trialGames';

const sharedLimit = 500_000; // USD micros, allocated once from the operator's $5 checkout ceiling
// No seat can run below the smallest framing and output reservation.
const minimum = Math.min(...hedraModels.map((m) => Math.ceil(1024 * m.input) + Math.ceil(256 * m.output)));
const roundTTL = 60 * 60_000;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const cookie = '__Host-casino-guest';
const digest = (id: string) => createHash('sha256').update(id).digest('base64url');
const valid = (id: string) => /^[a-zA-Z0-9_-]{43}$/.test(id);
export function guestIdentity(cookies = '') {
  const raw = cookies
    .split(';')
    .map((x) => x.trim())
    .find((c) => c.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  if (raw && valid(raw)) return { id: digest(raw) };
  const ticket = randomBytes(32).toString('base64url');
  return {
    id: digest(ticket),
    issue: cookie + '=' + ticket + '; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Strict',
  };
}

// Bound replay of a round ID while allowing multi-model plays, retries and long hands.
const attempts: Record<TrialGame, number> = {
  blackjack: 48,
  holdem: 96,
  dice: 96,
  flower: 96,
  heist: 24,
  undercover: 96,
  derby: 60,
  trap: 144,
  showdown: 84,
  blind: 84,
};
type Entry = { guest: string; game: TrialGame; round: string; micros: number; at: number };
type Round = { at: number; calls: number };
export type TrialOptions = { dir: string; key: string; requireExisting?: boolean };

// One Node process owns this ledger. One flushed append records both changes before
// every billable attempt. A partial record, replacement or I/O failure stops spending.
export function trialLedger({ dir, requireExisting }: TrialOptions, now: () => number) {
  const path = join(dir, 'trials.jsonl');
  if (!requireExisting) {
    try {
      writeFileSync(path, '', { flag: 'wx', mode: 0o600 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  const identity = statSync(path);
  const raw = readFileSync(path, 'utf8');
  let bytes = Buffer.byteLength(raw),
    left = sharedLimit;
  const accounts = new Map<string, Map<string, Round>>();
  const fail = (): never => {
    throw new HedraGuardError('ledger');
  };
  function apply({ guest, game, round, micros, at }: Entry) {
    if (
      !valid(guest) ||
      !isTrialGame(game) ||
      !uuid.test(round) ||
      !Number.isSafeInteger(at) ||
      !Number.isSafeInteger(micros) ||
      micros <= 0 ||
      micros > left
    )
      fail();
    const bucket = guest + '/' + game;
    const rows = accounts.get(bucket) ?? new Map<string, Round>();
    const row = rows.get(round);
    if (!row && rows.size >= trialLimit) fail();
    rows.set(round, { at: row?.at ?? at, calls: (row?.calls ?? 0) + 1 });
    accounts.set(bucket, rows);
    left -= micros;
  }
  if (raw && !raw.endsWith('\n')) fail();
  for (const line of raw.split('\n').slice(0, -1)) apply(JSON.parse(line));
  function healthy() {
    try {
      const current = statSync(path);
      return current.size === bytes && current.ino === identity.ino && current.dev === identity.dev;
    } catch {
      return false;
    }
  }
  function info(id: string): TrialInfo {
    const remaining = Object.fromEntries(
      trialGames.map((game) => [game, trialLimit - (accounts.get(id + '/' + game)?.size ?? 0)]),
    ) as TrialInfo['remaining'];
    return { id, remaining, available: healthy() && left >= minimum };
  }
  function bind(guest: string, game: TrialGame, round: string) {
    if (!uuid.test(round)) return;
    function allowed() {
      const rows = accounts.get(guest + '/' + game);
      const row = rows?.get(round);
      if (!row) return !rows || rows.size < trialLimit;
      return now() - row.at < roundTTL && row.calls < attempts[game];
    }
    return {
      allowed,
      remaining: () => (healthy() && allowed() ? left : 0),
      reserve(micros: number) {
        if (!healthy()) fail();
        if (!allowed() || !Number.isSafeInteger(micros) || micros < 1 || micros > left)
          throw new HedraGuardError('budget');
        const entry = { guest, game, round, micros, at: now() };
        const line = JSON.stringify(entry) + '\n';
        try {
          appendFileSync(path, line, { flag: 'a', flush: true, mode: 0o600 });
        } catch {
          fail();
        }
        bytes += Buffer.byteLength(line);
        apply(entry);
      },
    };
  }
  return { info, bind };
}
