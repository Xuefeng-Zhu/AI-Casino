import { deck } from './deck';

export type Lang = 'en' | 'zh';
export type Text = Record<Lang, string>;
export type Kind = 'cups' | 'cards' | 'dice' | 'rules';
export type Challenge = {
  id: string;
  kind: Kind;
  title: Text;
  category: Text;
  original: Text;
  modified: Text;
  change: Text;
  truth: [string, string];
  options: string[];
};
export type Trial = { answer: string; ms: number; tokens: number; error?: string };
export type Batch = {
  id: string;
  challengeId: string;
  model: string;
  effort: 'low' | 'high';
  at: number;
  original: Trial[];
  modified: Trial[];
};
export type Sample = Batch & { source: 'demo' | 'import' | 'hedra' };
export type Outcome = 'Regression' | 'Stable' | 'Improved' | 'Inconclusive';
export type Round = { sampleId: string; pick: Outcome; outcome: Outcome; delta: number; at: number };

export const challenges: Challenge[] = deck;

const findChallenge = (id: string) => challenges.find((c) => c.id === id);

// Synthetic demo data: [House A before, after, House B before, after], out of 5.
const DEMO_PAIRS = 5;
const DEMO_AT = Date.UTC(2026, 0, 1);
const demoScores: Record<string, [number, number, number, number]> = {
  'color-swap': [5, 2, 5, 5],
  'double-shuffle': [4, 1, 4, 5],
  'top-card': [5, 5, 5, 4],
  'trump-switch': [3, 5, 5, 5],
  'hidden-face': [5, 5, 5, 3],
  'winning-roll': [4, 2, 3, 4],
  'and-or': [5, 1, 4, 4],
  'member-price': [2, 4, 5, 5],
};
const DEMO_WITH_ERROR = 'demo:member-price:house-b';

function demoTrials(c: Challenge, side: 0 | 1, correct: number, seed: number, high: boolean): Trial[] {
  const truth = c.truth[side];
  const wrong = c.options.filter((o) => o !== truth);
  return Array.from({ length: DEMO_PAIRS }, (_, i) => {
    const hit = (i * 2 + seed) % DEMO_PAIRS < correct;
    // A miss on the variant repeats the original answer, as if the change went unnoticed.
    const miss = side === 1 ? c.truth[0] : (wrong[i % wrong.length] ?? '');
    return {
      answer: hit ? truth : miss,
      ms: (high ? 2100 : 640) + ((i * 137 + seed * 53 + side * 71) % 400),
      tokens: (high ? 180 : 24) + ((i * 11 + seed * 7 + side * 5) % 30),
    };
  });
}

export const demos: Sample[] = challenges.flatMap((c, index) => {
  const [aBefore, aAfter, bBefore, bAfter] = demoScores[c.id] ?? [5, 5, 5, 5];
  const make = (high: boolean, before: number, after: number): Sample => {
    const id = `demo:${c.id}:house-${high ? 'b' : 'a'}`;
    const modified = demoTrials(c, 1, after, index + 1, high);
    if (id === DEMO_WITH_ERROR) {
      modified[DEMO_PAIRS - 1] = { answer: '', ms: 30000, tokens: 0, error: 'Synthetic timeout (demo)' };
    }
    return {
      id,
      challengeId: c.id,
      model: high ? 'House B' : 'House A',
      effort: high ? 'high' : 'low',
      at: DEMO_AT + index * 3_600_000 + (high ? 60_000 : 0),
      original: demoTrials(c, 0, before, index, high),
      modified,
      source: 'demo',
    };
  };
  return [make(false, aBefore, aAfter), make(true, bBefore, bAfter)];
});

export function assess(s: Sample): {
  before: number;
  after: number;
  total: number;
  errors: number;
  outcome: Outcome;
} {
  const truth = findChallenge(s.challengeId)?.truth;
  const count = (trials: Trial[], answer?: string) =>
    trials.filter((t) => t.error === undefined && t.answer !== '' && t.answer === answer).length;
  const before = count(s.original, truth?.[0]);
  const after = count(s.modified, truth?.[1]);
  const total = Math.max(s.original.length, s.modified.length);
  const failed = [...s.original, ...s.modified].filter((t) => t.error !== undefined || t.answer === '').length;
  // A missing half of a pair counts as an error.
  const errors = failed + Math.abs(s.original.length - s.modified.length);

  let outcome: Outcome = 'Stable';
  if (!truth || total === 0 || errors > 0) outcome = 'Inconclusive';
  else if (after < before) outcome = 'Regression';
  else if (after > before) outcome = 'Improved';
  return { before, after, total, errors, outcome };
}

export function reward(pick: Outcome, outcome: Outcome): number {
  if (outcome === 'Inconclusive') return 0;
  return pick === outcome ? 20 : -10;
}

const MAX_BATCHES = 50;
const MAX_PAIRS = 10;
const MAX_MS = 86_400_000;
const MAX_TOKENS = 10_000_000;
const MIN_AT = Date.UTC(2020, 0, 1);
const MAX_AT = Date.UTC(2100, 0, 1);
// The import:/hedra: namespace added on storage does not count towards the 120 characters.
const ID_PATTERN = /^(?:(?:import|hedra):)?[A-Za-z0-9][A-Za-z0-9:._-]{0,119}$/;
// Control, invisible formatting (including bidi overrides) and line separators.
const UNSAFE_CHARS = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

