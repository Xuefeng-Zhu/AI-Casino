import { sandboxModels, hedraSpyModels } from '../src/hedraRoster';
import { Readable } from 'node:stream';
import { it, expect, vi } from 'vitest';
import { sandboxApi } from '../operator/heistSandboxApi';
import { Problem, type executeBenchmark } from '../operator/hedraSandbox';
import { sandboxTask, readSimulation } from '../operator/hedraCpu';

const host = '127.0.0.1:5191';
const marker = 'dummy-private-KEY-value';
const payload = () => ({ id: crypto.randomUUID(), kind: 'start', key: marker, level: 0, alert: true });
type Handler = ReturnType<typeof sandboxApi>['handle'];
async function post(handler: Handler, data: object, headers: Record<string, string> = {}, ip = '127.0.0.1') {
  const req = Object.assign(Readable.from([JSON.stringify(data)]), {
    method: 'POST',
    url: '/api/heist-sandbox',
    socket: { remoteAddress: ip },
    headers: {
      host,
      origin: 'http://' + host,
      'content-type': 'application/json',
      'x-casino-table': 'heist-sandbox',
      ...headers,
    },
  });
  let code = 0,
    body = '';
  const res = {
    writeHead(n: number, h: Record<string, string>) {
      code = n;
      expect(h['Cache-Control']).toBe('no-store');
    },
    end(text: string) {
      body = text;
    },
  };
  await handler(req as unknown as Parameters<Handler>[0], res as unknown as Parameters<Handler>[1], () => {
    throw Error('unhandled');
  });
  expect(body).not.toContain(marker);
  return { code, ...JSON.parse(body) };
}

it('never accepts a missing key, user code, an arbitrary id, oversized or cross-origin input', async () => {
  const run = vi.fn(),
    { handle } = sandboxApi(run);
  const cmd = payload();
  for (const h of ['https://third.invalid', 'http://localhost:5191', 'null'])
    expect((await post(handle, cmd, { origin: h })).code).toBe(403);
  expect((await post(handle, cmd, {}, '10.1.1.1')).code).toBe(403);
  expect((await post(handle, cmd, { 'x-casino-table': 'heist' })).code).toBe(403);
  for (const bad of [
    { key: undefined },
    { key: '' },
    { key: 'a b' },
    { key: marker + '\n' },
    { id: marker },
    { alert: '1' },
    { level: -1 },
    { code: 'decide()' },
  ]) {
    expect((await post(handle, { ...cmd, ...bad })).issue).toBe('invalid');
  }
  expect((await post(handle, { ...cmd, key: 'x'.repeat(2500) })).code).toBe(413);
  expect(run).not.toHaveBeenCalled();
});

it('binds the submitted key to one job, coalesces duplicate starts and supports cleanup on cancellation', async () => {
  const run = vi.fn<typeof executeBenchmark>(async ({ progress, key, signal }) => {
    expect(key).toBe(marker);
    progress({ stage: 'train', completed: 13, total: 21 });
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Problem('cancelled'))));
  });
  const { handle, close } = sandboxApi(run);
  const cmd = payload(),
    id = cmd.id;
  expect(await post(handle, cmd)).toMatchObject({ status: 'running', stage: 'train' });
  expect(await post(handle, cmd)).toMatchObject({ completed: 13 });
  expect(await post(handle, { kind: 'poll', id })).toMatchObject({ stage: 'train' });
  expect(await post(handle, payload())).toMatchObject({ code: 429, issue: 'busy' });
  expect(run).toHaveBeenCalledTimes(1);
  await post(handle, { id, kind: 'cancel' });
  await new Promise((resolve) => setImmediate(resolve));
  expect(await post(handle, cmd)).toMatchObject({ issue: 'cancelled' });
  const second = payload();
  await post(handle, second);
  close();
  expect(run.mock.calls[1][0].signal.aborted).toBe(true);
  expect((await post(handle, payload())).code).toBe(503);
});

