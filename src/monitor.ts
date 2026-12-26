import { gameFetch } from './hostedAccess';
import type { SpyAction } from './spyProtocol';
import type { HeistCommand } from './heistRace';
import type { browserMonitor } from './browserSentry';

export type Stage =
  | 'render'
  | 'react-recovery'
  | 'lab-connect'
  | 'lab-sync'
  | 'lab-play'
  | 'lab-import'
  | 'wallet-read'
  | 'wallet-save'
  | 'table-network'
  | 'table-response';
export type LiveGame = 'heist' | 'undercover';
export type LiveAction = SpyAction['kind'] | HeistCommand['kind'];
type Monitor = ReturnType<typeof browserMonitor>;
let monitor: Monitor | undefined;
let starting: Promise<void> | undefined;

// Neither SDK startup nor a blocked telemetry endpoint should hold up a game.
export function startMonitoring(location: () => string) {
  const dsn = import.meta.env.VITE_SENTRY_DSN?.trim();
  if (!dsn || starting) return;
  starting = import('./browserSentry')
    .then(({ browserMonitor }) => {
      monitor = browserMonitor(dsn, location);
    })
    .catch(() => {
      console.warn('AI Casino browser monitoring unavailable.');
    });
}

export function reportProblem(stage: Stage, error: unknown, game?: LiveGame) {
  const send = () => {
    try {
      monitor?.report(stage, error, game);
    } catch {
      /* The original error handler owns recovery. */
    }
  };
  if (monitor) send();
  else if (starting) void starting.then(send);
}

export async function tableFetch(game: LiveGame, action: LiveAction, init: RequestInit): Promise<Response> {
  // Poll requests can be numerous. Only propagate tracing to the two local table endpoints.
  let trace: ReturnType<Monitor['begin']> | undefined;
  try {
    if (monitor && action !== 'poll') {
      trace = monitor.begin(game, action);
      const headers = new Headers(init.headers);
      headers.set('sentry-trace', trace.header);
      init = { ...init, headers };
    }
  } catch {
    /* Fall back to the original request, never retry a POST. */
  }
  let status = 0;
  try {
    const response = await gameFetch('/api/' + game, init);
    status = response.status;
    return response;
  } catch (error) {
    reportProblem('table-network', error, game);
    throw error;
  } finally {
    try {
      trace?.end(status);
    } catch {
      /* The HTTP response takes precedence. */
    }
  }
}
