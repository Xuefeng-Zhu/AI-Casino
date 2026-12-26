import { resolveLineup, validSize } from './hedraRoster';
import { podium, recordLiveMatch, type DerbyProfile } from './liveStats';
import { legsFor, standings, toolType, type Question } from './derby';
import { tableModels } from './hedraGames';
import type { QuizAnswer } from './HedraQuiz';

const racePrefix = 'casino:hedra-derby:';
const reasoningPrefix = racePrefix + 'reasoning:';
const storageKey = (models: typeof tableModels, profile: DerbyProfile) =>
  (profile === 'reasoning' ? reasoningPrefix : racePrefix) + models.map((m) => m.id).join('/');

type Race = { id: string; ids: string[]; results: QuizAnswer[]; derbyProfile?: DerbyProfile };

// Valid older receipts have no marker. A mixed race, or a marker on just the
// wrapper or just the replies, is not usable as evidence for either setting.
export function replyProfile(results: QuizAnswer[]): DerbyProfile | undefined {
  if (!Array.isArray(results) || !validSize(results.length / 4)) return;
  if (results.every((r) => r?.derbyProfile === 'reasoning')) return 'reasoning';
  if (results.length === 12 && results.every((r) => r && r.derbyProfile === undefined && r.status === undefined))
    return 'legacy';
}

export function raceTasks(ids: string[], models = tableModels) {
  return legsFor(ids).flatMap(({ id, type }) =>
    models.map((model, seat) => ({ modelId: model.id, seat, id, lookup: type === toolType })),
  );
}
export function liveLegs(ids: string[], results: QuizAnswer[], models = tableModels): Question[] {
  if (
    !Array.isArray(ids) ||
    ids.length !== 4 ||
    new Set(models.map((m) => m.id)).size !== models.length ||
    new Set(ids).size !== 4 ||
    !replyProfile(results) ||
    results.length !== ids.length * models.length
  )
    throw Error('model');
  return legsFor(ids).map((q, i) => {
    const runs = models.map(({ id }, seat) => {
      const r = results[i * models.length + seat];
      if (
        !r ||
        r.seat !== seat ||
        r.model !== id ||
        r.id !== q.id ||
        typeof r.move !== 'string' ||
        !Number.isSafeInteger(r.ms) ||
        r.ms < 1
      )
        throw Error('model');
      if (r.status === 'limit' && r.move === '') return { answer: null, ms: r.ms, status: 'limit' };
      const answer = Number(r.move);
      if (r.status !== undefined || !r.move.trim() || !Number.isSafeInteger(answer)) throw Error('model');
      const time = { answer, ms: r.ms, status: 'ok' };
      if (q.type !== toolType) return time;
      if (!r.tool || !r.evidence) throw Error('model');
      return { ...time, tool: r.tool, evidence: r.evidence };
    });
    return { ...q, runs } as Question;
  });
}
function completedRaces(key: string, models: typeof tableModels, profile: DerbyProfile) {
  const valid: { id: string; questions: Question[] }[] = [];
  try {
    const races: Race[] = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    if (!Array.isArray(races)) return valid;
    for (const race of races) {
      if (
        !race ||
        typeof race.id !== 'string' ||
        (race.derbyProfile ?? 'legacy') !== profile ||
        replyProfile(race.results) !== profile
      )
        continue;
      try {
        valid.push({ id: race.id, questions: liveLegs(race.ids, race.results, models) });
      } catch {
        // A retired question or a broken receipt should not hide the other races.
      }
    }
  } catch {
    // Optional tab storage.
  }
  return valid;
}
export function derbyHistory(models = tableModels, profile: DerbyProfile = 'reasoning'): Question[] {
  return completedRaces(storageKey(models, profile), models, profile).flatMap((race) =>
    race.questions.map((q) => ({ ...q, pool: 'history' })),
  );
}
function recordFinish(id: string, questions: Question[], models: typeof tableModels, derbyProfile: DerbyProfile) {
  const { winners } = standings(questions);
  return recordLiveMatch({
    id,
    game: 'derby',
    derbyProfile,
    mode: 'pick',
    results: models.map((model, i) => ({
      model: model.id,
      outcome: podium(i, winners),
      hits: questions.filter((q) => q.runs[i].answer === q.answer).length,
      attempts: questions.length,
    })),
    legs: questions.map((q) => ({
      id: q.id,
      runs: q.runs.map((r) => ({
        answer: r.answer,
        ms: r.ms,
        ...(r.status === 'limit' && { status: 'limit' as const }),
      })),
    })),
  });
}
export function saveDerby(id: string, ids: string[], results: QuizAnswer[], models = tableModels) {
  const derbyProfile = replyProfile(results);
  if (!derbyProfile) throw Error('model');
  recordFinish(id, liveLegs(ids, results, models), models, derbyProfile);
  try {
    const key = storageKey(models, derbyProfile);
    const prior = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    if (!Array.isArray(prior) || prior.some((r) => r?.id === id)) return;
    sessionStorage.setItem(key, JSON.stringify([...prior.slice(-23), { id, ids, results, derbyProfile }]));
  } catch {
    /* Session history is optional. */
  }
}

// Older builds already stored finished live races per lineup in this tab.
// Recover only complete games with four distinct questions and one receipt per model and leg.
export function restoreDerbyRecords() {
  let restored = 0;
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (!key?.startsWith(racePrefix)) continue;
      const profile = key.startsWith(reasoningPrefix) ? 'reasoning' : 'legacy';
      const prefix = profile === 'reasoning' ? reasoningPrefix : racePrefix;
      const ids = key.slice(prefix.length).split('/');
      const models = resolveLineup(ids);
      if (!models) continue;
      for (const { id, questions } of completedRaces(key, models, profile)) {
        if (!/^derby-[\da-f-]{36}$/i.test(id)) continue;
        if (recordFinish(id, questions, models, profile)) restored++;
      }
    }
  } catch {
    /* Tab storage may be unavailable. */
  }
  return restored;
}
