import { expect, it, vi, afterEach } from 'vitest';
import { browserOptions } from '../src/browserSentry';
import { tableFetch } from '../src/monitor';
import type { ErrorEvent } from '@sentry/react';
import type { StreamedSpanJSON } from '@sentry/core';

const origin = 'https://casino.example';
const secret = 'hidden-CLUE-SHOULD-NEVER-LEAVE';
const config = browserOptions({ MODE: 'test' }, () => 'undercover', origin);
afterEach(() => vi.unstubAllGlobals());

it('retains only fixed error classifications and first-party frame positions', async () => {
  const dirty: ErrorEvent = {
    type: undefined,
    request: { url: origin + '/?' + secret, headers: { Authorization: secret } },
    user: { email: secret },
    extra: { hand: secret },
    tags: { stage: 'render', game: 'undercover', vote: secret },
    breadcrumbs: [{ message: secret }],
    message: secret,
    contexts: { other: { value: secret } },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: secret,
          stacktrace: {
            frames: [
              {
                filename: origin + '/src/Arcade.tsx?t=' + secret + '#' + secret,
                lineno: 12,
                colno: 5,
                function: secret,
                vars: { secret },
                context_line: secret,
              },
              { filename: origin + '/assets/index-A4kHz.js?' + secret, lineno: 3 },
              { filename: 'https://other.example/src/' + secret + '.ts' },
              { filename: 'file:///Users/' + secret + '/main.ts' },
            ],
          },
        },
      ],
    },
  };
  const event = await config.beforeSend!(dirty, {});
  expect(JSON.stringify(event)).not.toContain(secret);
  expect(event?.tags).toEqual({ surface: 'browser', game: 'undercover', route: 'undercover', stage: 'render' });
  expect(event?.exception?.values?.[0]).toMatchObject({
    type: 'TypeError',
    stacktrace: {
      frames: [
        { filename: 'app:///src/Arcade.tsx', lineno: 12, colno: 5 },
        { filename: 'app:///assets/index-A4kHz.js', lineno: 3 },
      ],
    },
  });
  const raw = await config.beforeSend!(
    { ...dirty, tags: { stage: secret, game: secret }, exception: { values: [{ type: secret, value: secret }] } },
    {},
  );
  expect(JSON.stringify(raw)).not.toContain(secret);
  expect(raw?.tags?.stage).toBe('runtime');
  expect(await config.beforeSend!({ type: undefined, message: secret }, {})).toBeNull();
});

it('removes span attributes, links and names outside the table schema', () => {
  const dirty: StreamedSpanJSON = {
    trace_id: '1'.repeat(32),
    span_id: '2'.repeat(16),
    name: secret,
    start_timestamp: 1,
    end_timestamp: 2,
    is_segment: true,
    status: 'ok',
    attributes: {
      'casino.game': 'heist',
      'casino.action': 'retry',
      'http.response.status_code': 200,
      'http.request.body': secret,
      'user.email': secret,
      'url.full': secret,
    },
  };
  const clean = config.beforeSendSpan!(dirty);
  expect(clean.name).toContain('/api/heist');
  expect(clean.attributes['casino.action']).toBe('retry');
  expect(clean.attributes['http.response.status_code']).toBe(200);
  expect(JSON.stringify(clean)).not.toContain(secret);
  expect(
    JSON.stringify(
      config.beforeSendSpan!({ ...dirty, attributes: { 'casino.game': secret, 'casino.action': secret } }),
    ),
  ).not.toContain(secret);
});

it('keeps sampling bounded, with cookie, AI text and request collection disabled', () => {
  expect(config.defaultIntegrations).toBe(false);
  expect(config.dataCollection).toMatchObject({
    userInfo: false,
    cookies: false,
    httpBodies: [],
    httpHeaders: false,
    genAI: { inputs: false, outputs: false },
  });
  for (const [input, expected] of [
    ['0', 0],
    ['-3', 0.1],
    ['1', 1],
    ['NaN', 0.1],
    ['', 0.1],
  ] as const) {
    expect(browserOptions({ VITE_SENTRY_TRACES_SAMPLE_RATE: input }, () => 'hall', origin).tracesSampleRate).toBe(
      expected,
    );
  }
});

it('keeps requests exactly once with no active SDK, preserving the response and failures', async () => {
  const response = new Response('ok');
  const fetchMock = vi.fn().mockResolvedValueOnce(response).mockRejectedValueOnce(new Error('offline'));
  vi.stubGlobal('fetch', fetchMock);
  const init = { method: 'POST', body: secret };
  expect(await tableFetch('undercover', 'vote', init)).toBe(response);
  await expect(tableFetch('heist', 'poll', init)).rejects.toThrow('offline');
  expect(fetchMock.mock.calls).toEqual([
    ['/api/undercover', init],
    ['/api/heist', init],
  ]);
});
