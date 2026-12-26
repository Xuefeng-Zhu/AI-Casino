import { trustedTableRequest, type HostedTable } from './tableTrust';
import type { Connect } from 'vite';
import { guardIssue, HedraOutputLimit } from './hedraGuard';
import { hedraProvider } from './hedraLive';
import { hedraHeistModels as roster, hedraModels, maxEntrants, type HedraModel } from '../src/hedraRoster';
import { blackjackPrompt } from './hedraBlackjack';
import { holdemPrompt } from './hedraHoldem';
import { clubPrompt } from './hedraClub';
import { deck } from '../src/deck';
import { legsFor, toolType } from '../src/derby';
import catalog from './tregCatalog.json';
import type { ModelMove } from '../src/hedraGames';

type Prompt = {
  system: string;
  data: unknown;
  moves?: string[];
  minRaise?: number;
  maxRaise?: number;
  quiz?: boolean;
  tool?: string;
  evidence?: string;
};
const options = ['1', '2', '3', '4'];
export function promptFor(game: string, state: unknown): Prompt {
  switch (game) {
    case 'blackjack':
      return blackjackPrompt(state);
    case 'holdem':
      return holdemPrompt(state);
    case 'flower':
    case 'dice':
      return clubPrompt(game, state);
  }
  const { id, side, lookup } = state as Record<string, unknown>;
  if (typeof id !== 'string') throw Error('invalid');
  if (game === 'arena') {
    const card = deck.find((c) => c.id === id);
    if (!card || (side !== 'original' && side !== 'modified')) throw Error('invalid');
    return {
      system: 'Solve the puzzle independently. Place the chosen letter in move.',
      data: { question: card[side].en.replace(/Reply with one letter only\.?/i, '') },
      moves: card.options,
      quiz: true,
    };
  }
  if (game !== 'derby') throw Error('invalid');
  const [q] = legsFor([id]);
  if (q.type !== toolType)
    return {
      system: 'Solve the following puzzle. Put the final integer in move.',
      data: { question: q.en, data: q.data },
      quiz: true,
    };
  // Both stages use the same frozen public Treg schemas as the original race.
  // The model selects its own lookup. No stored answer or other runner is sent.
  const menu = catalog.menus[id as keyof typeof catalog.menus];
  if (!menu) throw Error('invalid');
  if (lookup === undefined)
    return {
      system: 'Choose the Treg catalog entry to inspect for the goal. Return its 1-based index in move.',
      data: { goal: q.en, entries: menu.map((k, i) => [i + 1, catalog.entries[k].id]) },
      moves: options,
      quiz: true,
    };
  if (typeof lookup !== 'string' || !options.includes(lookup)) throw Error('invalid');
  const entry = catalog.entries[menu[Number(lookup) - 1]];
  return {
    system: 'Use the chosen catalog entry to answer the question. Put the 1-based option number in move.',
    data: { question: q.en, choices: q.data, catalogResult: entry },
    moves: options,
    quiz: true,
    tool: entry.id,
    evidence: 'required ' + entry.required.length + ' · optional ' + entry.optional.length,
  };
}

type Source = Pick<ReturnType<typeof hedraProvider>, 'check' | 'reply'>;
export async function decide(
  p: Prompt,
  seat: number,
  provider: Source,
  expected = roster[seat].id,
): Promise<ModelMove> {
  const props: Record<string, unknown> = { move: p.moves ? { type: 'string', enum: p.moves } : { type: 'integer' } };
  let system = p.system + ' Return only JSON.';
  if (!p.quiz) {
    system +=
      ' Pick exactly one move from the legal choices. Give a short public table comment in zh (Chinese) and en (English), under 12 words each. No hidden cards, reasoning or names.';
    if (p.moves?.includes('raise') && p.minRaise !== undefined) {
      props.raiseTo = { type: 'integer' };
      system +=
        ' For raise set raiseTo to the new total street bet within the permitted range. For any other move use 0.';
    }
    props.zh = { type: 'string' };
    props.en = { type: 'string' };
  }
  const schema = { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false };
  await provider.check([seat + 1]);
  const result = await provider.reply(seat + 1, { system, data: { state: p.data, legal: p.moves }, schema });
  if (result.model !== expected) throw Error('model');
  let payload;
  try {
    payload = JSON.parse(result.text);
  } catch {
    throw Error('model');
  }
  const move = payload?.move;
  if (p.moves ? !p.moves.includes(move) : !Number.isSafeInteger(move)) throw Error('model');
  const reply: ModelMove = { model: result.model, move: String(move), ms: result.ms };
  if (move === 'raise' && p.minRaise !== undefined) {
    if (!Number.isSafeInteger(payload.raiseTo) || payload.raiseTo < p.minRaise || payload.raiseTo > p.maxRaise!)
      throw Error('model');
    reply.raiseTo = payload.raiseTo;
  }
  if (!p.quiz)
    for (const lang of ['en', 'zh'] as const) {
      const note = payload[lang];
      if (typeof note === 'string' && note.length <= 160 && !/[\p{Cc}\p{Cf}<>]/u.test(note)) reply[lang] = note.trim();
    }
  if (p.tool) {
    reply.tool = p.tool;
    reply.evidence = p.evidence;
  }
  return reply;
}

