import { HedraGuardError } from '../operator/hedraGuard';
import { expect, it } from 'vitest';
import type { Envelope, Event, SerializedStreamedSpan } from '@sentry/core';
import { createHeistTable } from '../operator/heistTable';
import { createTopicDeck } from '../operator/spyTopics';
import { serverOptions, startServerMonitor } from '../operator/sentryServer';
import { hedraSpyModels as models } from '../src/hedraRoster';
import { hedraHeistModels } from '../src/hedraRoster';
import { escapePlan } from './heistFixture';

const dsn = 'https://public@ingest.invalid/12';
const secret = 'private-prompt-DO-NOT-SEND';

it('disables unconfigured or malformed DSNs and bounds sampling', async () => {
  expect(await startServerMonitor(serverOptions({}, 'test'))).toBeUndefined();
  expect(serverOptions({ SENTRY_DSN: 'invalid' }, 'test')).toBeUndefined();
  expect(serverOptions({ VITE_SENTRY_DSN: dsn, SENTRY_TRACES_SAMPLE_RATE: '99' }, 'test')?.tracesSampleRate).toBe(0.1);
  expect(serverOptions({ SENTRY_DSN: dsn, SENTRY_TRACES_SAMPLE_RATE: '0' }, 'test')?.tracesSampleRate).toBe(0);
});

