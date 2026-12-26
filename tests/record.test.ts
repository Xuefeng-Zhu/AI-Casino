import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPrompt, capture, ENDPOINT, optionMap, parseArgs, run, runTrial } from '../operator/record';
import { challenges, parseBatches } from '../src/lab';

const KEY = 'test-key-not-real';
const subject = {
  id: 'fixture',
  original: { en: 'ORIGINAL prompt', zh: 'ZH original' },
  modified: { en: 'MODIFIED prompt', zh: 'ZH modified' },
  truth: ['A', 'B'] as [string, string],
  options: ['A', 'B', 'C'],
};

function reply(content: unknown, finish = 'stop', usage: unknown = { completion_tokens: 42 }) {
  return new Response(
    JSON.stringify({ choices: [{ finish_reason: finish, message: { content } }], usage }),
    { status: 200 },
  );
}

function mockFetch(make: (call: number) => Response | Promise<Response>) {
  let call = 0;
  return vi.fn<typeof fetch>(async () => make(call++));
}

function sentBody(mock: ReturnType<typeof mockFetch>, call: number) {
  return JSON.parse(String(mock.mock.calls[call]?.[1]?.body));
}

describe('arguments and prompts', () => {
  it('accepts valid arguments and rejects the rest', () => {
    expect(parseArgs(['x', 'low', '5', '--confirm-billable'])).toEqual({
      challengeId: 'x', effort: 'low', pairs: 5, confirmed: true,
    });
    for (const bad of [[], ['x', 'medium', '1'], ['x', 'low', '0'], ['x', 'low', '6'],
      ['x', 'low', '1.5'], ['x', 'low', '1', '--other']]) {
      expect(() => parseArgs(bad)).toThrow('Usage');
    }
  });

  it('maps letters back to the ground truth format', () => {
    const words = { ...subject, options: ['Left', 'Right'], truth: ['Left', 'Right'] as [string, string] };
    expect(optionMap(words)).toEqual([
      { letter: 'A', label: 'Left', value: 'Left' },
      { letter: 'B', label: 'Right', value: 'Right' },
    ]);
    expect(optionMap({ ...words, truth: ['A', 'B'] }).map(({ value }) => value)).toEqual(['A', 'B']);
    expect(buildPrompt(words, 'Q')).toContain('A) Left\nB) Right');
    expect(buildPrompt(subject, 'Q')).not.toContain('Options:');
  });
});

describe('runTrial', () => {
  it('sends the agreed request and records usage', async () => {
    const mock = mockFetch(() => reply(' B\n'));
    const trial = await runTrial(subject, 'Q', 'high', KEY, mock);
    expect(trial).toEqual({ answer: 'B', ms: expect.any(Number), tokens: 42 });
    const [url, init] = mock.mock.calls[0]!;
    expect(url).toBe(ENDPOINT);
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(sentBody(mock, 0)).toMatchObject({
      model: 'glm-5.3', reasoning_effort: 'high', max_tokens: 2048, stream: false,
    });
  });

  it.each([
    ['length', () => reply('A', 'length')],
    ['bad_letter', () => reply('The answer is A')],
    ['bad_letter', () => reply('Z')],
    ['bad_response', () => reply(null)],
    ['bad_response', () => new Response('not json')],
    ['bad_finish', () => reply('A', 'content_filter')],
    ['missing_usage', () => reply('A', 'stop', null)],
  ])('records %s as a trial error', async (error, make) => {
    const trial = await runTrial(subject, 'Q', 'low', KEY, mockFetch(make));
    expect(trial).toMatchObject({ answer: '', error });
  });

  it.each([[401, 'auth'], [403, 'auth'], [402, 'billing'], [429, 'rate_limit'], [500, 'http']])(
    'aborts on HTTP %i without leaking the response',
    async (status, code) => {
      const mock = mockFetch(() => new Response(`secret ${KEY}`, { status }));
      const failure = await runTrial(subject, 'Q', 'low', KEY, mock).catch((cause: unknown) => cause);
      expect(failure).toMatchObject({ name: 'CaptureAbort', code, status });
      expect(String(failure)).not.toContain(KEY);
    },
  );

  it('redacts transport failures', async () => {
    const mock = mockFetch(() => { throw new Error(`socket ${KEY}`); });
    const failure = await runTrial(subject, 'Q', 'low', KEY, mock).catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: 'transport' });
    expect(String(failure)).not.toContain(KEY);
  });
});

