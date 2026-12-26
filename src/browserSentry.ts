import {
  init,
  globalHandlersIntegration,
  dedupeIntegration,
  captureException,
  spanToTraceHeader,
  startInactiveSpan,
} from '@sentry/react';
import type { BrowserOptions, StackFrame } from '@sentry/react';
import type { LiveAction, LiveGame, Stage } from './monitor';

const stages = new Set<Stage>([
  'render',
  'react-recovery',
  'lab-connect',
  'lab-sync',
  'lab-play',
  'lab-import',
  'wallet-read',
  'wallet-save',
  'table-network',
  'table-response',
]);
const actions = new Set<LiveAction>(['speak', 'ask', 'vote', 'reply', 'next', 'debate', 'start', 'retry']);
const types = new Set([
  'TypeError',
  'ReferenceError',
  'SyntaxError',
  'RangeError',
  'URIError',
  'AbortError',
  'TimeoutError',
  'QuotaExceededError',
  'SecurityError',
  'ChunkLoadError',
  'UnhandledRejection',
]);

// Retain positions in our code, never filenames from imports, injected scripts, or a player's URL.
function appFrame(frame: StackFrame, origin: string): StackFrame[] {
  if (!frame.filename) return [];
  try {
    const url = new URL(frame.filename, origin);
    if (url.origin !== origin || !/^\/(src\/[\w-]+\.tsx?|assets\/[\w.-]+\.js)$/.test(url.pathname)) return [];
    return [{ filename: 'app://' + url.pathname, lineno: frame.lineno, colno: frame.colno, in_app: true }];
  } catch {
    return [];
  }
}
function isLive(value: unknown): value is LiveGame {
  return value === 'heist' || value === 'undercover';
}
export function browserOptions(
  env: Record<string, string | undefined>,
  screen: () => string,
  origin: string,
): BrowserOptions {
  const environment = env.VITE_SENTRY_ENVIRONMENT || env.MODE;
  const release = env.VITE_SENTRY_RELEASE || undefined;
  const rate = Number(env.VITE_SENTRY_TRACES_SAMPLE_RATE?.trim() || '0.1');
  return {
    environment,
    release,
    defaultIntegrations: false,
    integrations: [globalHandlersIntegration(), dedupeIntegration()],
    maxBreadcrumbs: 0,
    sendClientReports: false,
    traceLifecycle: 'stream',
    tracesSampleRate: rate >= 0 && rate <= 1 ? rate : 0.1,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      frameContextLines: 0,
    },
    // Exclude exception messages, raw React stacks, query/hash, session data and Lab or table payloads.
    beforeSend(event) {
      const cause = event.exception?.values?.at(-1);
      if (!cause) return null;
      const stage = stages.has(event.tags?.stage as Stage) ? String(event.tags?.stage) : 'runtime';
      const game = event.tags?.game;
      const route = screen();
      const type = cause.type && types.has(cause.type) ? cause.type : 'Error';
      const frames = cause.stacktrace?.frames?.flatMap((frame) => appFrame(frame, origin));
      const trace = event.contexts?.trace;
      return {
        type: undefined,
        platform: 'javascript',
        event_id: event.event_id,
        timestamp: event.timestamp,
        environment,
        release,
        level: stage === 'react-recovery' ? 'warning' : 'error',
        tags: { surface: 'browser', route, stage, ...(isLive(game) ? { game } : {}) },
        fingerprint: ['ai-casino', route, stage, type, '{{ default }}'],
        exception: {
          values: [
            {
              type,
              value: 'AI Casino · ' + route + ' · ' + stage,
              mechanism: { type: 'generic', handled: cause.mechanism?.handled ?? stage !== 'runtime' },
              stacktrace: frames?.length ? { frames } : undefined,
            },
          ],
        },
        contexts: trace ? { trace: { trace_id: trace.trace_id, span_id: trace.span_id } } : undefined,
      };
    },
    beforeSendSpan(span) {
      const { trace_id, span_id, parent_span_id, start_timestamp, end_timestamp, status, is_segment } = span;
      const a = span.attributes;
      const game = isLive(a['casino.game']) ? a['casino.game'] : 'unknown';
      const action = actions.has(a['casino.action'] as LiveAction) ? String(a['casino.action']) : 'request';
      const code = a['http.response.status_code'];
      return {
        trace_id,
        span_id,
        parent_span_id,
        start_timestamp,
        end_timestamp,
        status,
        is_segment,
        name: 'POST /api/' + game + ' · ' + action,
        attributes: {
          'sentry.op': 'http.client',
          'casino.game': game,
          'casino.action': action,
          'http.request.method': 'POST',
          ...(typeof code === 'number' ? { 'http.response.status_code': code } : {}),
          ...(environment ? { 'sentry.environment': environment } : {}),
          ...(release ? { 'sentry.release': release } : {}),
        },
      };
    },
  };
}

export function browserMonitor(dsn: string, screen: () => string) {
  init({ ...browserOptions(import.meta.env, screen, window.location.origin), dsn });
  return {
    report(stage: Stage, error: unknown, game?: LiveGame) {
      captureException(error, { tags: { stage, game } });
    },
    begin(game: LiveGame, action: LiveAction) {
      const span = startInactiveSpan({
        name: 'POST /api/' + game,
        op: 'http.client',
        parentSpan: null,
        forceTransaction: true,
        attributes: { 'casino.game': game, 'casino.action': action },
      });
      return {
        header: spanToTraceHeader(span),
        end(status: number) {
          if (status) span.setAttribute('http.response.status_code', status);
          span.setStatus({ code: status >= 200 && status < 400 ? 1 : 2 });
          span.end();
        },
      };
    },
  };
}
