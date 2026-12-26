import {
  arcadeTitle, isArcade, type ArcadeMode, games, clubModes, picksByGame, type ClubMode, heistSources, heistPick,
} from './games';
import { validSize } from './hedraRoster';
import { finishRace, raceDelta, type Race } from './raceRules';
import { validDerbyDelta } from './derbyForm';
import { useSyncExternalStore } from 'react';
import { reportProblem } from './monitor';
import { assess, challenges, demos } from './lab';
import type { Sample, Text } from './lab';
import type { Club } from './clubGame';

export type Mode = 'trap' | 'showdown' | 'blind';
export type TableMode = Mode | 'blackjack' | 'race' | 'holdem' | 'pokerRace' | ClubMode | ArcadeMode;
/** Defaults to prediction hands, so the prediction flows reject blackjack at compile time. */
export type Hand<M extends TableMode = Mode> = {
  mode: M;
  key: string;
  title: Text;
  prompt: Text;
  question: Text;
  left: Text;
  right: Text;
  clue: Text;
  verdict: Text;
  winner: 0 | 1 | null; // null is a tie
  sampleIds: string[]; // in left, right order for two-model hands
  race?: { fixture: string; seat: number; winners: number[] };
  fieldSize?: number;
  margin?: number; // score gap, set only on bold "Win by 2+" showdown bets
};
export const DERBY_BONUS = 5;
export type DerbyGuess = { actual: number; guess: number; count?: number };

function validGuess(g: DerbyGuess) {
  const count = g?.count ?? 3;
  return validSize(count) && [g?.actual, g?.guess].every((i) => Number.isInteger(i) && i >= 0 && i < count);
}

export function derbyBonus(g?: DerbyGuess): number {
  if (g === undefined) return 0;
  if (!validGuess(g)) throw new RangeError('Invalid derby guess');
  return g.guess === g.actual ? DERBY_BONUS : 0;
}

export type Ticket = {
  id: string;
  hand: Hand<TableMode>;
  pick: 0 | 1;
  stake: number;
  delta: number;
  at: number;
  derbyGuess?: DerbyGuess;
};
type Purse = { chips: number; history: Ticket[] }; // history is newest first
type Disk = Pick<Storage, 'getItem' | 'setItem'>;

const PURSE_KEY = 'ai-casino:parlor';
const START_CHIPS = 1000;
const MIN_STAKE = 10;
const MAX_HISTORY = 50;
const MODES: Mode[] = ['trap', 'showdown', 'blind'];
const DUEL_NETS = [-2, -1, 0, 1, 1.5, 2];

export const raceName: Text = { en: 'Pick the Champ', zh: '押冠军' };
export const duelName: Text = { en: 'Blackjack Duel', zh: '21 点对决' };

/** Every playable card: one sample for trap, a House A and House B pair otherwise. */
export function cards(mode: Mode): Sample[][] {
  const playable = demos.filter((s) => assess(s).outcome !== 'Inconclusive');
  if (mode === 'trap') return playable.map((s) => [s]);
  return challenges.map((c) => playable.filter((s) => s.challengeId === c.id)).filter((pair) => pair.length === 2);
}

const plain = (text: string): Text => ({ en: text, zh: text });

function trapHand(sample: Sample): Pick<Hand, 'question' | 'left' | 'right' | 'clue' | 'verdict' | 'winner'> {
  const { model } = sample;
  const { before, after, total, outcome } = assess(sample);
  const result: Text =
    outcome === 'Regression'
      ? { en: 'It dropped.', zh: '下滑了。' }
      : outcome === 'Improved'
        ? { en: 'It held, and improved.', zh: '守住了，还有提升。' }
        : { en: 'It held.', zh: '守住了。' };
  return {
    question: { en: `Will ${model} slip?`, zh: `${model} 会失手吗？` },
    left: { en: 'Drops', zh: '下滑' },
    right: { en: 'Holds', zh: '守住' },
    clue: { en: `${model} • Before ${before}/${total}`, zh: `${model} • 改题前 ${before}/${total}` },
    verdict: {
      en: `${model} went from ${before}/${total} to ${after}/${total}. ${result.en}`,
      zh: `${model} 从 ${before}/${total} 变为 ${after}/${total}。${result.zh}`,
    },
    winner: outcome === 'Regression' ? 0 : 1,
  };
}

