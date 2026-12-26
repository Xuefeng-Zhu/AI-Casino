// USD per million tokens. The server checks the public catalog before each batch.
const glmFlash = { id: 'glm-5.3-flash', short: 'GLM Flash', name: 'GLM 5.3 Flash', input: 0.15, output: 0.5 };
const deepSeek = {
  id: 'deepseek-v4.1-flash-1017',
  short: 'DS Flash',
  name: 'DeepSeek V4.1 Flash 1017',
  input: 0.3,
  output: 1.2,
};
const kimi = { id: 'kimi-k3.1-pro', short: 'Kimi Pro', name: 'Kimi K3.1 Pro', input: 2.0, output: 10.0 };
const glm = { id: 'glm-5.4', short: 'GLM 5.4', name: 'GLM 5.4', input: 1.4, output: 4.4 };
const nemotron = {
  id: 'nemotron-3.5-super-vl-120b-a12b',
  short: 'Nemotron',
  name: 'Nemotron 3.5 Super VL 120B A12B',
  input: 0.2,
  output: 0.5,
};

// Keep seat order stable for saved hands. The sandbox default also supports reasoning_effort=none.
export const hedraSpyModels = [glmFlash, deepSeek, kimi, glm];
export const hedraHeistModels = [deepSeek, kimi, nemotron];
export type HedraGuardIssue = 'budget' | 'ledger' | 'pricing';
export type HedraModel = typeof deepSeek;
export const hedraModels: HedraModel[] = [
  ...new Set([...hedraSpyModels, ...hedraHeistModels]),
  { id: 'deepseek-v4-pro-0813', short: 'DS Pro', name: 'DeepSeek V4 Pro 0813', input: 1.32, output: 3.96 },
  { id: 'deepseek-v4.1-flash-1017-fast', short: 'DS Fast', name: 'DeepSeek V4.1 Flash Fast', input: 0.6, output: 2.4 },
  { id: 'glm-5.3', short: 'GLM 5.3', name: 'GLM 5.3', input: 1.4, output: 4.4 },
  { id: 'glm-5.3-fast', short: 'GLM Fast', name: 'GLM 5.3 Fast', input: 2.1, output: 6.6 },
  { id: 'kimi-k3', short: 'Kimi K3', name: 'Kimi K3', input: 3, output: 15 },
];
// GLM always thinks. The sandbox benchmark requires reasoning_effort=none.
export const sandboxModels = hedraModels.filter((m) => !m.id.startsWith('glm-'));
export const maxEntrants = 6;
export function validSize(n: number, min = 3) {
  return Number.isInteger(n) && n >= min && n <= maxEntrants;
}

export function resolveLineup(ids: unknown, pool = hedraModels, min = 3) {
  if (!Array.isArray(ids) || !validSize(ids.length, min)) return;
  return resolveEntrants(ids, ids.length, pool);
}
export function resolveEntrants(ids: unknown, count: number, pool = hedraModels): HedraModel[] | undefined {
  if (count < 1 || !Array.isArray(ids) || ids.length !== count || new Set(ids).size !== count) return;
  const models = ids.map((id) => pool.find((m) => m.id === id));
  if (models.every((m): m is HedraModel => !!m)) return models;
}
