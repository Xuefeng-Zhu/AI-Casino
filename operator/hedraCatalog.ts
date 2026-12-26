import type { hedraHeistModels } from '../src/hedraRoster';
type Model = (typeof hedraHeistModels)[number];

const prices =
  /^\$(\d+(?:\.\d+)?) per 1M input tokens, \$(\d+(?:\.\d+)?) per 1M cached input tokens, \$(\d+(?:\.\d+)?) per 1M output tokens$/;

export const vaultPlan = {
  type: 'json_schema',
  json_schema: {
    name: 'vault_plan',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        route: { type: 'array', items: { type: 'integer' }, minItems: 1, maxItems: 36 },
        cloak: { type: 'integer', minimum: 0, maximum: 36 },
        freeze: { type: 'integer', minimum: 0, maximum: 36 },
      },
      required: ['route', 'cloak', 'freeze'],
      additionalProperties: false,
    },
  },
};

export function verifyCatalog(rows: unknown, model: Model) {
  if (!Array.isArray(rows)) throw Error();
  const matches = rows.filter((row) => row?.id === model.id);
  if (matches.length !== 1 || matches[0].modality !== 'text') throw Error();
  const match = prices.exec(matches[0].price_description);
  if (!match || Number(match[1]) > model.input || Number(match[2]) > model.input || Number(match[3]) > model.output)
    throw Error();
}
