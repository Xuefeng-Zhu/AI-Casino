import { isTrialGame, trialGames, trialLimit, type TrialGame, type TrialInfo } from './trialGames';
// This is an origin, never a credential. A copied static build cannot request keys on a different host.
const origin = import.meta.env?.VITE_CASINO_ORIGIN;
export const hosted =
  typeof window !== 'undefined' && !!origin && origin.startsWith('https://') && origin === window.location.origin;
type Session = { kind: 'key' | 'judge'; id: string; remainingMicros: number };
let live: Session | null = null;
let invitations = false;
let trial: TrialInfo | undefined;
export const isTrial = () => !!trial && !live;
export const trialInfo = () => trial;
const rounds = new Map<TrialGame, string>();
const slot = (game: TrialGame) => 'casino:trial:' + trial?.id + ':' + game;
function activeRound(game: TrialGame) {
  if (rounds.has(game)) return rounds.get(game);
  try {
    return sessionStorage.getItem(slot(game));
  } catch {
    return null;
  }
}
function promptKey(game: TrialGame) {
  window.dispatchEvent(new CustomEvent('casino-key-needed', { detail: game }));
}
export function beginTrial(game: TrialGame, existingId?: string) {
  if (!trial || live) return true;
  if (!trial.available || (trial.remaining[game] === 0 && (!existingId || activeRound(game) !== existingId))) {
    promptKey(game);
    return false;
  }
  const id = existingId ?? crypto.randomUUID();
  rounds.set(game, id);
  try {
    sessionStorage.setItem(slot(game), id);
  } catch {
    /* Keep the hand in memory. */
  }
  return true;
}
function updateTrial(game: TrialGame, left: number) {
  if (!trial || !Number.isInteger(left) || left < 0 || left >= trial.remaining[game]) return;
  trial.remaining[game] = left;
  window.dispatchEvent(new Event('casino-trial-update'));
}
export async function refreshTrial() {
  if (!trial || live) return;
  const result = await access({ action: 'status' }).catch(() => null);
  if (!result?.trial || result.trial.id !== trial.id) return;
  for (const game of trialGames) updateTrial(game, result.trial.remaining[game]);
  if (!result.trial.available && trial.available) {
    trial.available = false;
    window.dispatchEvent(new Event('casino-trial-update'));
  }
}
export const sessionInfo = () => live;
export const judgeAvailable = () => invitations;

async function access(body: { action: 'connect' | 'status' | 'disconnect'; kind?: Session['kind']; value?: string }) {
  if (!hosted) throw Error('offline');
  const r = await fetch('/api/access', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    mode: 'same-origin',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Casino-Access': 'v1',
      ...(live ? { 'X-Casino-Session': live.id } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(body.action === 'connect' ? 18_000 : 6_000),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data?.error || 'offline');
  const s = data?.session;
  if (
    typeof data.judge !== 'boolean' ||
    (s !== null &&
      (!s ||
        !['key', 'judge'].includes(s.kind) ||
        !Number.isSafeInteger(s.remainingMicros) ||
        s.remainingMicros < 0 ||
        typeof s.id !== 'string'))
  )
    throw Error('offline');
  const offer: TrialInfo | undefined = !s ? data.trial : undefined;
  if (
    offer &&
    (typeof offer.id !== 'string' ||
      typeof offer.available !== 'boolean' ||
      !trialGames.every(
        (g) => Number.isInteger(offer.remaining?.[g]) && offer.remaining[g] >= 0 && offer.remaining[g] <= trialLimit,
      ))
  )
    throw Error('offline');
  return { judge: data.judge as boolean, session: s as Session | null, trial: offer };
}
export async function initAccess() {
  if (!hosted) return;
  try {
    const result = await access({ action: 'status' });
    live = result.session;
    invitations = result.judge;
    trial = result.trial;
  } catch {
    /* A failed gateway never blocks practice. */
  }
}
export async function connectHedra(kind: Session['kind'], value: string) {
  const result = await access({ action: 'connect', kind, value });
  if (result.session?.kind !== kind) throw Error('offline');
  const status = await access({ action: 'status' });
  if (status.session?.id !== result.session.id) throw Error('offline');
  window.location.reload();
}
export async function disconnectHedra() {
  await access({ action: 'disconnect' });
  window.location.reload();
}
export async function refreshAllowance() {
  if (!hosted || !live) return;
  const before = live;
  const result = await access({ action: 'status' }).catch(() => null);
  if (!result) return;
  if (result.session?.id === before.id) before.remainingMicros = result.session.remainingMicros;
  else if (live === before) window.location.reload();
}

export async function gameFetch(path: string, init: RequestInit) {
  if (!hosted) return fetch(path, init);
  if ((!live && !trial) || !['/api/hedra-move', '/api/heist', '/api/undercover', '/api/heist-sandbox'].includes(path))
    throw Error('offline');
  const headers = new Headers(init.headers);
  const table = headers.get('X-Casino-Table');
  const game = table === 'arena' ? window.location.hash.split('/')[1] : table;
  if (live) headers.set('X-Casino-Session', live.id);
  else if (trial && isTrialGame(game) && path !== '/api/heist-sandbox') {
    const id = activeRound(game);
    if (!id) throw Error('offline');
    headers.set('X-Casino-Session', trial.id);
    headers.set('X-Casino-Game', game);
    headers.set('X-Casino-Round', id);
  } else throw Error('offline');
  const r = await fetch(path, {
    ...init,
    headers,
    mode: 'same-origin',
    redirect: 'error',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (trial && isTrialGame(game)) {
    const left = r.headers.get('X-Casino-Left');
    if (left !== null) updateTrial(game, Number(left));
    if (r.status === 402 || r.headers.get('X-Casino-Budget') === 'blocked') {
      await refreshTrial();
      promptKey(game);
    }
  }
  if (r.status === 401 && (live || trial)) {
    live = null;
    // Do not replay an expired paid operation, or silently switch this tab to another wallet.
    const notice = document.createElement('button');
    notice.className = 'hedra-expired';
    notice.textContent = document.documentElement.lang.startsWith('zh')
      ? 'Hedra 连接已失效 · 返回大厅重新连接'
      : 'Hedra session expired · Reconnect in lobby';
    notice.onclick = () => {
      window.location.hash = 'lobby';
      window.location.reload();
    };
    document.body.appendChild(notice);
  }
  return r;
}
