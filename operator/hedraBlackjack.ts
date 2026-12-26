import { value } from '../src/blackjack';

const card = (v: unknown): v is string => typeof v === 'string' && /^([2-9]|10|[JQKA])[SHDC]$/.test(v);

export function blackjackPrompt(state: unknown) {
  if (!state || typeof state !== 'object') throw Error('Invalid blackjack state');
  const { cards, up, canDouble } = state as Record<string, unknown>;
  if (
    !Array.isArray(cards) ||
    cards.length < 2 ||
    cards.length > 10 ||
    !cards.every(card) ||
    !card(up) ||
    new Set([...cards, up]).size !== cards.length + 1 ||
    typeof canDouble !== 'boolean' ||
    (canDouble && cards.length !== 2) ||
    Object.keys(state).length !== 3 ||
    cards.some((_, i) => i > 0 && value(cards.slice(0, i + 1)).total >= 21)
  )
    throw Error('Invalid blackjack state');
  return {
    system:
      'Play single-deck blackjack against the dealer. Maximize expected net chips. Dealer checked for blackjack and stands on soft 17. No split or insurance. Double doubles your stake and draws exactly one card. You see only your own cards and the dealer upcard.',
    data: { cards, up, ...value(cards) },
    moves: canDouble ? ['hit', 'stand', 'double'] : ['hit', 'stand'],
  };
}
