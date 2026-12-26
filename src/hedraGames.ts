import { gameFetch, hosted, sessionInfo, isTrial } from './hostedAccess';
import { hedraHeistModels, hedraModels, maxEntrants, type HedraGuardIssue } from './hedraRoster';
export const tableModels = hedraHeistModels;
export const hedraEnabled = hosted
  ? !!sessionInfo() || isTrial()
  : import.meta.env?.VITE_HEDRA_LIVE === '1' &&
    typeof window !== 'undefined' &&
    /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(window.location.origin);
export type PaidGame = 'blackjack' | 'holdem' | 'flower' | 'dice' | 'derby' | 'arena';
export type ModelMove = {
  model: string;
  move: string;
  derbyProfile?: 'reasoning';
  status?: 'limit';
  ms: number;
  raiseTo?: number;
  zh?: string;
  en?: string;
  tool?: string;
  evidence?: string;
};
export const guardMessages = {
  budget: ['The Hedra budget cannot cover this request.', 'Hedra 预算不足，已暂停付费请求。'],
  ledger: ['Could not verify the Hedra budget records. Requests paused.', '无法核实Hedra 预算记录，已暂停付费请求。'],
  pricing: ['Could not verify Hedra model prices. Requests paused.', '无法核实 Hedra 模型价格，已暂停付费请求。'],
} as const satisfies Record<HedraGuardIssue, readonly [string, string]>;
const failures = {
  ...guardMessages,
  offline: ['Hedra is unavailable. Check your connection and API key.', 'Hedra 暂不可用，请检查网络和密钥。'],
  invalid: ['Invalid table state.', '牌局状态无效。'],
  busy: ['Hedra is busy. Wait before retrying.', 'Hedra 繁忙，请稍后重试。'],
  model: ['Hedra returned no valid move.', 'Hedra 没有返回有效行动。'],
  timeout: ['Hedra request timed out.', 'Hedra 请求超时。'],
};
export function hedraError(error: unknown, zh: boolean) {
  const key =
    error instanceof Error && Object.hasOwn(failures, error.message)
      ? (error.message as keyof typeof failures)
      : 'offline';
  return failures[key][zh ? 1 : 0];
}
export async function requestMove(
  game: PaidGame,
  seat: number,
  state: unknown,
  signal?: AbortSignal,
  modelId = tableModels[seat]?.id,
): Promise<ModelMove> {
  if (
    !hedraEnabled ||
    !Number.isInteger(seat) ||
    seat < 0 ||
    seat >= maxEntrants ||
    !hedraModels.some((m) => m.id === modelId)
  )
    throw Error('offline');
  const timeout = AbortSignal.timeout(game === 'derby' ? 75000 : 55000);
  let data;
  try {
    const res = await gameFetch('/api/hedra-move', {
      method: 'POST',
      cache: 'no-store',
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', 'X-Casino-Table': game, 'X-Casino-Provider': 'hedra' },
      body: JSON.stringify({ game, seat, state, modelId, id: crypto.randomUUID() }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    data = await res.json();
    if (!res.ok && !data?.error) throw Error();
  } catch {
    throw Error(timeout.aborted ? 'timeout' : 'offline');
  }
  if (data?.error) throw Error(Object.hasOwn(failures, data.error) ? data.error : 'offline');
  if (game === 'derby' && data?.derbyProfile !== 'reasoning') throw Error('model');
  if (data?.status !== undefined && (game !== 'derby' || data.status !== 'limit' || data.move !== ''))
    throw Error('model');
  if (data?.model !== modelId || typeof data.move !== 'string' || !Number.isSafeInteger(data.ms) || data.ms < 1)
    throw Error('model');
  return data as ModelMove;
}
