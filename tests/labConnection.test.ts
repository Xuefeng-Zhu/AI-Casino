import { expect, it, vi } from 'vitest';
import { demos } from '../src/lab';
import { createLab } from '../src/store';

const events = vi.hoisted(() => ({
  connection: (_state: { isWebSocketConnected: boolean; connectionRetries: number }) => {},
  update: (_data: { samples: never[]; rounds: never[] }) => {},
  fail: (_error: Error) => {},
  mutation: vi.fn(),
}));
vi.mock('../src/monitor', () => ({ reportProblem: vi.fn() }));
vi.mock('convex/browser', () => ({
  ConvexClient: class {
    subscribeToConnectionState(cb: typeof events.connection) { events.connection = cb; }
    onUpdate(_ref: unknown, _args: unknown, update: typeof events.update, fail: typeof events.fail) {
      events.update = update;
      events.fail = fail;
    }
    mutation = events.mutation;
  },
}));

it('requires a successful Lab query and a live socket before enabling cloud writes', async () => {
  const disk = { getItem: () => 'a'.repeat(64), setItem: vi.fn() };
  const lab = createLab(() => disk, 'https://example.invalid');
  const connect = (open: boolean) => events.connection({ isWebSocketConnected: open, connectionRetries: open ? 0 : 1 });
  const sync = () => events.update({ samples: [], rounds: [] });
  connect(true);
  expect(lab.get()).toMatchObject({ ready: false, online: false });
  await expect(lab.play(demos[0].id, 'Stable')).rejects.toThrow('Cannot reach Convex');
  sync();
  expect(lab.get()).toMatchObject({ ready: true, online: true, error: '' });
  connect(false);
  await expect(lab.ingest([])).rejects.toThrow('Cannot reach Convex');
  expect(lab.get().online).toBe(false);
  connect(true);
  expect(lab.get().online).toBe(true);
  events.fail(new Error('server details'));
  connect(true);
  expect(lab.get()).toMatchObject({ online: false, error: 'Could not load Lab records from Convex.' });
  sync();
  expect(lab.get()).toMatchObject({ online: true, error: '' });
  expect(events.mutation).not.toHaveBeenCalled();
});

it('keeps earlier browser rounds separate when switching to Convex and back', async () => {
  const saved = new Map([['ai-casino:player', 'a'.repeat(64)]]);
  const disk = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) };
  const round = await createLab(() => disk).play(demos[0].id, 'Stable');
  const cloud = createLab(() => disk, 'https://example.invalid');
  events.connection({ isWebSocketConnected: true, connectionRetries: 0 });
  events.update({ samples: [], rounds: [] });
  expect(cloud.get().rounds).toEqual([]);
  expect(events.mutation).not.toHaveBeenCalled();
  expect(createLab(() => disk).get().rounds).toEqual([round]);
});

it('blocks writes immediately if the browser goes offline before the socket closes', async () => {
  const browser = new EventTarget();
  const network = { onLine: true };
  vi.stubGlobal('window', browser);
  vi.stubGlobal('navigator', network);
  try {
    const lab = createLab(() => ({ getItem: () => 'b'.repeat(64), setItem: vi.fn() }), 'https://example.invalid');
    const connected = { isWebSocketConnected: true, connectionRetries: 0 };
    events.connection(connected);
    events.update({ samples: [], rounds: [] });
    expect(lab.get().online).toBe(true);
    network.onLine = false;
    browser.dispatchEvent(new Event('offline'));
    events.connection(connected);
    events.update({ samples: [], rounds: [] });
    expect(lab.get().online).toBe(false);
    await expect(lab.play(demos[0].id, 'Stable')).rejects.toThrow('Cannot reach Convex');
    expect(events.mutation).not.toHaveBeenCalled();
    network.onLine = true;
    browser.dispatchEvent(new Event('online'));
    expect(lab.get()).toMatchObject({ online: true, error: '' });
  } finally {
    vi.unstubAllGlobals();
  }
});
