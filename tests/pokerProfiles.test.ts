import { describe, it, expect } from 'vitest';
import { advance, deal, fresh, locals } from '../src/holdemRun';
import { clubBot, createClub, options } from '../src/clubGame';
import { nextMatch } from '../src/clubRun';

describe('Local strategy seats', () => {
  it('keeps shuffled identities bound to their own strategy across reload and a rotating dealer', () => {
    const profiles = [0, 3, 1, 2];
    for (const seat of [1, 2, 3]) {
      const run = deal({ ...fresh(), button: (seat + 1) % 4 }, 200, profiles);
      expect(run.game?.seats.map((s) => s.name)).toEqual(profiles.map((i) => locals[i]));
      expect(run.game?.actor).toBe(seat);
      const after = advance(JSON.parse(JSON.stringify(run)));
      expect(after.notes[0]?.style).toBe(['', 'bold', 'tight', 'balanced'][seat]);
      expect(after.game?.log.at(-1)?.seat).toBe(seat);
      expect(fresh(after).profiles).toBeUndefined();
    }
  });
  it('keeps the seat and legal moves fixed as a different profile plays the same dice', () => {
    const game = createClub('dice', 4, 151, 1);
    game.hands[1] = ['1', '1', '1', '1', '1'];
    game.bid = 'bid:4:6';
    const tight = clubBot(game, () => 0.5, 1);
    const bold = clubBot(game, () => 0.5, 3);
    expect(tight).toBe('challenge');
    expect(bold).not.toBe('challenge');
    expect(options(game)).toContain(bold);
    expect(game.actor).toBe(1);
  });
  it('uses the assigned strategy for a face-down Zha Jin Hua hand, then clears it on a new round', () => {
    const game = createClub('flower', 4, 151, 1);
    expect(clubBot(game, () => 0.5, 1)).toBe('look');
    expect(clubBot(game, () => 0.5, 3)).toBe('call');
    expect(game.seen).toEqual([false, false, false, false]);
    const next = nextMatch('flower', { ...nextMatch('flower'), game, profiles: [0, 3, 2, 1], pick: 2 });
    expect(next.profiles).toBeUndefined();
    expect(next.pick).toBeUndefined();
  });
});