it('traces live work across retries without exposing payloads or creating poll spans', async () => {
  const out: Envelope[] = [];
  const config = serverOptions({ SENTRY_DSN: dsn, SENTRY_TRACES_SAMPLE_RATE: '1' }, 'test');
  const telemetry = await startServerMonitor({
    ...config,
    transport: () => ({
      send: async (envelope) => {
        out.push(envelope);
        return { statusCode: 200 };
      },
      flush: async () => true,
    }),
  });
  if (!telemetry) throw Error('Missing test monitor');
  const monitor = telemetry.forProvider('hedra');
  const hedra = telemetry.forProvider('hedra');
  try {
    const parent = '1'.repeat(32);
    const span = '2'.repeat(16);
    const header = parent + '-' + span + '-1';
    const err = Object.assign(Error(secret), { retrySeconds: 10 });
    const spy = monitor.provider('undercover', {
      check: async () => {
        throw err;
      },
      reply: async () => {
        throw err;
      },
    });
    await monitor.request(header, () =>
      monitor.batch('undercover', 'vote', false, async () => {
        await expect(spy.check([1])).rejects.toBe(err);
        await expect(spy.reply(1, { system: secret, data: { word: secret } })).rejects.toBe(err);
      }),
    );

    await monitor.request('3'.repeat(32) + '-' + span + '-0', () =>
      monitor.batch('undercover', 'speak', false, async () => monitor.report('undercover', 'timeout')),
    );

    const blocked = monitor.provider('undercover', {
      check: async () => {
        throw new HedraGuardError('budget');
      },
      reply: async () => {
        throw Error('unexpected reply');
      },
    });
    expect(await monitor.request(undefined, createTopicDeck(blocked, Date.now, monitor.batch))).toEqual({
      error: 'budget',
    });

    const writer = monitor.provider('undercover', {
      check: async () => {},
      reply: async () => ({ model: secret, text: secret, ms: 4 }),
    });
    const draw = createTopicDeck(writer, Date.now, monitor.batch);
    expect(await monitor.request(undefined, draw)).toEqual({ error: 'topic' });

    let now = Date.now(),
      calls = 0;
    const heist = hedra.provider('heist', {
      check: async () => {},
      reply: async (i) => {
        if (++calls === 1) throw err;
        return {
          model: secret,
          text: JSON.stringify(escapePlan),
          ms: 1,
          tokens: { input: 617, output: i === 2 ? -2 : 84 },
        };
      },
    });
    const table = createHeistTable(heist, () => now, hedra.batch);
    const cmd = { id: 'heistRace-' + crypto.randomUUID(), level: 0, alert: false, clock: 0, kind: 'start' } as const;
    const poll = () => table({ ...cmd, kind: 'poll' });
    const invalidHeader = parent + '-' + '0'.repeat(16) + '-1';
    expect(monitor.request(invalidHeader, () => table(cmd)).status).toBe('running');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(poll()).toMatchObject({ issue: 'rate' });
    now += 20000;
    monitor.request(undefined, () => table({ ...cmd, kind: 'retry' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(poll().status).toBe('ready');
    expect(calls).toBe(4);

    const truncated = hedra.provider(
      'heist',
      {
        check: async () => {},
        reply: async () => {
          throw Error('Truncated');
        },
      },
      models,
    );
    await hedra.request('4'.repeat(32) + '-' + span + '-0', () =>
      hedra.batch('heist', 'plan', false, async () => {
        await expect(truncated.reply(1, { system: secret, data: {} })).rejects.toThrow('Truncated');
      }),
    );
    await telemetry.flush();
    const serialized = JSON.stringify(out);
    for (const raw of [
      secret,
      cmd.id,
      'heistRace-',
      'hostname',
      '/Users/',
      'authorization',
      '127.0.0.1',
      'gen_ai.input',
      'gen_ai.output',
    ])
      expect(serialized).not.toContain(raw);
    const spans: SerializedStreamedSpan[] = [],
      events: Event[] = [];
    for (const [, parts] of out)
      for (const [meta, payload] of parts) {
        if (meta.type === 'span') spans.push(...(payload as { items: SerializedStreamedSpan[] }).items);
        if (meta.type === 'event') events.push(payload as Event);
      }
    expect(events.map((e) => e.tags?.issue).sort()).toEqual([
      'budget',
      'output_limit',
      'pricing',
      'rate_limit',
      'rate_limit',
      'response',
      'timeout',
    ]);
    expect(events.find((e) => e.tags?.issue === 'output_limit')?.tags).toMatchObject({
      action: 'plan',
      model: models[0].id,
      game: 'heist',
    });
    expect(events.find((e) => e.tags?.issue === 'response')?.tags?.action).toBe('topics');
    expect(events.find((e) => e.tags?.issue === 'timeout')?.tags?.action).toBe('speak');
    expect(spans.some((s) => s.trace_id === '3'.repeat(32))).toBe(false);
    expect(events[0]?.contexts?.trace?.trace_id).toBe(parent);
    expect(spans.filter((s) => s.name === 'undercover.vote')).toMatchObject([
      { trace_id: parent, parent_span_id: span, status: 'error' },
    ]);
    const roots = spans.filter((s) => s.name === 'heist.plan');
    expect(roots).toHaveLength(2);
    expect(roots.every((s) => s.attributes['gen_ai.provider.name']?.value === 'hedra')).toBe(true);
    expect(events.find((e) => e.tags?.game === 'heist')?.tags).toMatchObject({
      provider: 'hedra',
      model: hedraHeistModels[0].id,
    });
    expect(events[0]?.tags?.provider).toBe('hedra');
    expect(roots.every((s) => s.trace_id !== parent)).toBe(true);
    expect(roots.map((s) => s.attributes['casino.retry'].value)).toEqual([false, true]);
    const replies = spans.filter((s) => s.attributes['sentry.op']?.value === 'gen_ai.chat');
    expect(replies).toHaveLength(6);
    expect(replies.filter((s) => s.attributes['gen_ai.usage.input_tokens']?.value === 617)).toHaveLength(3);
    expect(replies.flatMap((s) => s.attributes['gen_ai.usage.output_tokens']?.value ?? [])).toEqual([84, 84]);
    expect(
      replies
        .filter((s) => s.attributes['gen_ai.provider.name']?.value === 'hedra')
        .map((s) => s.attributes['gen_ai.request.model'].value)
        .sort(),
    ).toEqual(
      [hedraHeistModels[0], hedraHeistModels[1], hedraHeistModels[2], hedraHeistModels[0], models[0], models[1]]
        .map((m) => m.id)
        .sort(),
    );
    expect(replies[0].attributes['gen_ai.request.model'].value).toBe(models[0].id);
    expect(replies.every((s) => spans.some((parent) => parent.span_id === s.parent_span_id))).toBe(true);
  } finally {
    await telemetry.close();
  }
});
