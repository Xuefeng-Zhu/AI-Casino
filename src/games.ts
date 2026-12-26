import type { Text } from './lab';

export const games = {
  heist: { en: 'Casino Heist', zh: '赌场大劫案' },
  blackjack: { en: 'Blackjack', zh: '21 点' },
  holdem: { en: 'Texas Hold’em', zh: '德州扑克' },
  dice: { en: 'Liar’s Dice', zh: '吹牛骰' },
  flower: { en: 'Zha Jin Hua', zh: '炸金花' },
};
export type GameId = keyof typeof games;
export const clubModes = ['dice', 'diceRace', 'flower', 'flowerRace'] as const;
export type ClubMode = (typeof clubModes)[number];
export const picksByGame = {
  heist: 'heistRace',
  blackjack: 'race',
  holdem: 'pokerRace',
  dice: 'diceRace',
  flower: 'flowerRace',
} as const;
export function isGame(id: string): id is GameId {
  return Object.hasOwn(games, id);
}
export function gameFor(mode: string) {
  if (isGame(mode)) return mode;
  return (Object.keys(games) as GameId[]).find((id) => picksByGame[id] === mode);
}
export function parseGame(id: string) {
  const [game, mode, ...extra] = id.split('/');
  if (!isGame(game) || extra.length) return;
  if (mode === undefined) return { page: 'choose' as const, game };
  if (mode === 'play' || mode === 'champ')
    return { page: 'table' as const, mode: mode === 'champ' ? picksByGame[game] : game };
}

export const heistSources = {
  hedra: { en: 'Hedra Paid', zh: 'Hedra 付费' },
  sandbox: { en: 'Hedra Sandbox · BYOK', zh: 'Hedra 沙箱 · 自备密钥' },
  local: { en: 'Local', zh: '本地' },
};

export function heistPick(source: Text, crew: string): Text {
  return { en: source.en + ' · ' + crew, zh: source.zh + ' · ' + crew };
}

export const specials = { derby: { en: 'AI Derby', zh: 'AI 赛马' }, undercover: { en: 'Undercover', zh: '谁是卧底' } };
export type ArcadeMode = keyof typeof specials | 'heist' | 'heistRace';
export function isArcade(mode: string): mode is ArcadeMode {
  return mode === 'derby' || mode === 'undercover' || mode === 'heist' || mode === 'heistRace';
}
export function arcadeTitle(mode: ArcadeMode) {
  return mode === 'heist' || mode === 'heistRace' ? games.heist : specials[mode];
}
