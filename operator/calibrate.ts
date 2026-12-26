// Server-only, optional. Never import this from src/.
// node --import tsx operator/calibrate.ts [--confirm-billable]
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ENDPOINT } from './record';
import type { AbortCode } from './record';
import { calibrationDeck } from './reversePoker';
import type { PokerTask } from './reversePoker';

export const SEED = 20261225;
export const MODELS = ['glm-5.3', 'kimi-k3', 'deepseek-v4-pro-0813'] as const;
export const PARAMS = { reasoning_effort: 'low', max_tokens: 4096, temperature: 0, stream: false } as const;
export const CONCURRENCY = 4;
const PROMPTS = 32;
const TIMEOUT_MS = 130_000;
const PROGRESS_EVERY = 12;
const USAGE = 'Usage: node --import tsx operator/calibrate.ts [--confirm-billable]';

type ErrorCode = AbortCode | 'bad_response';
type Outcome = 'correct' | 'wrong' | 'malformed' | 'truncated' | 'provider_error';
type Slot = { name: string; model: string; task: PokerTask };

export type Evidence = {
  slot: string;
  promptId: string;
  pairId: string;
  level: string;
  condition: PokerTask['condition'];
  modelRequested: string;
  modelReturned: string | null;
  at: string;
  latencyMs: number;
  httpStatus: number | null;
  responseId: string | null;
  finishReason: string | null;
  usage: Record<'prompt' | 'completion' | 'reasoning' | 'total', number | null>;
  answerText: string | null;
  answer: string | null;
  truth: string;
  outcome: Outcome;
  error: ErrorCode | null;
};

export type Group = Record<Outcome | 'interrupted' | 'pending', number> & {
  model: string;
  condition: PokerTask['condition'];
};

export type Summary = {
  total: number;
  attempted: number;
  stopped: ErrorCode | 'storage' | null;
  groups: Group[];
};

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const seats = (players: number) => Array.from({ length: players }, (_, index) => String.fromCharCode(65 + index));

/** Accepts one seat letter and nothing else, ignoring case and outer whitespace. */
export function parseAnswer(text: string, players: number): string | null {
  const letter = text.trim().toUpperCase();
  return seats(players).includes(letter) ? letter : null;
}

function buildDeck(): PokerTask[] {
  const tasks = calibrationDeck(SEED);
  const unique = (values: string[]) => new Set(values).size;
  const sides = tasks.map(({ pairId, condition }) => `${condition}:${pairId}`);
  if (
    tasks.length !== PROMPTS ||
    unique(tasks.map(({ prompt }) => prompt.trim())) !== PROMPTS ||
    unique(tasks.map(({ id }) => id)) !== PROMPTS ||
    unique(tasks.map(({ pairId }) => pairId)) !== PROMPTS / 2 ||
    unique(sides) !== PROMPTS ||
    tasks.some(({ condition }) => condition === 'exception') ||
    tasks.some(({ prompt, truth, players }) => !prompt.trim() || !seats(players).includes(truth))
  ) {
    throw new Error('The calibration deck is not 32 unique, matched and gradable prompts.');
  }
  return tasks;
}

const buildSlots = (tasks: PokerTask[]): Slot[] =>
  tasks.flatMap((task, index) =>
    MODELS.map((model) => ({ name: `${String(index + 1).padStart(2, '0')}-${model}`, model, task })));

/** Creates a file exclusively. Returns false if it already exists. */
async function create(path: string, text: string): Promise<boolean> {
  try {
    await writeFile(path, text, { flag: 'wx', mode: 0o600, flush: true });
    return true;
  } catch (cause) {
    if (record(cause).code === 'EEXIST') return false;
    throw cause;
  }
}

/** Freezes the manifest on the first run and requires identical bytes on every later one. */
async function freeze(dir: string, callsDir: string, manifest: string): Promise<string[]> {
  await mkdir(callsDir, { recursive: true });
  const files = await readdir(callsDir);
  const path = join(dir, 'manifest.json');
  // Never recreate a missing manifest once calls exist: they may belong to another deck.
  if (files.length === 0) await create(path, manifest);
  const saved = await readFile(path, 'utf8').catch(() => null);
  if (saved !== manifest) throw new Error('The saved manifest is missing or different. No calls were made.');
  return files;
}

