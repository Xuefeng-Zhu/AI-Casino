import { checkFree } from './checkFree';
import assert from 'node:assert/strict';
export const gate = process.env.NEON_AI_GATEWAY_BASE_URL || '';
assert(/^https:\/\/[a-z0-9.-]+\.neon\.tech$/.test(gate));
const key = process.env.NEON_AI_GATEWAY_API_KEY;
if (!key) throw Error('Set Neon credentials outside the app');
export const auth = { authorization: 'Bearer ' + key };
export const verifyFree = (endpoints: { id: string }[], effort: string) => checkFree(gate, auth, endpoints, effort);
