import type { Race } from './raceRules';

// Only the visible seat order changes. Each decision stays with the original model and cards.
export function beatsInOrder(race: Race, order: number[]) {
  return order.flatMap((i) => race.seats[i].moves.map((m, k) => ({ i, m, k }))).sort((a, b) => a.k - b.k);
}
