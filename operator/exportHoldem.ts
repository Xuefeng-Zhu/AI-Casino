import fs from 'node:fs';
import assert from 'node:assert/strict';
import { models } from './blackjackPilot';
import { act, startGame } from '../src/holdemGame';
const path = 'output/holdem-neon/';
const ids = new Set();
const fixtures = Array.from({ length: 9 }, (_, i) => {
  const row = JSON.parse(fs.readFileSync(path + 'table-' + i + '.json', 'utf8'));
  let x = row.seed;
  let game = startGame(
    models.slice(0, 3).map((m) => m.short),
    row.button,
    () => (x = (x * 16807) % 2147483647) / 2147483647,
  );
  for (const [j, step] of row.steps.entries()) {
    const record = JSON.parse(fs.readFileSync(path + i + '-' + j + '.json', 'utf8'));
    assert(record.id && !ids.has(record.id));
    ids.add(record.id);
    assert.equal(record.returned, models[game.actor].returned);
    const state = JSON.parse(record.prompt.split('Game: ')[1]);
    assert.deepEqual(state.hole, game.seats[game.actor].hole);
    assert.deepEqual(state.board, game.board);
    assert.deepEqual(state.history, game.log);
    assert.equal(record.stop, 'stop');
    assert(!state.deck && state.seats.every((s: any) => !s.hole));
    assert.deepEqual(
      {
        ...JSON.parse(
          record.text
            .trim()
            .replace(/^\x60\x60\x60(?:json)?/i, '')
            .replace(/\x60\x60\x60$/, ''),
        ),
        raiseTo: state.raiseTo,
      },
      step,
    );
    game = act(game, step.move, step.raiseTo);
  }
  assert.equal(game.street, 'done');
  return row;
});
console.log('games and decisions', fixtures.length, ids.size);
fs.writeFileSync('src/holdemReplays.json', JSON.stringify(fixtures) + '\n');