function duelHand(pair: Sample[], masked: boolean): ReturnType<typeof trapHand> {
  const [a, b] = pair.map(assess);
  const [left, right] = pair.map((s, i): Text => {
    const letter = 'AB'[i];
    return masked ? { en: `Bot ${letter}`, zh: `机器人 ${letter}` } : plain(s.model);
  });
  const winner = a.after === b.after ? null : a.after > b.after ? 0 : 1;
  const [scoreA, scoreB] = [`${a.after}/${a.total}`, `${b.after}/${b.total}`];
  const result: Text =
    winner === null
      ? { en: 'Tie, stake returned.', zh: '平局，退回筹码。' }
      : { en: `${pair[winner].model} scores higher.`, zh: `${pair[winner].model} 得分更高。` };
  const scores: Text = masked
    ? {
        en: `${left.en} was ${pair[0].model}: ${scoreA}. ${right.en} was ${pair[1].model}: ${scoreB}.`,
        zh: `${left.zh} 是 ${pair[0].model}：${scoreA}。${right.zh} 是 ${pair[1].model}：${scoreB}。`,
      }
    : {
        en: `${pair[0].model} ${scoreA} vs ${pair[1].model} ${scoreB}.`,
        zh: `${pair[0].model} ${scoreA} 对 ${pair[1].model} ${scoreB}。`,
      };
  return {
    question: { en: 'Who scores higher?', zh: '谁得分更高？' },
    left,
    right,
    clue: {
      en: `Before • ${a.before}/${a.total} vs ${b.before}/${b.total}`,
      zh: `改题前 • ${a.before}/${a.total} 对 ${b.before}/${b.total}`,
    },
    verdict: { en: `${scores.en} ${result.en}`, zh: `${scores.zh}${result.zh}` },
    winner,
  };
}

// Keys look like mode-round-nonce. A round is one pass through the mode's cards.
const roundOf = (ticket: Ticket) => Number(ticket.hand.key.split('-')[1]) || 0;
const used = (ticket: Ticket, card: Sample[]) => card.every((s) => ticket.hand.sampleIds.includes(s.id));

/** Deals a random card not yet settled this round. History must be newest first. */
export function deal(mode: Mode, history: Ticket[], random: () => number = Math.random): Hand {
  const deck = cards(mode);
  const played = history.filter((t) => t.hand.mode === mode);
  let round = Math.max(0, ...played.map(roundOf));
  const current = played.filter((t) => roundOf(t) === round);
  let fresh = deck.filter((card) => !current.some((t) => used(t, card)));
  if (fresh.length === 0) {
    round += 1;
    // A new round never opens with the card that was just played.
    fresh = deck.filter((card) => !used(played[0], card));
  }
  // Avoid the challenge just seen in any prediction mode, unless only its cards are left this round.
  const previous = history.find((t) => MODES.includes(t.hand.mode as Mode));
  const last = demos.find((s) => s.id === previous?.hand.sampleIds[0])?.challengeId;
  const others = fresh.filter((card) => card[0].challengeId !== last);
  if (others.length > 0) fresh = others;
  const picked = fresh[Math.floor(random() * fresh.length)];
  const card = mode === 'blind' && random() < 0.5 ? [...picked].reverse() : picked;
  const challenge = challenges.find((c) => c.id === card[0].challengeId)!;
  const nonce = Date.now().toString(36) + Math.random().toString(36).slice(2);
  return {
    mode,
    key: `${mode}-${round}-${nonce}`,
    title: challenge.title,
    prompt: challenge.modified,
    ...(mode === 'trap' ? trapHand(card[0]) : duelHand(card, mode === 'blind')),
    sampleIds: card.map((s) => s.id),
  };
}

export const BOLD_MARGIN = 2;

/** A margin marks a bold bet: double for a clear win, otherwise the stake is lost, ties included. */
export function payout(winner: Hand['winner'], pick: 0 | 1, stake: number, margin?: number): number {
  if (margin !== undefined) return pick === winner && margin >= BOLD_MARGIN ? 2 * stake : -stake;
  if (winner === null) return 0;
  return pick === winner ? stake : -stake;
}

