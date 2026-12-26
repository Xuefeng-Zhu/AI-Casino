import { describe, expect, it } from 'vitest';
import { assess, challenges, demos } from '../src/lab';
import { cards, createPurse, payout } from '../src/parlor';
import { dealBout, stakeHand } from '../src/showdown';
import type { Bout } from '../src/showdown';

const KEY = 'ai-casino:parlor';
const deck = cards('showdown');
const ids = deck.map(([s]) => s.challengeId);

function memory(saved?: object) {
  const data = new Map<string, string>(saved ? [[KEY, JSON.stringify(saved)]] : []);
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

function seeded(seed: number) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/** Deals a chosen challenge, with seeded form. */
function boutOn(id: string, seed = 1): Bout {
  const rest = seeded(seed);
  let first = true;
  return dealBout([], () => {
    if (!first) return rest();
    first = false;
    return (ids.indexOf(id) + 0.5) / ids.length;
  });
}

const sampleFor = (id: string, model: string) => demos.find((s) => s.challengeId === id && s.model === model)!;
const score = (bout: Bout, side: 0 | 1) => bout.sides[side].hits.filter(Boolean).length;
const gap = (bout: Bout) => score(bout, 0) - score(bout, 1);
const boutWithGap = (size: number) => ids.map((id) => boutOn(id)).find((b) => Math.abs(gap(b)) === size)!;

describe('dealBout', () => {
  it.each(ids)('replays the stored answers in order for %s', (id) => {
    const { hand, challenge, sides } = boutOn(id);
    expect(challenge.id).toBe(id);
    sides.forEach((side, i) => {
      const sample = demos.find((s) => s.id === hand.sampleIds[i])!;
      expect(side.name).toBe(sample.model);
      expect(side.before).toBe(assess(sample).before);
      expect(side.answers).toEqual(sample.modified.map((t) => t.answer));
      expect(side.answers).toHaveLength(5);
      expect(side.hits).toEqual(side.answers.map((answer) => answer === challenge.truth[1]));
      expect(side.hits.filter(Boolean)).toHaveLength(assess(sample).after);
    });
  });

  it('builds fair form from three other playable challenges, same kind first', () => {
    for (const id of ids) {
      const kind = challenges.find((c) => c.id === id)!.kind;
      const related = ids.filter((other) => other !== id && challenges.find((c) => c.id === other)!.kind === kind);
      for (let seed = 1; seed <= 20; seed += 1) {
        const { form, sides } = boutOn(id, seed);
        const picked = form.map((row) => row.challenge.id);
        expect(new Set(picked).size).toBe(3);
        expect(picked).not.toContain(id);
        expect(picked.every((other) => ids.includes(other))).toBe(true);
        const lead = Math.min(3, related.length);
        expect(form.slice(0, lead).every((row) => row.challenge.kind === kind)).toBe(true);
        for (const row of form) {
          expect(row.scores).toEqual(sides.map((side) => assess(sampleFor(row.challenge.id, side.name)).after));
        }
      }
    }
  });

  it('varies the random part of the form', () => {
    const picks = Array.from({ length: 20 }, (_, i) =>
      boutOn(ids[0], i + 1).form.map((row) => row.challenge.id).sort().join());
    expect(new Set(picks).size).toBeGreaterThan(1);
  });

  it('derives mirrored records from the form', () => {
    for (const id of ids) {
      const { form, sides: [a, b] } = boutOn(id);
      expect(a.wins).toBe(form.filter(({ scores }) => scores[0] > scores[1]).length);
      expect(a.draws).toBe(form.filter(({ scores }) => scores[0] === scores[1]).length);
      expect(a.wins + a.draws + a.losses).toBe(3);
      expect([b.wins, b.draws, b.losses]).toEqual([a.losses, a.draws, a.wins]);
    }
  });

  it('plays every challenge before repeating, whether or not bets are bold', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    const seen = ids.map((_, i) => {
      const bout = dealBout(purse.get().history);
      purse.settle(stakeHand(bout, i % 2 === 0), 0, 10);
      return bout.challenge.id;
    });
    expect(new Set(seen)).toEqual(new Set(ids));
  });
});

