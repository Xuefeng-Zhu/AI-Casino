import { value, type Card, type Move } from '../src/blackjack';

// Expected returns conditioned on the dealer's negative peek. No access to
// the actual hole card, player continuation or dealer continuation.
export function exactOpening(cards: Card[], up: Card) {
  const pips = (c: Card) => (value([c]).soft ? 1 : value([c]).total);
  const counts = [0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 16];
  for (const c of [...cards, up]) counts[pips(c)]--;
  const excluded = pips(up) === 1 ? 10 : pips(up) === 10 ? 1 : 0;
  const total = (hard: number, ace: boolean) => (ace && hard <= 11 ? hard + 10 : hard);
  const cache = new Map<string, number[]>();
  // Last slot represents a bust. The shoe is restored on return.
  function dealer(hard: number, ace: boolean, n: number, hole = false): number[] {
    const t = total(hard, ace);
    const out = Array(6).fill(0);
    if (t >= 17) {
      out[Math.min(t - 17, 5)] = 1;
      return out;
    }
    const key = hard + ':' + Number(ace) + ':' + Number(hole) + ':' + counts.join(',');
    const known = cache.get(key);
    if (known) return known;
    const denom = n - (hole ? counts[excluded] : 0);
    for (let x = 1; x <= 10; x++) {
      if (!counts[x] || (hole && x === excluded)) continue;
      const p = counts[x]-- / denom;
      const tail = dealer(hard + x, ace || x === 1, n - 1);
      counts[x]++;
      for (let i = 0; i < 6; i++) out[i] += p * tail[i];
    }
    cache.set(key, out);
    return out;
  }
  const seen = new Map<string, Record<Move, number>>();
  function stand(t: number, n: number) {
    if (t > 21) return -1;
    const probs = dealer(pips(up), pips(up) === 1, n, true);
    return probs.reduce((sum, p, i) => sum + p * (i === 5 ? 1 : Math.sign(t - (17 + i))), 0);
  }
  function play(hard: number, ace: boolean, n: number): Record<Move, number> {
    const key = counts.join(',');
    const known = seen.get(key);
    if (known) return known;
    const ev = { stand: stand(total(hard, ace), n), hit: 0, double: 0 };
    const eligible = n - counts[excluded];
    for (let x = 1; x <= 10; x++) {
      if (!counts[x]) continue;
      // A card eligible for the hole is less likely to be available for a hit.
      const p = (counts[x]-- / (n - 1)) * (x === excluded ? 1 : (eligible - 1) / eligible);
      const next = total(hard + x, ace || x === 1);
      if (next >= 21) {
        const v = stand(next, n - 1);
        ev.hit += p * v;
        ev.double += 2 * p * v;
      } else {
        const after = play(hard + x, ace || x === 1, n - 1);
        ev.hit += p * Math.max(after.hit, after.stand);
        ev.double += 2 * p * after.stand;
      }
      counts[x]++;
    }
    seen.set(key, ev);
    return ev;
  }
  const v = cards.map(pips);
  const ev = play(
    v.reduce((a, b) => a + b, 0),
    v.includes(1),
    51 - cards.length,
  );
  const move = (Object.keys(ev) as Move[]).reduce((a, b) => (ev[b] > ev[a] ? b : a));
  return { ev, move };
}
