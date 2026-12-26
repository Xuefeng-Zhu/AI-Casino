import { done, visible, value, resolve, advise, type Move, type Deal } from '../src/blackjack';
export const models = [
  { id: 'claude-opus-5-6', short: 'Opus', returned: 'system.ai.claude-opus-5-6' },
  { id: 'claude-sonnet-5-6', short: 'Sonnet', returned: 'system.ai.claude-sonnet-5-6' },
  { id: 'kimi-k3-1-pro-fast', short: 'Kimi', returned: 'kimi-k3-1-pro' },
  { id: 'deepseek-v4-1-flash-1214-fast', short: 'DeepSeek', returned: 'deepseek-ai/DeepSeek-V4.1-Flash-1214' },
];
export const seed = 20261225;
// Fixed before collection. Each triple is the player's two ranks and the dealer's upcard.
export const spots = [
  '10 2 3',
  '10 2 4',
  '7 5 6',
  '9 4 2',
  '8 5 7',
  '9 6 10',
  '10 6 9',
  '10 6 10',
  '9 7 A',
  '10 6 6',
  '8 8 10',
  '10 7 A',
  '10 9 10',
  '5 3 6',
  '6 3 2',
  '4 5 3',
  '6 4 9',
  '7 3 10',
  '6 5 A',
  '5 6 10',
  '5 5 6',
  'A 2 4',
  'A 3 5',
  'A 4 4',
  'A 5 3',
  'A 6 2',
  'A 6 3',
  'A 7 2',
  'A 7 6',
  'A 7 9',
  'A 7 A',
  'A 8 6',
];
export function testDeals(): Deal[] {
  let state = seed;
  const next = (n: number) => Math.floor(((state = (state * 16807) % 2147483647) / 2147483647) * n);
  return spots.map((spot, i) => {
    const deck = [...'SDHC'].flatMap((s) => '2 3 4 5 6 7 8 9 10 J Q K A'.split(' ').map((r) => r + s));
    const [first, second, up] = spot.split(' ').map((rank) => {
      const options = deck.filter((c) => c.slice(0, -1) === rank);
      return deck.splice(deck.indexOf(options[next(options.length)]), 1)[0];
    });
    // All openings must have a decision. Condition on a negative dealer check.
    const holes = deck.filter((card) => !value([up, card]).natural);
    const hole = deck.splice(deck.indexOf(holes[next(holes.length)]), 1)[0];
    const draw = () => deck.splice(next(deck.length), 1)[0];
    return {
      id: 'B' + String(i + 1).padStart(2, '0'),
      lane: [first, second, ...Array.from({ length: 9 }, draw)],
      dealer: [up, hole, ...Array.from({ length: 9 }, draw)],
    };
  });
}
export function prompt(cards: string[], up: string) {
  const actions = cards.length === 2 ? 'HIT, STAND, DOUBLE' : 'HIT, STAND';
  return `Play one decision of blackjack. Maximize expected net chips against the dealer. Single 52-card deck, no replacement. Dealer stands on all 17s including soft 17 and has checked for blackjack where applicable (no dealer blackjack). No splitting, insurance or surrender. Bet 1 unit. Doubling on the first two cards doubles the bet, draws exactly one card and then stands. Regular win pays 1:1, tie pushes. Aces count as 1 or 11. J, Q, K count as 10. S H D C denote suits.
Your cards in order: ${cards.join(' ')}
Dealer shows: ${up}
Legal actions: ${actions}.
Return exactly one legal action in uppercase with no other text.`;
}
export function parseMove(answer: string, count: number): Move | null {
  const m = answer.trim().toLowerCase();
  return m === 'hit' || m === 'stand' || (m === 'double' && count === 2) ? m : null;
}
export function metrics(deal: Deal, moves: Move[]) {
  if (!done(deal, moves)) throw new Error('Incomplete hand');
  const cards = deal.lane.slice(0, 2);
  const { move, ev } = advise(cards, deal.dealer[0], true);
  return { open: moves[0], ref: move, loss: ev[move]! - ev[moves[0]]!, net: resolve(deal, moves).net };
}