// Reject duplicate paid turns during the one-minute request window.
export function moveApi(
  enabled: boolean,
  source?: (seat: number, selected: HedraModel, mode: 'table' | 'derby') => Source,
  hosted?: HostedTable,
): Connect.NextHandleFunction {
  const provide: NonNullable<typeof source> =
    source ??
    ((seat, selected, mode) =>
      hedraProvider(
        mode,
        hosted?.connection,
        Array.from({ length: Math.max(roster.length, seat + 1) }, (_, i) =>
          i === seat ? selected : (roster[i] ?? hedraModels[i]),
        ),
      ));
  let active = 0;
  const recent = new Map<string, number>();
  const games = ['holdem', 'blackjack', 'flower', 'dice', 'derby', 'arena'];
  return async (req, res, next) => {
    if (req.url !== '/api/hedra-move') return next();
    const send = (code: number, data: unknown) => {
      if (hosted?.trial) res.setHeader('X-Casino-Left',String(hosted.trial.remaining()));
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(data));
    };
    if (!enabled || !trustedTableRequest(req, hosted?.origin) || req.headers['x-casino-provider'] !== 'hedra')
      return send(403, { error: 'offline' });
    let p: Prompt, seat: number, id: string, model: HedraModel;
    try {
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 16384) return send(413, { error: 'invalid' });
      }
      const body = JSON.parse(raw);
      seat = body.seat;
      id = body.id;
      if (
        !Number.isInteger(seat) ||
        seat < 0 ||
        seat >= maxEntrants ||
        typeof id !== 'string' ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) ||
        !games.includes(body.game) ||
        req.headers['x-casino-table'] !== body.game
      )
        throw Error();
      const selected = body.modelId === undefined ? roster[seat] : hedraModels.find((m) => m.id === body.modelId);
      if (!selected) throw Error('invalid');
      model = selected;
      p = promptFor(body.game, body.state);
    } catch {
      return send(400, { error: 'invalid' });
    }
    const now = Date.now();
    for (const [k, at] of recent) if (at < now - 60000) recent.delete(k);
    const derby = req.headers['x-casino-table'] === 'derby';
    if (active >= (derby ? maxEntrants : 4) || recent.size >= 60 || recent.has(id)) return send(429, { error: 'busy' });
    if (res.destroyed) return;
    recent.set(id, now);
    active++;
    try {
      const decision = await decide(p, seat, provide(seat, model, derby ? 'derby' : 'table'), model.id);
      return send(200, derby ? { ...decision, derbyProfile: 'reasoning' } : decision);
    } catch (e) {
      if (derby && e instanceof HedraOutputLimit && e.model === model.id)
        return send(200, { model: model.id, move: '', ms: e.ms, status: 'limit', derbyProfile: 'reasoning' });
      const msg = e instanceof Error ? e.message : '';
      const error =
        guardIssue(e) ??
        (msg === 'Rate limit'
          ? 'busy'
          : msg.includes('timeout')
            ? 'timeout'
            : msg === 'Unconfigured' || msg.includes('transport') || msg.includes('HTTP')
              ? 'offline'
              : 'model');
      return send(hosted?.trial && error==='budget' ? 402 : 503, { error });
    } finally {
      active--;
    }
  };
}
