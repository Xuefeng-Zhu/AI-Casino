import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import { describe, expect, it } from 'vitest';
import * as functions from '../convex/lab';
import schema, { MAX_SAMPLES } from '../convex/schema';
import { assess, demos, pack, parseBatches } from '../src/lab';
import type { Batch, Outcome, Round, Sample } from '../src/lab';
import { createLab } from '../src/store';

// convex-test locates the functions folder from a _generated path; none is needed here.
const modules = {
  '../convex/_generated/api.js': async () => ({}),
  '../convex/lab.ts': async () => functions,
};
const state = makeFunctionReference<
  'query', { player: string }, { samples: Sample[]; rounds: Round[] }
>('lab:state');
const play = makeFunctionReference<
  'mutation', { player: string; sampleId: string; pick: Outcome }, Round
>('lab:play');
const ingest = makeFunctionReference<
  'mutation', { player: string; batches: Batch[] }, number
>('lab:ingest');
const publish = makeFunctionReference<'mutation', { payload: unknown }, number>('lab:publish');

const alice = 'a'.repeat(64);
const bob = 'b'.repeat(64);
const demo = demos.find((s) => assess(s).outcome === 'Regression')!;

function batch(id: string, offset = 1): Batch {
  const { source: _source, ...rest } = structuredClone(demo);
  return { ...rest, id, at: demo.at + offset };
}

// Same shape as a batch written by operator/record.ts.
const uuid = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';
const recorded = (): Batch => ({ ...batch(uuid), model: 'glm-5.3' });

describe('Convex functions', () => {
  it('scores on the server and returns the prior round on repeat', async () => {
    const t = convexTest(schema, modules);
    const first = await t.mutation(play, { player: alice, sampleId: demo.id, pick: 'Regression' });
    expect(first).toMatchObject({ outcome: 'Regression', delta: 20 });
    const again = await t.mutation(play, { player: alice, sampleId: demo.id, pick: 'Stable' });
    expect(again).toEqual(first);
    expect((await t.query(state, { player: alice })).rounds).toEqual([first]);

    const other = await t.mutation(play, { player: bob, sampleId: demo.id, pick: 'Stable' });
    expect(other.delta).toBe(-10);
  });

  it('keeps imports private and labels them as imports', async () => {
    const t = convexTest(schema, modules);
    expect(await t.mutation(ingest, { player: alice, batches: [batch('hedra:one')] })).toBe(1);
    const { samples } = await t.query(state, { player: alice });
    expect(samples).toMatchObject([{ id: 'import:one', source: 'import' }]);
    expect((await t.query(state, { player: bob })).samples).toEqual([]);
    await expect(
      t.mutation(play, { player: bob, sampleId: 'import:one', pick: 'Stable' }),
    ).rejects.toThrow();
  });

  it('skips reimports by id and by content', async () => {
    const t = convexTest(schema, modules);
    await t.mutation(ingest, { player: alice, batches: [batch('one')] });
    for (const repeat of [batch('one'), batch('import:one'), batch('renamed'), batch('one', 2)]) {
      expect(await t.mutation(ingest, { player: alice, batches: [repeat] })).toBe(0);
    }
    expect((await t.query(state, { player: alice })).samples).toHaveLength(1);
  });

  it('stores 120-character ids that parse and dedupe on reimport', async () => {
    const t = convexTest(schema, modules);
    const id = 'x'.repeat(120);
    expect(await t.mutation(ingest, { player: alice, batches: [batch(id)] })).toBe(1);
    const { samples } = await t.query(state, { player: alice });
    expect(samples[0].id).toBe(`import:${id}`);
    const batches = parseBatches(JSON.parse(pack(samples)));
    expect(await t.mutation(ingest, { player: alice, batches })).toBe(0);
    // A different time rules out a content match, so only the id can dedupe these.
    for (const prefix of ['', 'import:', 'hedra:']) {
      const repeat = batch(prefix + id, 2);
      expect(await t.mutation(ingest, { player: alice, batches: [repeat] })).toBe(0);
    }
  });

  it('rejects ids with no valid tail after the prefix', async () => {
    const t = convexTest(schema, modules);
    for (const id of ['import:', 'hedra:', 'import:hedra:', 'import::x', 'hedra:-x']) {
      await expect(t.mutation(ingest, { player: alice, batches: [batch(id)] })).rejects.toThrow();
    }
    expect((await t.query(state, { player: alice })).samples).toEqual([]);
  });

  it('rejects bad keys, claimed sources and imports over the limit', async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(state, { player: 'shared' })).rejects.toThrow();
    const claimed = { ...batch('one'), source: 'hedra' } as Batch;
    await expect(t.mutation(ingest, { player: alice, batches: [claimed] })).rejects.toThrow();

    for (let start = 0; start < MAX_SAMPLES; start += 50) {
      const batches = Array.from({ length: 50 }, (_, i) => batch(`n${start + i}`, start + i + 1));
      await t.mutation(ingest, { player: alice, batches });
    }
    await expect(
      t.mutation(ingest, { player: alice, batches: [batch('extra', 5000)] }),
    ).rejects.toThrow();
  });

  it('publishes shared captures through an internal function only', async () => {
    expect(functions.publish).toHaveProperty('isInternal', true);
    const t = convexTest(schema, modules);
    const payload = { version: 1, batches: [recorded()] };
    expect(await t.mutation(publish, { payload })).toBe(1);
    expect(await t.mutation(publish, { payload })).toBe(0);
    for (const player of [alice, bob]) {
      const { samples } = await t.query(state, { player });
      expect(samples).toMatchObject([{ id: `hedra:${uuid}`, source: 'hedra' }]);
    }
  });

  it('refuses to publish anything but recorder batches', async () => {
    const t = convexTest(schema, modules);
    const good = recorded();
    const six = Array.from({ length: 6 }, () => good.original[0]);
    const bad: object[] = [
      demo,
      { ...good, id: 'one' },
      { ...good, id: `import:${uuid}` },
      { ...good, id: `hedra:${uuid}` },
      { ...good, id: uuid.replace('-4e6f-', '-1e6f-') },
      { ...good, model: 'House A' },
      { ...good, original: six, modified: six },
      { ...good, source: 'import' },
      { ...good, source: 'hedra' },
      { ...good, origin: 'import' },
    ];
    for (const entry of bad) {
      // The valid batch alongside must not be stored either.
      const other = { ...good, id: uuid.replace('3f2b', '4f2b'), at: good.at + 1 };
      const payload = { version: 1, batches: [other, entry] };
      await expect(t.mutation(publish, { payload })).rejects.toThrow('recorder capture');
    }
    const exported = JSON.parse(pack([{ ...good, source: 'import' }]));
    await expect(t.mutation(publish, { payload: exported })).rejects.toThrow('recorder capture');
    expect((await t.query(state, { player: alice })).samples).toEqual([]);
  });
});

