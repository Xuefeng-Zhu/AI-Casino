import type { NodeOptions } from '@sentry/node';

import { hedraModels, hedraHeistModels, hedraSpyModels } from '../src/hedraRoster';
import type { SpyAction } from '../src/spyProtocol';
import type { hedraProvider } from './hedraLive';
import { guardIssue } from './hedraGuard';
type LiveProvider = ReturnType<typeof hedraProvider>;
type ObservedProvider = LiveProvider & { invalidReply: (seat: number, action: Action) => void };

type Table = 'undercover' | 'heist';
export type Action = Exclude<SpyAction['kind'], 'next'> | 'topics' | 'plan';
export type Batch = <T>(game: Table, action: Action, retry: boolean, work: () => Promise<T>) => Promise<T>;
export const untracked: Batch = (_game, _action, _retry, work) => work();

const issues = [
  'budget',
  'ledger',
  'pricing',
  'rate_limit',
  'timeout',
  'provider',
  'response',
  'output_limit',
  'offline',
] as const;
type Issue = (typeof issues)[number];
const rosters = { hedra: hedraModels };
export type Gateway = keyof typeof rosters;
function knownModel(gateway: Gateway, model: unknown) {
  return rosters[gateway].some((entry) => model === entry.id);
}
const actions = new Set(['topics', 'speak', 'ask', 'vote', 'plan']);
const games = new Set(['undercover', 'heist']);
const ops = new Set(['gen_ai.invoke_agent', 'gen_ai.chat', 'casino.pricing']);

function problem(error: unknown): Issue {
  if (error && typeof error === 'object' && 'retrySeconds' in error) return 'rate_limit';
  if (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)) return 'timeout';
  if (error instanceof Error && error.message === 'Truncated') return 'output_limit';
  if (error instanceof Error && ['Incomplete answer', 'Unverified model'].includes(error.message)) return 'response';
  return 'provider';
}

