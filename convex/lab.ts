import { internalMutationGeneric, mutationGeneric, queryGeneric } from 'convex/server';
import type {
  DataModelFromSchemaDefinition,
  GenericQueryCtx,
  MutationBuilder,
  QueryBuilder,
} from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { demos, parseBatches } from '../src/lab';
import type { Batch, Round, Sample } from '../src/lab';
import schema, { MAX_SAMPLES, admit, batchFields, outcomeValue, roundFields, score } from './schema';

type DataModel = DataModelFromSchemaDefinition<typeof schema>;
type Ctx = Pick<GenericQueryCtx<DataModel>, 'db'>;

const query = queryGeneric as QueryBuilder<DataModel, 'public'>;
const mutation = mutationGeneric as MutationBuilder<DataModel, 'public'>;
const internalMutation = internalMutationGeneric as MutationBuilder<DataModel, 'internal'>;

const SHARED = 'shared';
// Above demos + private + shared samples, each of which allows one round.
const MAX_ROUNDS = 1000;

function checkPlayer(player: string) {
  if (!/^[0-9a-f]{64}$/.test(player)) throw new ConvexError('Invalid player key.');
}

async function samplesOf(ctx: Ctx, owner: string): Promise<Sample[]> {
  const rows = await ctx.db
    .query('samples')
    .withIndex('by_owner_sample', (q) => q.eq('owner', owner))
    .take(MAX_SAMPLES);
  return rows.map((row) => row.sample);
}

async function findSample(ctx: Ctx, player: string, id: string): Promise<Sample | undefined> {
  const demo = demos.find((s) => s.id === id);
  if (demo) return demo;
  for (const owner of [player, SHARED]) {
    const row = await ctx.db
      .query('samples')
      .withIndex('by_owner_sample', (q) => q.eq('owner', owner).eq('sampleId', id))
      .unique();
    if (row) return row.sample;
  }
  return undefined;
}

/** The browser's single subscription: its own records plus shared captures. */
export const state = query({
  args: { player: v.string() },
  handler: async (ctx, { player }): Promise<{ samples: Sample[]; rounds: Round[] }> => {
    checkPlayer(player);
    const shared = await samplesOf(ctx, SHARED);
    const own = await samplesOf(ctx, player);
    const rows = await ctx.db
      .query('rounds')
      .withIndex('by_player_sample', (q) => q.eq('player', player))
      .take(MAX_ROUNDS);
    const rounds = rows
      .map(({ sampleId, pick, outcome, delta, at }) => ({ sampleId, pick, outcome, delta, at }))
      .sort((a, b) => a.at - b.at);
    return { samples: [...shared, ...own], rounds };
  },
});

export const play = mutation({
  args: { player: v.string(), sampleId: v.string(), pick: outcomeValue },
  returns: v.object(roundFields),
  handler: async (ctx, { player, sampleId, pick }): Promise<Round> => {
    checkPlayer(player);
    // Read and insert share one transaction, so racing plays cannot both score.
    const prior = await ctx.db
      .query('rounds')
      .withIndex('by_player_sample', (q) => q.eq('player', player).eq('sampleId', sampleId))
      .unique();
    if (prior) {
      const { outcome, delta, at } = prior;
      return { sampleId, pick: prior.pick, outcome, delta, at };
    }
    const at = Date.now();
    const sample = await findSample(ctx, player, sampleId);
    if (!sample) throw new ConvexError('Unknown sample.');
    const round = score(sample, pick, at);
    await ctx.db.insert('rounds', { player, ...round });
    return round;
  },
});

export const ingest = mutation({
  args: { player: v.string(), batches: v.array(v.object(batchFields)) },
  returns: v.number(),
  handler: async (ctx, { player, batches }) => {
    checkPlayer(player);
    const parsed = parseBatches({ version: 1, batches });
    const own = await samplesOf(ctx, player);
    const known = [...demos, ...(await samplesOf(ctx, SHARED)), ...own];
    const fresh = admit(parsed, 'import', known, own.length);
    for (const sample of fresh) {
      await ctx.db.insert('samples', { owner: player, sampleId: sample.id, sample });
    }
    return fresh.length;
  },
});

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Mirrors the batches written by operator/record.ts, which is server-only.
 * This catches demo, import and exported files published by mistake. It cannot
 * prove origin: that rests on publish being internal.
 */
function parseRecorded(payload: { batches: object[] }): Batch[] {
  const batches = parseBatches(payload);
  batches.forEach((batch, i) => {
    // Exports add source, origin and other fields that the recorder never writes.
    const extra = Object.keys(payload.batches[i]).some((key) => !Object.hasOwn(batchFields, key));
    if (extra || !UUID_V4.test(batch.id) || batch.model !== 'glm-5.3' || batch.original.length > 5) {
      throw new ConvexError(`batches[${i}] is not an operator recorder capture.`);
    }
  });
  return batches;
}

/** Operator only: npx convex run lab:publish '{"payload":{"version":1,"batches":[...]}}' */
export const publish = internalMutation({
  args: { payload: v.any() },
  returns: v.number(),
  handler: async (ctx, { payload }) => {
    const shared = await samplesOf(ctx, SHARED);
    const fresh = admit(parseRecorded(payload), 'hedra', [...demos, ...shared], shared.length);
    for (const sample of fresh) {
      await ctx.db.insert('samples', { owner: SHARED, sampleId: sample.id, sample });
    }
    return fresh.length;
  },
});
