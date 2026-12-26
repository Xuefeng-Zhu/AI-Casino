import { trustedTableRequest, type HostedTable } from './tableTrust';
import { resolveLineup, type HedraModel } from '../src/hedraRoster';
import { createHeistTable } from './heistTable';
import type { Connect } from 'vite';
import { createUndercoverTable } from './undercoverTable';
import { createTopicDeck } from './spyTopics';

import { hedraProvider } from './hedraLive';
import type { Gateway, ServerMonitor } from './sentryServer';

function liveTables(gateway: Gateway, telemetry?: ServerMonitor, entrants?: HedraModel[], hosted?: HostedTable) {
  const monitor = telemetry?.forProvider(gateway);
  const create = (planning = false) => {
    const source = hosted || entrants ? hedraProvider(planning, hosted?.connection, entrants) : hedraProvider(planning);
    return monitor?.provider(planning ? 'heist' : 'undercover', source, entrants) ?? source;
  };
  const spy = () => {
    const provider = create();
    const draw = createTopicDeck(provider, Date.now, monitor?.batch);
    return createUndercoverTable(
      provider,
      draw,
      Date.now,
      Math.random,
      undefined,
      monitor?.batch,
      gateway,
      entrants?.map((m) => m.short),
    );
  };
  let go: ReturnType<typeof createUndercoverTable> | undefined;
  let heist: ReturnType<typeof createHeistTable> | undefined;
  return {
    monitor,
    undercover: () => (go ??= spy()),
    heist: () => (heist ??= createHeistTable(create(true), Date.now, monitor?.batch, entrants?.length)),
    windowStart: Date.now(),
    calls: 0,
    active: 0,
  };
}

export function casinoApi(
  telemetry?: ServerMonitor,
  allowHedra = process.env.CASINO_HEDRA_LIVE === '1',
  hosted?: HostedTable,
): Connect.NextHandleFunction {
  let spyStarted = false;
  let trialLineup: string | undefined;
  const room = allowHedra ? liveTables('hedra', telemetry, undefined, hosted) : undefined;
  // A match can only resume in the exact roster that started it. The global
  // provider quota still applies across all roster permutations.
  // The Heist client creates its ID before the first request. A replayed start
  // must never create a second billable job by switching to another roster.
  const locks = new Map<string, { key: string; at: number }>();
  const selectedRooms = new Map<string, { tables: ReturnType<typeof liveTables>; last: number }>();
  return async (req, res, next) => {
    const table = req.url === '/api/heist' ? 'heist' : req.url === '/api/undercover' ? 'undercover' : null;
    if (!table) return next();
    const send = (code: number, payload: unknown) => {
      if (hosted?.trial) {
        res.setHeader('X-Casino-Left', String(hosted.trial.remaining()));
        const result = payload as { error?: string; issue?: string };
        if (result?.error === 'budget' || result?.issue === 'budget') res.setHeader('X-Casino-Budget', 'blocked');
      }
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(payload));
    };
    if (!trustedTableRequest(req, hosted?.origin) || req.headers['x-casino-table'] !== table)
      return send(403, { error: 'invalid' });
    const gateway = req.headers['x-casino-provider'];
    if (gateway !== 'hedra') return send(403, { error: 'invalid' });

    if (!room) return send(403, { error: 'offline' });
    const { monitor } = room;
    if (Date.now() - room.windowStart > 60000) {
      room.windowStart = Date.now();
      room.calls = 0;
    }
    if (room.active >= 4 || ++room.calls > 60) return send(429, { error: 'busy' });
    room.active++;
    try {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2048) return send(413, { error: 'invalid' });
      }
      let cmd;
      try {
        cmd = JSON.parse(raw);
      } catch {
        return send(400, { error: 'invalid' });
      }
      let target = room;
      const header = req.headers['x-casino-models'];
      if (hosted?.trial) {
        if (table === 'heist' && cmd?.id !== 'heistRace-' + hosted.trial.round) return send(400, { error: 'invalid' });
        if (trialLineup !== undefined && (header ?? '') !== trialLineup) return send(400, { error: 'invalid' });
      }
      if (header !== undefined) {
        if (typeof header !== 'string') return send(400, { error: 'invalid' });
        const ids = header.split(',');
        const roster = resolveLineup(ids);
        if (!roster || (table === 'undercover' && cmd?.kind === 'start' && !!cmd.quick !== (ids.length === 3)))
          return send(400, { error: 'invalid' });
        const key = table + '/' + header;
        const now = Date.now();
        for (const [k, r] of selectedRooms) if (now - r.last > 3600000) selectedRooms.delete(k);
        let entry = selectedRooms.get(key);
        if (!entry) {
          if (cmd?.kind !== 'start')
            return send(
              200,
              table === 'heist' ? { status: 'failed', counts: [], done: [], issue: 'expired' } : { error: 'expired' },
            );
          if (selectedRooms.size >= 120) return send(429, { error: 'busy' });
          entry = { tables: liveTables('hedra', telemetry, roster, hosted), last: now };
          selectedRooms.set(key, entry);
        }
        entry.last = now;
        target = entry.tables;
      }
      if (hosted?.trial) trialLineup ??= String(header ?? '');
      const dispatch = async () => {
        try {
          if (table === 'heist') {
            const key = gateway + '/' + (header ?? 'default');
            const now = Date.now();
            for (const [id, lock] of locks) if (now - lock.at > 3600000) locks.delete(id);
            const lock = locks.get(cmd?.id);
            if (lock && lock.key !== key)
              return send(200, { status: 'failed', counts: [], done: [], issue: 'expired' });
            const reply = target.heist()(cmd);
            if (reply.status !== 'failed' || reply.issue !== 'expired') locks.set(cmd.id, { key, at: now });
            return send(200, reply);
          }
          const starting = hosted?.trial && cmd?.kind === 'start';
          if (starting && spyStarted) return send(409, { error: 'busy' });
          if (starting) spyStarted = true;
          const reply = await target.undercover()(cmd);
          if (starting && 'error' in reply) spyStarted = false;
          send(200, reply);
        } catch {
          monitor?.report(table, 'offline');
          send(503, { error: 'offline' });
        }
      };
      if (monitor && cmd?.kind !== 'poll') await monitor.request(req.headers['sentry-trace'], dispatch);
      else await dispatch();
    } catch {
      send(503, { error: 'offline' });
    } finally {
      room.active--;
    }
  };
}