it('suppresses raw errors, handles an early cancel and expires old results', async () => {
  let t = 0;
  const run = vi.fn(async () => {
    throw new Error(marker);
  });
  const { handle } = sandboxApi(run, () => t);
  const first = payload();
  await post(handle, { kind: 'cancel', id: first.id });
  expect(await post(handle, first)).toMatchObject({ issue: 'cancelled' });
  expect(run).not.toHaveBeenCalled();
  const cmd = payload();
  await post(handle, cmd);
  await new Promise((resolve) => setImmediate(resolve));
  expect(await post(handle, { id: cmd.id, kind: 'poll' })).toMatchObject({ issue: 'offline' });
  t += 3600001;
  expect(await post(handle, { id: cmd.id, kind: 'poll' })).toMatchObject({ issue: 'expired' });
});

it('sends only a fixed restricted runtime as the command, accepts only tagged complete batches', () => {
  const { body, tag } = sandboxTask(marker, []);
  expect(body.command.join(' ')).not.toContain(marker);
  expect(body.command).toEqual(
    expect.arrayContaining(['--deny-net', '--deny-write', '--deny-read', '--deny-run', '--deny-import', '--no-prompt']),
  );
  expect(body.ttl_seconds).toBe(120);
  expect(body.restart).toBe('never');
  expect(body.resources).toEqual({ cpu: 1, memory_gb: 2 });
  expect(Object.keys(body.env)).toEqual(['CASINO_BOARD']);
  expect(readSimulation('other tag []', tag, 1)).toBeUndefined();
  expect(readSimulation(tag + '[{"ms":1,"plan":null}]', tag, 1)).toEqual([{ ms: 1, plan: null }]);
  expect(() => readSimulation(tag + '[{"ms":2}]', tag, 1)).toThrow();
  expect(() => readSimulation(tag + '[]', tag, 1)).toThrow();
});

it('binds the chosen three BYOK entrants to start only and rejects unsupported model requests', async () => {
  const ids = sandboxModels.slice(-3).map((m) => m.id);
  const run = vi.fn<typeof executeBenchmark>(async () => {
    throw new Problem('cancelled');
  });
  const { handle } = sandboxApi(run);
  for (const modelIds of [
    null,
    'bad',
    [],
    [ids[0], ids[1]],
    [...ids, 'extra'],
    [ids[2], ids[0], ids[0]],
    ['unlisted', ...ids.slice(1)],
    [hedraSpyModels[0].id, ...ids.slice(1)],
  ]) {
    expect(await post(handle, { ...payload(), modelIds })).toMatchObject({ code: 400, issue: 'invalid' });
  }
  expect(run).not.toHaveBeenCalled();
  const cmd = { ...payload(), modelIds: ids };
  expect(await post(handle, cmd)).toMatchObject({ status: 'running' });
  expect(run.mock.calls[0][0].modelIds).toEqual(ids);
  for (const kind of ['cancel', 'poll'])
    expect(await post(handle, { id: cmd.id, kind, modelIds: ids })).toMatchObject({ code: 400, issue: 'invalid' });
  await post(handle, cmd);
  expect(run).toHaveBeenCalledTimes(1);
});

it('requires the newly displayed BYOK limit for six models and sizes the progress meter', async () => {
  const run = vi.fn<typeof executeBenchmark>(async () => {
    throw new Problem('cancelled');
  });
  const { handle } = sandboxApi(run);
  const cmd = { ...payload(), modelIds: sandboxModels.slice(0, 6).map((m) => m.id) };
  for (const limitCents of [undefined, 50, 101]) {
    expect(await post(handle, { ...cmd, limitCents })).toMatchObject({ code: 400, issue: 'invalid' });
  }
  expect(run).not.toHaveBeenCalled();
  expect(await post(handle, { ...cmd, limitCents: 100 })).toMatchObject({ status: 'running', total: 72 });
  expect(run).toHaveBeenCalledTimes(1);
});
