import { hosted } from './hostedAccess';
import { Modes } from './Modes';
import type { Lang } from './lab';

export function ClubUnavailable({
  game,
  lang,
  toggle,
}: {
  game: 'holdem' | 'flower' | 'dice';
  lang: Lang;
  toggle: () => void;
}) {
  const zh = lang === 'zh';
  return (
    <main className={'pt bj hold ' + (game === 'holdem' ? '' : 'club ' + game)} lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a href="#lobby" className="pt-lobby">
        ‹ {zh ? '大厅' : 'Lobby'}
      </a>
      <button className="pt-lang" onClick={toggle}>
        {zh ? 'English' : '中文'}
      </button>
      <Modes game={game} lang={lang} watch />
      <section className="ht-room">
        <div className="ht-announcement" role="status">
          <strong>{zh ? '押冠军需要 Hedra 实时推理' : 'Pick the Champ requires live Hedra'}</strong>
          <span>
            {hosted ? (
              <a href="#connect">{zh ? '连接 Hedra 后开始实时对局' : 'Connect Hedra to play live'}</a>
            ) : zh ? (
              '当前未启用。你可以与本地 AI 对战。'
            ) : (
              'It’s unavailable here. You can still play against local bots.'
            )}
          </span>
        </div>
        <a className="pt-primary" href={'#table/' + game + '/play'}>
          {zh ? '亲自上桌' : 'Play locally'}
        </a>
      </section>
    </main>
  );
}
