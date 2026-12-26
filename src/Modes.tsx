import { games, type GameId } from './games';
import type { Lang } from './lab';
import './modes.css';

export function Modes({ game, lang, watch }: { game: GameId; lang: Lang; watch: boolean }) {
  const zh = lang === 'zh';
  const title = games[game][lang];
  const path = '#table/' + game;
  return (
    <nav className="table-modes" aria-label={title}>
      <h1>{title}</h1>
      <a aria-current={!watch ? 'page' : undefined} href={path + '/play'}>
        {zh ? '亲自上桌' : 'Play'}
      </a>
      <a aria-current={watch ? 'page' : undefined} href={path + '/champ'}>
        {zh ? '押冠军' : 'Pick the Champ'}
      </a>
    </nav>
  );
}
