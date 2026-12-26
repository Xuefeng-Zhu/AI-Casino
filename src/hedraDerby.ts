import { resolveLineup, validSize } from './hedraRoster';
import { podium, recordLiveMatch, type DerbyProfile } from './liveStats';
import { legsFor, standings, toolType, type Question } from './derby';
import { tableModels, type ModelMove } from './hedraGames';
import type { QuizAnswer, QuizJob } from './HedraQuiz';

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
  return tasksFor(legsFor(ids), models);
}
function tasksFor(legs: ReturnType<typeof legsFor>, models: typeof tableModels) {
  return legs.flatMap(({ id, type }) =>
    models.map((model, seat) => ({ modelId: model.id, seat, id, lookup: type === toolType })),
  );
}

type RaceTask = ReturnType<typeof raceTasks>[number];
type Run = Question['runs'][number];

function checkMove(task: RaceTask, r: ModelMove) {
  if (!r || r.model !== task.modelId || typeof r.move !== 'string' || !Number.isSafeInteger(r.ms) || r.ms < 1)
    throw Error('model');
  if (r.status !== undefined && (r.status !== 'limit' || r.move !== '')) throw Error('model');
}

function scoreAnswer(task: RaceTask, r: QuizAnswer): Run {
  checkMove(task, r);
  if (r.seat !== task.seat || r.id !== task.id) throw Error('model');
  if (r.status === 'limit') return { answer: null, ms: r.ms, status: 'limit' };
  const answer = Number(r.move);
  if (!r.move.trim() || !Number.isSafeInteger(answer)) throw Error('model');
  const time = { answer, ms: r.ms, status: 'ok' };
  if (!task.lookup) return time;
  if (typeof r.tool !== 'string' || !r.tool.trim() || typeof r.evidence !== 'string' || !r.evidence.trim())
    throw Error('model');
  return { ...time, tool: r.tool, evidence: r.evidence };
}

function raceLegs(ids: string[]) {
  if (
    !Array.isArray(ids) ||
    ids.length !== 4 ||
    new Set(ids).size !== 4 ||
    Array.from(ids).some((id) => typeof id !== 'string')
  )
    throw Error('model');
  return legsFor(ids);
}

export function liveLegs(ids: string[], results: QuizAnswer[], models = tableModels): Question[] {
  const legs = raceLegs(ids);
  if (
    new Set(models.map((m) => m.id)).size !== models.length ||
    !replyProfile(results) ||
    results.length !== ids.length * models.length
  )
    throw Error('model');
  const tasks = tasksFor(legs, models);
  return legs.map((q, i) => ({
    ...q,
    runs: models.map((_, seat) => {
      const index = i * models.length + seat;
      return scoreAnswer(tasks[index], results[index]);
    }),
  }));
}

// Map keys refer to leg-major task indices, never to the shuffled display lanes.
export type DerbyPending = {
  modelIds: string[];
  done: [number, QuizAnswer][];
  tools: [number, ModelMove][];
};
function restoreMoves<T extends ModelMove>(entries: [number, T][], tasks: RaceTask[]) {
  if (!Array.isArray(entries) || entries.length > tasks.length) throw Error('model');
  const restored = new Map<number, T>();
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2) throw Error('model');
    const [index, move] = entry;
    if (!Number.isInteger(index) || !tasks[index] || restored.has(index) || move?.derbyProfile !== 'reasoning')
      throw Error('model');
    restored.set(index, { ...move });
  }
  return restored;
}
const option = (s: string) => /^[1-4]$/.test(s);

export function derbyProgress(ids: string[], pending: DerbyPending) {
  const legs = raceLegs(ids);
  const models = resolveLineup(pending?.modelIds);
  if (!models) throw Error('model');
  const tasks = tasksFor(legs, models);
  const tools = restoreMoves(pending.tools, tasks);
  const done = restoreMoves(pending.done, tasks);
  for (const [i, choice] of tools) {
    const task = tasks[i];
    checkMove(task, choice);
    if (
      !task.lookup ||
      (!choice.status && !option(choice.move)) ||
      choice.tool !== undefined ||
      choice.evidence !== undefined ||
      ('id' in choice && choice.id !== task.id) ||
      ('seat' in choice && choice.seat !== task.seat)
    )
      throw Error('model');
  }

  // Check every saved answer, even when an earlier leg is still missing. A
  // Treg answer includes lookup time; a truncated first stage has no second call.
  const scored = new Map<number, Run>();
  for (const [i, answer] of done) {
    const task = tasks[i];
    const run = scoreAnswer(task, answer);
    if (!task.lookup || answer.status === 'limit') {
      if (answer.tool !== undefined || answer.evidence !== undefined) throw Error('model');
    }
    if (task.lookup) {
      const choice = tools.get(i);
      if (!choice || (!answer.status && !option(answer.move))) throw Error('model');
      if (choice.status === 'limit') {
        if (answer.status !== 'limit' || answer.ms !== choice.ms) throw Error('model');
      } else if (answer.ms <= choice.ms) throw Error('model');
    } else if (!answer.status && String(run.answer) !== answer.move) throw Error('model');
    scored.set(i, run);
  }

  const questions: Question[] = [];
  for (const [index, leg] of legs.entries()) {
    const runs = models.map((_, seat) => scored.get(index * models.length + seat));
    if (!runs.every((r): r is Run => !!r)) break;
    questions.push({ ...leg, runs });
  }
  const job: QuizJob = { tasks, done, tools };
  return { models, questions, job };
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