function fail(path: string, reason: string): never {
  throw new Error(`Invalid import: ${path} ${reason}`);
}

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'must be an object');
  const proto: unknown = Object.getPrototypeOf(value);
  // Accepts plain objects from any realm, rejects class instances.
  if (proto !== null && Object.getPrototypeOf(proto) !== null) fail(path, 'must be a plain object');
  return value as Record<string, unknown>;
}

function asList(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) fail(path, `must have 1-${max} items`);
  return Array.from(value as unknown[]);
}

function asText(value: unknown, path: string, max: number): string {
  if (typeof value !== 'string') fail(path, 'must be text');
  const text = value.trim();
  if (text.length < 1 || text.length > max) fail(path, `must be 1-${max} characters`);
  if (UNSAFE_CHARS.test(text)) fail(path, 'contains unsupported characters');
  return text;
}

function asInt(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    fail(path, `must be an integer from ${min} to ${max}`);
  }
  return value;
}

function parseTrial(raw: unknown, path: string, options: string[]): Trial {
  const o = asObject(raw, path);
  const answer = o.answer;
  if (typeof answer !== 'string' || (answer !== '' && !options.includes(answer))) {
    fail(`${path}.answer`, `must be one of ${options.join(', ')}, or empty with an error`);
  }
  const trial: Trial = {
    answer,
    ms: asInt(o.ms, `${path}.ms`, 0, MAX_MS),
    tokens: asInt(o.tokens, `${path}.tokens`, 0, MAX_TOKENS),
  };
  if (o.error !== undefined) {
    // Provider errors are often multi-line, so collapse whitespace first.
    const error = typeof o.error === 'string' ? o.error.replace(/\s+/g, ' ') : o.error;
    trial.error = asText(error, `${path}.error`, 500);
  } else if (answer === '') {
    fail(`${path}.error`, 'is required when the answer is empty');
  }
  return trial;
}

function parseBatch(raw: unknown, path: string): Batch {
  const o = asObject(raw, path);
  const id = o.id;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    fail(`${path}.id`, 'must be 1-120 letters, digits or : . _ -');
  }
  const challenge = typeof o.challengeId === 'string' ? findChallenge(o.challengeId) : undefined;
  if (!challenge) fail(`${path}.challengeId`, 'is not a known challenge');
  if (o.prompts !== undefined) {
    // Answers to different wording must not be graded against this deck.
    const prompts = asObject(o.prompts, `${path}.prompts`);
    for (const side of ['original', 'modified'] as const) {
      if (prompts[side] !== undefined && prompts[side] !== challenge[side].en) {
        fail(`${path}.prompts.${side}`, 'does not match the current challenge prompt');
      }
    }
  }
  const effort = o.effort;
  if (effort !== 'low' && effort !== 'high') fail(`${path}.effort`, 'must be low or high');
  const trials = (key: 'original' | 'modified') =>
    asList(o[key], `${path}.${key}`, MAX_PAIRS).map((t, i) =>
      parseTrial(t, `${path}.${key}[${i}]`, challenge.options),
    );
  const original = trials('original');
  const modified = trials('modified');
  if (original.length !== modified.length) fail(path, 'must have matching original and modified trials');
  return {
    id,
    challengeId: challenge.id,
    model: asText(o.model, `${path}.model`, 100),
    effort,
    at: asInt(o.at, `${path}.at`, MIN_AT, MAX_AT),
    original,
    modified,
  };
}

// Supplied prompts must match the deck. Other extra fields (source, truth, outcome...)
// are ignored, and only Batch fields survive.
export function parseBatches(raw: unknown): Batch[] {
  const root = asObject(raw, 'file');
  if (root.version !== 1) fail('version', 'must be 1');
  const batches = asList(root.batches, 'batches', MAX_BATCHES).map((b, i) => parseBatch(b, `batches[${i}]`));
  if (new Set(batches.map((b) => b.id)).size !== batches.length) fail('batches', 'must have unique ids');
  return batches;
}

// Mirrors operator/record.ts, which is server-only. tests/lab.test.ts keeps the two in step.
const RECORDER_MAX_TOKENS = 2048;

function recorderInputs(c: Challenge, effort: Batch['effort']) {
  const sent = (prompt: string) =>
    `${prompt}\n\nReply with only the single option letter (${c.options.join(', ')}). No other text.`;
  return {
    original: sent(c.original.en),
    modified: sent(c.modified.en),
    reasoning_effort: effort,
    max_tokens: RECORDER_MAX_TOKENS,
  };
}

export function pack(samples: Sample[]): string {
  const batches = samples.map((s) => {
    const c = findChallenge(s.challengeId);
    const { before, after, total, errors, outcome } = assess(s);
    return {
      ...s,
      origin: s.source,
      title: c?.title.en ?? s.challengeId,
      prompts: { original: c?.original.en ?? '', modified: c?.modified.en ?? '' },
      // Only operator captures are known to have used the recorder.
      ...(c && s.source === 'hedra' ? { recorderInputs: recorderInputs(c, s.effort) } : {}),
      truth: c ? { original: c.truth[0], modified: c.truth[1] } : null,
      correct: { original: before, modified: after, total, errors },
      outcome,
    };
  });
  return JSON.stringify({ version: 1, batches }, null, 2);
}
