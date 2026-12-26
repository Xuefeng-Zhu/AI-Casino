import { exactOpening } from './blackjackExact';
import { raceDeals } from './raceDeals';
import { models, parseMove, prompt } from './blackjackPilot';
import { done, visible, type Move } from '../src/blackjack';
import { finishRace } from '../src/raceRules';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root = 'output/blackjack-race/';
const ids = new Set();
const fixtures = raceDeals();
const plan = JSON.parse(fs.readFileSync(root + 'manifest.json', 'utf8'));
assert.deepEqual(fixtures, plan.deals);
assert.equal(plan.params.reasoning_effort, 'high');
const rounds = fixtures.map((row) => {
  const seats = row.map((deal, i) => {
    const { id, returned, short } = models[i];
    const moves: Move[] = [];
    while (!done(deal, moves)) {
      const file = root + id + '/' + deal.id + '-' + moves.length + '.result.json';
      const r = JSON.parse(fs.readFileSync(file, 'utf8'));
      const cards = visible(deal, moves);
      assert.equal(r.content, prompt(cards, deal.dealer[0]));
      assert.equal(r.model, id);
      assert.equal(r.returned, returned);
      assert.equal(r.stop, 'stop');
      assert(r.id && !ids.has(r.id));
      ids.add(r.id);
      const move = parseMove(r.answer, cards.length);
      assert(move && move === r.move);
      moves.push(move);
    }
    return { name: short, lane: deal.lane, moves };
  });
  return { id: row[0].id, dealer: row[0].dealer, seats };
});
const csv = ['round,model,opener,actions,finalCards,net,top,dealer'];
for (const r of rounds) {
  const { dealer, results, winners } = finishRace(r);
  r.seats.forEach((s, i) =>
    csv.push(
      [
        r.id,
        s.name,
        s.lane.slice(0, 2).join(' '),
        s.moves.join(' '),
        results[i].cards.join(' '),
        results[i].net,
        winners.includes(i),
        dealer.join(' '),
      ].join(','),
    ),
  );
  console.log(
    r.id,
    winners,
    results.map((s) => s.net),
  );
}
console.log(rounds.length, ids.size);
fs.writeFileSync(root + 'results.csv', csv.join('\n') + '\n');
fs.writeFileSync('src/races.json', JSON.stringify(rounds) + '\n');

const odds = Object.fromEntries(
  rounds.map((r) => [
    r.id,
    r.seats.map((s) =>
      s.moves.map((_, k) => {
        const cards = visible({ ...r, lane: s.lane }, s.moves.slice(0, k));
        const { ev } = exactOpening(cards, r.dealer[0]);
        return (k === 0 ? [ev.hit, ev.stand, ev.double] : [ev.hit, ev.stand]).map((x) => Number(x.toFixed(8)));
      }),
    ),
  ]),
);
fs.writeFileSync('src/raceOdds.json', JSON.stringify(odds) + '\n');
