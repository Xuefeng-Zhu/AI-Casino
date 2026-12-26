import { useSyncExternalStore } from 'react';
import { hedraModels } from './hedraRoster';

export const gameNames = {
  blackjack: ['Blackjack', '21 点'],
  holdem: ['Texas Hold’em', '德州扑克'],
  derby: ['AI Derby', 'AI 赛马'],
  heist: ['Heist', '赌场大劫案'],
  showdown: ['Model Showdown', '模型对决'],
  blind: ['Blind Bet', '盲猜'],
  trap: ['Trap the AI', '难倒 AI'],
  dice: ['Liar’s Dice', '吹牛骰'],
  undercover: ['Undercover', '谁是卧底'],
  flower: ['Zha Jin Hua', '炸金花'],
} as const;
export type LiveGame = keyof typeof gameNames;
export type LiveMode = 'play' | 'pick' | 'sandbox';
export type LiveResult = {
  model: string;
  outcome: 'win' | 'loss' | 'tie' | 'scored';
  hits?: number;
  attempts?: number;
};
export type LiveLeg = { id: string; runs: { answer: number | null; ms: number; status?: 'limit' }[] };
export type DerbyProfile = 'legacy' | 'reasoning';
export type LiveMatch = {
  id: string;
  game: LiveGame;
  mode: LiveMode;
  results: LiveResult[];
  legs?: LiveLeg[];
  derbyProfile?: DerbyProfile;
};
// Never infer a reasoning setting from a model name or the date a result was recovered.
export function inSeason(match: LiveMatch, profile: DerbyProfile) {
  return match.game !== 'derby' || (match.derbyProfile ?? 'legacy') === profile;
}
export function derbyLabel(profile: DerbyProfile, zh: boolean) {
  return profile === 'reasoning' ? (zh ? '推理版' : 'Reasoning') : zh ? '旧版' : 'Legacy';
}
export type ModelRecord = {
  game: LiveGame;
  mode: LiveMode;
  games: number;
  wins: number;
  losses: number;
  ties: number;
  hits: number;
  attempts: number;
};
export const liveGames = Object.keys(gameNames) as LiveGame[];
const allowed = new Set(hedraModels.map((m) => m.id));
const keyPrefix = 'casino:hedra:finished:1:';
type Snapshot = { matches: LiveMatch[]; volatile: boolean };
const blank: Snapshot = { matches: [], volatile: false };
const listeners = new Set<() => void>();
let cached: Snapshot | undefined;
const memory = new Map<string, LiveMatch>();

