import { hedraHeistModels } from '../src/hedraRoster';
import type { RaceLog, Plan } from '../src/heistRace';
// A deterministic test path in the first vault. No saved completion or external requests.
export const escapePlan: Plan = {
  route: [28, 21, 14, 15, 16, 17, 18, 19, 20, 13, 6, 5, 4, 3, 10, 17, 24, 31, 30, 31, 24, 17, 16, 15, 14, 21, 28, 35],
  cloak: 0,
  freeze: 1,
};
export const testLog: RaceLog = {
  level: 0,
  clock: 0,
  alert: false,
  lanes: hedraHeistModels.map((m) => [{ model: m.id, plan: escapePlan, ms: 1 }]),
};
