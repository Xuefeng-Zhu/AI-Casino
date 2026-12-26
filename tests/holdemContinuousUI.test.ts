import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { HoldemTable } from '../src/HoldemTable';
import { assign } from '../src/identityRules';
import { hedraModels } from '../src/hedraRoster';
import { advance, applyHedra, dealHedra, fresh, net, prepareNextHand, type HandRun } from '../src/holdemRun';
import { createPurse } from '../src/parlor';

const state = vi.hoisted(() => ({ chips: 1000 }));
vi.mock('../src/hedraGames', async (actual) => ({
  ...(await actual<typeof import('../src/hedraGames')>()),
  hedraEnabled: true,
  requestMove: vi.fn(),
}));
vi.mock('../src/parlor', async (actual) => ({
  ...(await actual<typeof import('../src/parlor')>()),
  usePurse: () => ({ chips: state.chips, history: [] }),
}));
afterEach(() => {
  state.chips = 1000;
  vi.unstubAllGlobals();
});
const roster = hedraModels.slice(-3);
const names = ['You', ...roster.map((m) => m.short)];
const profiles = [0, 1, 2, 3];
const assignment = assign(3, true, false, () => 0.37);
const render = (run: HandRun, watch = false) => {
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => (key === 'ai-casino:holdem-v1-' + watch ? JSON.stringify(run) : null),
  });
  return renderToStaticMarkup(createElement(HoldemTable, { watch, lang: 'en', toggle: () => {} }));
};
const seats = (markup: string) => markup.split('class="ht-rivals"')[1].split('class="ht-pot"')[0];
function settled() {
  let run = dealHedra({ ...fresh(), assignment }, 1000, names, profiles, undefined, roster);
  run = advance(run, 'fold');
  for (const { id } of roster.slice(0, 2)) run = applyHedra(run, { move: 'fold', model: id, ms: 5 }, id);
  const wallet = createPurse(() => ({ getItem: () => null, setItem: () => {} }));
  const receipt = wallet.settlePoker(run.key, names, net(run.game!), run.buy, undefined, {
    kind: 'holdem',
    stacks: run.stacks!,
  })!;
  return { ...run, receipt };
}

it('reveals only after hand one, shows ending stacks and requires a paid click for another hand', () => {
  const run = settled();
  const closed = render(run);
  expect(closed).toContain('Next hand · Paid');
  expect(closed).toContain('New table');
  expect(closed).toContain('class="id-reveal"');
  expect(seats(closed)).toContain('<strong>195</strong>');
  expect(seats(closed)).toContain('<strong>205</strong>');
  const second = dealHedra(prepareNextHand(run), 1000, names, profiles);
  const resumed = render(second);
  for (const m of roster) expect(seats(resumed)).toContain(m.short);
  expect(resumed).toContain('Hand 2');
  expect(resumed).toContain('Resume · Paid');
  expect(resumed).not.toMatch(/id-reveal|id-bar|hmp-trigger/);
  expect(seats(resumed)).toContain('<i>D</i>' + names[2]);
});

it('blocks the next hand when the wallet can no longer cover the seat and permits a fresh table', () => {
  state.chips = 30;
  const markup = render(settled());
  expect(markup).not.toContain('Next hand · Paid');
  expect(markup).toContain('Not enough chips to continue');
  expect(markup).toContain('New table');
  state.chips = 0;
  expect(render(fresh())).toContain('Refill');
});

it('prevents bets on a busted seat and explains heads-up pricing before a fresh pick', () => {
  const run: HandRun = {
    ...fresh(),
    buy: 200,
    source: 'hedra',
    handNo: 4,
    assignment,
    button: 2,
    stacks: [0, 470, 130],
    profiles: [0, 1, 2],
    entrants: roster,
  };
  const markup = render(run, true);
  expect(markup).toContain('Hand 4');
  expect(markup).toContain('Heads-up · Even money');
  expect(seats(markup)).toMatch(/class="ht-seat eliminated"[^>]+disabled/);
  expect(seats(markup)).toContain('<i>D/SB</i>');
  expect(seats(markup)).toContain('<i>BB</i>');
  expect(markup).not.toContain('hmp-trigger');
  expect(markup).toMatch(/class="pt-primary" disabled/);
});
