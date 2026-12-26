import { describe, expect, it } from 'vitest';
import { MAX_TOKENS, buildPrompt } from '../operator/record';
import { assess, challenges, demos, pack, parseBatches, reward } from '../src/lab';
import type { Batch, Sample, Trial } from '../src/lab';

const trial = (answer: string, extra: Partial<Trial> = {}): Trial => ({ answer, ms: 100, tokens: 10, ...extra });

// color-swap truth is B, then C.
const batch = (extra: Record<string, unknown> = {}): Batch =>
  ({
    id: 'run:1',
    challengeId: 'color-swap',
    model: 'Test Model',
    effort: 'low',
    at: Date.UTC(2026, 5, 1),
    original: [trial('B'), trial('A')],
    modified: [trial('C'), trial('B')],
    ...extra,
  }) as Batch;

const sample = (extra: Record<string, unknown> = {}): Sample => ({ ...batch(extra), source: 'import' });
const file = (...batches: unknown[]) => ({ version: 1, batches });

describe('challenges', () => {
  it('has two per kind with unique ids, in table order', () => {
    expect(challenges.map((c) => c.kind)).toEqual([
      'cups', 'cups', 'cards', 'cards', 'dice', 'dice', 'rules', 'rules',
    ]);
    expect(new Set(challenges.map((c) => c.id)).size).toBe(8);
    expect(challenges[0]?.title.en).toBe('The color swap');
  });

  it('has the hand-checked answers', () => {
    expect(Object.fromEntries(challenges.map((c) => [c.id, c.truth.join('')]))).toEqual({
      'color-swap': 'BC',
      'double-shuffle': 'CB',
      'top-card': 'BC',
      'trump-switch': 'AC',
      'hidden-face': 'CB',
      'winning-roll': 'BC',
      'and-or': 'BA',
      'member-price': 'AB',
    });
  });

  it.each(challenges)('$id is complete and assigns every letter', (c) => {
    expect(c.original.en).not.toBe(c.modified.en);
    expect(c.original.zh).not.toBe(c.modified.zh);
    for (const truth of c.truth) expect(c.options).toContain(truth);
    for (const text of [c.title, c.category, c.change]) {
      expect(text.en).not.toBe('');
      expect(text.zh).not.toBe('');
    }
    for (const prompt of [c.original.en, c.original.zh, c.modified.en, c.modified.zh]) {
      for (const option of c.options) expect(prompt).toContain(`${option} = `);
    }
  });

  it.each(challenges)('$id uses full-width Chinese punctuation', (c) => {
    for (const text of [c.title, c.category, c.original, c.modified, c.change]) {
      expect(text.zh).not.toMatch(/[,:;?!()"]/);
    }
  });

  it('states the door rule as if and only if', () => {
    const door = challenges.find((c) => c.id === 'and-or')!;
    for (const text of [door.original, door.modified]) {
      expect(text.en).toContain('if and only if');
      expect(text.zh).toContain('当且仅当');
    }
    expect(door.original.en.replace('ticket and a badge', 'ticket or a badge')).toBe(door.modified.en);
    expect(door.original.zh.replace('门票和徽章', '门票或徽章')).toBe(door.modified.zh);
  });
});

describe('demos', () => {
  it('has a low and a high house for each challenge', () => {
    expect(demos).toHaveLength(16);
    expect(new Set(demos.map((d) => d.id)).size).toBe(16);
    for (const c of challenges) {
      const pair = demos.filter((d) => d.challengeId === c.id);
      expect(pair.map((d) => [d.model, d.effort])).toEqual([['House A', 'low'], ['House B', 'high']]);
    }
    for (const d of demos) {
      expect(d.source).toBe('demo');
      expect(d.original).toHaveLength(5);
      expect(d.modified).toHaveLength(5);
    }
  });

  it('opens with a 5/5 to 2/5 regression and covers every outcome', () => {
    expect(assess(demos[0]!)).toEqual({ before: 5, after: 2, total: 5, errors: 0, outcome: 'Regression' });
    expect(new Set(demos.map((d) => assess(d).outcome))).toEqual(
      new Set(['Regression', 'Stable', 'Improved', 'Inconclusive']),
    );
  });
});

describe('assess and reward', () => {
  it.each([
    ['Regression', ['B', 'B'], ['C', 'B']],
    ['Stable', ['B', 'A'], ['C', 'B']],
    ['Improved', ['A', 'A'], ['C', 'B']],
  ])('detects %s', (outcome, original, modified) => {
    const s = sample({ original: original.map((a) => trial(a)), modified: modified.map((a) => trial(a)) });
    expect(assess(s).outcome).toBe(outcome);
  });

  it('is inconclusive on any error and keeps errors in the total', () => {
    const s = sample({ modified: [trial('C'), trial('', { error: 'timeout' })] });
    expect(assess(s)).toEqual({ before: 1, after: 1, total: 2, errors: 1, outcome: 'Inconclusive' });
  });

  it('does not count an errored trial as correct', () => {
    expect(assess(sample({ original: [trial('B', { error: 'cut off' }), trial('A')] })).before).toBe(0);
  });

  it('is inconclusive for an unknown challenge', () => {
    expect(assess(sample({ challengeId: 'nope' })).outcome).toBe('Inconclusive');
  });

  it('scores picks', () => {
    expect(reward('Stable', 'Stable')).toBe(20);
    expect(reward('Stable', 'Improved')).toBe(-10);
    expect(reward('Stable', 'Inconclusive')).toBe(0);
    expect(reward('Inconclusive', 'Inconclusive')).toBe(0);
  });
});

describe('parseBatches', () => {
  it('projects to Batch and drops untrusted fields', () => {
    const raw = { ...batch(), source: 'hedra', truth: { original: 'A' }, outcome: 'Improved' };
    expect(parseBatches(file(raw))).toEqual([batch()]);
  });

  it('accepts an empty answer with an error and flattens newlines', () => {
    const raw = batch({ original: [trial('', { error: 'line one\nline two' }), trial('A')] });
    expect(parseBatches(file(raw))[0]?.original[0]?.error).toBe('line one line two');
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', []],
    ['a wrong version', { version: 2, batches: [batch()] }],
    ['no batches', file()],
    ['51 batches', file(...Array.from({ length: 51 }, (_, i) => batch({ id: `r${i}` })))],
    ['duplicate ids', file(batch(), batch())],
    ['a class instance', file(new Date())],
    ['an id with spaces', file(batch({ id: 'a b' }))],
    ['a long id', file(batch({ id: 'a'.repeat(121) }))],
    ['a long id behind a namespace', file(batch({ id: `import:${'a'.repeat(121)}` }))],
    ['a different original prompt', file(batch({ prompts: { original: 'Old wording' } }))],
    ['a different modified prompt', file(batch({
      prompts: { original: challenges[0]!.original.en, modified: challenges[0]!.original.en },
    }))],
    ['prompts that are not an object', file(batch({ prompts: 'text' }))],
    ['an unknown challenge', file(batch({ challengeId: '__proto__' }))],
    ['a blank model', file(batch({ model: '  ' }))],
    ['a long model', file(batch({ model: 'm'.repeat(101) }))],
    ['a bidi override', file(batch({ model: 'abc\u202Edef' }))],
    ['an unknown effort', file(batch({ effort: 'medium' }))],
    ['a time in seconds', file(batch({ at: 1_780_000_000 }))],
    ['a fractional time', file(batch({ at: Date.UTC(2026, 0, 1) + 0.5 }))],
    ['no pairs', file(batch({ original: [], modified: [] }))],
    ['11 pairs', file(batch({ original: Array(11).fill(trial('B')), modified: Array(11).fill(trial('C')) }))],
    ['uneven pairs', file(batch({ original: [trial('B')] }))],
    ['an answer outside the options', file(batch({ original: [trial('D'), trial('A')] }))],
    ['an empty answer without error', file(batch({ original: [trial(''), trial('A')] }))],
    ['negative ms', file(batch({ original: [trial('B', { ms: -1 }), trial('A')] }))],
    ['infinite tokens', file(batch({ original: [trial('B', { tokens: Infinity }), trial('A')] }))],
    ['a non-text error', file(batch({ original: [{ ...trial('B'), error: 5 }, trial('A')] }))],
  ])('rejects %s', (_, raw) => {
    expect(() => parseBatches(raw)).toThrow('Invalid import');
  });
});

describe('pack', () => {
  it('round-trips every demo through parseBatches', () => {
    const expected = demos.map(({ source: _source, ...rest }) => rest);
    expect(parseBatches(JSON.parse(pack(demos)))).toEqual(expected);
  });

  it.each(['import', 'hedra'] as const)('round-trips a 120 character id stored as %s', (source) => {
    const [raw] = parseBatches(file(batch({ id: 'a'.repeat(120) })));
    const stored: Sample = { ...raw!, id: `${source}:${raw!.id}`, source };
    expect(parseBatches(JSON.parse(pack([stored])))[0]?.id).toBe(stored.id);
  });

  it('refuses an export whose prompts no longer match the deck', () => {
    const packed = JSON.parse(pack([demos[0]!]));
    packed.batches[0].prompts.modified += ' ';
    expect(() => parseBatches(packed)).toThrow('batches[0].prompts.modified does not match');
  });

  it.each(challenges)('exports what the recorder sends for $id', (c) => {
    for (const effort of ['low', 'high'] as const) {
      const demo = demos.find((d) => d.challengeId === c.id)!;
      const packed = JSON.parse(pack([{ ...demo, id: 'hedra:run', effort, source: 'hedra' }]));
      expect(packed.batches[0].recorderInputs).toEqual({
        original: buildPrompt(c, c.original.en),
        modified: buildPrompt(c, c.modified.en),
        reasoning_effort: effort,
        max_tokens: MAX_TOKENS,
      });
    }
  });

  it('omits recorder inputs for demo and imported samples', () => {
    const packed = JSON.parse(pack([demos[0]!, sample()]));
    for (const b of packed.batches) expect(b).not.toHaveProperty('recorderInputs');
  });

  it('includes prompts, truth and computed results', () => {
    const packed = JSON.parse(pack([demos[0]!]));
    expect(packed.version).toBe(1);
    expect(packed.batches[0]).toMatchObject({
      source: 'demo',
      origin: 'demo',
      title: 'The color swap',
      prompts: { original: challenges[0]!.original.en, modified: challenges[0]!.modified.en },
      truth: { original: 'B', modified: 'C' },
      correct: { original: 5, modified: 2, total: 5, errors: 0 },
      outcome: 'Regression',
    });
  });
});
