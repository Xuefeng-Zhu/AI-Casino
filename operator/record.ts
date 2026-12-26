// Server-only, optional. Never import this from src/.
// node --import tsx operator/record.ts <challengeId> <low|high> <pairs=1..5> --confirm-billable
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Batch, Challenge, Trial } from '../src/lab';

export const ENDPOINT = 'https://api.hedra.com/v3/chat/completions';
export const MODEL = 'glm-5.3';
export const MAX_TOKENS = 2048;
const TIMEOUT_MS = 180_000;
const USAGE =
  'Usage: node --import tsx operator/record.ts <challengeId> <low|high> <pairs=1..5> --confirm-billable';

type Effort = Batch['effort'];
type Subject = Pick<Challenge, 'id' | 'original' | 'modified' | 'truth' | 'options'>;
export type AbortCode = 'auth' | 'billing' | 'rate_limit' | 'http' | 'provider' | 'timeout' | 'transport';

/** Carries only a fixed error class: never provider text, headers or the key. */
export class CaptureAbort extends Error {
  constructor(readonly code: AbortCode, readonly status?: number) {
    super(status === undefined ? code : `${code} (HTTP ${status})`);
    this.name = 'CaptureAbort';
  }
}

export function parseArgs(argv: string[]): {
  challengeId: string;
  effort: Effort;
  pairs: number;
  confirmed: boolean;
} {
  const confirmed = argv.includes('--confirm-billable');
  const rest = argv.filter((arg) => arg !== '--confirm-billable');
  const [challengeId, effort, pairs] = rest;
  if (
    rest.length !== 3 ||
    !challengeId ||
    challengeId.startsWith('-') ||
    (effort !== 'low' && effort !== 'high') ||
    !/^[1-5]$/.test(pairs ?? '')
  ) {
    throw new Error(USAGE);
  }
  return { challengeId, effort, pairs: Number(pairs), confirmed };
}

/** Maps each letter shown to the model to the value used by the challenge's ground truth. */
export function optionMap(challenge: Subject): { letter: string; label: string; value: string }[] {
  const { options, truth } = challenge;
  const alreadyLetters = options.every((option) => /^[A-Z]$/.test(option));
  const truthIsOption = truth.every((answer) => options.includes(answer));
  return options.map((option, index) => {
    const letter = alreadyLetters ? option : String.fromCharCode(65 + index);
    return {
      letter,
      label: option.replace(/^[A-Z][.):]\s*/, ''),
      value: truthIsOption ? option : letter,
    };
  });
}

export function buildPrompt(challenge: Subject, prompt: string): string {
  const map = optionMap(challenge);
  // Bare letters are already explained in the challenge prompt itself.
  const described = map.some(({ letter, label }) => letter !== label);
  const listed = described
    ? `\n\nOptions:\n${map.map(({ letter, label }) => `${letter}) ${label}`).join('\n')}`
    : '';
  const letters = map.map(({ letter }) => letter).join(', ');
  return `${prompt}${listed}\n\nReply with only the single option letter (${letters}). No other text.`;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function httpAbort(status: number): CaptureAbort {
  if (status === 401 || status === 403) return new CaptureAbort('auth', status);
  if (status === 402) return new CaptureAbort('billing', status);
  if (status === 429) return new CaptureAbort('rate_limit', status);
  return new CaptureAbort('http', status);
}

export async function runTrial(
  challenge: Subject,
  prompt: string,
  effort: Effort,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<Trial> {
  const started = performance.now();
  let status: number;
  let ok: boolean;
  let text = '';
  try {
    const response = await fetcher(ENDPOINT, {
      method: 'POST',
      redirect: 'error', // never forward the bearer token elsewhere
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        reasoning_effort: effort,
        max_tokens: MAX_TOKENS,
        stream: false,
        messages: [{ role: 'user', content: buildPrompt(challenge, prompt) }],
      }),
    });
    status = response.status;
    ok = response.ok;
    if (ok) text = await response.text();
  } catch (cause) {
    const timedOut = record(cause).name === 'TimeoutError';
    throw new CaptureAbort(timedOut ? 'timeout' : 'transport');
  }
  const ms = Math.round(performance.now() - started);
  if (!ok) throw httpAbort(status);

  let body: Record<string, unknown>;
  try {
    body = record(JSON.parse(text));
  } catch {
    return { answer: '', ms, tokens: 0, error: 'bad_response' };
  }
  if (body.error) throw new CaptureAbort('provider');

  const completion = record(body.usage).completion_tokens;
  const hasUsage = typeof completion === 'number' && Number.isSafeInteger(completion) && completion >= 0;
  const tokens = hasUsage ? completion : 0;
  const fail = (error: string): Trial => ({ answer: '', ms, tokens, error });

  const choice = record(Array.isArray(body.choices) ? body.choices[0] : undefined);
  if (choice.finish_reason === 'length') return fail('length');
  const content = record(choice.message).content;
  if (typeof content !== 'string') return fail('bad_response');
  if (choice.finish_reason !== 'stop') return fail('bad_finish');
  const match = optionMap(challenge).find(({ letter }) => letter === content.trim());
  if (!match) return fail('bad_letter');
  // A zero token count would be invented data, so flag it.
  if (!hasUsage) return fail('missing_usage');
  return { answer: match.value, ms, tokens };
}