describe('capture', () => {
  it('alternates order between pairs', async () => {
    const mock = mockFetch(() => reply('A'));
    const { batch, aborted } = await capture(subject, 'low', 3, KEY, mock);
    const order = mock.mock.calls.map((_, call) =>
      String(sentBody(mock, call).messages[0].content).split(' ')[0]);
    expect(order).toEqual(['ORIGINAL', 'MODIFIED', 'MODIFIED', 'ORIGINAL', 'ORIGINAL', 'MODIFIED']);
    expect(aborted).toBeUndefined();
    expect([batch.original.length, batch.modified.length]).toEqual([3, 3]);
  });

  it('stops at an abort and keeps only complete pairs', async () => {
    const mock = mockFetch((call) => (call < 3 ? reply('A') : new Response('', { status: 402 })));
    const { batch, aborted } = await capture(subject, 'low', 5, KEY, mock);
    expect(mock).toHaveBeenCalledTimes(4);
    expect(aborted?.code).toBe('billing');
    expect([batch.original.length, batch.modified.length]).toEqual([1, 1]);
  });
});

describe('run', () => {
  let outputDir: string;
  beforeEach(async () => { outputDir = await mkdtemp(join(tmpdir(), 'ai-casino-')); });
  afterEach(async () => { await rm(outputDir, { recursive: true, force: true }); });

  it('makes no calls without the flag, the key or a known challenge', async () => {
    const mock = mockFetch(() => reply('A'));
    const deps = { challenges: [subject], outputDir, fetcher: mock, log: () => {} };
    const env = { HEDRA_API_KEY: KEY };
    expect(await run(['fixture', 'low', '1'], { ...deps, env })).toBe(2);
    expect(await run(['fixture', 'low', '1', '--confirm-billable'], { ...deps, env: {} })).toBe(2);
    expect(await run(['nope', 'low', '1', '--confirm-billable'], { ...deps, env })).toBe(2);
    expect(mock).not.toHaveBeenCalled();
  });

  it('writes a unique file that parseBatches accepts', async () => {
    const challenge = challenges[0]!;
    const letter = optionMap(challenge)[0]!.letter;
    const lines: string[] = [];
    const deps = {
      env: { HEDRA_API_KEY: KEY }, challenges, outputDir,
      fetcher: mockFetch(() => reply(letter)), log: (line: string) => { lines.push(line); },
    };
    const argv = [challenge.id, 'high', '2', '--confirm-billable'];
    expect(await run(argv, deps)).toBe(0);
    expect(await run(argv, deps)).toBe(0);
    const files = await readdir(outputDir);
    expect(files).toHaveLength(2);
    for (const file of files) {
      const text = await readFile(join(outputDir, file), 'utf8');
      const [batch] = parseBatches(JSON.parse(text));
      expect(file).toBe(`hedra-${batch!.id}.json`);
      expect(batch).toMatchObject({ challengeId: challenge.id, model: 'glm-5.3', effort: 'high' });
      expect(text).not.toContain(KEY);
    }
    expect(lines.join('\n')).not.toContain(KEY);
  });

  it('parses a batch containing a trial error', async () => {
    const challenge = challenges[0]!;
    const deps = {
      env: { HEDRA_API_KEY: KEY }, challenges, outputDir,
      fetcher: mockFetch(() => reply('', 'length')), log: () => {},
    };
    expect(await run([challenge.id, 'low', '1', '--confirm-billable'], deps)).toBe(0);
    const [file] = await readdir(outputDir);
    const [batch] = parseBatches(JSON.parse(await readFile(join(outputDir, file!), 'utf8')));
    expect(batch!.original[0]).toMatchObject({ answer: '', error: 'length' });
  });

  it('writes nothing when no pair completes', async () => {
    const deps = {
      env: { HEDRA_API_KEY: KEY }, challenges: [subject], outputDir,
      fetcher: mockFetch(() => new Response('', { status: 401 })), log: () => {},
    };
    expect(await run(['fixture', 'low', '1', '--confirm-billable'], deps)).toBe(1);
    expect(await readdir(outputDir)).toEqual([]);
  });
});
