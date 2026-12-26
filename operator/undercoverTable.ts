import { randomUUID } from 'node:crypto';
import { batchGuardIssue, guardIssue } from './hedraGuard';
import { untracked, type Batch, type Gateway } from './sentryServer';
import { startSpy, secret, valid, nextRound, countVotes, type Spy, type WordPair } from '../src/undercover';
import type { DrawTopic } from './spyTopics';
import { shuffled } from '../src/arcadeRules';
import {
  lineupFor,
  repliesPerRound,
  type DebateLine,
  type SpyView,
  type SpyCommand,
  type SpyAction,
  type EventStamp,
  type Ballot,
  type SpyError,
} from '../src/spyProtocol';
import type { Lang } from '../src/lab';
import { promptFor, type PublicVote, readStatement, readClue, playerMessage, retryInstruction } from './spyTurns';
export { promptFor };
type Answer = { text: string; model: string; ms: number };
export type Provider = {
  invalidReply?: (seat: number, action: Move['kind']) => void;
  check: (seats: number[]) => Promise<void>;
  reply: (seat: number, turn: Turn) => Promise<Answer>;
};
export type Turn = ReturnType<typeof promptFor>;
type Move = Exclude<SpyAction, { kind: 'next' }>;
type Pending = {
  action: Move;
  done: Map<number, Answer & { target?: number }>;
  attempt: number;
  turns: Map<number, Turn>;
};
type Table = {
  id: string;
  revision: number;
  state: Spy<WordPair>;
  author: { model: string; ms: number };
  lang: Lang;
  receipts: EventStamp[];
  busy: boolean;
  pending?: Pending;
  writing?: Promise<PromiseSettledResult<Answer>[] | SpyError>;
  draftTurns: Map<number, Turn>;
  at: number;
  angles: string[];
  labels: number[];
  ballots: Ballot[];
  debate: DebateLine[];
  previousVotes: PublicVote[];
  listenedRound: number;
};
function publicView(t: Table, lineup: string[], gateway: Gateway): SpyView {
  const s = t.state;
  const over = s.phase === 'won' || s.phase === 'lost';
  return {
    id: t.id,
    revision: t.revision,
    alive: s.alive,
    clues: s.clues,
    votes: s.votes,
    round: s.round,
    asked: s.asked,
    out: s.out,
    phase: s.phase,
    spy: over ? s.spy : -1,
    mine: secret(s, 0),
    author: over ? t.author : undefined,
    words: over ? s.clues.map((_, i) => secret(s, i)) : undefined,
    names: lineup.slice(0, s.clues.length - 1),
    provider: gateway,
    receipts: t.receipts.slice(),
    ballots: t.ballots.slice(),
    debate: t.debate.slice(),
    listenedRound: t.listenedRound,
  };
}

