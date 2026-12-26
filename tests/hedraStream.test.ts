import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hedraProvider, hedraReserved } from '../operator/hedraLive';
import { hedraModels } from '../src/hedraRoster';

const glm = hedraModels.find((model) => model.id === 'glm-5.4')!;
const key = 'mock-stream-credential';
const secret = 'private-stream-detail';
const turn = { system: 'Return a route', data: { position: 35 } };
const row = {
  id: glm.id,
  modality: 'text',
  price_description: `$${glm.input} per 1M input tokens, $0.01 per 1M cached input tokens, $${glm.output} per 1M output tokens`,
};
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'casino-hedra-stream-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const chunk = (delta: Record<string, unknown>, finish_reason: string | null = null) => ({
  model: glm.id,
  choices: [{ index: 0, delta, finish_reason }],
});
const role = chunk({ role: 'assistant', content: null });
const thinking = chunk({ reasoning_content: secret });
const content = chunk({ content: '{"route":[28],"cloak":0,"freeze":0}' });
const stop = chunk({}, 'stop');
const usage = { model: glm.id, choices: [], usage: { prompt_tokens: 703, completion_tokens: 3114, extra: secret } };
const done = '[DONE]';

async function start(events: unknown[], fragmented = false) {
  const body = events.map((e) => 'data: ' + (typeof e === 'string' ? e : JSON.stringify(e)) + '\r\n\r\n').join('');
  const bytes = new TextEncoder().encode(body);
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        // Split even within multibyte characters, JSON tokens and CRLF pairs.
        if (fragmented) for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        else controller.enqueue(bytes);
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
  );
  const fetcher = vi.fn(async (url: URL | string | Request, _init?: RequestInit) => {
    if (String(url).endsWith('/models')) return Response.json({ data: [row] });
    return response;
  });
  const provider = hedraProvider(true, { key, dir, fetcher }, [glm]);
  await provider.check([1]);
  return { result: provider.reply(1, turn), fetcher };
}

it('streams GLM Heist deltas, preserves split UTF-8 and returns only visible content and token counts', async () => {
  const { result, fetcher } = await start(
    [role, thinking, chunk({ content: '  金' }), chunk({ content: '库' }), stop, usage, done],
    true,
  );
  expect(await result).toEqual({
    model: glm.id,
    text: '金库',
    ms: expect.any(Number),
    tokens: { input: 703, output: 3114 },
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  const [url, request] = fetcher.mock.calls[1];
  expect(url).toBe('https://api.hedra.com/v3/chat/completions');
  expect(request?.method).toBe('POST');
  const body = String(request?.body);
  expect(JSON.parse(body)).toMatchObject({
    model: glm.id,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: 8192,
    response_format: { json_schema: { name: 'vault_plan' } },
  });
  expect(hedraReserved(dir)).toBe(
    Math.ceil((Buffer.byteLength(body) + 1024) * glm.input) + Math.ceil(8192 * glm.output),
  );
});

it.each([
  { label: 'EOF after stop but before [DONE]', events: [content, stop, usage] },
  { label: '[DONE] without a finish reason', events: [content, done] },
  { label: 'a model switch', events: [{ ...content, model: 'glm-5.3-flash' }, stop, usage, done] },
  { label: 'malformed JSON', events: [content, '{"private":"' + secret, stop, usage, done] },
  {
    label: 'multiple choices',
    events: [{ model: glm.id, choices: [...content.choices, { ...content.choices[0], index: 1 }] }, stop, usage, done],
  },
  {
    label: 'a nonzero choice index',
    events: [{ model: glm.id, choices: [{ ...content.choices[0], index: 1 }] }, stop, usage, done],
  },
  { label: 'a length cutoff', events: [content, chunk({}, 'length'), usage, done], expected: { message: 'Truncated' } },
  {
    label: 'a provider deadline',
    events: [content, { error: { code: 'DEADLINE_EXCEEDED', message: secret } }, stop, usage, done],
    expected: { name: 'TimeoutError' },
  },
])('rejects $label without returning partial data, leaking details or retrying', async ({ events, expected }) => {
  const { result, fetcher } = await start([role, thinking, ...events]);
  const error = await result.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(SyntaxError);
  if (expected) expect(error).toMatchObject(expected);
  const details = `${String(error)} ${JSON.stringify(error)}`;
  for (const value of [key, secret, 'route']) expect(details).not.toContain(value);
  expect(fetcher).toHaveBeenCalledTimes(2); // catalog + one POST
  expect(readdirSync(dir)).toEqual(['0.usd-micros']);
});