describe('local fallback', () => {
  function memory() {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
  }

  it('persists imports and scores each sample once', async () => {
    const disk = memory();
    const lab = createLab(() => disk);
    expect(lab.get()).toMatchObject({ ready: true, online: false, balance: 0 });
    expect(await lab.ingest([batch('one')])).toBe(1);
    expect(await lab.ingest([batch('one')])).toBe(0);
    const first = await lab.play('import:one', 'Regression');
    expect(await lab.play('import:one', 'Stable')).toEqual(first);

    const reloaded = createLab(() => disk).get();
    expect(reloaded.samples).toHaveLength(demos.length + 1);
    expect(reloaded).toMatchObject({ rounds: [first], balance: 20 });
  });

  it('reloads, exports and reimports a 120-character id', async () => {
    const disk = memory();
    const id = 'x'.repeat(120);
    expect(await createLab(() => disk).ingest([batch(id)])).toBe(1);
    const lab = createLab(() => disk);
    const { samples } = lab.get();
    expect(samples.at(-1)?.id).toBe(`import:${id}`);

    const batches = parseBatches(JSON.parse(pack(samples)));
    expect(await lab.ingest(batches)).toBe(0);
    const other = createLab(memory);
    expect(await other.ingest(batches)).toBe(1); // demos in the export are skipped
    expect(other.get().samples).toEqual(samples);
  });

  it('recomputes edited rewards and reports failures', async () => {
    const disk = memory();
    const round = { sampleId: demo.id, pick: 'Stable', outcome: 'Stable', delta: 9999, at: 1 };
    disk.setItem('ai-casino:lab', JSON.stringify({ samples: [], rounds: [round, round] }));
    const lab = createLab(() => disk);
    expect(lab.get().balance).toBe(-10);
    await expect(lab.play('missing', 'Stable')).rejects.toThrow('Unknown sample');
    expect(lab.get()).toMatchObject({ busy: false, error: 'Unknown sample.' });
  });
});