// Project every receipt to a fixed shape. No cards, conversation, code, player identity,
// credentials or model prompts are copied into Hall records.
function clean(m: LiveMatch): LiveMatch | undefined {
  if (
    !m ||
    !Object.hasOwn(gameNames, m.game) ||
    typeof m.id !== 'string' ||
    !m.id.length ||
    m.id.length > 180 ||
    !['play', 'pick', 'sandbox'].includes(m.mode) ||
    !Array.isArray(m.results)
  )
    return;
  const { game, id, mode, results } = m;
  const n = results.length;
  if (game === 'undercover' && mode !== 'play') return;
  if (game === 'heist' ? mode === 'play' : mode === 'sandbox') return;
  if (['derby', 'showdown', 'blind', 'trap'].includes(game) && mode !== 'pick') return;
  const expected =
    game === 'trap' || (game === 'blackjack' && mode === 'play') ? 1 : game === 'showdown' || game === 'blind' ? 2 : 3;
  if (game === 'holdem') {
    if (n < (mode === 'play' ? 1 : 2) || n > 3) return;
  } else if (n !== expected && !(game === 'undercover' && n === 4)) return;
  const checked: LiveResult[] = [];
  for (const r of results) {
    if (!r || !allowed.has(r.model) || checked.some((x) => x.model === r.model)) return;
    if (game === 'trap' ? r.outcome !== 'scored' : !['win', 'loss', 'tie'].includes(r.outcome)) return;
    const entry: LiveResult = { model: r.model, outcome: r.outcome };
    if (r.hits !== undefined || r.attempts !== undefined) {
      if (
        !Number.isSafeInteger(r.attempts) ||
        !Number.isSafeInteger(r.hits) ||
        r.attempts! <= 0 ||
        r.hits! < 0 ||
        r.hits! > r.attempts!
      )
        return;
      entry.hits = r.hits;
      entry.attempts = r.attempts;
    }
    if (game === 'trap' && !entry.attempts) return;
    checked.push(entry);
  }
  const out: LiveMatch = { game, id, mode, results: checked };
  if (game === 'derby') {
    if (m.derbyProfile !== undefined && m.derbyProfile !== 'reasoning' && m.derbyProfile !== 'legacy') return;
    out.derbyProfile = m.derbyProfile ?? 'legacy';
    if (
      !Array.isArray(m.legs) ||
      m.legs.length !== 4 ||
      new Set(m.legs.map((q) => q?.id)).size !== 4 ||
      m.legs.some(
        (q) =>
          !q ||
          typeof q.id !== 'string' ||
          q.id.length > 90 ||
          !Array.isArray(q.runs) ||
          q.runs.length !== n ||
          q.runs.some(
            (r) =>
              !r ||
              !Number.isSafeInteger(r.ms) ||
              r.ms < 1 ||
              (r.status === 'limit'
                ? out.derbyProfile !== 'reasoning' || r.answer !== null
                : r.status !== undefined || !Number.isSafeInteger(r.answer)),
          ),
      )
    )
      return;
    out.legs = m.legs.map((q) => ({
      id: q.id,
      runs: q.runs.map(({ answer, ms, status }) => ({ answer, ms, ...(status && { status }) })),
    }));
  }
  return out;
}
const keyOf = (m: LiveMatch) => keyPrefix + m.game + ':' + m.mode + ':' + m.id;
function parse(s: string | null) {
  try {
    return s ? clean(JSON.parse(s)) : undefined;
  } catch {
    return undefined;
  }
}
function snapshot(): Snapshot {
  if (cached) return cached;
  const matches = new Map(memory);
  let volatile = memory.size > 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(keyPrefix)) continue;
      const match = parse(localStorage.getItem(key));
      if (match && keyOf(match) === key) matches.set(key, match);
    }
  } catch {
    volatile = true;
  }
  return (cached = { matches: [...matches.values()], volatile });
}
function refresh() {
  cached = undefined;
  listeners.forEach((f) => f());
}
function onStorage(e: StorageEvent) {
  if (!e.key || e.key.startsWith(keyPrefix)) refresh();
}
function subscribe(fn: () => void) {
  if (!listeners.size) {
    cached = undefined;
    window.addEventListener('storage', onStorage);
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) window.removeEventListener('storage', onStorage);
  };
}
export function useLiveStats() {
  return useSyncExternalStore(subscribe, snapshot, () => blank);
}
// One immutable key per game prevents simultaneous tables from overwriting each
// other. A restored settlement, retry or Strict Mode replay cannot increment totals.
export function recordLiveMatch(input: LiveMatch) {
  const match = clean(input);
  if (!match) return false;
  const key = keyOf(match);
  if (memory.has(key)) return false;
  try {
    const saved = parse(localStorage.getItem(key));
    if (saved && keyOf(saved) === key) return false;
    localStorage.setItem(key, JSON.stringify(match));
  } catch {
    memory.set(key, match);
  }
  refresh();
  return true;
}
export function summarize(matches: LiveMatch[], profile: DerbyProfile = 'reasoning') {
  const byModel = new Map<string, ModelRecord[]>();
  for (const match of matches) {
    if (!inSeason(match, profile)) continue;
    const { game, mode, results } = match;
    for (const r of results) {
      const rows = byModel.get(r.model) ?? [];
      let row = rows.find((v) => v.game === game && v.mode === mode);
      if (!row) {
        row = { game, mode, games: 0, wins: 0, losses: 0, ties: 0, hits: 0, attempts: 0 };
        rows.push(row);
        byModel.set(r.model, rows);
      }
      row.games++;
      if (r.outcome === 'win') row.wins++;
      if (r.outcome === 'tie') row.ties++;
      if (r.outcome === 'loss') row.losses++;
      row.hits += r.hits ?? 0;
      row.attempts += r.attempts ?? 0;
    }
  }
  return byModel;
}
export function gameLabel(game: LiveGame, mode: LiveMode, zh: boolean, profile: DerbyProfile = 'reasoning') {
  const table = gameNames[game][zh ? 1 : 0];
  if (game === 'derby') return table + ' · ' + derbyLabel(profile, zh);
  const variant =
    mode === 'sandbox'
      ? zh
        ? '沙箱'
        : 'Sandbox'
      : ['blackjack', 'holdem', 'flower', 'dice'].includes(game)
        ? mode === 'play'
          ? zh
            ? '上桌'
            : 'Play'
          : zh
            ? '押冠军'
            : 'Pick'
        : '';
  return variant ? table + ' · ' + variant : table;
}
export function recordLabel(row: ModelRecord, zh: boolean) {
  const { games, wins, losses, ties, hits, attempts } = row;
  if (row.game === 'trap')
    return zh
      ? games + ' 局 · 答对 ' + hits + '/' + attempts
      : games + ' played · ' + hits + '/' + attempts + ' correct';
  return zh
    ? games + ' 局 · ' + wins + ' 胜 ' + ties + ' 平 ' + losses + ' 负'
    : games + ' played · ' + wins + 'W ' + ties + 'D ' + losses + 'L';
}
export function podium(seat: number, winners: number[]): LiveResult['outcome'] {
  return !winners.length ? 'tie' : !winners.includes(seat) ? 'loss' : winners.length === 1 ? 'win' : 'tie';
}