export async function capture(
  challenge: Subject,
  effort: Effort,
  pairs: number,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<{ batch: Batch; aborted?: CaptureAbort }> {
  if (!Number.isInteger(pairs) || pairs < 1 || pairs > 5) throw new Error(USAGE);
  const batch: Batch = {
    id: randomUUID(),
    challengeId: challenge.id,
    model: MODEL,
    effort,
    at: Date.now(),
    original: [],
    modified: [],
  };
  for (let index = 0; index < pairs; index += 1) {
    const ask = (side: 'original' | 'modified') =>
      runTrial(challenge, challenge[side].en, effort, apiKey, fetcher);
    try {
      let original: Trial;
      let modified: Trial;
      if (index % 2 === 0) {
        original = await ask('original');
        modified = await ask('modified');
      } else {
        modified = await ask('modified');
        original = await ask('original');
      }
      // Commit whole pairs only, so an abort cannot leave the sides unbalanced.
      batch.original.push(original);
      batch.modified.push(modified);
    } catch (cause) {
      return { batch, aborted: cause instanceof CaptureAbort ? cause : new CaptureAbort('transport') };
    }
  }
  return { batch };
}

export type Deps = {
  env: Record<string, string | undefined>;
  challenges: readonly Subject[];
  outputDir: string;
  fetcher?: typeof fetch;
  log?: (line: string) => void;
};

/** Returns the process exit code. */
export async function run(argv: string[], deps: Deps): Promise<number> {
  const log = deps.log ?? console.log;
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(argv);
  } catch {
    log(USAGE);
    return 2;
  }
  const challenge = deps.challenges.find(({ id }) => id === args.challengeId);
  if (!challenge) {
    log(`Unknown challenge. Available: ${deps.challenges.map(({ id }) => id).join(', ')}`);
    return 2;
  }
  if (!args.confirmed) {
    log(`This would make up to ${args.pairs * 2} billable calls. Add --confirm-billable to proceed.`);
    return 2;
  }
  const apiKey = deps.env.HEDRA_API_KEY?.trim();
  if (!apiKey) {
    log('HEDRA_API_KEY is not set. No calls were made.');
    return 2;
  }

  try {
    await mkdir(deps.outputDir, { recursive: true }); // fail before spending, not after
  } catch {
    log('Cannot create the output directory. No calls were made.');
    return 1;
  }

  const { batch, aborted } = await capture(challenge, args.effort, args.pairs, apiKey, deps.fetcher);
  if (aborted) log(`Capture aborted: ${aborted.message}. Nothing was retried.`);
  if (batch.original.length === 0) {
    log('No complete pairs, so no file was written.');
    return 1;
  }

  const json = `${JSON.stringify({ version: 1, batches: [batch] }, null, 2)}\n`;
  const path = resolve(deps.outputDir, `hedra-${batch.id}.json`);
  try {
    await writeFile(path, json, { flag: 'wx', mode: 0o600 });
  } catch {
    log('Could not write the output file. Captured data follows:');
    log(json);
    return 1;
  }
  const errors = [...batch.original, ...batch.modified].filter(({ error }) => error).length;
  log(`Saved ${batch.original.length}/${args.pairs} pairs (${errors} trial errors) to ${path}`);
  return aborted ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { challenges } = await import('../src/lab');
  process.exitCode = await run(process.argv.slice(2), {
    env: process.env,
    challenges,
    outputDir: fileURLToPath(new URL('../output/', import.meta.url)),
  });
}
