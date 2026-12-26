import { tableModels } from './hedraGames';
import { useIdentity } from './identity';
import { podium } from './liveStats';
import type { Assignment } from './identityRules';
import { locals } from './holdemRun';
import type { Lang } from './lab';

const bots = locals.slice(1);

// Winners are engine seats, including the human at seat zero in Play. Only
// the saved model IDs count toward the Hall, never an alias or a picker index.
export function pokerResults(
  watch: boolean,
  profiles: number[],
  entrants: readonly { id: string }[],
  winners: number[],
  stacks?: readonly number[],
) {
  const offset = watch ? 0 : 1;
  return profiles.flatMap((profile, seat) => {
    if (seat < offset || stacks?.[seat] === 0) return [];
    return [{ model: entrants[profile - offset].id, outcome: podium(seat, winners) }];
  });
}

// Fresh hands shuffle the models into clockwise seats, independent of the
// dealer position. Preserve the rotated view of older paid hands on reload.
export function usePokerSeats(
  key: string,
  lang: Lang,
  watch: boolean,
  pick: number | undefined,
  started: boolean,
  done: boolean,
  savedProfiles?: number[],
  hedra = false,
  entrants: readonly { short: string }[] = tableModels,
  assignment?: Assignment,
) {
  const roster = hedra ? entrants.map((m) => m.short) : bots;
  const seats = roster.map((_, i) => i + 1);
  const spectatorSeats = roster.map((_, i) => i);
  const rotate = watch && started && !assignment;
  const mask = useIdentity(key, roster, lang, {
    local: !watch && !hedra,
    offset: watch ? 0 : 1,
    pick: watch && pick !== undefined ? (savedProfiles?.[pick] ?? pick) : null,
    rotation: rotate,
    legacy: started && !hedra,
    assignment,
  });
  const profiles =
    savedProfiles ?? (watch ? (rotate ? spectatorSeats : mask.order) : [0, ...(started ? seats : mask.order)]);
  const opponents = watch ? (rotate ? mask.order : spectatorSeats) : seats;
  const names = profiles.map((i) => (watch ? roster[i] : i === 0 ? locals[0] : roster[i - 1]));
  const name = (seat: number) =>
    !watch && seat === 0 ? (lang === 'zh' ? '你' : 'You') : done ? names[seat] : mask.name(profiles[seat]);
  const style = (seat: number) => {
    if (hedra && (seat || watch)) return lang === 'zh' ? '就绪' : 'Ready';
    if (!seat) return lang === 'zh' ? '玩家' : 'Player';
    if (mask.blind && !done) return lang === 'zh' ? '就绪' : 'Ready';
    return (lang === 'zh' ? ['', '谨慎', '均衡', '激进'] : ['', 'Tight', 'Balanced', 'Bold'])[profiles[seat]];
  };
  return { mask, profiles, names, name, style, opponents };
}
