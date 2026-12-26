import { homedir } from 'node:os';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkFree } from './checkFree';
import { models } from './blackjackPilot';

function credentials() {
  const base = process.env.NEON_AI_GATEWAY_BASE_URL;
  const token = process.env.NEON_AI_GATEWAY_API_KEY;
  const gate = base && token ? base : readFileSync('.private/undercover-gateway', 'utf8').trim();
  const key = base && token ? token : readFileSync(join(homedir(), '.neon-ai-gateway-token'), 'utf8').trim();
  if (!/^https:\/\/[a-z0-9.-]+\.neon\.tech$/.test(gate) || !key) throw Error('Unconfigured');
  return { gate, auth: { authorization: 'Bearer ' + key } };
}
export function neonProvider(effort: 'low' | 'high' = 'low', planning = false) {
  const { gate, auth } = credentials();

  return {
    async check(seats: number[]) {
      await checkFree(
        gate,
        auth,
        seats.map((i) => models[i - 1]),
        effort,
      );
    },
    async reply(seat: number, turn: { system: string; data: unknown }) {
      const model = models[seat - 1];
      const start = performance.now();
      const res = await fetch(gate + '/v1/chat/completions', {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(planning ? 120000 : 35000),
        body: JSON.stringify({
          model: model.id,
          max_tokens: planning ? 16384 : 2048,
          reasoning_effort: effort,
          stream: false,
          messages: [
            { role: 'system', content: turn.system },
            { role: 'user', content: JSON.stringify(turn.data) },
          ],
        }),
      });
      if (res.status === 429)
        throw Object.assign(Error('Rate limit'), {
          retrySeconds: Math.max(1, Number(res.headers.get('retry-after')) || 60),
        });
      if (!res.ok) throw Error('Neon HTTP ' + res.status);
      const body: any = await res.json();
      const choice = body.choices?.[0];
      if (
        body.model !== model.returned ||
        choice?.finish_reason !== 'stop' ||
        typeof choice.message?.content !== 'string'
      )
        throw Error(
          body.model !== model.returned
            ? 'Unverified model'
            : choice?.finish_reason === 'length'
              ? 'Truncated'
              : 'Incomplete answer',
        );
      return {
        model: model.id,
        ms: Math.max(1, Math.round(performance.now() - start)),
        text: choice.message.content.trim(),
      };
    },
  };
}
