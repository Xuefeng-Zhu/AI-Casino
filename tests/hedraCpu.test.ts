import { expect, it } from 'vitest';
import { sandboxTask, readSimulation } from '../operator/hedraCpu';
import { maxStrategyBytes } from '../operator/heistBenchmark';
import { instructions } from '../operator/heistPlanner';
import { begin, maps } from '../src/heist';

const tag = 'CASINO_TEST:';
const privateText = 'private-input-do-not-forward';

function inspect(diagnostic: unknown) {
  const row = { plan: null, ms: 2, diagnostic };
  return readSimulation(privateText + '\n' + tag + JSON.stringify([row]), tag, 1)?.[0];
}

it('packages only inert inputs and keeps a fixed, restricted entry point for all versions', () => {
  const draft = '旧'.repeat(maxStrategyBytes / 3);
  const revised = 'v'.repeat(maxStrategyBytes);
  const practice = sandboxTask(revised, []);
  const paired = sandboxTask(revised, [], 3, draft);
  const first = 'f'.repeat(maxStrategyBytes);
  const all = sandboxTask(revised, [], 3, draft, first);
  expect(paired.body.command).toEqual(practice.body.command);
  expect(all.body.command).toEqual(practice.body.command);
  expect(all.body.env.CASINO_FIRST).toBe(Buffer.from(first).toString('base64'));
  expect(all.body.env.CASINO_DRAFT).toBe(paired.body.env.CASINO_DRAFT);
  expect(paired.body.env.CASINO_FIRST).toBeUndefined();
  expect(() => sandboxTask(revised, [], 1, undefined, first)).toThrow('Missing sandbox reference');
  expect(() => sandboxTask(revised, [], 1, draft, 'x'.repeat(32500))).toThrow('Sandbox input too large');
  expect(Buffer.byteLength(JSON.stringify(paired.body.command))).toBeLessThanOrEqual(16384);
  expect(paired.body.name).toMatch(/^casino-s3-/);
  expect(paired.body.env.CASINO_DRAFT).toBe(Buffer.from(draft).toString('base64'));
  expect(practice.body.env.CASINO_DRAFT).toBeUndefined();
  const payload = JSON.parse(Buffer.from(paired.body.env.CASINO_BOARD, 'base64').toString());
  expect(payload).toEqual({ code: revised, states: [], tag: paired.tag });
  expect(() => sandboxTask(revised, [], 1, 'x'.repeat(32500))).toThrow('Sandbox input too large');
});

it('scores three distinct programs on identical boards with no additional sandbox', () => {
  const states = [1, 4, 7].map((clock) => ({
    ...instructions({ ...begin(0), clock }, '', 1).data,
    walls: maps[0].walls,
  }));
  const task = sandboxTask('best', states, 2, 'original', 'first');
  const { env } = task.body;
  const payload = JSON.parse(Buffer.from(env.CASINO_BOARD, 'base64').toString());
  expect(payload.states).toEqual(states);
  expect(payload.code).toBe('best');
  expect(Buffer.from(env.CASINO_DRAFT!, 'base64').toString()).toBe('original');
  expect(Buffer.from(env.CASINO_FIRST!, 'base64').toString()).toBe('first');
  expect(task.count).toBe(9);
  expect(sandboxTask('best', states, 2, 'original').count).toBe(6);
  expect(sandboxTask('best', states, 2).count).toBe(3);
  const results = Array.from({ length: task.count }, (_, i) => ({ ms: i + 1, plan: null }));
  expect(readSimulation(task.tag + JSON.stringify(results), task.tag, task.count)).toEqual(results);
  expect(() => readSimulation(task.tag + JSON.stringify(results.slice(0, 6)), task.tag, task.count)).toThrow(
    'Invalid CPU result',
  );
});

// Inspect only the supervisor's fixed pattern table. No strategy or worker executes here.
it.each([
  ['Uncaught (in worker "blob:any") SyntaxError: Expression expected', 'expression', 'syntax'],
  ['Uncaught SyntaxError: Unexpected token }', 'token', 'syntax'],
  ['TypeError: Cannot read properties of undefined (reading "private")', 'property', 'runtime'],
  ['Uncaught ReferenceError: decide is not defined', 'missing', 'runtime'],
  ['RangeError: Maximum call stack size exceeded', 'recursion', 'runtime'],
])('maps %s to a bounded hint', (event, expected, kind) => {
  const command = sandboxTask(privateText, []).body.command;
  const supervisor = Buffer.from(command.at(-1)!.split(',')[1], 'base64').toString();
  const table: Record<string, string> = JSON.parse(/Object\.entries\((\{.*\})\)\.map/.exec(supervisor)![1]);
  const code = Object.keys(table).find((label) => new RegExp(table[label], 'i').test(event));
  expect(code).toBe(expected);
  const result = inspect({ code, line: 8, column: 17, stack: privateText, message: event + privateText });
  expect(result?.diagnostic).toMatchObject({ kind, line: 8, column: 17 });
  expect(result!.diagnostic!.message.length).toBeLessThan(100);
  expect(JSON.stringify(result)).not.toContain(privateText);
});

it('drops unrecognized diagnostics, non-source positions and arbitrary fields', () => {
  for (const code of ['constructor', '__proto__', 'bad', null, privateText])
    expect(inspect({ code, kind: 'syntax', line: 2, message: privateText })).toEqual({ plan: null, ms: 2 });
  for (const line of [0, -1, 1.5, 30000, privateText, null]) {
    const item = inspect({ code: 'expression', line, column: 2 });
    expect(item?.diagnostic).toEqual({ kind: 'syntax', message: 'SyntaxError: Expression expected' });
  }
  expect(inspect({ code: 'type', line: 7, column: 0 })?.diagnostic).not.toHaveProperty('column');
  for (const code of ['timeout', 'route', 'powers']) {
    const diagnostic = inspect({ code, line: 1, column: 4 })?.diagnostic;
    expect(diagnostic?.kind).toBe(code === 'timeout' ? 'timeout' : 'output');
    expect(diagnostic).not.toHaveProperty('line');
  }
});

it.each([
  ['reference', 'reference'],
  ['property', 'property'],
  ['missing', 'entry'],
  ['route', 'route'],
  ['powers', 'powers'],
  ['timeout', 'timeout'],
  ['runtime', 'runtime'],
  ['eof', 'syntax'],
])('preserves the fixed fault category for %s without exposing thrown worker text', (code, expected) => {
  const d = inspect({ code, line: 4, column: 2, message: privateText })!.diagnostic!;
  expect(d.fault ?? d.kind).toBe(expected);
  expect(JSON.stringify(d)).not.toContain(privateText);
});

it('requires a complete tagged result without exposing raw log fragments on errors', () => {
  const log = tag + JSON.stringify([{ plan: null, ms: 1, diagnostic: { code: 'timeout' } }]);
  expect(() => readSimulation(log, tag, 2)).toThrow('Invalid CPU result');
  expect(() => readSimulation(tag + privateText, tag, 1)).toThrow(/^Invalid CPU result$/);
  expect(readSimulation('Uncaught SyntaxError: Expression expected', tag, 1)).toBeUndefined();
});
