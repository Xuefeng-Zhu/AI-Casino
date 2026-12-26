import { afterEach, it, expect, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BlackjackTable } from '../src/BlackjackTable';
import { RaceTable } from '../src/RaceTable';
import { beginRound, newHedraTable, rivals } from '../src/blackjackSeats';
import { hedraModels } from '../src/hedraRoster';
import { assign, roles } from '../src/identityRules';
import { hedraRace } from '../src/blackjackLive';
import { newDeal, done } from '../src/blackjack';
import { finishRace, type Race } from '../src/raceRules';
import { beatsInOrder } from '../src/raceSeats';

it('preserves outcomes and decisions when the three rival positions move', () => {
  const race: Race = hedraRace();
  for (const seat of race.seats) seat.moves = ['stand'];
  const original = finishRace(race);
  for (const order of [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ]) {
    const beats = beatsInOrder(race, order);
    const outcome = finishRace({ ...race, seats: order.map((i) => race.seats[i]) });
    expect(outcome.winners.map((j) => order[j]).sort()).toEqual(original.winners);
    for (const i of order) {
      expect(beats.filter((beat) => beat.i === i).map((beat) => beat.m)).toEqual(race.seats[i].moves);
    }
    for (const k of new Set(beats.map((b) => b.k))) {
      expect(beats.filter((beat) => beat.k === k).map((beat) => beat.i)).toEqual(
        order.filter((i) => race.seats[i].moves.length > k),
      );
    }
  }
});
vi.mock('../src/parlor', async (original) => ({
  ...(await original<typeof import('../src/parlor')>()),
  usePurse: () => ({ chips: 1000, history: [] }),
}));
afterEach(() => vi.unstubAllGlobals());

it('offers only local practice and a clear unavailable notice while Hedra is offline', () => {
  for (const lang of ['en', 'zh'] as const) {
    const props = { lang, toggle: () => {} };
    const solo = renderToStaticMarkup(createElement(BlackjackTable, props));
    expect(solo).toContain(lang === 'zh' ? '本地策略 AI' : 'Local EV Bot');
    const race = renderToStaticMarkup(createElement(RaceTable, props));
    expect(race).toContain(lang === 'zh' ? 'Hedra 未启用' : 'Hedra is offline');
    expect(race).toContain('#table/blackjack/play');
    expect(solo + race).not.toMatch(/hmp-trigger|rc-seat|id-bar|id-guess/);
  }
});
const custom = hedraModels.slice(-3);
const savedMask = assign(3, true, false, () => 0);

it('keeps an in-progress paid rival masked after eviction, including pre-assignment saves', () => {
  const rival = savedMask.order[0];
  const hand = {
    ...beginRound(true, 20, 100),
    rival,
    deal: newDeal(() => 0.999),
    layout: { id: 'duel-live', first: 0 },
    hedra: { ids: custom.map((m) => m.id), model: custom[rival].id, moves: ['stand'] },
  };
  hand.other = hand.deal;
  function render(assignment?: unknown) {
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => (k === 'ai-casino:blackjack' ? JSON.stringify({ ...hand, assignment }) : null),
    });
    return renderToStaticMarkup(createElement(BlackjackTable, { lang: 'en', toggle: () => {} }));
  }
  const blind = render(savedMask);
  expect(blind).toContain(roles[savedMask.roles[rival]].en);
  for (const markup of [blind, render(), render({ ...savedMask, order: [], blind: false })]) {
    expect(markup).toContain('Your move');
    expect(markup).not.toContain('id-bar');
    for (const m of custom) expect(markup).not.toContain(m.short);
  }
  expect(render({ ...savedMask, blind: false })).toContain(custom[rival].short);
});

it('restores the original alias-to-model mapping for a settled live race after eviction', () => {
  const hedra = hedraRace(custom);
  for (const seat of hedra.seats) seat.moves = ['stand'];
  const run = {
    key: 'paid',
    at: 0,
    order: [],
    hedra,
    assignment: savedMask,
    receipt: { id: 'race-paid-0', stake: 20, delta: 0, hand: { race: { fixture: hedra.id, seat: 1 }, winner: null } },
  };
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => (k === 'ai-casino:champ-v1' ? JSON.stringify(run) : null),
  });
  const markup = renderToStaticMarkup(createElement(RaceTable, { lang: 'en', toggle: () => {} }));
  for (const i of savedMask.order)
    expect(markup).toContain(roles[savedMask.roles[i]].en + ' <b>→ ' + custom[i].short + '</b>');
});

it('restores six masked seats without exposing their names or shrinking the saved lineup', () => {
  const models = hedraModels.slice(0, 6);
  let round = newHedraTable(false, 20, 100, models);
  while (done(round.deal, [])) round = newHedraTable(false, 20, 100, models);
  for (const { deal, moves } of rivals(round)) if (!done(deal, [])) moves.push('stand');
  const saved = { ...round, assignment: assign(6, true, false, () => 0.4) };
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => (k === 'ai-casino:blackjack' ? JSON.stringify(saved) : null),
  });
  const markup = renderToStaticMarkup(createElement(BlackjackTable, { lang: 'en', toggle: () => {} }));
  expect(markup).toContain('Your move');
  expect(markup.match(/class="bj-hand/g)).toHaveLength(7);
  for (const m of models) expect(markup).not.toContain(m.short);
});
