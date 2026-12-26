import { models } from './blackjackPilot';
import { createClub, apply, viewForActor, type Kind } from '../src/clubGame';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { verifyFree, gate, auth } from './neonFree';
const endpoints = models.slice(0, 3);
const kind = process.argv[2] as Kind;
assert(kind === 'dice' || kind === 'flower');
const dir = 'output/' + kind + '-neon';
const offline = process.argv.includes('--offline');
const rules =
  kind === 'dice'
    ? "Play Liar's Dice. Everyone rolls 5 normal dice, NO wild faces. bid:N:F claims at least N dice of face F across active cups. Increase quantity or same quantity higher face. Challenge the latest bid if you doubt it: if true challenger eliminated, otherwise bidder eliminated. Survivors reroll until one champion. Your dice are in cards."
    : 'Play Zha Jin Hua (three card brag). Best to worst trips, straight flush, flush, straight, pair, high. QKA high, A23 low. Ante 1. Look to see your three cards and keep turn, or play blind. Call costs price blind or double after looking. Raise doubles price and pays new rate. From second orbit duel:N costs twice call to compare with seat N, lower hand eliminated, initiator loses ties. Showdown after 6 orbits. Maximize net chips.';
const params = { max_tokens: 4096, reasoning_effort: 'high', stream: false };
const verify = () => verifyFree(endpoints, params.reasoning_effort);
const output = (file: string, data: unknown) =>
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
fs.mkdirSync(dir, { recursive: true });
const prices = offline ? [] : await verify();
if (!offline && !fs.existsSync(dir + '/manifest.json'))
  output(dir + '/manifest.json', { prices, params, at: new Date().toISOString() });
const go = async (i: number) => {
  const seed = (kind === 'dice' ? 364883 : 181135) + i * 3919;
  const button = i % 3;
  let game = createClub(kind, 3, seed, button);
  const steps = [];
  while (game.actor >= 0) {
    if (game.pause) {
      game = apply(game, 'roll');
      continue;
    }
    if (steps.length >= 30) throw Error('Action cap');
    const model = endpoints[game.actor];
    const state = viewForActor(game);
    const prompt =
      rules +
      ' You are seat actor (indices 0,1,2). Choose exactly one string from moves. Return only JSON with keys move, zh, en. zh and en are a very short public comment on your play in Chinese and English for after the match (up to 30 Chinese characters / 16 English words). No private reasoning. Game: ' +
      JSON.stringify(state);
    const file = dir + '/' + i + '-' + steps.length;
    let reply;
    if (fs.existsSync(file + '.json')) {
      const old = JSON.parse(fs.readFileSync(file + '.json', 'utf8'));
      assert.equal(old.prompt, prompt);
      assert.equal(old.model, model.id);
      reply = old;
    } else {
      assert(!offline, 'missing recording');
      output(file + '.attempt.json', { prompt, model: model.id });
      let response: Response;
      for (let n = 0; ; n++) {
        response = await fetch(gate + '/v1/chat/completions', {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({
            ...params,
            max_tokens: fs.existsSync(file + '.length.json') ? 12288 : params.max_tokens,
            model: model.id,
            messages: [{ role: 'user', content: prompt }],
          }),
          signal: AbortSignal.timeout(90000),
          redirect: 'error',
        });
        if (![429, 503].includes(response.status) || n === 2) break;
        const pause = Number(response.headers.get('retry-after') || 10);
        console.log('limited', model.short, pause);
        if (pause > 90) break;
        await new Promise((r) => setTimeout(r, Math.max(8, pause) * 1000));
        await verify();
      }
      if (!response.ok) throw Error('HTTP ' + response.status);
      const body: any = await response.json();
      reply = {
        prompt,
        model: model.id,
        returned: body.model,
        id: body.id,
        stop: body.choices[0].finish_reason,
        text: body.choices[0].message.content,
      };
      output(file + '.json', reply);
    }
    assert(reply.stop === 'stop' && reply.returned === model.returned);
    const { move, en, zh } = JSON.parse(
      reply.text
        .trim()
        .replace(/^\x60\x60\x60(?:json)?/i, '')
        .replace(/\x60\x60\x60$/, ''),
    );
    assert(
      state.moves.includes(move) &&
        typeof en === 'string' &&
        typeof zh === 'string' &&
        en.length <= 240 &&
        zh.length <= 120,
    );
    steps.push({ move, zh, en });
    game = apply(game, move);
  }
  console.log('finished', i, steps.length, game.winners);
  const path = dir + '/table-' + i + '.json';
  const result = { seed, button, steps };
  if (!fs.existsSync(path)) output(path, result);
  else assert.deepEqual(result, JSON.parse(fs.readFileSync(path, 'utf8')));
};
let cursor = 0;
async function worker() {
  while (cursor < 6) {
    const index = cursor++;
    try {
      if (!offline) await verify();
      await go(index);
    } catch (e) {
      console.error('invalid', kind, index, (e as Error).message.slice(0, 100));
      process.exitCode = 1;
    }
  }
}
await Promise.all([worker(), worker()]);
if (!process.exitCode) {
  const ids = new Set<string>();
  const tables = Array.from({ length: 6 }, (_, i) => {
    const t = JSON.parse(fs.readFileSync(dir + '/table-' + i + '.json', 'utf8'));
    for (let j = 0; j < t.steps.length; j++) {
      const id = JSON.parse(fs.readFileSync(dir + '/' + i + '-' + j + '.json', 'utf8')).id;
      assert(id && !ids.has(id));
      ids.add(id);
    }
    return t;
  });
  console.log(kind, ids.size, 'verified decisions');
  fs.writeFileSync('src/' + kind + 'Replays.json', JSON.stringify(tables) + '\n');
}