function httpError(status: number): ErrorCode {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'billing';
  if (status === 429) return 'rate_limit';
  return 'http';
}

const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** Makes one request. Failures become fixed codes, never provider text. */
async function ask({ name, model, task }: Slot, apiKey: string, fetcher: typeof fetch): Promise<Evidence> {
  const at = new Date().toISOString();
  const started = performance.now();
  let httpStatus: number | null = null;
  const finish = (fields: Partial<Evidence>): Evidence => ({
    slot: name,
    promptId: task.id,
    pairId: task.pairId,
    level: task.level,
    condition: task.condition,
    modelRequested: model,
    modelReturned: null,
    at,
    latencyMs: Math.round(performance.now() - started),
    httpStatus,
    responseId: null,
    finishReason: null,
    usage: { prompt: null, completion: null, reasoning: null, total: null },
    answerText: null,
    answer: null,
    truth: task.truth,
    outcome: 'provider_error',
    error: null,
    ...fields,
  });

  let text: string;
  try {
    const response = await fetcher(ENDPOINT, {
      method: 'POST',
      redirect: 'error', // never forward the bearer token elsewhere
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, ...PARAMS, messages: [{ role: 'user', content: task.prompt }] }),
    });
    httpStatus = response.status;
    if (!response.ok) return finish({ error: httpError(response.status) });
    text = await response.text();
  } catch (cause) {
    return finish({ error: record(cause).name === 'TimeoutError' ? 'timeout' : 'transport' });
  }

  let body: Record<string, unknown>;
  try {
    body = record(JSON.parse(text));
  } catch {
    return finish({ error: 'bad_response' });
  }
  if (body.error) return finish({ error: 'provider' });
  if (!Array.isArray(body.choices) || body.choices.length === 0) return finish({ error: 'bad_response' });

  const clean = (value: unknown) =>
    typeof value === 'string' ? value.split(apiKey).join('[redacted]') : null;
  const choice = record(body.choices[0]);
  const content = record(choice.message).content;
  const usage = record(body.usage);
  const answer =
    choice.finish_reason === 'stop' && typeof content === 'string' ? parseAnswer(content, task.players) : null;
  let outcome: Outcome = 'malformed';
  if (choice.finish_reason === 'length') outcome = 'truncated';
  else if (answer !== null) outcome = answer === task.truth ? 'correct' : 'wrong';

  return finish({
    modelReturned: clean(body.model),
    responseId: clean(body.id),
    finishReason: clean(choice.finish_reason),
    usage: {
      prompt: count(usage.prompt_tokens),
      completion: count(usage.completion_tokens),
      reasoning: count(record(usage.completion_tokens_details).reasoning_tokens),
      total: count(usage.total_tokens),
    },
    answerText: clean(content),
    answer,
    outcome,
  });
}

