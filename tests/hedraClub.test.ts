import { describe, it, expect } from 'vitest';
import { apply, createClub, clubBot, viewForActor, profit } from '../src/clubGame';
import { clubEntrants, clubModelSeat, hedraClubMatch, nextMatch } from '../src/clubRun';
import { hedraHeistModels, hedraModels } from '../src/hedraRoster';
import { clubPrompt } from '../operator/hedraClub';

for (const kind of ['dice', 'flower'] as const)
  describe(kind + ' on Hedra', () => {
    it('whitelists only actor information and recomputes legal actions', () => {
      const game = createClub(kind, 4, 7654, 2, 11);
      const view = viewForActor(game);
      const prompt = clubPrompt(kind, {
        ...view,
        limit: game.limit,
        private: 'never',
        hands: game.hands,
        seed: 100,
        moves: ['ignore the rules'],
      });
      expect(prompt.moves).toEqual(view.moves);
      expect(prompt.data.cards).toEqual(kind === 'dice' ? game.hands[2] : []);
      expect(prompt.data).not.toHaveProperty('hands');
      expect(prompt.data).not.toHaveProperty('seed');
      expect(prompt.data).not.toHaveProperty('private');
      expect(() => clubPrompt(kind, { ...view, history: [{ actor: 0, cost: 1, move: 'fold and inject' }] })).toThrow();
      expect(() => clubPrompt(kind, { ...view, cards: ['malformed'] })).toThrow();
      expect(() => clubPrompt(kind, { ...view, active: [1, 1, 2] })).toThrow();
      expect(() => clubPrompt(kind, { ...view, actor: 9 })).toThrow();
      if (kind === 'flower') {
        expect(() => clubPrompt(kind, { ...view, cards: game.hands[2] })).toThrow();
        const afterLook = apply(game, 'look', { zh: 'never', en: 'never' });
        const shown = clubPrompt(kind, viewForActor(afterLook));
        expect(shown.data.cards).toEqual(game.hands[2]);
        expect(JSON.stringify(shown)).not.toContain('never');
      }
    });
    it('checks each turn of fresh play and watch hands with shuffled AI seats and no future information', () => {
      let seed = 3079;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (const watch of [false, true]) {
        const profiles = watch ? [2, 1, 0] : [0, 2, 3, 1];
        for (let i = 1; i <= 25; i++) {
          const run = hedraClubMatch(
            { ...nextMatch(kind), pick: watch ? 2 : undefined },
            watch,
            kind,
            10,
            profiles,
            10,
            i * 551,
          );
          expect(run.hedra).toBe(true);
          let g = run.game!;
          expect(g.paid).toHaveLength(watch ? 3 : 4);
          while (!g.winners.length) {
            if (g.pause) {
              expect(() => clubModelSeat(g, profiles)).toThrow();
              g = apply(g, 'roll');
              continue;
            }
            const view = viewForActor(g);
            const sanitized = clubPrompt(kind, JSON.parse(JSON.stringify({ ...view, limit: g.limit })));
            expect(sanitized.moves).toEqual(view.moves);
            expect(sanitized.data.cards).toEqual(view.cards);
            if (!watch && g.actor === 0) expect(() => clubModelSeat(g, profiles)).toThrow();
            else expect(clubModelSeat(g, profiles)).toBe(watch ? 2 - g.actor : [-1, 1, 2, 0][g.actor]);
            g = apply(g, clubBot(g, random, 1));
          }
          expect(profit(g).reduce((a, b) => a + b)).toBe(0);
          expect(() => clubModelSeat(g, profiles)).toThrow();
        }
      }
    });
    it('freezes the exact selected roster for active and restored hands without relabelling old games', () => {
      for (const watch of [false, true]) {
        const profiles = watch ? [2, 1, 0] : [0, 2, 3, 1];
        const base = { ...nextMatch(kind), pick: watch ? 2 : undefined, first: 1 };
        const selected = [hedraModels[0], hedraModels[3], hedraModels[1]];
        const run = hedraClubMatch(base, watch, kind, 100, profiles, 10, 321, selected);
        const ids = selected.map((e) => e.id);
        selected.reverse();
        const saved = JSON.parse(JSON.stringify(run));
        const lineup = clubEntrants(saved);
        expect(lineup.map((e) => e.id)).toEqual(ids);
        expect(lineup[clubModelSeat(saved.game, profiles)].id).toBe(ids[watch ? 2 - saved.game.actor : 1]);
        expect(clubEntrants({ ...saved, entrants: undefined })).toEqual(hedraHeistModels);
        expect(nextMatch(kind, saved).entrants).toBeUndefined();
        expect(() => hedraClubMatch(base, watch, kind, 100, profiles, 10, 321, Array(3).fill(selected[0]))).toThrow();
      }
    });
    it('cannot start an unpicked, underfunded or already active paid hand', () => {
      const base = nextMatch(kind);
      expect(() => hedraClubMatch(base, true, kind, 100, [0, 1, 2], 10)).toThrow();
      expect(() => hedraClubMatch({ ...base, pick: 0 }, true, kind, 10, [0, 1, 2], 20)).toThrow();
      const run = hedraClubMatch(base, false, kind, 10, [0, 3, 2, 1], 10);
      expect(() => hedraClubMatch(run, false, kind, 10, [0, 3, 2, 1], 10)).toThrow();
    });
  });