function moveKey(a: Move) {
  switch (a.kind) {
    case 'speak':
      return 'speak/' + a.clue;
    case 'reply':
      return 'reply/' + a.seat + '/' + a.text;
    case 'debate':
      return 'debate';
    default:
      return a.kind + '/' + a.seat;
  }
}
export function createUndercoverTable(
  provider: Provider,
  drawTopic: DrawTopic,
  now = Date.now,
  random = Math.random,
  makeTurn = promptFor,
  trace: Batch = untracked,
  gateway: Gateway = 'hedra',
  lineup = lineupFor(gateway),
) {
  const view = (t: Table) => publicView(t, lineup, gateway);
  const cooldown = new Map<number, number>();
  const games = new Map<string, Table>();
  function limited(seats: number[]) {
    const waits = seats.filter((i) => (cooldown.get(i) ?? 0) > now());
    if (!waits.length) return;
    return {
      error: 'limited' as const,
      seats: waits.map((i) => lineup[i - 1]),
      retryAt: Math.max(...waits.map((i) => cooldown.get(i)!)),
    };
  }
  async function request(
    t: Table,
    kind: Move['kind'],
    seats: number[],
    turns: Map<number, Turn>,
    retry: boolean,
    message?: DebateLine,
  ): Promise<PromiseSettledResult<Answer>[] | SpyError> {
    const waiting = limited(seats);
    if (waiting) return waiting;
    try {
      await provider.check(seats);
    } catch (error) {
      const retryAt = (error as { retryAt?: number } | null)?.retryAt;
      return {
        error: guardIssue(error) ?? 'pricing',
        ...(typeof retryAt === 'number' && Number.isFinite(retryAt) ? { retryAt } : {}),
      };
    }
    const s = t.state;
    const replies = await Promise.allSettled(
      seats.map(async (i) => {
        let turn = turns.get(i);
        if (!turn) {
          const angle = t.angles[(i - 1 + 3 * (s.round - 1)) % t.angles.length];
          turn = makeTurn(s, i, kind, t.lang, angle, false, t.labels, random, {
            discussion: message ? [...t.debate, message] : t.debate,
            previousVotes: t.previousVotes,
            listen: kind === 'reply' && !message,
          });
          turns.set(i, turn);
        }
        return provider.reply(i, retry ? { ...turn, system: turn.system + retryInstruction } : turn);
      }),
    );
    for (const [n, result] of replies.entries()) {
      if (result.status !== 'rejected') continue;
      const delay = result.reason?.retrySeconds;
      if (Number.isFinite(delay)) cooldown.set(seats[n], now() + 1000 * delay);
    }
    return replies;
  }
  // Start in parallel with typing. This server-only promise never contributes
  // clues or receipts to the public view until a valid submission joins it.
  function writeTogether(t: Table) {
    t.draftTurns = new Map();
    t.writing = trace('undercover', 'speak', false, () =>
      request(t, 'speak', t.state.alive.filter(Boolean), t.draftTurns, false),
    ).catch(() => ({
      error: 'offline' as const,
    }));
  }
  return async function execute(cmd: SpyCommand): Promise<SpyView | SpyError> {
    const time = now();
    for (const [k, t] of games) if (!t.busy && time - t.at > 60 * 60 * 1000) games.delete(k);
    if (cmd?.kind === 'start') {
      if (
        !['en', 'zh'].includes(cmd.lang) ||
        ('role' in cmd && cmd.role !== -1) ||
        (cmd.quick !== undefined && typeof cmd.quick !== 'boolean')
      )
        return { error: 'invalid' };
      if (games.size >= 120) return { error: 'busy' };
      const topic = await drawTopic();
      if ('error' in topic) return topic;
      const seats = Array.from({ length: cmd.quick ? 3 : lineup.length }, (_, i) => i + 1);
      const spy = shuffled([0, ...seats], random)[0];
      const t: Table = {
        id: randomUUID(),
        revision: 0,
        lang: cmd.lang,
        author: { model: topic.model, ms: topic.ms },
        state: startSpy(topic.pair, spy, random() < 0.5 ? 0 : 1, seats.length + 1, random),
        busy: false,
        at: now(),
        receipts: [],
        // These are the only seat numbers the models ever see. The browser and provider keep their own stable IDs.
        labels: shuffled([...seats, seats.length + 1], random),
        ballots: [],
        debate: [],
        previousVotes: [],
        listenedRound: 0,
        draftTurns: new Map(),
        angles: shuffled(
          [
            'Use a short everyday phrase.',
            'Mention a small habit or gesture.',
            'Give a casual personal preference.',
            'Describe an ordinary place or occasion.',
            'Mention a minor inconvenience.',
            'Use a brief sensory detail.',
            'Mention something people often forget.',
            'Give a plain, matter-of-fact observation.',
          ],
          random,
        ),
      };
      games.set(t.id, t);
      writeTogether(t);
      return view(t);
    }
    if (cmd?.kind !== 'act') return { error: 'invalid' };
    const t = games.get(cmd.id);
    if (!t) return { error: 'expired' };
    if (t.busy) return { error: 'busy' };
    // Replaying a completed request only returns the public result.
    if (cmd.revision !== t.revision) return view(t);
    const s = t.state;
    const a = cmd.action;
    if (a?.kind === 'next' && s.phase === 'count') {
      t.state = nextRound(s);
      writeTogether(t);
      t.revision++;
      t.at = time;
      return view(t);
    }
    let message: DebateLine | undefined;
    if (a?.kind === 'debate' || a?.kind === 'reply') {
      const history = t.debate.filter((d) => d.round === s.round);
      if (s.phase !== 'vote' || (a.kind === 'debate' ? history.length > 0 : !history.length))
        return { error: 'invalid' };
      if (a.kind === 'reply') {
        if (!s.alive.includes(a.seat)) return { error: 'invalid' };
        if (a.seat === 0 && a.text === '') {
          if (t.listenedRound === s.round) return { error: 'invalid' };
        } else {
          if (history.filter((d) => d.seat === 0).length >= repliesPerRound) return { error: 'invalid' };
          const text = playerMessage(s, a.text);
          if (!text) return { error: 'invalidMessage' };
          message = { round: s.round, seat: 0, target: a.seat === 0 ? null : a.seat, text };
        }
      }
    } else if (a?.kind === 'speak') {
      if (s.phase !== 'speak' || typeof a.clue !== 'string' || a.clue.length > 64 || !valid(s, a.clue))
        return { error: 'invalidClue' };
    } else if (a?.kind === 'ask' || a?.kind === 'vote') {
      if (s.phase !== 'vote' || !a.seat || !s.alive.includes(a.seat) || (a.kind === 'ask' && s.asked !== -1))
        return { error: 'invalid' };
    } else return { error: 'invalid' };
    if (t.pending && moveKey(t.pending.action) !== moveKey(a)) return { error: 'invalid' };
    t.busy = true;
    t.at = time;
    try {
      const seats = a.kind === 'ask' || (a.kind === 'reply' && a.seat !== 0) ? [a.seat] : s.alive.filter(Boolean);
      const p: Pending = t.pending ?? {
        action: a,
        done: new Map(),
        attempt: 0,
        turns: a.kind === 'speak' ? t.draftTurns : new Map(),
      };
      const missing = seats.filter((i) => !p.done.has(i));
      const batch =
        t.writing ??
        trace('undercover', a.kind, p.attempt > 0, () => request(t, a.kind, missing, p.turns, p.attempt > 0, message));
      t.writing = undefined;
      const replies = await batch;
      if (!Array.isArray(replies)) return replies;
      t.pending = p;
      p.attempt++;
      const seen = structuredClone(s);
      if (a.kind === 'speak') seen.clues[0].push({ zh: a.clue, en: a.clue });
      const writing = a.kind === 'speak' || a.kind === 'ask';
      for (const [i, r] of p.done) if (writing) seen.clues[i].push({ en: r.text, zh: r.text });
      for (const [n, result] of replies.entries()) {
        if (result.status === 'rejected') continue;
        const i = missing[n];
        const parsed = writing
          ? readClue(seen, result.value.text, t.lang)
          : readStatement(seen, i, result.value.text, t.lang, t.labels, a.kind === 'vote');
        if (!parsed) {
          provider.invalidReply?.(i, a.kind);
          continue;
        }
        p.done.set(i, { ...result.value, ...parsed });
        if (writing) seen.clues[i].push({ en: parsed.text, zh: parsed.text });
      }
      const issue = batchGuardIssue(replies);
      if (issue) return { error: issue };
      const failed = seats.filter((i) => !p.done.has(i));
      if (failed.length) return limited(failed) ?? { error: 'model', seats: failed.map((i) => lineup[i - 1]) };
      if (a.kind === 'vote') {
        const votes = seen.clues.map((_, i) => (i === 0 ? a.seat : (p.done.get(i)?.target ?? -1)));
        t.state = countVotes(seen, votes);
        for (const seat of shuffled(s.alive, random))
          t.previousVotes.push({ round: s.round, seat, target: votes[seat] });
        for (const seat of seats)
          t.ballots.push({ round: s.round, seat, target: votes[seat], reason: p.done.get(seat)!.text });
      } else if (a.kind === 'debate' || a.kind === 'reply') {
        // Public messages commit only when every requested response passes validation.
        if (message) t.debate.push(message);
        else if (a.kind === 'reply') t.listenedRound = s.round;
        for (const seat of shuffled(seats, random)) {
          const response = p.done.get(seat)!;
          t.debate.push({ round: s.round, seat, target: response.target!, text: response.text });
        }
      } else {
        if (a.kind === 'ask') seen.asked = a.seat;
        seen.phase = 'vote';
        t.state = seen;
      }
      for (const seat of seats) {
        const { model, ms } = p.done.get(seat)!;
        t.receipts.push({ seat, model, ms, kind: a.kind, round: s.round });
      }
      t.pending = undefined;
      t.revision++;
      return view(t);
    } finally {
      t.busy = false;
    }
  };
}