export function serverOptions(env: Record<string, string>, mode: string): NodeOptions | undefined {
  const dsn = env.SENTRY_DSN?.trim() || env.VITE_SENTRY_DSN?.trim();
  if (!dsn || !/^https?:\/\/[\w-]+@[a-zA-Z0-9.-]+(?::\d+)?\/(?:[\w-]+\/)*\d+$/.test(dsn)) return;
  const rate = Number(env.SENTRY_TRACES_SAMPLE_RATE?.trim() || '0.1');
  const environment = env.SENTRY_ENVIRONMENT || mode;
  const release = env.SENTRY_RELEASE || undefined;
  return {
    dsn,
    environment,
    release,
    defaultIntegrations: false,
    enableOpenTelemetrySetup: false,
    enableRuntimeChannelInjection: false,
    includeServerName: false,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    sendClientReports: false,
    maxBreadcrumbs: 0,
    spotlight: false,
    debug: false,
    traceLifecycle: 'stream',
    tracesSampleRate: rate >= 0 && rate <= 1 ? rate : 0.1,
    // Rebuild both payloads. In particular, never forward the provider's
    // exception, SDK scope, machine info, or any part of a prompt or answer.
    beforeSend(event) {
      const { game, issue, model, action, provider } = event.tags ?? {};
      if (!games.has(String(game)) || !issues.includes(issue as Issue)) return null;
      if (provider !== 'hedra') return null;
      const tags: Record<string, string> = { surface: 'live', game: String(game), issue: String(issue), provider };
      if (typeof model === 'string' && knownModel(provider, model)) tags.model = model;
      if (typeof action === 'string' && actions.has(action)) tags.action = action;
      const trace = event.contexts?.trace;
      return {
        type: undefined,
        level: 'error',
        platform: 'node',
        environment,
        release,
        event_id: event.event_id,
        timestamp: event.timestamp,
        tags,
        message: `Casino ${tags.game} · ${tags.issue}`,
        fingerprint: ['casino-live', tags.provider, tags.game, tags.issue, tags.model ?? 'table'],
        contexts: trace ? { trace: { trace_id: trace.trace_id, span_id: trace.span_id } } : undefined,
      };
    },
    beforeSendSpan(span) {
      const a = span.attributes;
      const game = String(a['casino.game']);
      const action = String(a['casino.action']);
      const op = String(a['sentry.op']);
      const model = String(a['gen_ai.request.model']);
      const gateway = a['gen_ai.provider.name'];
      const provider = gateway === 'hedra' ? gateway : undefined;
      const trusted = provider && knownModel(provider, model);
      const attributes: Record<string, string | boolean | number> = { 'sentry.environment': environment };
      if (release) attributes['sentry.release'] = release;
      if (typeof a['sentry.sample_rate'] === 'number') attributes['sentry.sample_rate'] = a['sentry.sample_rate'];
      if (ops.has(op)) attributes['sentry.op'] = op;
      if (games.has(game)) attributes['casino.game'] = game;
      if (actions.has(action)) attributes['casino.action'] = action;
      if (issues.includes(a['casino.issue'] as Issue)) attributes['casino.issue'] = String(a['casino.issue']);
      if (typeof a['casino.retry'] === 'boolean') attributes['casino.retry'] = a['casino.retry'];
      if (provider) attributes['gen_ai.provider.name'] = provider;
      if (op === 'gen_ai.chat' && trusted) {
        attributes['gen_ai.operation.name'] = 'chat';
        attributes['gen_ai.request.model'] = model;
        for (const name of ['gen_ai.usage.input_tokens', 'gen_ai.usage.output_tokens']) {
          const value = a[name];
          if (provider === 'hedra' && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
            attributes[name] = value;
        }
      }
      if (op === 'gen_ai.invoke_agent' && games.has(game)) {
        attributes['gen_ai.operation.name'] = 'invoke_agent';
        attributes['gen_ai.agent.name'] = game;
      }
      const name =
        op === 'gen_ai.chat' && trusted
          ? 'chat ' + model
          : op === 'casino.pricing'
            ? 'Hedra pricing'
            : games.has(game) && actions.has(action)
              ? game + '.' + action
              : 'Casino live';
      const { trace_id, span_id, parent_span_id, is_segment, start_timestamp, end_timestamp, status } = span;
      return {
        trace_id,
        span_id,
        parent_span_id,
        is_segment,
        start_timestamp,
        end_timestamp,
        status,
        name,
        attributes,
      };
    },
  };
}

// Loaded by Vite's server hooks only. CLI runs, tests and builds never initialize a client.
export async function startServerMonitor(options?: NodeOptions) {
  if (!options) return;
  const sdk = await import('@sentry/node');
  const client = sdk.init(options);
  if (!client?.getDsn()) return;

  function forProvider(gateway: Gateway) {
    function report(game: Table, issue: Issue, model?: string, action?: Action) {
      try {
        const span = sdk.getActiveSpan();
        for (const item of [span, span && sdk.getRootSpan(span)]) {
          item?.setAttribute('casino.issue', issue);
          item?.setStatus({ code: 2 });
        }
        sdk.captureEvent({ tags: { game, issue, model, provider: gateway, ...(action ? { action } : {}) } });
      } catch {
        // Telemetry must never replace an error carrying the provider's retry window.
      }
    }
    function request<T>(header: string | string[] | undefined, work: () => T): T {
      // No URL, cookies, baggage, or client-provided sampling context.
      const valid =
        typeof header === 'string' && /^(?!0{32}-)[a-f0-9]{32}-(?!0{16}(?:-|$))[a-f0-9]{16}(?:-[01])?$/i.test(header);
      return sdk.withIsolationScope(() =>
        valid
          ? sdk.continueTrace({ sentryTrace: header.toLowerCase(), baggage: undefined }, work)
          : sdk.startNewTrace(work),
      );
    }
    const batch: Batch = (game, action, retry, work) =>
      sdk.withScope((scope) => {
        // Retain the failure stage even when the request trace is sampled out.
        scope.setTag('action', action);
        return sdk.startSpan(
          {
            name: game + '.' + action,
            op: 'gen_ai.invoke_agent',
            attributes: {
              'casino.game': game,
              'casino.action': action,
              'casino.retry': retry,
              'gen_ai.provider.name': gateway,
            },
          },
          work,
        );
      });

    function provider(game: Table, source: LiveProvider, selected?: { id: string }[]): ObservedProvider {
      const roster = selected ?? (game === 'heist' ? hedraHeistModels : hedraSpyModels);
      function measured<T>(model: string | undefined, run: () => Promise<T>) {
        return sdk.startSpan(
          {
            op: model ? 'gen_ai.chat' : 'casino.pricing',
            name: model ? 'chat ' + model : gateway + ' pricing',
            attributes: { 'casino.game': game, 'gen_ai.request.model': model, 'gen_ai.provider.name': gateway },
          },
          async () => {
            try {
              return await run();
            } catch (error) {
              report(game, guardIssue(error) ?? (model ? problem(error) : 'pricing'), model);
              throw error;
            }
          },
        );
      }
      return {
        invalidReply: (seat, action) => report(game, 'response', roster[seat - 1]?.id, action),
        check: (seats) => measured(undefined, () => source.check(seats)),
        reply: (seat, turn) =>
          measured(roster[seat - 1]?.id ?? 'unknown', async () => {
            const { tokens, ...answer } = await source.reply(seat, turn);
            if (gateway === 'hedra' && tokens) {
              sdk.getActiveSpan()?.setAttributes({
                'gen_ai.usage.input_tokens': tokens.input,
                'gen_ai.usage.output_tokens': tokens.output,
              });
            }
            return answer;
          }),
      };
    }
    return { request, batch, provider, report };
  }
  return { forProvider, close: () => client.close(1500), flush: () => client.flush(1500) };
}
export type ServerMonitor = Awaited<ReturnType<typeof startServerMonitor>>;
