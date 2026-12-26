import { guardIssue } from './hedraGuard';
import { untracked, type Batch } from './sentryServer';
import type { WordPair } from '../src/undercover';
import type { Text } from '../src/lab';
import type { SpyError } from '../src/spyProtocol';
import { shuffled } from '../src/arcadeRules';
import { hedraModels } from '../src/hedraRoster';

type Topic = { pair: WordPair; model: string; ms: number };
export type DrawTopic = () => Promise<Topic | SpyError>;
type Writer = {
  invalidReply?: (seat: number, action: 'topics') => void;
  check: (seats: number[]) => Promise<void>;
  reply: (
    seat: number,
    turn: { system: string; data: unknown },
  ) => Promise<{ text: string; model: string; ms: number }>;
};
const author = 2; // Same seat in every roster. No player or game information.
const reserved = new Set(hedraModels.map((model) => key(model.short)));
const themes = [
  'public transit',
  'the kitchen',
  'weekend outings',
  'sports',
  'animals',
  'snacks',
  'the classroom',
  'the bathroom',
  'music',
  'weather',
  'household tools',
  'the beach',
  'clothing',
  'shopping',
  'the office',
  'the park',
  'transport',
  'the playground',
  'the garden',
  'drinks',
  'hobbies',
  'furniture',
];
const system = [
  'Write six bilingual word pairs for the social deduction game Undercover, one per supplied theme.',
  'Choose familiar, concrete, family-friendly everyday nouns, understandable in both languages.',
  'Each pair must be close peers. Silently check they have at least two natural shared clues AND two distinguishing clues each.',
  'Reject synonyms, unrelated opposites, parent/subtype pairs, translations of each other, brands, people, and words containing their partner.',
  'No repeated words or words in avoid. Translate each Chinese noun precisely. Use 2-6 Simplified Chinese characters and 1-3 English words.',
  'Return ONLY a JSON array of arrays. Each inner array contains four strings in order: Chinese A, English A, Chinese B, English B. No clues or commentary.',
].join(' ');

function key(s: string) {
  return s.toLowerCase().replace(/[ -]/g, '');
}

export function parseTopics(raw: string, recent: Text[]): WordPair[] {
  const output: WordPair[] = [];
  const seen = new Set(recent.flatMap((w) => [w.zh, key(w.en)]));
  const rows = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  if (!Array.isArray(rows)) return [];
  for (const row of rows.slice(0, 6)) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every((s) => typeof s === 'string')) continue;
    const [az, ae, bz, be] = row.map((s) => s.trim().normalize('NFKC'));
    if (
      ![az, bz].every((w) => /^[\u4e00-\u9fff]{2,6}$/.test(w)) ||
      ![ae, be].every((w) => w.length >= 3 && w.length <= 28 && /^[a-z]+(?:[ -][a-z]+){0,2}$/i.test(w))
    )
      continue;
    const keys = [az, bz, key(ae), key(be)];
    if (keys.some((w, i) => seen.has(w) || keys[i % 2 === 0 ? i + 1 : i - 1].includes(w))) continue;
    if (keys.some((w) => reserved.has(w) || /^(平民|卧底|密词|间谍|spy|citizen|undercover|secretword|glm)$/.test(w)))
      continue;
    keys.forEach((w) => seen.add(w));
    output.push([
      { zh: az, en: ae },
      { zh: bz, en: be },
    ]);
  }
  return output;
}

// Consume each accepted pair once. Simultaneous starts share a refill, never the same card.
export function createTopicDeck(writer: Writer, now = Date.now, trace: Batch = untracked): DrawTopic {
  const deck: Topic[] = [];
  const recent: Text[] = [];
  let pending: Promise<SpyError | undefined> | undefined;
  let retryAt = 0;
  async function refill(): Promise<SpyError | undefined> {
    try {
      await writer.check([author]);
    } catch (error) {
      const retryAt = (error as { retryAt?: number } | null)?.retryAt;
      return {
        error: guardIssue(error) ?? 'pricing',
        ...(typeof retryAt === 'number' && Number.isFinite(retryAt) ? { retryAt } : {}),
      };
    }
    try {
      const { text, model, ms } = await writer.reply(author, {
        system,
        data: { themes: shuffled(themes).slice(0, 6), avoid: recent.map((w) => w.zh) },
      });
      let batch: WordPair[] = [];
      try {
        batch = parseTopics(text, recent);
      } catch {
        // Unreadable JSON and a fully rejected batch both require a fresh generation.
      }
      if (!batch.length) {
        writer.invalidReply?.(author, 'topics');
        return { error: 'topic' };
      }
      for (const pair of shuffled(batch)) deck.push({ pair, model, ms });
    } catch (error) {
      const issue = guardIssue(error);
      if (issue) return { error: issue };
      const delay = (error as { retrySeconds?: number })?.retrySeconds;
      if (delay && Number.isFinite(delay) && delay > 0) {
        retryAt = now() + delay * 1000;
        return { error: 'topic', retryAt };
      }
      return { error: 'topic' };
    }
  }
  return async () => {
    if (now() < retryAt) return { error: 'topic', retryAt };
    if (!deck.length) {
      pending ??= trace('undercover', 'topics', false, refill).finally(() => {
        pending = undefined;
      });
      const error = await pending;
      if (error) return error;
    }
    const topic = deck.pop();
    if (!topic) return { error: 'busy' };
    recent.push(...topic.pair);
    if (recent.length > 48) recent.splice(0, recent.length - 48);
    return topic;
  };
}
