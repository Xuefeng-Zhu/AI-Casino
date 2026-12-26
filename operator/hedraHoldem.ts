import { validSize } from '../src/hedraRoster';
import { act, legal, startTableHand, type Action } from '../src/holdemGame';
import type { holdemView } from '../src/holdemRun';

const system =
  "Play no-limit Texas Hold'em with blinds 5/10. You are seat actor. Maximize your expected net chips. The two hole cards are yours alone. Stacks carry over. Seats starting at zero are out. Heads-up the button posts the small blind. Each action amount is the extra chips committed. A raiseTo is your total bet on this street, including existing bets. Keep comments public and never disclose your hole cards.";
function reject(): never {
  throw Error('Invalid Holdem turn');
}

export function holdemPrompt(state: unknown) {
  if (!state || typeof state !== 'object') return reject();
  const {
    count,
    button,
    buy,
    stacks,
    actor,
    hole,
    board,
    actions,
    watch = count === 3,
  } = state as ReturnType<typeof holdemView>;
  if (
    typeof watch !== 'boolean' ||
    !Number.isSafeInteger(count) ||
    !validSize(count - (watch ? 0 : 1)) ||
    !Number.isSafeInteger(button) ||
    button < 0 ||
    button >= count ||
    !Number.isSafeInteger(buy) ||
    (stacks === undefined
      ? buy < 10 || buy > 200
      : !Array.isArray(stacks) ||
        stacks.length !== count ||
        buy !== stacks[0] ||
        !stacks.every((s) => Number.isSafeInteger(s) && s >= 0) ||
        stacks.filter((s) => s > 0).length < 2 ||
        stacks.reduce((n, s) => n + s, 0) > count * 200 ||
        !stacks[button] ||
        (!watch && !stacks[0])) ||
    !Number.isSafeInteger(actor) ||
    actor < (watch ? 0 : 1) ||
    actor >= count ||
    !Array.isArray(actions) ||
    actions.length > 200 ||
    !Array.isArray(hole) ||
    hole.length !== 2 ||
    !Array.isArray(board) ||
    board.length > 5
  )
    return reject();
  const cards = [...hole, ...board];
  if (
    cards.some((c) => typeof c !== 'string' || !/^(?:[2-9JQKA]|10)[CDHS]$/.test(c)) ||
    new Set(cards).size !== cards.length
  )
    return reject();

  // Cards never influence legal actions before showdown. Rebuild chip totals and
  // turn order using a scratch deck, passing only the supplied visible cards.
  const seats = Array.from({ length: count }, (_, i) => String(i));
  const opening = stacks ?? seats.map(() => buy);
  let game = startTableHand(seats, button, () => 0, opening);
  for (const row of actions) {
    if (!Array.isArray(row) || row.length !== 2 || game.actor < 0) return reject();
    const [move, amount] = row;
    if (
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      amount > game.seats[game.actor].stack ||
      !legal(game).moves.includes(move as Action)
    )
      return reject();
    game = act(game, move as Action, game.seats[game.actor].bet + amount);
    if (game.log.at(-1)!.amount !== amount) return reject();
  }
  if (game.actor !== actor || game.board.length !== board.length) return reject();
  const { moves, call, minRaise, maxRaise } = legal(game);
  return {
    system,
    moves,
    minRaise,
    maxRaise,
    data: {
      actor,
      button,
      street: game.street,
      hole,
      board,
      pot: game.pot,
      currentBet: game.currentBet,
      call,
      minRaise,
      maxRaise,
      moves,
      seats: game.seats.map(({ stack, bet, paid, folded }, seat) => ({ seat, stack, bet, paid, folded })),
      recentActions: game.log.slice(-16),
    },
  };
}
