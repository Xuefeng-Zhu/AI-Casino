import { models } from './blackjackPilot';
import { startGame, legal, act, type Action } from '../src/holdemGame';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { verifyFree, gate, auth } from './neonFree';
const endpoints = models.slice(0, 3);
const dir = 'output/holdem-neon';
const params = { max_tokens: 4096, reasoning_effort: 'high', stream: false };
const verify = () => verifyFree(endpoints, params.reasoning_effort);
const output = (file: string, data: unknown) =>
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
fs.mkdirSync(dir, { recursive: true });
const prices = await verify();
if (!fs.existsSync(dir + '/manifest.json'))
  output(dir + '/manifest.json', { prices, params, at: new Date().toISOString() });
const go = async (i: number) => {
  const seed = 20261300 + i * 3919;
  let x = seed;
  const button = i % 3;
  let game = startGame(
    endpoints.map((m) => m.short),
    button,
    () => (x = (x * 16807) % 2147483647) / 2147483647,
  );
  const steps = [];
  while (game.actor >= 0) {
    if (steps.length >= 24) throw Error('Action cap');
    const seat = game.seats[game.actor];
    const model = endpoints[game.actor];
    const options = legal(game);
    const target = Math.min(
      options.maxRaise,
      Math.max(options.minRaise, game.currentBet + Math.round((game.pot + options.call) * 0.65)),
    );
    const state = {
      button,
      actor: game.actor,
      hole: seat.hole,
      board: game.board,
      pot: game.pot,
      street: game.street,
      seats: game.seats.map(({ paid, stack, bet, folded }) => ({ paid, stack, bet, folded })),
      history: game.log,
      legal: options.moves,
      callCost: options.call,
      raiseTo: target,
    };
    const prompt =
      'Play one decision of three-handed no-limit Texas hold’em, blinds 5/10, 200 chips each, maximize net chips. Seat indices start at 0. History amounts are chips added. A raise is to the specified street total. Choose exactly one legal move. Reply with a single JSON object only: {"move":"action","zh":"one short public table comment in Chinese","en":"one short public table comment in English"}. Give a brief, factual poker rationale for spectators using a visible factor such as position, pot odds or your hand. Max 28 Chinese characters, 14 English words. No private reasoning. Game: ' +
      JSON.stringify(state);
    const file = dir + '/' + i + '-' + steps.length;
    let reply;
    if (fs.existsSync(file + '.json')) {
      const old = JSON.parse(fs.readFileSync(file + '.json', 'utf8'));
      assert.equal(old.prompt, prompt);
      assert.equal(old.model, model.id);
      reply = old;
    } else {
      output(file + '.attempt.json', { prompt, model: model.id });
      let response: Response;
      for (let n = 0; ; n++) {
        response = await fetch(gate + '/v1/chat/completions', {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ ...params, model: model.id, messages: [{ role: 'user', content: prompt }] }),
          signal: AbortSignal.timeout(90000),
          redirect: 'error',
        });
        if (response.status !== 429 || n === 2) break;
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
      options.moves.includes(move) &&
        typeof en === 'string' &&
        typeof zh === 'string' &&
        en.length <= 240 &&
        zh.length <= 120,
    );
    steps.push({ move, raiseTo: target, zh, en });
    game = act(game, move as Action, target);
  }
  console.log('finished', i, steps.length, game.payouts);
  const path = dir + '/table-' + i + '.json';
  const result = { seed, button, steps };
  if (!fs.existsSync(path)) output(path, result);
  else assert.deepEqual(result, JSON.parse(fs.readFileSync(path, 'utf8')));
};
let cursor = 0;
async function worker() {
  while (cursor < 9) {
    const index = cursor++;
    try {
      await verify();
      await go(index);
    } catch (e) {
      console.error('invalid', index, (e as Error).message.slice(0, 100));
      process.exitCode = 1;
    }
  }
}
await Promise.all([worker(), worker()]);
