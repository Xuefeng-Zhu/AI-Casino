// Repeatable paired Derby comparison. Dry by default. The real run uses the game's
// provider, price checks, response schema, validation, and cumulative reservation ledger.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hedraProvider, hedraReserved } from './hedraLive';
import { decide, promptFor } from './hedraMoveApi';
import { competition } from '../src/derby';
import { hedraModels } from '../src/hedraRoster';

const models = hedraModels.filter((m) =>
  ['glm-5.3-flash', 'deepseek-v4.1-flash-1017', 'kimi-k3.1-pro', 'nemotron-3.5-super-vl-120b-a12b'].includes(m.id),
);
const questions = competition.filter((q) => q.type < 6 && (q.difficulty === 2 || q.difficulty === 4));
if (
  models.length !== 4 ||
  questions.length !== 12 ||
  new Set(questions.map((q) => q.type + '/' + q.difficulty)).size !== 12
)
  throw Error('Unexpected test set');
const folder = fileURLToPath(new URL('../output/derby-paired-v1/', import.meta.url));
const file = (i: number, j: number, profile: string) => folder + i + '-' + j + '-' + profile + '.json';
const plan = questions.flatMap((q, i) =>
  [0, 1].map((pass) =>
    models.map((m, j) => {
      const profile = (i + j + pass) % 2 === 0 ? ('derby' as const) : ('table' as const);
      return { q, m, profile, path: file(i, j, profile) };
    }),
  ),
);
const live = process.argv.length === 3 && process.argv[2] === '--live';
console.log({
  live,
  questions: questions.length,
  models: models.map((m) => m.short),
  pending: plan.flat().filter((t) => !existsSync(t.path)).length,
});
if (live) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const initial = hedraReserved();
  console.log({ initial });
  for (const group of plan) {
    const pending = group.filter((t) => !existsSync(t.path));
    if (!pending.length) continue;
    const batch = await Promise.all(
      pending.map(async ({ q, m, profile, path }) => {
        const base = { question: q.id, model: m.id, profile, correct: q.answer };
        // Never automatically repeat a possibly billed attempt, including after a crash.
        writeFileSync(path, JSON.stringify({ ...base, status: 'started' }), { flag: 'wx', mode: 0o600 });
        const provider = hedraProvider(profile, undefined, [m]);
        let usage: { input: number; output: number } | undefined;
        let result;
        try {
          const value = await decide(
            promptFor('derby', { id: q.id }),
            0,
            {
              check: provider.check,
              reply: async (seat, turn) => {
                const data = await provider.reply(seat, turn);
                usage = data.tokens;
                return data;
              },
            },
            m.id,
          );
          result = { ...base, status: 'ok', answer: Number(value.move), ms: value.ms, usage };
        } catch (e) {
          const msg = e instanceof Error ? e.message : '';
          const status =
            /^(Hedra (HTTP [0-9]{3}|[a-z ]+ unavailable|timeout)|Rate limit|Truncated|Unverified model|model|Incomplete answer)$/.test(
              msg,
            )
              ? msg
              : 'failed';
          result = { ...base, status };
        }
        writeFileSync(path, JSON.stringify(result) + '\n');
        return result;
      }),
    );
    console.log(
      batch.map((r) => [
        r.question.slice(12),
        r.model.split('-')[0],
        r.profile,
        r.status === 'ok' && 'ms' in r ? [r.answer === r.correct, r.ms] : r.status,
      ]),
      hedraReserved(),
    );
    if (
      batch.some(
        (r) =>
          r.status.startsWith('Hedra HTTP') ||
          r.status.includes('unavailable') ||
          r.status === 'failed' ||
          r.status === 'Rate limit',
      )
    )
      break;
  }
}
