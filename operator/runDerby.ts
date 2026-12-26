import fs from 'node:fs';
import assert from 'node:assert/strict';
import { models } from './blackjackPilot';

import { obstacles } from './obstacles';
const seats = models.slice(0, 3);
const dir = 'output/derby-neon';
const offline = process.argv.includes('--offline');
const params = { reasoning_effort: 'high', max_tokens: 8192, stream: false };
const verify = async () => (await import('./neonFree')).verifyFree(seats, params.reasoning_effort);
fs.mkdirSync(dir, { recursive: true });
function save(file: string, row: unknown) {
  fs.writeFileSync(file, JSON.stringify(row), { flag: 'wx', mode: 0o600 });
}
const ids = new Set();
async function lane(i: number, m: number, prompt: string) {
  const stem = dir + '/' + i + '-' + m;
  const model = seats[m];
  let r;
  if (fs.existsSync(stem + '.json')) r = JSON.parse(fs.readFileSync(stem + '.json', 'utf8'));
  else {
    assert(!offline);
    const { gate, auth } = await import('./neonFree');
    save(stem + '.attempt', { prompt, model: model.id });
    for (let n = 0; n < 3; n++) {
      const start = performance.now();
      const response = await fetch(gate + '/v1/chat/completions', {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ ...params, model: model.id, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(100000),
        redirect: 'error',
      });
      if ([429, 503].includes(response.status) && n < 2) {
        await new Promise((ok) => setTimeout(ok, 12000));
        await verify();
        continue;
      }
      if (!response.ok) {
        save(stem + '.error', { status: response.status });
        throw Error('HTTP ' + response.status);
      }
      const body: any = await response.json();
      const ms = Math.round(performance.now() - start);
      r = {
        prompt,
        model: model.id,
        returned: body.model,
        ms,
        id: body.id,
        stop: body.choices[0].finish_reason,
        text: body.choices[0].message.content,
      };
      save(stem + '.json', r);
      break;
    }
  }
  assert(
    r.prompt === prompt &&
      r.model === model.id &&
      r.returned === model.returned &&
      r.id &&
      !ids.has(r.id) &&
      r.stop === 'stop' &&
      r.ms > 0,
  );
  ids.add(r.id);
  const answer = r.text.trim().replace(/\*\*/g, '').replace(/\.$/, '');
  assert(/^\d+$/.test(answer));
  return { answer: Number(answer), ms: r.ms as number };
}
let failed = false;
const data = [];
const deck = obstacles().slice(0, 16);
for (const [i, q] of deck.entries()) {
  if (!offline) {
    const prices = await verify();
    if (!i && !fs.existsSync(dir + '/manifest.json'))
      save(dir + '/manifest.json', { prices, params, at: new Date().toISOString() });
  }
  const prompt = q.en + '\n' + q.data + '\nReturn one integer only.';
  const calls = await Promise.allSettled(seats.map((_, j) => lane(i, j, prompt)));
  if (calls.some((c) => c.status === 'rejected')) {
    failed = true;
    console.log(
      'incomplete',
      i,
      calls.map((c) => (c.status === 'rejected' ? String(c.reason).slice(0, 48) : 'ok')),
    );
    continue;
  }
  const runs = calls.map((c) => (c as PromiseFulfilledResult<{ answer: number; ms: number }>).value);
  data.push({ ...q, runs });
  console.log(
    i,
    runs.map((r) => [r.answer === q.answer, r.ms]),
  );
}
if (failed) process.exitCode = 1;
else {
  assert(ids.size === deck.length * 3);
  fs.writeFileSync('src/derby.json', JSON.stringify(data) + '\n');
}
