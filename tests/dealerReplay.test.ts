import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DealerReplay, whatIf } from '../src/DealerReplay';
import { advise, newDeal, opponent, resolve } from '../src/blackjack';
import type { Deal, Move } from '../src/blackjack';
import type { Lang } from '../src/lab';

const hand = (text: string) => text.split(' ');
const table = (lane: string, dealer: string): Deal => ({ id: 'test', lane: hand(lane), dealer: hand(dealer) });
const actuals = (replay: ReturnType<typeof whatIf>) =>
  Object.fromEntries(replay!.rows.map(({ move, actual }) => [move, actual]));
const render = (deal: Deal, moves: Move[], lang: Lang = 'en') =>
  renderToStaticMarkup(createElement(DealerReplay, { deal, moves, allowDouble: true, stake: 10, lang }));

const eleven = table('5S 6H 9D KD', '6D 10C 2H');
const late = table('2S 3H 6C 9H KD', '6D 10C 2H');

describe('whatIf', () => {
  it.each([
    ['player', 'AS KH', '9D 7C 5H'],
    ['dealer', '9S 8H', 'AD KC'],
    ['both', 'AS KH', 'AD KC'],
  ])('has no decision after a natural: %s', (_who, lane, dealer) => {
    expect(whatIf(table(lane, dealer), [], true, 10)).toBeNull();
  });

  it('shows the first decision when every choice matches', () => {
    const deal = table('10S 9H 5D', '10D 8C');
    const replay = whatIf(deal, ['stand'], true, 10);
    expect(replay).toMatchObject({ agreed: true, step: 1, cards: ['10S', '9H'], up: '10D', player: 'stand', ai: 'stand' });
    expect(actuals(replay)).toEqual({ stand: 10, hit: -10, double: -20 });
  });

  it('finds a late split and compares only the moves open at that point', () => {
    const replay = whatIf(late, ['hit', 'stand'], true, 10);
    expect(replay).toMatchObject({ agreed: false, step: 2, cards: ['2S', '3H', '6C'], player: 'stand', ai: 'hit' });
    expect(actuals(replay)).toEqual({ stand: -10, hit: 10 });
    const { ev } = advise(hand('2S 3H 6C'), '6D', true);
    for (const { move, expected } of replay!.rows) expect(expected).toBeCloseTo(ev[move]! * 10, 10);
  });

  it('leaves out double when it was unavailable', () => {
    const moves: Move[] = ['hit', 'stand'];
    const without = whatIf(eleven, moves, false, 10);
    expect(without).toMatchObject({ agreed: true, step: 1, player: 'hit', ai: 'hit' });
    expect(actuals(without)).toEqual({ stand: -10, hit: 10 });

    const allowed = whatIf(eleven, moves, true, 10);
    expect(allowed).toMatchObject({ agreed: false, step: 1, player: 'hit', ai: 'double' });
    expect(actuals(allowed)).toEqual({ stand: -10, hit: 10, double: 20 });
  });

  it('lets the AI finish each move instead of reusing later player moves', () => {
    const deal = table('10S 2H 2C KD', '4D 10C KC');
    const moves: Move[] = ['hit', 'hit'];
    expect(resolve(deal, moves).net).toBe(-1);
    expect(actuals(whatIf(deal, moves, true, 10))).toEqual({ stand: 10, hit: 10, double: 20 });
  });

  it("matches the AI's real result on the AI's row, without changing its inputs", () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i++) {
      const deal = newDeal(random);
      const moves: Move[] = ['stand'];
      const copy = structuredClone({ deal, moves });
      const replay = whatIf(deal, moves, true, 10);
      expect({ deal, moves }).toEqual(copy);
      if (replay) expect(actuals(replay)[replay.ai]).toBe(resolve(deal, opponent(deal, true)).net * 10);
    }
  });
});

describe('DealerReplay', () => {
  it('stays empty until the hand is over', () => {
    expect(render(late, ['hit'])).toBe('');
  });

  it('explains a natural without a table', () => {
    const html = render(table('AS KH', '9D 7C 5H'), []);
    expect(html).toContain('You had a natural');
    expect(html).toContain('+15');
    expect(html).not.toContain('<table');
  });

  it('labels the split and both results in each language', () => {
    const en = render(late, ['hit', 'stand']);
    for (const text of ['first differed at choice 2', 'Expected', 'This deal', '>You<', '>EV<', '+10', '−10']) {
      expect(en).toContain(text);
    }
    const zh = render(late, ['hit', 'stand'], 'zh');
    for (const text of ['第 2 步', '预期', '本局', '>你<']) expect(zh).toContain(text);
  });
});
