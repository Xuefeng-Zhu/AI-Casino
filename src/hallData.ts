import { hedraModels } from './hedraRoster';
export type HallModel = { id: string; name: string; short: string };
export const hallModels: HallModel[] = hedraModels.map(({ id, name, short }) => ({ id, name, short }));