function summarize(slots: Slot[], results: Map<string, Evidence | null>): Group[] {
  const groups = new Map<string, Group>();
  for (const { name, model, task } of slots) {
    const key = `${model} ${task.condition}`;
    const group = groups.get(key) ?? {
      model, condition: task.condition,
      correct: 0, wrong: 0, malformed: 0, truncated: 0, provider_error: 0, interrupted: 0, pending: 0,
    };
    const result = results.get(name);
    group[result === undefined ? 'pending' : (result?.outcome ?? 'interrupted')] += 1;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Attempts each prompt and model once, ever. A slot is reserved on disk before its request, so a
 * restart only continues with slots that were never attempted, including after a failure.
 */
export async function runCalibration(
  dir: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<Summary> {
  if (!apiKey.trim()) throw new Error('An API key is required. No calls were made.');
  const tasks = buildDeck();
  const slots = buildSlots(tasks);
  const manifest = toJson({
    version: 1, seed: SEED, endpoint: ENDPOINT, models: MODELS, params: PARAMS, timeoutMs: TIMEOUT_MS, tasks,
  });
  const manifestSha256 = createHash('sha256').update(manifest).digest('hex');
  const callsDir = join(dir, 'calls');
  const files = await freeze(dir, callsDir, manifest);

  // null marks an attempt with no readable result.
  const results = new Map<string, Evidence | null>();
  for (const { name } of slots) {
    if (!files.some((file) => file.startsWith(`${name}.`))) continue;
    const saved = await readFile(join(callsDir, `${name}.result.json`), 'utf8')
      .then((text) => JSON.parse(text) as Evidence)
      .catch(() => null);
    results.set(name, saved);
  }

  const state: { stopped: Summary['stopped'] } = { stopped: null };
  let done = results.size;
  const shoot = async (slot: Slot): Promise<void> => {
    const path = join(callsDir, slot.name);
    try {
      const reservation = {
        manifestSha256, slot: slot.name, promptId: slot.task.id, modelRequested: slot.model,
        reservedAt: new Date().toISOString(),
      };
      if (!(await create(`${path}.attempt.json`, toJson(reservation)))) return;
      if (state.stopped) {
        await rm(`${path}.attempt.json`); // another call failed meanwhile and this one was never sent
        return;
      }
      results.set(slot.name, null);
      const evidence = await ask(slot, apiKey, fetcher);
      if (evidence.error) state.stopped ??= evidence.error;
      await create(`${path}.result.json`, toJson({ manifestSha256, ...evidence }));
      results.set(slot.name, evidence);
    } catch {
      state.stopped ??= 'storage';
      return;
    }
    done += 1;
    if (done % PROGRESS_EVERY === 0) console.log(`Progress: ${done}/${slots.length}`);
  };

  const pending = slots.filter(({ name }) => !results.has(name));
  const preflight = MODELS.flatMap((model) => pending.find((slot) => slot.model === model) ?? []);
  for (const slot of preflight) {
    if (!state.stopped) await shoot(slot);
  }
  const queue = pending.filter((slot) => !preflight.includes(slot));
  const worker = async (): Promise<void> => {
    while (!state.stopped) {
      const slot = queue.shift();
      if (!slot) return;
      await shoot(slot);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const groups = summarize(slots, results);
  for (const { model, condition, ...counts } of groups) {
    const shown = Object.entries(counts).filter(([, value]) => value > 0);
    console.log(`${model} ${condition}: ${shown.map(([key, value]) => `${key} ${value}`).join(', ')}`);
  }
  if (state.stopped) console.log(`Stopped: ${state.stopped}. Nothing was retried.`);
  return { total: slots.length, attempted: results.size, stopped: state.stopped, groups };
}

export type Deps = {
  env: Record<string, string | undefined>;
  dir: string;
  fetcher?: typeof fetch;
};

/** Returns the process exit code. */
export async function main(argv: string[], deps: Deps): Promise<number> {
  if (argv.length > 1 || (argv.length === 1 && argv[0] !== '--confirm-billable')) {
    console.log(USAGE);
    return 2;
  }
  try {
    if (argv.length === 0) {
      const slots = buildSlots(buildDeck());
      const groups = new Map<string, number>();
      for (const { model, task } of slots) {
        const key = `${model} ${task.level} ${task.condition}`;
        groups.set(key, (groups.get(key) ?? 0) + 1);
      }
      for (const [key, calls] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
        console.log(`${key}: ${calls}`);
      }
      console.log(`Dry run: up to ${slots.length} billable calls. Add --confirm-billable to proceed.`);
      return 0;
    }
    const apiKey = deps.env.HEDRA_API_KEY?.trim();
    if (!apiKey) {
      console.log('HEDRA_API_KEY is not set. No calls were made.');
      return 2;
    }
    const { attempted, total, stopped } = await runCalibration(deps.dir, apiKey, deps.fetcher);
    return stopped || attempted < total ? 1 : 0;
  } catch (cause) {
    console.log(cause instanceof Error ? cause.message : 'Calibration failed.');
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2), {
    env: process.env,
    dir: fileURLToPath(new URL('../output/reverse-poker-r1/', import.meta.url)),
  });
}
