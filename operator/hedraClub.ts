import { viewForActor, type Kind, type Club } from '../src/clubGame';

const rules = {
  dice: "Play Liar's Dice. Each survivor rolls five dice. No wild faces. Your dice are in cards. A bid:N:F claims at least N dice of face F total across active seats. Increase quantity or keep it and raise the face. Challenge the last bid if doubtful. The challenger loses if the claim holds. Otherwise the bidder loses. Survivors reroll until one wins the pot.",
  flower:
    'Play Zha Jin Hua (three card brag). Maximize net chips. Rank trips > straight flush > flush > straight > pair > high. QKA high, A23 low. A look reveals your cards and keeps your turn. Call costs price blind and twice price after looking. A raise doubles the price and pays that rate. Starting on orbit two duel:N costs twice a call to compare hands with seat N. Lower hand is out and initiator loses ties. Showdown after six orbits or if a player cannot cover the next call.',
};

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid club view');
}
const int = (x: unknown, min: number, max: number) => Number.isSafeInteger(x) && Number(x) >= min && Number(x) <= max;

// Rebuild the available moves from bounded game fields. No private hands, seeds,
// free text, client-supplied move lists or earlier model comments enter the prompt.
export function clubPrompt(kind: Kind, state: unknown) {
  check(state && typeof state === 'object' && (kind === 'dice' || kind === 'flower'));
  const s = state as ReturnType<typeof viewForActor> & { limit?: number };
  const { actor, active, round, price, paid, turns, seen, bid, cards, limit = 97 } = s;
  const dice = kind === 'dice';
  check(s.kind === kind && Array.isArray(paid) && int(paid.length, 3, 7));
  const seat = (x: unknown) => int(x, 0, paid.length - 1);
  check(
    seat(actor) &&
      Array.isArray(active) &&
      active.length >= 2 &&
      active.every(seat) &&
      active.includes(actor) &&
      new Set(active).size === active.length,
  );
  check(
    [1, 2, 4].includes(price) &&
      int(round, 1, dice ? paid.length - 1 : 6) &&
      int(turns, 0, dice ? 690 : 42) &&
      int(limit, 10, 97),
  );
  check(
    paid.every((x) => int(x, 1, limit)) &&
      Array.isArray(seen) &&
      seen.length === paid.length &&
      seen.every((x) => typeof x === 'boolean'),
  );
  const card = dice ? /^[1-6]$/ : /^(10|[2-9JQKA])[SHDC]$/;
  check(
    Array.isArray(cards) &&
      cards.length === (dice ? 5 : seen[actor] ? 3 : 0) &&
      cards.every((x) => typeof x === 'string' && card.test(x)),
  );
  if (!dice) check(new Set(cards).size === cards.length);
  const legalBid = (x: unknown) =>
    typeof x === 'string' && /^bid:([1-9]|[12][0-9]|3[0-5]):[1-6]$/.test(x) && +x.split(':')[1] <= active.length * 5;
  check(bid === undefined || (dice && legalBid(bid)));
  check(Array.isArray(s.history) && s.history.length <= (dice ? 6 * (4 * active.length + 1) : 7 * paid.length));
  const history = s.history.map(({ actor, move, cost, out }) => {
    check(seat(actor) && (out === undefined || seat(out)) && int(cost, 0, 16));
    check(
      typeof move === 'string' &&
        (dice
          ? legalBid(move)
          : /^(look|fold|call|raise)$/.test(move) ||
            (/^duel:[0-6]$/.test(move) && seat(Number(move.slice(5))) && Number(move.slice(5)) !== actor)),
    );
    return { actor, move, cost, out, round };
  });
  const g: Club = {
    kind,
    actor,
    active,
    paid,
    round,
    seen,
    price,
    bid,
    turns,
    limit,
    log: history,
    hands: paid.map((_, i) => (i === actor ? cards : [])),
    pause: false,
    start: 0,
    seed: 0,
    winners: [],
  };
  const data = { ...viewForActor(g), limit };
  check(data.moves.length);
  return {
    system:
      rules[kind] +
      ' You are the seat at index actor. Use the current public bets and your own cards. Do not disclose private cards or dice.',
    data,
    moves: data.moves,
  };
}
