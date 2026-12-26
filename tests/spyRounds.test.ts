import { readStatement } from '../operator/spyTurns';
import { expect, it, vi } from 'vitest';
import { createUndercoverTable, promptFor, type Turn } from '../operator/undercoverTable';
import { startSpy, type WordPair } from '../src/undercover';
import type { SpyAction, SpyView } from '../src/spyProtocol';

const pair: WordPair = [
  { en: 'Rabbit', zh: '兔子' },
  { en: 'Squirrel', zh: '松鼠' },
];
const start = { kind: 'start', lang: 'en', quick: true } as const;
const speak = { kind: 'speak', clue: 'It runs away' } as const;
const vote = { kind: 'vote', seat: 1 } as const;
const topic = async () => ({ model: 'writer', ms: 17, pair });
const output = (data: unknown) => ({ model: 'model', ms: 12, text: JSON.stringify(data) });

function fixture() {
  // The first shuffle leaves the player holding the odd word. Later shuffles change labels.
  let n = 0;
  const random = () => (++n <= 3 ? 0.999 : 0.34);
  const check = vi.fn(async (_ids: number[]) => {});
  const model = vi.fn(async (i: number, { data }: Turn) => {
    if (!data.eligible)
      return {
        model: 'model',
        ms: 12,
        text: ['It digs', 'Little paws', 'Soft fur'][i - 1] + (data.round === 1 ? '' : ' again'),
      };
    const targetByClue = (c: string) => data.publicTable.find((row) => row.clues.includes(c))!.seat;
    const first = data.round === 1 ? 'It digs' : 'Little paws';
    const second = data.round === 1 ? 'Little paws' : 'Soft fur';
    return output({
      vote: targetByClue(i === data.round ? second : first),
      reason: 'This detail seems inconsistent',
    });
  });
  const table = createUndercoverTable({ reply: model, check }, topic, Date.now, random);
  function submit(s: SpyView, action: SpyAction) {
    return table({ kind: 'act', id: s.id, revision: s.revision, action });
  }
  async function move(s: SpyView, action: SpyAction) {
    const next = await submit(s, action);
    if ('error' in next) throw Error(JSON.stringify(next));
    return next;
  }
  async function deal() {
    const s = await table(start);
    if ('error' in s) throw Error(JSON.stringify(s));
    return s;
  }
  return { table, model, check, submit, move, deal };
}
it('does not allow a caller to choose their side', async () => {
  const { table, model } = fixture();
  for (const role of [0, 1]) {
    const forced = { ...start, role };
    expect(await table(forced)).toEqual({ error: 'invalid' });
  }
  expect(model).not.toHaveBeenCalled();
});
it('sends the same prompt for the same private word and public evidence regardless of the real role', () => {
  const a = startSpy(pair, 1, 0, 4);
  const b = startSpy(pair, 0, 1, 4);
  for (const kind of ['speak', 'ask', 'vote'] as const) {
    const make = (s: typeof a) => promptFor(s, 1, kind, 'en', 'sound', false, undefined, () => 0.48);
    expect(make(a)).toEqual(make(b));
    expect(make(a).data).not.toHaveProperty('role');
  }
});
it('rejects retired debate commands before checking prices or contacting models', async () => {
  const { model, check, submit, move, deal } = fixture();
  const ready = await move(await deal(), speak);
  expect(ready.phase).toBe('vote');
  for (const action of [
    { kind: 'debate' },
    { kind: 'reply', seat: 2, text: 'Where did you see it?' },
    { kind: 'reply', seat: 0, text: '' },
  ]) {
    expect(await submit(ready, action as SpyAction)).toEqual({ error: 'invalid' });
  }
  expect(check).toHaveBeenCalledTimes(1);
  expect(model).toHaveBeenCalledTimes(3);
  expect((await move(ready, vote)).phase).toBe('count');
  expect(check).toHaveBeenCalledTimes(2);
  expect(model).toHaveBeenCalledTimes(6);
});