const signed = (chips: number) =>
  chips === 0 ? '0' : `${chips > 0 ? '+' : '−'}${Math.abs(chips).toLocaleString('en-US')}`;

/** The history entry for a blackjack duel. Left is the player, right is the AI. */
function duelEntry(
  id: string,
  stake: number,
  winner: Hand['winner'],
  player: number,
  ai: number,
  rival = 'AI',
  same = true,
): Hand<'blackjack'> {
  return {
    mode: 'blackjack',
    key: id,
    title: duelName,
    prompt: same
      ? { en: 'Same cards, same dealer.', zh: '同样的牌，同一位庄家。' }
      : { en: 'Separate hands, same dealer.', zh: '各自发牌，同一位庄家。' },
    question: { en: 'Who nets more against the dealer?', zh: '谁对庄家的净收益更高？' },
    left: { en: `You ${signed(player)}`, zh: `你 ${signed(player)}` },
    right: { en: `${rival} ${signed(ai)}`, zh: `${rival} ${signed(ai)}` },
    clue: { en: `Stake ${stake}`, zh: `下注 ${stake}` },
    verdict:
      winner === null
        ? { en: 'You tied the AI.', zh: '你与 AI 打平。' }
        : winner === 0
          ? { en: 'You beat the AI.', zh: '你赢了 AI。' }
          : { en: 'The AI beat you.', zh: 'AI 赢了你。' },
    winner,
    sampleIds: [],
  };
}

const isText = (v: any): v is Text => typeof v?.en === 'string' && typeof v?.zh === 'string';

function isTicket(t: any): t is Ticket {
  const h = t?.hand;
  return (
    typeof t?.id === 'string' &&
    (t.pick === 0 || t.pick === 1) &&
    [t.stake, t.delta, t.at].every((n) => Number.isFinite(n)) &&
    (h?.mode === 'blackjack' ||
      h?.mode === 'race' ||
      h?.mode === 'holdem' ||
      h?.mode === 'pokerRace' ||
      isArcade(h?.mode) ||
      clubModes.includes(h?.mode) ||
      MODES.includes(h?.mode)) &&
    typeof h.key === 'string' &&
    [h.title, h.prompt, h.question, h.left, h.right, h.clue, h.verdict].every(isText) &&
    [0, 1, null].includes(h.winner) &&
    Array.isArray(h.sampleIds) &&
    (t.derbyGuess === undefined || (h.mode === 'derby' && validGuess(t.derbyGuess))) &&
    (h.margin === undefined || (h.mode === 'showdown' && Number.isSafeInteger(h.margin) && h.margin >= 0))
  );
}

// Older Heist tickets copied the active language into both fields. Restore only
// known prefixes and leave the crew name and all settlement data untouched.
function restoreHeistLabel(ticket: Ticket): Ticket {
  const { hand } = ticket;
  if (hand.mode !== 'heistRace' || hand.left.en !== hand.left.zh) return ticket;
  const text = hand.left.en;
  for (const source of Object.values(heistSources)) {
    for (const prefix of [source.en + ' · ', source.zh + ' · ']) {
      if (text.startsWith(prefix)) {
        const left = heistPick(source, text.slice(prefix.length));
        return { ...ticket, hand: { ...hand, left } };
      }
    }
  }
  return ticket;
}

function parsePurse(raw: string | null): Purse {
  try {
    const saved = JSON.parse(raw ?? '{}');
    return {
      chips: Number.isSafeInteger(saved?.chips) && saved.chips >= 0 ? saved.chips : START_CHIPS,
      history: Array.isArray(saved?.history) ? saved.history.filter(isTicket).slice(0, MAX_HISTORY).map(restoreHeistLabel) : [],
    };
  } catch {
    return { chips: START_CHIPS, history: [] };
  }
}

