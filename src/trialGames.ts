// Play and Pick share an allowance. Arena variants are separate games in the lobby.
export const trialGames = [
  'blackjack',
  'holdem',
  'dice',
  'flower',
  'heist',
  'undercover',
  'derby',
  'trap',
  'showdown',
  'blind',
] as const;
export type TrialGame = (typeof trialGames)[number];
export const trialLimit = 3;
export const isTrialGame = (game: unknown): game is TrialGame =>
  typeof game === 'string' && trialGames.some((g) => game === g);
export function trialTable(game: TrialGame) {
  return game === 'showdown' || game === 'blind' || game === 'trap' ? 'arena' : game;
}
export type TrialInfo = { id: string; remaining: Record<TrialGame, number>; available: boolean };
