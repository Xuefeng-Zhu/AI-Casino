import { expect, it, vi } from 'vitest';
import { createUndercoverTable, type Turn } from '../operator/undercoverTable';
import { createTopicDeck, parseTopics } from '../operator/spyTopics';
import type { SpyView, SpyAction } from '../src/spyProtocol';
const rows = [
  ['窗帘', 'Curtain', '百叶窗', 'Window blinds'],
  ['黄瓜', 'Cucumber', '丝瓜', 'Loofah'],
  ['地铁', 'Subway', '火车', 'Train'],
];
const answer = (data: unknown) => ({ model: 'topic-author', ms: 600, text: JSON.stringify(data) });
const start = { kind: 'start', lang: 'zh', quick: true } as const;
const setup = () => ({
  check: vi.fn(async (_seats: number[]) => {}),
  reply: vi.fn(async (_i: number, _t: { system: string; data: unknown }) => answer(rows)),
});

it('keeps only usable bilingual pairs and filters duplicates or spoilers in either language', () => {
  const messy = [
    rows[0],
    ['百叶窗', 'Blinds', '窗帘', 'Curtain'],
    ['纸杯', 'Paper cup', '杯子', 'Cup'],
    ['卧底', 'Spy', '警察', 'Officer'],
    ['鸡蛋', 'Egg', '鸡蛋糕', 'Custard'],
    ['大树', 'Tree', null, 'Plant'],
  ];
  expect(parseTopics(JSON.stringify(messy), [])).toEqual([
    [
      { zh: '窗帘', en: 'Curtain' },
      { zh: '百叶窗', en: 'Window blinds' },
    ],
  ]);
  expect(
    parseTopics(JSON.stringify([['门帘', 'Curtain', '遮阳板', 'Window-Blinds']]), [
      { zh: '百叶窗', en: 'Window blinds' },
    ]),
  ).toEqual([]);
});

it('shares one checked refill across starts, uses each pair once and excludes recently dealt words', async () => {
  const writer = setup();
  const draw = createTopicDeck(writer);
  const results = await Promise.all([draw(), draw(), draw()]);
  expect(new Set(results.map((t) => 'pair' in t && t.pair[0].zh))).toEqual(new Set(rows.map((row) => row[0])));
  expect(writer.check).toHaveBeenCalledExactlyOnceWith([2]);
  expect(writer.reply).toHaveBeenCalledTimes(1);
  expect(writer.check.mock.invocationCallOrder[0]).toBeLessThan(writer.reply.mock.invocationCallOrder[0]);
  expect(writer.reply.mock.calls[0][1].data).toEqual({ themes: expect.any(Array), avoid: [] });
  expect(await draw()).toEqual({ error: 'topic' });
  expect(writer.check).toHaveBeenCalledTimes(2);
  expect(writer.reply.mock.calls[1][1].data).toEqual({
    themes: expect.any(Array),
    avoid: expect.arrayContaining(rows.flatMap((r) => [r[0], r[2]])),
  });
});

it('rejects an unverified price, malformed answer or cooldown without spending a turn or dealing an offline pair', async () => {
  let now = 100;
  const writer = setup();
  const draw = createTopicDeck(writer, () => now);
  const table = createUndercoverTable(writer, draw);
  writer.check.mockRejectedValueOnce(new Error('unverified'));
  expect(await table(start)).toEqual({ error: 'pricing' });
  expect(writer.reply).not.toHaveBeenCalled();
  writer.reply.mockResolvedValueOnce({ ...answer([]), text: 'incomplete' });
  expect(await table(start)).toEqual({ error: 'topic' });
  writer.reply.mockRejectedValueOnce({ retrySeconds: 12 });
  for (let i = 0; i < 2; i++) expect(await table(start)).toEqual({ error: 'topic', retryAt: 12100 });
  expect(writer.reply).toHaveBeenCalledTimes(2);
  now = 12101;
  expect(await table(start)).toMatchObject({ phase: 'speak', revision: 0 });
});

it('keeps generated cards private across clues and secret ballots, then reveals the exact bilingual pair and author', async () => {
  const writer = setup();
  writer.reply.mockResolvedValueOnce(answer([rows[0]]));
  const model = vi.fn(async (i: number, t: Turn) => ({
    text: t.data.eligible
      ? JSON.stringify({
          vote: t.data.publicTable.find((c) => c.clues.includes('晚上也能用'))!.seat,
          reason: '没有说清具体用途',
        })
      : ['常在清晨拉开', '偶尔需要清洗', '需要量好尺寸'][i - 1],
    ms: 10,
    model: 'player' + i,
  }));
  // Force a spy deal to verify that even the holder cannot see their own role.
  const table = createUndercoverTable({ reply: model, check: async () => {} }, createTopicDeck(writer), Date.now, () => 0.999);
  const s = (await table(start)) as SpyView;
  const act = (v: SpyView, action: SpyAction) => table({ kind: 'act', id: v.id, revision: v.revision, action });
  const [pair] = parseTopics(JSON.stringify([rows[0]]), []);
  const other = pair.find((w) => w.zh !== s.mine.zh)!;
  for (const leak of ['窗 帘', '百叶窗', 'W I N D O W - bLiNdS', 'CURTAIN']) {
    expect(await act(s, { kind: 'speak', clue: leak })).toEqual({ error: 'invalidClue' });
  }
  expect(model).toHaveBeenCalledTimes(3);
  const v = (await act(s, { kind: 'speak', clue: '晚上也能用' })) as SpyView;
  for (const view of [s, v]) {
    expect(view.spy).toBe(-1);
    expect(view.words).toBeUndefined();
    expect(view.author).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain(other.en);
    expect(JSON.stringify(view)).not.toContain(other.zh);
  }
  const end = (await act(v, { kind: 'vote', seat: 2 })) as SpyView;
  expect(end.phase).toBe('lost');
  expect(end.spy).toBe(0);
  expect(end.author).toEqual({ model: 'topic-author', ms: 600 });
  expect(end.words).toEqual([s.mine, other, other, other]);
  expect(end.receipts).toHaveLength(6);
  expect(end.votes).toEqual([2, 0, 0, 0]);
  expect(end.ballots).toEqual([1, 2, 3].map((seat) => ({ round: 1, seat, target: 0, reason: '没有说清具体用途' })));
  expect(model).toHaveBeenCalledTimes(6);
  for (const [, t] of model.mock.calls) {
    expect(t.data.word).toBe(other.zh);
    if (!t.data.eligible) expect(JSON.stringify(t)).not.toContain('晚上也能用');
    expect(JSON.stringify(t)).not.toContain(s.mine.zh);
  }
  expect(writer.reply).toHaveBeenCalledTimes(1);
});