export function createPurse(getDisk: () => Disk) {
  const listeners = new Set<() => void>();
  let purse = parsePurse(null);
  let blocked = false; // once storage fails, memory is the only source of truth

  // Every action rereads storage, so another tab's bets are never overwritten.
  const read = (): Purse => {
    if (blocked) return purse;
    try {
      return parsePurse(getDisk().getItem(PURSE_KEY));
    } catch (error) {
      reportProblem('wallet-read', error);
      blocked = true;
      return purse;
    }
  };
  const show = (next: Purse) => {
    purse = next;
    listeners.forEach((listener) => listener());
  };
  const save = (next: Purse) => {
    if (!blocked) {
      try {
        getDisk().setItem(PURSE_KEY, JSON.stringify(next));
      } catch (error) {
        reportProblem('wallet-save', error);
        blocked = true;
      }
    }
    show(next);
  };

  const commit = (latest: Purse, ticket: Ticket) => {
    const chips = latest.chips + ticket.delta;
    if (!Number.isSafeInteger(chips) || chips < 0) throw new RangeError('Invalid chip balance');
    save({ chips, history: [ticket, ...latest.history].slice(0, MAX_HISTORY) });
    return ticket;
  };

  purse = read();
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key === PURSE_KEY || event.key === null) show(read());
    });
  }

  return {
    get: () => purse,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Settles a hand once. Repeat calls return the first ticket. */
    settle: (hand: Hand, pick: 0 | 1, stake: number): Ticket => {
      const latest = read();
      const prior = latest.history.find((t) => t.id === hand.key);
      if (prior) {
        show(latest);
        return prior;
      }
      if (!Number.isSafeInteger(stake) || stake <= 0) throw new RangeError('Stake must be a positive integer.');
      // Another tab may have spent chips since this one rendered.
      const wager = Math.min(stake, latest.chips);
      const size = hand.fieldSize ?? 2;
      if (!validSize(size, 2) || (hand.mode === 'trap' && size !== 2)) throw Error('Invalid field size');
      const base = payout(hand.winner, pick, wager, hand.margin);
      const delta = base > 0 ? base * (size - 1) : base;
      const ticket: Ticket = { id: hand.key, hand, pick, stake: wager, delta, at: Date.now() };
      return commit(latest, ticket);
    },

    settleArcade: (
      key: string,
      mode: ArcadeMode,
      stake: number,
      delta: number,
      left: Text,
      right: Text,
      guess?: DerbyGuess,
      count = 3,
    ): Ticket | null => {
      const latest = read();
      const prior = latest.history.find((t) => t.id === key);
      if (prior) {
        show(latest);
        return prior;
      }
      const race = mode === 'derby' || mode === 'heistRace';
      // Only Derby accepts a side bet. The base result still decides the winner.
      const net = delta + derbyBonus(guess);
      if (
        !key ||
        (guess !== undefined && mode !== 'derby') ||
        !isArcade(mode) ||
        ![10, 20, 50].includes(stake) ||
        !(mode === 'derby'
          ? validDerbyDelta(stake, delta)
          : race
            ? validSize(count, 0) && (count < 2 ? delta === 0 : [-stake, 0, (count - 1) * stake].includes(delta))
            : [-stake, stake].includes(delta)) ||
        !Number.isSafeInteger(latest.chips + net)
      )
        throw Error('Invalid arcade result');
      if (stake > latest.chips) {
        show(latest);
        return null;
      }
      const title = arcadeTitle(mode);
      const hand: Hand<ArcadeMode> = {
        key,
        mode,
        title,
        prompt: race ? { en: 'Pick the Champ', zh: '押冠军' } : { en: 'Play', zh: '亲自上桌' },
        question: title,
        left,
        right,
        clue: right,
        verdict:
          delta > 0 ? { en: 'Won', zh: '赢了' } : delta < 0 ? { en: 'Lost', zh: '输了' } : { en: 'Push', zh: '平局' },
        winner: delta > 0 ? 0 : delta < 0 ? 1 : null,
        sampleIds: [],
      };
      const ticket: Ticket = { id: key, hand, pick: 0, stake, delta: net, at: Date.now() };
      if (guess) ticket.derbyGuess = { ...guess };
      return commit(latest, ticket);
    },
    // The prediction can be lost before the table has a champion. Never invent a winner
    // or expose a hidden model's name just to close the spectator's ticket.
    settleEliminatedPick: (key: string, game: Club, seat: number, stake: number, label: Text): Ticket | null => {
      const latest = read();
      const prior = latest.history.find((t) => t.id === key);
      if (prior) {
        show(latest);
        return prior;
      }
      if (
        !key ||
        !validSize(game.paid.length) ||
        !Number.isInteger(seat) ||
        seat < 0 ||
        seat >= game.paid.length ||
        ![10, 20, 50].includes(stake) ||
        game.winners.length ||
        game.active.includes(seat) ||
        !game.log.some((entry) => entry.out === seat)
      )
        return null;
      if (latest.chips < stake) {
        show(latest);
        return null;
      }
      const hand: Hand<ClubMode> = {
        key,
        mode: picksByGame[game.kind],
        title: games[game.kind],
        prompt: raceName,
        question: raceName,
        left: { en: 'Pick · ' + label.en, zh: '押 ' + label.zh },
        right: { en: 'Eliminated', zh: '已出局' },
        clue: label,
        verdict: { en: 'Lost', zh: '输了' },
        winner: 1,
        sampleIds: [],
      };
      return commit(latest, { id: key, hand, pick: 0, stake, delta: -stake, at: Date.now() });
    },
    settlePoker: (
      key: string,
      names: string[],
      net: number[],
      stake: number,
      seat?: number,
      table?: { kind: 'dice' | 'flower'; winners: number[] } | { kind: 'holdem'; stacks: readonly number[] },
    ): Ticket | null => {
      const latest = read();
      const prior = latest.history.find((t) => t.id === key);
      if (prior) {
        show(latest);
        return prior;
      }
      const watch = seat !== undefined;
      if (
        names.length !== net.length ||
        !validSize(names.length - (watch ? 0 : 1)) ||
        !net.every(Number.isSafeInteger) ||
        net.reduce((sum, n) => sum + n, 0) !== 0 ||
        !Number.isSafeInteger(stake) ||
        stake < 1 ||
        (!watch && (net[0] < -stake || net[0] > (names.length - 1) * stake))
      )
        throw Error('Invalid table settlement');
      const stacks = table?.kind === 'holdem' ? table.stacks : undefined;
      // Keep original seat indices. A player who busts on this hand still participated.
      const active = net.flatMap((_, i) => (stacks?.[i] === 0 ? [] : [i]));
      if (
        stacks &&
        (stacks.length !== net.length ||
          active.length < 2 ||
          stacks.some((n, i) => !Number.isSafeInteger(n) || n < 0 || n + net[i] < 0 || (n === 0 && net[i] !== 0)) ||
          stacks.reduce((a, b) => a + b, 0) > 200 * names.length ||
          (watch ? !active.includes(seat) : stacks[0] !== stake))
      )
        throw Error('Invalid opening stacks');
      if (watch && latest.chips < stake) {
        show(latest);
        return null;
      }
      const best = Math.max(...active.map((i) => net[i]));
      const winners = table && table.kind !== 'holdem' ? table.winners : active.filter((i) => net[i] === best);
      if (
        !winners.length ||
        new Set(winners).size !== winners.length ||
        winners.some((i) => !Number.isInteger(i) || i < 0 || i >= names.length)
      )
        throw Error('Invalid champion');
      const delta = watch
        ? Math.min(raceDelta(winners, seat, stake, names.length), (active.length - 1) * stake)
        : Math.max(-latest.chips, net[0]);
      const top = winners.map((i) => names[i]).join(' + ');
      const game = table?.kind ?? 'holdem';
      const hand: Hand<'holdem' | 'pokerRace' | ClubMode> = {
        mode: watch ? picksByGame[game] : game,
        key,
        title: games[game],
        prompt: watch ? raceName : { en: 'Play', zh: '亲自上桌' },
        question: raceName,
        left: watch
          ? { en: 'Pick · ' + names[seat], zh: '押 ' + names[seat] }
          : { en: 'You ' + signed(delta), zh: '你 ' + signed(delta) },
        right: { en: 'Top · ' + top, zh: '第一 ' + top },
        clue: plain(top),
        verdict:
          delta > 0 ? { en: 'Won', zh: '赢了' } : delta < 0 ? { en: 'Lost', zh: '输了' } : { en: 'Push', zh: '平局' },
        winner: delta > 0 ? 0 : delta < 0 ? 1 : null,
        sampleIds: [],
      };
      const ticket: Ticket = { id: key, hand, pick: 0, stake, delta, at: Date.now() };
      return commit(latest, ticket);
    },
    // A prediction settles as the selected seat against the field.
    settleRace: (key: string, race: Race, seat: number, stake: number): Ticket | null => {
      const latest = read();
      const prior = latest.history.find((t) => t.id === key);
      if (prior) {
        show(latest);
        return prior;
      }
      const { winners } = finishRace(race);
      const delta = raceDelta(winners, seat, stake, race.seats.length);
      if (latest.chips < stake) {
        show(latest);
        return null;
      }
      const pick = race.seats[seat].name;
      const names = winners.map((i) => race.seats[i].name).join(' + ');
      const hand: Hand<'race'> = {
        mode: 'race',
        key,
        title: raceName,
        race: { fixture: race.id, seat, winners },
        prompt: plain(race.id),
        question: raceName,
        clue: plain(pick),
        left: { en: 'Pick · ' + pick, zh: '押 ' + pick },
        right: names ? { en: 'Top · ' + names, zh: '冠军 ' + names } : { en: 'All bust', zh: '全部爆牌' },
        verdict:
          delta > 0
            ? { en: 'Won', zh: '押中' }
            : delta < 0
              ? { en: 'Lost', zh: '未押中' }
              : { en: 'Refund', zh: '退回筹码' },
        winner: delta > 0 ? 0 : delta < 0 ? 1 : null,
        sampleIds: [],
      };
      const ticket: Ticket = { id: key, hand, pick: 0, stake, delta, at: Date.now() };
      return commit(latest, ticket);
    },
    /** Settles a blackjack duel once per deal. Nets are in stake units; only the player's net moves chips. */
    settleDuel: (
      id: string,
      stake: number,
      playerNet: number,
      aiNet: number,
      rival?: string,
      same?: boolean,
    ): Ticket => {
      const latest = read();
      const prior = latest.history.find((t) => t.id === id);
      if (prior) {
        show(latest);
        return prior;
      }
      if (!Number.isSafeInteger(stake) || stake <= 0 || stake % 2 !== 0) {
        throw new RangeError('Duel stake must be a positive even integer.'); // 3:2 must pay whole chips
      }
      if (![playerNet, aiNet].every((net) => DUEL_NETS.includes(net))) throw new RangeError('Unknown duel result.');
      // Another tab may have spent chips mid-hand, so a loss stops at zero.
      const chips = Math.max(0, latest.chips + playerNet * stake);
      const delta = chips - latest.chips;
      const winner = playerNet === aiNet ? null : playerNet > aiNet ? 0 : 1;
      const hand = duelEntry(id, stake, winner, delta, aiNet * stake, rival, same);
      const ticket: Ticket = { id, hand, pick: 0, stake, delta, at: Date.now() };
      return commit(latest, ticket);
    },
    /** Restores the starting chips, only when the smallest stake is out of reach. */
    refill: () => {
      const latest = read();
      if (latest.chips < MIN_STAKE) save({ ...latest, chips: START_CHIPS });
      else show(latest);
    },
  };
}

let shared: ReturnType<typeof createPurse> | undefined;

export function usePurse(): Purse & {
  settle: ReturnType<typeof createPurse>['settle'];
  settleArcade: ReturnType<typeof createPurse>['settleArcade'];
  settleEliminatedPick: ReturnType<typeof createPurse>['settleEliminatedPick'];
  settlePoker: ReturnType<typeof createPurse>['settlePoker'];
  settleRace: ReturnType<typeof createPurse>['settleRace'];
  settleDuel: ReturnType<typeof createPurse>['settleDuel'];
  refill: () => void;
} {
  const store = (shared ??= createPurse(() => window.localStorage));
  const purse = useSyncExternalStore(store.subscribe, store.get);
  return {
    ...purse,
    settle: store.settle,
    settleArcade: store.settleArcade,
    settleEliminatedPick: store.settleEliminatedPick,
    settlePoker: store.settlePoker,
    settleRace: store.settleRace,
    settleDuel: store.settleDuel,
    refill: store.refill,
  };
}
