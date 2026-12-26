import assert from 'node:assert/strict';
const get = async (u: string, h = {}) => {
  const r = await fetch(u, { headers: h, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json() as Promise<any>;
};
export async function checkFree(
  gate: string,
  auth: { authorization: string },
  endpoints: { id: string }[],
  effort: string,
) {
  assert(/^https:\/\/[a-z0-9.-]+\.neon\.tech$/.test(gate));
  const [list, db] = await Promise.all([get('https://neon.com/models.json'), get(gate + '/v1/models', auth)]);
  return endpoints.map(({ id }) => {
    const pub = list.neon.models[id],
      acct = db.data.find((m: any) => m.id === id);
    assert(
      pub?.released &&
        pub.modalities.output.includes('text') &&
        pub.reasoning_options.some((o: any) => o.values?.includes(effort)),
    );
    assert(pub.cost.input === 0 && pub.cost.output === 0 && Object.values(pub.cost).every((v) => v === 0));
    assert(
      acct?.pricing.prompt === '0' &&
        acct.pricing.completion === '0' &&
        Object.values(acct.pricing).every((v) => v === '0' || v === 0),
    );
    assert(acct.supported_parameters.includes('reasoning_effort'));
    return { id, name: pub.name, cost: pub.cost, pricing: acct.pricing };
  });
}
