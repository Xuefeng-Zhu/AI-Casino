import {raceDeals, raceSeed} from './raceDeals';
import { testDeals, models, seed, prompt, parseMove } from './blackjackPilot';
import { done, visible } from '../src/blackjack';
import type { Move } from '../src/blackjack';
import fs from 'node:fs';
import assert from 'node:assert/strict';

import {verifyFree,gate,auth} from './neonFree';
const low = process.argv.includes('--deepseek-low');
const race=process.argv.includes('--race')
assert(!(low && race))
const endpoints=race?models.slice(0,3):models
const dir = race ? 'output/blackjack-race' : low ? 'output/blackjack-neon-low' : 'output/blackjack-neon';
const params = { max_tokens: 4096, reasoning_effort: low ? 'low' : 'high', stream: false };
const fixtures=race?raceDeals():null;
const deals=fixtures?.map(seats=>seats[0])??testDeals();
const save = (path: string, v: unknown) =>
  fs.writeFileSync(path, JSON.stringify(v, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
const verify=()=>verifyFree(endpoints,params.reasoning_effort)
const prices = await verify();
const plan = {
  provider: 'Neon',
  params,
  seed:race?raceSeed:seed,
  deals:fixtures??deals,
  prices,
  endpoint: '/v1/chat/completions',
  sample: prompt(deals[0].lane.slice(0, 2), deals[0].dealer[0]),
};
fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(dir + '/manifest.json'))
  save(dir + '/manifest.json', { ...plan, verifiedAt: new Date().toISOString() });
else {
  const { verifiedAt, ...saved } = JSON.parse(fs.readFileSync(dir + '/manifest.json', 'utf8'));
  assert.deepEqual(plan, saved);
}
const limit = process.argv.includes('--full') ? deals.length : 1;
async function play({ id: model, returned }: (typeof models)[number]) {
  const folder = dir + '/' + model;
  fs.mkdirSync(folder, { recursive: true });
  let count = 0;
  const index=endpoints.findIndex(m=>m.id===model)
  const fixturesForSeat=fixtures?.map(seats=>seats[index])??deals
  for (const deal of fixturesForSeat.slice(0, limit)) {
    const moves: Move[] = [];
    while (!done(deal, moves)) {
      if (moves.length >= 9) throw Error('Move limit');
      const cards = visible(deal, moves);
      const content = prompt(cards, deal.dealer[0]);
      const file = folder + '/' + deal.id + '-' + moves.length;
      let max_tokens = params.max_tokens;
      if (fs.existsSync(file + '.result.json')) {
        const rec = JSON.parse(fs.readFileSync(file + '.result.json', 'utf8'));
        assert.equal(rec.content, content);
        if (rec.stop === 'length' && !rec.move && !fs.existsSync(file + '.length.json')) {
          fs.renameSync(file + '.result.json', file + '.length.json');
          fs.renameSync(file + '.attempt.json', file + '.initial-attempt.json');
          max_tokens = 16384;
        } else {
          assert(rec.move && rec.returned === returned && rec.stop === 'stop');
          moves.push(rec.move);
          continue;
        }
      }
      const at = new Date().toISOString();
      save(file + '.attempt.json', { at, model, content, max_tokens });
      const start = performance.now();
      let r: Response;
      for (let attempt = 0; ; attempt++) {
        r = await fetch(gate + plan.endpoint, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          redirect: 'error',
          body: JSON.stringify({ model, ...params, max_tokens, messages: [{ role: 'user', content }] }),
          signal: AbortSignal.timeout(90000),
        });
        if (r.status !== 429) break;
        const retryAfter = Number(r.headers.get('retry-after'));
        const wait = Math.max(5 * 2 ** attempt, retryAfter || 0);
        const info: any = await r.json().catch(() => null);
        save(file + '.rate-' + Date.now() + '.json', {
          at: new Date().toISOString(),
          status: 429,
          code: info?.error?.code,
          wait,
        });
        console.warn(model, deal.id, 429, info?.error?.code, wait);
        if (wait > 80 || attempt >= 3) break;
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        await verify();
      }
      if (!r.ok) throw Error(model + ' ' + deal.id + ' HTTP ' + r.status);
      const body: any = await r.json(),
        c = body.choices?.[0];
      const answer = typeof c?.message?.content === 'string' ? c.message.content.trim() : '';
      const move = parseMove(answer, cards.length);
      const rec = {
        at,
        model,
        content,
        returned: body.model,
        id: body.id,
        answer,
        move,
        stop: c?.finish_reason,
        input: body.usage?.prompt_tokens,
        output: body.usage?.completion_tokens,
        latencyMs: Math.round(performance.now() - start),
      };
      save(file + '.result.json', rec);
      console.log(model, deal.id, moves.length, body.model, move, rec.latencyMs);
      if (!move && rec.stop === 'length' && max_tokens === params.max_tokens) continue;
      if (!move || body.model !== returned || rec.stop !== 'stop') throw Error('Check response ' + file);
      moves.push(move);
    }
    count++;
    if (count % 8 === 0 && count < limit) await verify();
  }
}
const only = low ? 'DeepSeek' : process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const queue = endpoints.filter((m) => !only || m.short === only);
assert(queue.length > 0);
async function worker() {
  while (queue.length) {
    try {
      await play(queue.shift()!);
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 1;
    }
  }
}
const runs = await Promise.allSettled([worker(), worker()]);
for (const r of runs)
  if (r.status === 'rejected') {
    console.error(r.reason.message);
    process.exitCode = 1;
  }
