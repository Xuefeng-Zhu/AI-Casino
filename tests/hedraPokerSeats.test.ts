import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { BlackjackTable } from '../src/BlackjackTable';
import { remember } from '../src/blackjackSeats';
import { ClubTable } from '../src/ClubTable';
import { HoldemTable } from '../src/HoldemTable';
import { hedraClubMatch, nextMatch } from '../src/clubRun';
import { dealHedra, fresh } from '../src/holdemRun';
import { hedraHeistModels as entrants } from '../src/hedraRoster';
import { roles } from '../src/identityRules';
import { pokerResults, usePokerSeats } from '../src/pokerSeats';

vi.mock('../src/hedraGames', async (original) => ({
  ...(await original<typeof import('../src/hedraGames')>()),
  hedraEnabled: true,
}));
vi.mock('../src/parlor', async (original) => ({
  ...(await original<typeof import('../src/parlor')>()),
  usePurse: () => ({ chips: 1000, history: [] }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('shuffles models into engine seats independently of the dealer', () => {
  vi.stubGlobal('sessionStorage', { getItem: () => null });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  function Table() {
    const live = usePokerSeats('live', 'en', true, 0, false, false, undefined, true);
    expect(live.opponents).toEqual([0, 1, 2]);
    expect(live.profiles).toEqual([0, 2, 1]);
    expect(live.names).toEqual([0, 2, 1].map((i) => entrants[i].short));
    const reveal = usePokerSeats(
      'live',
      'en',
      true,
      1,
      true,
      true,
      live.profiles,
      true,
      entrants,
      live.mask.assignment,
    );
    expect(reveal.mask.target).toBe(2);
    expect(reveal.name(1)).toBe(entrants[2].short);
    return null;
  }
  renderToStaticMarkup(createElement(Table));
});

it('scores model IDs against all seats, preserving split pots and excluding the human from Hall records', () => {
  const [a, b, c] = entrants.map((m) => m.id);
  expect(pokerResults(true, [2, 0, 1], entrants, [1])).toEqual([
    { model: c, outcome: 'loss' },
    { model: a, outcome: 'win' },
    { model: b, outcome: 'loss' },
  ]);
  expect(pokerResults(false, [0, 2, 3, 1], entrants, [0, 2])).toEqual([
    { model: b, outcome: 'loss' },
    { model: c, outcome: 'tie' },
    { model: a, outcome: 'loss' },
  ]);
  expect(pokerResults(false, [0, 2, 3, 1], entrants, [0]).every((r) => r.outcome === 'loss')).toBe(true);
  expect(pokerResults(true, [0, 1, 2], entrants, [0, 2]).map((r) => r.outcome)).toEqual(['tie', 'loss', 'tie']);
});

it('counts only entrants with chips at the start of the hand, even when seat zero is out', () => {
  const [a, b, c] = entrants.map((m) => m.id);
  expect(pokerResults(true, [2, 0, 1], entrants, [2], [0, 400, 200])).toEqual([
    { model: a, outcome: 'loss' },
    { model: b, outcome: 'win' },
  ]);
  expect(pokerResults(false, [0, 2, 3, 1], entrants, [2], [700, 0, 100, 0])).toEqual([{ model: c, outcome: 'win' }]);
});

for (const game of ['holdem', 'dice', 'flower'] as const) {
  const holdem = game === 'holdem';
  const key = holdem ? 'ai-casino:holdem-v1-true' : 'ai-casino:club-v1-' + game + 'true';
  function render(run: unknown) {
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => (k === key ? JSON.stringify(run) : null) });
    const props = { watch: true, lang: 'en' as const, toggle: () => {} };
    const table = holdem ? createElement(HoldemTable, props) : createElement(ClubTable, { ...props, kind: game });
    return renderToStaticMarkup(table);
  }
  it(game + ' discards old spectator receipts without a game instead of relabelling a hand', () => {
    const base = holdem ? fresh() : nextMatch(game);
    const markup = render({
      ...base,
      source: 'classic',
      hedra: false,
      pick: 1,
      receipt: { id: 'past', stake: 50, delta: 100 },
    });
    expect(markup).toContain('class="hmp-trigger"');
    expect(markup).not.toContain('Your pick');
    expect(markup).not.toContain('Next hand');
  });
  it(game + ' drops the unlocked pick after refresh', () => {
    const markup = render(
      holdem ? { ...fresh(), pick: 1, source: 'hedra' } : { ...nextMatch(game), pick: 1, hedra: true },
    );
    expect(markup).toContain('Hedra · Paid');
    expect(markup).not.toContain('Your pick');
    expect(markup).toMatch(/class="pt-primary" disabled/);
  });
  it(
    game + ' preserves locked aliases and open names after identity cache eviction, hiding old paid hands by default',
    () => {
      const profiles = [2, 1, 0];
      const names = profiles.map((i) => entrants[i].short);
      const assignment = { order: profiles, roles: [0, 1, 2], colors: [1, 2, 0], blind: true };
      const run = holdem
        ? dealHedra({ ...fresh(), pick: 1 }, 100, names, profiles, 20)
        : hedraClubMatch({ ...nextMatch(game), pick: 1 }, true, game, 100, profiles, 20);
      const opponents = (mask?: typeof assignment) =>
        render({ ...run, assignment: mask })
          .split('class="ht-rivals"')[1]
          .split('class="ht-pot"')[0];
      const blind = opponents(assignment),
        open = opponents({ ...assignment, blind: false }),
        old = opponents();
      for (const n of names) {
        expect(blind).not.toContain(n);
        expect(old).not.toContain(n);
      }
      for (const [text, labels] of [
        [blind, profiles.map((i) => roles[i].en)],
        [open, names],
      ] as const) {
        const indexes = labels.map((label) => text.indexOf(label));
        expect(indexes[0]).toBeGreaterThanOrEqual(0);
        expect(indexes[1]).toBeGreaterThan(indexes[0]);
        expect(indexes[2]).toBeGreaterThan(indexes[1]);
      }
    },
  );
}

it('remembers a local blackjack seat on reload even when paid models are available', () => {
  const saved = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
  });
  const render = () => renderToStaticMarkup(createElement(BlackjackTable, { lang: 'en', toggle: () => {} }));
  expect(render()).toContain('Hedra · Paid');
  remember({ same: true, rival: -1 });
  const local = render();
  expect(local).toContain('Local EV Bot');
  expect(local).toContain('Same cards');
  expect(local).not.toContain('Deal · Paid');
  remember({ same: false, rival: 0 });
  expect(render()).toContain('Deal · Paid');
});
