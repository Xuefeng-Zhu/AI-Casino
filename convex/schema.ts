import { defineSchema, defineTable } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { assess, reward } from '../src/lab';
import type { Batch, Outcome, Round, Sample } from '../src/lab';

const trial = v.object({
  answer: v.string(),
  ms: v.number(),
  tokens: v.number(),
  error: v.optional(v.string()),
});

export const batchFields = {
  id: v.string(),
  challengeId: v.string(),
  model: v.string(),
  effort: v.union(v.literal('low'), v.literal('high')),
  at: v.number(),
  original: v.array(trial),
  modified: v.array(trial),
};

export const outcomeValue = v.union(
  v.literal('Regression'),
  v.literal('Stable'),
  v.literal('Improved'),
  v.literal('Inconclusive'),
);

export const roundFields = {
  sampleId: v.string(),
  pick: outcomeValue,
  outcome: outcomeValue,
  delta: v.number(),
  at: v.number(),
};

export default defineSchema({
  // owner is a player key for private imports, or 'shared' for operator captures.
  samples: defineTable({
    owner: v.string(),
    sampleId: v.string(),
    sample: v.object({
      ...batchFields,
      source: v.union(v.literal('import'), v.literal('hedra')),
    }),
  }).index('by_owner_sample', ['owner', 'sampleId']),
  rounds: defineTable({ player: v.string(), ...roundFields })
    .index('by_player_sample', ['player', 'sampleId']),
});

// The helpers below are pure and shared with the browser fallback in src/store.ts.
export const MAX_SAMPLES = 100;
export const MAX_SAMPLE_BYTES = 32_768;

const contentKey = (b: Batch) => {
  const trials = (list: Batch['original']) =>
    list.map((t) => [t.answer, t.ms, t.tokens, t.error ?? null]);
  return JSON.stringify([
    b.challengeId, b.model, b.effort, b.at, trials(b.original), trials(b.modified),
  ]);
};

/** Swaps any import:/hedra: prefixes for one, keeping a tail that parseBatches accepts. */
function storedId(id: string, source: 'import' | 'hedra'): string {
  const tail = id.replace(/^(?:(?:import|hedra):)+/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9:._-]{0,119}$/.test(tail)) {
    throw new ConvexError(`Invalid sample ID: ${id}`);
  }
  return `${source}:${tail}`;
}

/** Returns only new samples. Known IDs and known content are skipped, never overwritten. */
export function admit(
  batches: Batch[],
  source: 'import' | 'hedra',
  known: Sample[],
  owned: number,
): (Batch & { source: 'import' | 'hedra' })[] {
  const ids = new Set(known.map((s) => s.id));
  const contents = new Set(known.map(contentKey));
  const fresh: (Batch & { source: 'import' | 'hedra' })[] = [];
  for (const batch of batches) {
    const id = storedId(batch.id, source);
    const content = contentKey(batch);
    if (ids.has(id) || contents.has(content)) continue;
    if (new TextEncoder().encode(content).length > MAX_SAMPLE_BYTES) {
      throw new ConvexError(`Sample ${batch.id} is larger than 32 KB.`);
    }
    ids.add(id);
    contents.add(content);
    fresh.push({ ...batch, id, source });
  }
  if (owned + fresh.length > MAX_SAMPLES) {
    throw new ConvexError(`Sample limit reached (${MAX_SAMPLES}).`);
  }
  return fresh;
}

export function score(sample: Sample, pick: Outcome, at: number): Round {
  const { outcome } = assess(sample);
  return { sampleId: sample.id, pick, outcome, delta: reward(pick, outcome), at };
}