describe('stakeHand', () => {
  it('leaves regular hands unchanged', () => {
    for (const id of ids) {
      const bout = boutOn(id);
      expect(stakeHand(bout, false)).toEqual(bout.hand);
      expect(stakeHand(bout, false)).not.toHaveProperty('margin');
    }
  });

  it('keeps the key and real winner on bold hands, and records the gap', () => {
    for (const id of ids) {
      const bout = boutOn(id);
      const bold = stakeHand(bout, true);
      const diff = gap(bout);
      expect(bold.key).toBe(bout.hand.key);
      expect(bold.sampleIds).toEqual(bout.hand.sampleIds);
      expect(bold.winner).toBe(diff === 0 ? null : diff > 0 ? 0 : 1);
      expect(bold.margin).toBe(Math.abs(diff));
      expect([bold.left.en, bold.right.en]).toEqual(['House A by 2+', 'House B by 2+']);
      expect([bold.left.zh, bold.right.zh]).toEqual(['House A 至少赢 2 题', 'House B 至少赢 2 题']);
      expect(bout.hand).not.toHaveProperty('margin');
    }
  });

  it('never promises a refund on a bold tie', () => {
    const bout = boutWithGap(0);
    expect(stakeHand(bout, false).verdict.en).toContain('stake returned');
    const { verdict } = stakeHand(bout, true);
    expect(verdict.en).not.toContain('returned');
    expect(verdict.zh).not.toContain('退回');
  });
});

describe('payouts through the purse', () => {
  const settle = (bout: Bout, bold: boolean, pick: 0 | 1, chips = 1000) => {
    const disk = memory({ chips, history: [] });
    const purse = createPurse(() => disk);
    const ticket = purse.settle(stakeHand(bout, bold), pick, 50);
    expect(purse.get().chips).toBe(chips + ticket.delta);
    return ticket;
  };

  it('pays every bout correctly for both picks', () => {
    for (const id of ids) {
      const bout = boutOn(id);
      for (const pick of [0, 1] as const) {
        const lead = pick === 0 ? gap(bout) : -gap(bout);
        expect(settle(bout, false, pick).delta).toBe(Math.sign(lead) * 50 + 0);
        expect(settle(bout, true, pick).delta).toBe(lead >= 2 ? 100 : -50);
      }
    }
  });

  it.each([[0, -50], [1, -50], [2, 100], [3, 100]])('pays the leader of a bold bet with gap %i: %i', (size, delta) => {
    const bout = boutWithGap(size);
    expect(settle(bout, true, bout.hand.winner ?? 0).delta).toBe(delta);
  });

  it('keeps payouts without a margin as before', () => {
    expect([payout(0, 0, 25), payout(0, 1, 25), payout(null, 1, 25)]).toEqual([25, -25, 0]);
  });

  it('never loses more than the chips left, and doubles only the capped stake', () => {
    const bout = boutWithGap(2);
    const winner = bout.hand.winner!;
    expect(settle(bout, true, winner === 0 ? 1 : 0, 15)).toMatchObject({ stake: 15, delta: -15 });
    expect(settle(bout, true, winner, 15)).toMatchObject({ stake: 15, delta: 30 });
  });

  it('settles a bout once, even if the bet type or pick changes', () => {
    const disk = memory();
    const purse = createPurse(() => disk);
    const bout = boutWithGap(3);
    const winner = bout.hand.winner!;
    const ticket = purse.settle(stakeHand(bout, true), winner, 50);
    expect(purse.settle(stakeHand(bout, false), winner === 0 ? 1 : 0, 25)).toEqual(ticket);
    expect(purse.settle(stakeHand(bout, true), winner, 50)).toEqual(ticket);
    expect(purse.get()).toEqual({ chips: 1100, history: [ticket] });
    expect(createPurse(() => disk).get()).toEqual({ chips: 1100, history: [ticket] });
  });

  it('keeps saved tickets without a margin and drops damaged margins', () => {
    const bout = boutWithGap(3);
    const regular = settle(bout, false, 0);
    const bold = settle(bout, true, 0);
    const damaged = [-1, 1.5, '3', null].map((margin) => ({ ...bold, hand: { ...bold.hand, margin } }));
    const disk = memory({ chips: 1000, history: [regular, bold, ...damaged] });
    expect(createPurse(() => disk).get().history).toEqual([regular, bold]);
  });
});
