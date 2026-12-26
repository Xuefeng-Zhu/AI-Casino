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
const open = { kind: 'debate' } as const;
const question = { kind: 'reply', seat: 2, text: 'Where did you see it?' } as const;
const defense = { kind: 'reply', seat: 0, text: 'The ears move at the slightest sound.' } as const;
const listen = { kind: 'reply', seat: 0, text: '' } as const;
const vote = { kind: 'vote', seat: 1 } as const;
const claim = ['How does it move?', 'Did you see it climb?', 'What about its tail?'];
const replies = ['I saw it outside.', 'It ran across my yard.', 'The ears tend to twitch.'];
const topic = async () => ({ model: 'writer', ms: 17, pair });
const output = (data: unknown) => ({ model: 'model', ms: 12, text: JSON.stringify(data) });

function fixture() {
  // The first shuffle leaves the player holding the odd word. Later shuffles change labels.
  let n = 0;
  const random = () => (++n <= 3 ? 0.999 : 0.34);
  let kind: SpyAction['kind'] = 'speak';
  const check = vi.fn(async (_ids: number[]) => {});
  const model = vi.fn(async (i: number, { data }: Turn) => {
    if (!data.eligible)
      return {
        model: 'model',
        ms: 12,
        text: ['It digs', 'Little paws', 'Soft fur'][i - 1] + (data.round === 1 ? '' : ' again'),
      };
    const targetByClue = (c: string) => data.publicTable.find((row) => row.clues.includes(c))!.seat;
    if (kind === 'vote')
      return output({
        vote: targetByClue(i === 1 ? 'Little paws' : 'It digs'),
        reason: 'This detail seems inconsistent',
      });
    return output({ target: targetByClue(speak.clue), text: (kind === 'debate' ? claim : replies)[i - 1] });
  });
  const table = createUndercoverTable({ reply: model, check }, topic, Date.now, random);
  function submit(s: SpyView, action: SpyAction) {
    kind = action.kind;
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
  for (const kind of ['speak', 'ask', 'debate', 'reply', 'vote'] as const) {
    const make = (s: typeof a) => promptFor(s, 1, kind, 'en', 'sound', false, undefined, () => 0.48);
    expect(make(a)).toEqual(make(b));
    expect(make(a).data).not.toHaveProperty('role');
  }
});
it('publishes parallel challenges, routes a direct question, and includes room defenses before the secret vote', async () => {
  const { model, check, move, submit, deal } = fixture();
  const s = await deal();
  expect(await submit(s, open)).toEqual({ error: 'invalid' });
  const a = await move(s, speak);
  expect(await submit(a, question)).toEqual({ error: 'invalid' });
  const b = await move(a, open);
  expect(b.debate).toHaveLength(3);
  expect(b.votes).toEqual([]);
  expect(await submit(b, open)).toEqual({ error: 'invalid' });
  const ids = model.mock.calls.slice(0, 3).map(([, t]) => t.data.seat);
  const me = model.mock.calls[3][1].data.publicTable.find((r) => r.clues.includes(speak.clue))!.seat;
  const labels = [me, ...ids];
  expect(labels.slice().sort()).toEqual([1, 2, 3, 4]);
  for (const [i, t] of model.mock.calls.slice(3)) {
    expect(t.data.discussion ?? []).toEqual([]);
    expect(t.data.eligible?.slice().sort()).toEqual(labels.filter((l) => l !== labels[i]).sort());
    expect(b.debate).toContainEqual({ round: 1, seat: i, target: 0, text: claim[i - 1] });
  }
  const c = await move(b, question);
  expect(check).toHaveBeenLastCalledWith([2]);
  expect(model).toHaveBeenCalledTimes(7);
  expect(c.debate?.slice(-2)).toEqual([
    { round: 1, seat: 0, target: 2, text: question.text },
    { round: 1, seat: 2, target: 0, text: replies[1] },
  ]);
  expect(model.mock.calls[6][1].data.discussion?.at(-1)).toEqual({
    round: 1,
    seat: me,
    target: labels[2],
    text: question.text,
  });
  const d = await move(c, defense);
  expect(check).toHaveBeenLastCalledWith([1, 2, 3]);
  expect(d.debate).toHaveLength(9);
  for (const [, t] of model.mock.calls.slice(7)) {
    expect(t.data.discussion).toHaveLength(6);
    expect(t.data.discussion?.at(-1)).toEqual({ round: 1, seat: me, target: null, text: defense.text });
  }
  const e = await move(d, vote);
  expect(e.phase).toBe('count');
  expect(e.out).toBe(1);
  expect(e.votes).toEqual([1, 2, 1, 1]);
  for (const [, t] of model.mock.calls.slice(10)) {
    expect(t.data.discussion).toHaveLength(9);
    expect(t.data.previousVotes ?? []).toEqual([]);
    expect(t.data.discussion).toEqual(
      d.debate?.map((line) => ({
        ...line,
        seat: labels[line.seat],
        target: line.target === null ? null : labels[line.target],
      })),
    );
  }
  for (const view of [s, a, b, c, d, e]) {
    expect(view.spy).toBe(-1);
    expect(view.words).toBeUndefined();
  }
  const next = await move(e, { kind: 'next' });
  const f = await move(next, { kind: 'speak', clue: 'Usually fast' });
  const g = await move(f, open);
  expect(g.debate).toHaveLength(11);
  expect(g.spy).toBe(-1);
  for (const [i, t] of model.mock.calls.slice(13)) {
    expect(i).not.toBe(1);
    expect(t.data.eligible ?? []).not.toContain(labels[1]);
    expect(t.data.previousVotes).toHaveLength(4);
    for (const [seat, target] of e.votes.entries()) {
      expect(t.data.previousVotes).toContainEqual({ round: 1, seat: labels[seat], target: labels[target] });
    }
  }
  expect(await submit(g, { ...question, seat: 1 })).toEqual({ error: 'invalid' });
  for (const [, t] of model.mock.calls) {
    expect(t.data).not.toHaveProperty('role');
    expect(JSON.stringify(t.data)).not.toContain(s.mine.en);
  }
});
it('rejects secret words, malformed messages, overlong text and illegal targets before any model call', async () => {
  const { model, move, submit, deal } = fixture();
  let s = await move(await move(await deal(), speak), open);
  for (const text of ['Rabbit', '松 鼠', 'SQUIRREL', '  ', '', 'a'.repeat(97)]) {
    expect(await submit(s, { ...question, text })).toEqual({ error: 'invalidMessage' });
  }
  expect(await submit(s, { ...defense, text: '   ' })).toEqual({ error: 'invalidMessage' });
  for (const seat of [-1, 1.5, 7]) expect(await submit(s, { ...question, seat })).toEqual({ error: 'invalid' });
  expect(model).toHaveBeenCalledTimes(6);
  s = await move(s, listen);
  expect(s.listenedRound).toBe(1);
  expect(s.debate).toHaveLength(6);
  expect(s.debate?.some((l) => l.seat === 0)).toBe(false);
  expect(await submit(s, listen)).toEqual({ error: 'invalid' });
  for (const [index, text] of ['When?', 'Did you hear a sound?', 'Which way did it go?'].entries()) {
    s = await move(s, { ...question, seat: index + 1, text });
  }
  expect(s.debate?.filter((l) => l.seat === 0)).toHaveLength(3);
  expect(await submit(s, defense)).toEqual({ error: 'invalid' });
  expect(model).toHaveBeenCalledTimes(12);
});
it('does not publish partial messages or resend accepted seats on retries and replays', async () => {
  const { model, check, submit, move, deal } = fixture();
  const s = await deal();
  const a = await move(s, speak);
  for (const bad of [
    (t: Turn) => ({ target: t.data.seat, text: 'That sounds off' }),
    (t: Turn) => ({ target: t.data.eligible![0], text: 'I have a rabbit.' }),
    () => ({ target: 0, text: 'What does that mean?' }),
  ]) {
    model.mockImplementationOnce(async (_i, t) => output(bad(t)));
    expect(await submit(a, open)).toMatchObject({ error: 'model', seats: ['GLM Flash'] });
    expect(await submit(s, speak)).toEqual(a);
    expect(await submit(a, vote)).toEqual({ error: 'invalid' });
  }
  const b = await move(a, open);
  expect(b.debate).toHaveLength(3);
  expect(check).toHaveBeenLastCalledWith([1]);
  model.mockRejectedValueOnce(Error('unavailable'));
  expect(await submit(b, defense)).toMatchObject({ error: 'model', seats: ['GLM Flash'] });
  expect(await submit(b, { ...defense, text: 'A different message' })).toEqual({ error: 'invalid' });
  expect(await submit(b, question)).toEqual({ error: 'invalid' });
  expect(await submit(a, open)).toEqual(b);
  const c = await move(b, defense);
  expect(c.debate).toHaveLength(7);
  expect(check).toHaveBeenLastCalledWith([1]);
  expect(c.debate?.filter((l) => l.seat === 0)).toHaveLength(1);
  expect(await submit(b, defense)).toEqual(c);
  expect(model).toHaveBeenCalledTimes(13);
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
      true,
    );
  expect(parse({ seat: 2 })?.target).toBe(1);
  expect(parse({ seat: 1 })).toBeNull();
  expect(parse({ seat: 2, vote: 3 })).toBeNull();
  expect(parse({})).toBeNull();
});

it('tells the voter that new questions can arrive too late for a reply', () => {
  const s = startSpy(pair, 0, 1, 4);
  const { system } = promptFor(s, 2, 'vote', 'en', '', false);
  expect(system).toContain('Never penalize a missed or absent answer');
  expect(system).toContain('Questions are tests');
});

it('keeps early hints guarded and uses evidence rather than detail level in both languages', () => {
  const s = startSpy(pair, 1, 0, 4);
  for (const lang of ['en', 'zh'] as const) {
    const make = (kind: Parameters<typeof promptFor>[2], round = 1) =>
      promptFor({ ...s, round }, 1, kind, lang, 'Try a memory.', false).system;
    expect(make('speak')).toContain('hold back the giveaway');
    expect(make('speak', 2)).toContain('new, consistent hint');
    expect(make('ask')).toContain('safe hint');
    for (const kind of ['debate', 'reply', 'vote'] as const) {
      const text = make(kind);
      expect(text).toContain('missing detail as neutral');
      expect(text).toContain('Specificity alone proves nothing');
      expect(text).not.toContain('Vague clues are weak evidence');
    }
    expect(make('vote')).toContain('without using detail level');
    expect(make('vote')).toContain('Admit uncertainty');
  }
});