it('proceeds from clues to secret ballots every round and carries over earlier votes with stable labels', async () => {
  const { model, check, move, deal } = fixture();
  const start = await deal();
  const ready = await move(start, speak);
  const counted = await move(ready, vote);
  expect(counted.phase).toBe('count');
  expect(counted.out).toBe(1);
  expect(counted.votes).toEqual([1, 2, 1, 1]);
  const ids = model.mock.calls.slice(0, 3).map(([, t]) => t.data.seat);
  const me = model.mock.calls[3][1].data.publicTable.find((r) => r.clues.includes(speak.clue))!.seat;
  const labels = [me, ...ids];
  expect(labels.slice().sort()).toEqual([1, 2, 3, 4]);
  for (const [i, t] of model.mock.calls.slice(3)) {
    expect(t.data.previousVotes).toBeUndefined();
    expect(t.data.eligible?.slice().sort()).toEqual(labels.filter((l) => l !== labels[i]).sort());
  }
  const next = await move(counted, { kind: 'next' });
  const readyAgain = await move(next, { kind: 'speak', clue: 'Usually fast' });
  for (const view of [start, ready, counted, next, readyAgain]) {
    expect(view.spy).toBe(-1);
    expect(view.words).toBeUndefined();
    expect(view).not.toHaveProperty('debate');
    expect(view).not.toHaveProperty('listenedRound');
  }
  const result = await move(readyAgain, { kind: 'vote', seat: 2 });
  expect(result.phase).toBe('won');
  expect(result.spy).toBe(0);
  expect(result.ballots).toHaveLength(5);
  expect(check.mock.calls.flat()).toEqual([[1, 2, 3], [1, 2, 3], [2, 3], [2, 3]]);
  expect(model).toHaveBeenCalledTimes(10);
  for (const [i, t] of model.mock.calls.slice(6)) {
    expect(i).not.toBe(1);
    expect(t.data.eligible ?? []).not.toContain(labels[1]);
    expect(t.data.previousVotes).toHaveLength(4);
    for (const [seat, target] of counted.votes.entries()) {
      expect(t.data.previousVotes).toContainEqual({ round: 1, seat: labels[seat], target: labels[target] });
    }
  }
  for (const [, t] of model.mock.calls) {
    expect(t.data).not.toHaveProperty('role');
    expect(t.data).not.toHaveProperty('discussion');
    expect(JSON.stringify(t.data)).not.toContain(start.mine.en);
  }
});

it('maps a sole seat field to a valid rival but rejects ambiguous, self or missing votes', () => {
  const s = startSpy(pair, 1, 0, 4);
  const parse = (fields: object) =>
    readStatement(
      s,
      2,
      JSON.stringify({ ...fields, reason: 'Long grip would leave a mark' }),
      'en',
      [4, 2, 1, 3],
    );
  expect(parse({ seat: 2 })?.target).toBe(1);
  expect(parse({ seat: 1 })).toBeNull();
  expect(parse({ seat: 2, vote: 3 })).toBeNull();
  expect(parse({})).toBeNull();
});

it('keeps early hints guarded and uses evidence rather than detail level in both languages', () => {
  const s = startSpy(pair, 1, 0, 4);
  for (const lang of ['en', 'zh'] as const) {
    const make = (kind: Parameters<typeof promptFor>[2], round = 1) =>
      promptFor({ ...s, round }, 1, kind, lang, 'Try a memory.', false).system;
    expect(make('speak')).toContain('hold back the giveaway');
    expect(make('speak', 2)).toContain('new, consistent hint');
    expect(make('ask')).toContain('safe hint');
    const text = make('vote');
    expect(text).toContain('public clues and earlier votes');
    expect(text).not.toMatch(/defense|discussion|question|chat/i);
    expect(text).toContain('missing detail as neutral');
    expect(text).toContain('Specificity alone proves nothing');
    expect(text).not.toContain('Vague clues are weak evidence');
    expect(text).toContain('without using detail level');
    expect(text).toContain('Admit uncertainty');
  }
});
