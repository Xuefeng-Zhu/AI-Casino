import type { Connect } from 'vite';
import { trialLedger, type TrialOptions } from './trialLedger';
import { isTrialGame, trialTable } from '../src/trialGames';
import { moveApi } from './hedraMoveApi';
import { casinoApi } from './spyApi';
import type { HostedTable } from './tableTrust';

export function trialApi(origin: string, config: TrialOptions, fetcher: typeof fetch, now: () => number) {
  const ledger = trialLedger(config, now);
  type Room = { last: number; stop: () => void; handle: Connect.NextHandleFunction };
  const rooms = new Map<string, Room>();
  function cleanup(all = false) {
    for (const [id, room] of rooms)
      if (all || now() - room.last > 3600000) {
        room.stop();
        rooms.delete(id);
      }
  }
  function forRequest(id: string, req: Parameters<Connect.NextHandleFunction>[0]) {
    const game = req.headers['x-casino-game'],
      round = req.headers['x-casino-round'];
    if (!isTrialGame(game) || typeof round !== 'string' || req.headers['x-casino-table'] !== trialTable(game)) return;
    const table = game === 'heist' || game === 'undercover';
    if (req.url !== (table ? '/api/' + game : '/api/hedra-move')) return;
    const account = ledger.bind(id, game, round);
    if (!account) return;
    if (!account.allowed()) return 'exhausted';
    const tag = id + '/' + game + '/' + round;
    const prior = rooms.get(tag);
    if (prior) {
      prior.last = now();
      return prior.handle;
    }
    if (!account.remaining()) return 'exhausted';
    if (rooms.size >= 160) return 'busy';
    const controller = new AbortController();
    const { signal } = controller;
    const hosted: HostedTable = {
      origin,
      trial: { round, remaining: () => ledger.info(id).remaining[game] },
      connection: {
        key: config.key,
        dir: '',
        account,
        fetcher: (url, init) =>
          fetcher(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal }),
      },
    };
    const handle = table ? casinoApi(undefined, true, hosted) : moveApi(true, undefined, hosted);
    rooms.set(tag, { handle, last: now(), stop: () => controller.abort() });
    return handle;
  }
  return { forRequest, info: ledger.info, cleanup };
}
