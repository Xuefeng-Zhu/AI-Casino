import { TrialMeter } from './HedraAccess';
import { isArcade, arcadeTitle, parseGame, games, gameFor, type GameId } from './games';
import { Component, lazy, Suspense, type ReactNode } from 'react';
import { reportProblem, startMonitoring } from './monitor';
const HallOfFame = lazy(() => import('./HallOfFame'));
const ClueLab = lazy(() => import('./VoteChallenge'));
const Arcade = lazy(() => import('./Arcade'));
const ClubTable = lazy(() => import('./ClubTable').then((m) => ({ default: m.ClubTable })));
import { HoldemTable } from './HoldemTable';
import './style.css';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { botIcon, flaskIcon, Frame, sparkle } from './CasinoArt';
const RaceTable = lazy(() => import('./RaceTable').then((m) => ({ default: m.RaceTable })));
import { BlackjackTable } from './BlackjackTable';
const CaseView = lazy(() => import('./CaseView').then((m) => ({ default: m.CaseView })));
import { Explore, explain } from './Explore';
import { Lobby, tables, rememberTable } from './Lobby';
import { Play, Rounds } from './Play';
const Table = lazy(() => import('./Table').then((m) => ({ default: m.Table })));
import type { Lang, Text } from './lab';

import type { TableMode } from './parlor';
import { cloudLab, labConfigured, useLab } from './store';

type LabPage = 'explore' | 'play' | 'rounds' | 'case' | 'clues';
type LabRoute = { page: LabPage; id?: string };
type Route =
  | { page: 'hall'; id?: string }
  | { page: 'choose'; game: GameId }
  | LabRoute
  | { page: 'lobby' }
  | { page: 'table'; mode: TableMode };

const LANG_KEY = 'ai-casino:lang';

const nav: { page: LabPage; label: Text }[] = [
  { page: 'play', label: { en: 'Play', zh: '挑战' } },
  { page: 'explore', label: { en: 'Explore', zh: '探索' } },
  { page: 'rounds', label: { en: 'My rounds', zh: '我的回合' } },
];

function readRoute(): Route {
  const [page, ...rest] = window.location.hash.slice(1).split('/');
  let id: string | undefined;
  try {
    id = decodeURIComponent(rest.join('/')) || undefined;
  } catch {
    // A malformed link falls through without an id.
  }
  if (page === 'hall') return { page, id };
  if (page === 'table') {
    const room = parseGame(id ?? '');
    if (room) return room;
    if (id === 'derby' || id === 'undercover') return { page, mode: id };
    if (id === 'race') return { page, mode: 'race' };
    const table = tables.find((t) => t.mode === id);
    if (table) return { page, mode: table.mode };
  }
  if (page === 'case') return id ? { page, id } : { page: 'explore' };
  if (page === 'play' || page === 'clues') return { page, id };
  if (page === 'explore' || page === 'rounds') return { page };
  return { page: 'lobby' };
}

function readLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === 'zh' ? 'zh' : 'en';
  } catch {
    return 'en';
  }
}

function routeTitle(route: Route, lang: Lang): string {
  if (route.page === 'hall') return lang === 'zh' ? '名人堂 | AI Casino' : 'Hall of Fame | AI Casino';
  if (route.page === 'clues')
    return lang === 'zh' ? '谁是卧底 · 投票复盘 | AI Casino' : 'Undercover · Vote Lab | AI Casino';
  if (route.page === 'lobby') return 'AI Casino';
  if (route.page === 'table' && isArcade(route.mode)) return arcadeTitle(route.mode)[lang] + ' | AI Casino';
  const game = route.page === 'choose' ? route.game : route.page === 'table' ? gameFor(route.mode) : undefined;
  if (game) return games[game][lang] + ' | AI Casino';
  const label =
    route.page === 'table'
      ? tables.find((t) => t.mode === route.mode)?.name
      : route.page === 'choose'
        ? games[route.game]
        : nav.find((n) => n.page === (route.page === 'case' ? 'explore' : route.page))?.label;
  return label ? `${label[lang]} | AI Casino` : 'AI Casino';
}

function Hero({ lang }: { lang: Lang }) {
  const zh = lang === 'zh';
  return (
    <section className="lab-hero">
      <div>
        <h1>{zh ? '赌场实验室' : 'Casino Lab'}</h1>
        <p>{zh ? '研究实战战绩，再选下一局的对手。' : 'Scout your opponents before the next hand.'}</p>
        <a className="btn primary" href="#hall">
          {sparkle}
          {zh ? '查看名人堂' : 'Hall of Fame'}
          {sparkle}
        </a>
      </div>
    </section>
  );
}

// Only the Lab opens the Convex store, so the game routes work without a connection.
function Lab({ lang, toggle, route }: { lang: Lang; toggle: () => void; route: LabRoute }) {
  const lab = useLab();
  const main = useRef<HTMLElement>(null);
  const zh = lang === 'zh';
  const active = route.page === 'clues' ? 'play' : route.page === 'case' ? 'explore' : route.page;

  useEffect(() => {
    const onHash = () => main.current?.focus({ preventScroll: true });
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const switchUrl = new URL(window.location.href);
  if (cloudLab) switchUrl.searchParams.set('lab', 'local');
  else switchUrl.searchParams.delete('lab');
  // A private sample ID may not exist in the other history.
  switchUrl.hash = active;
  const service = !cloudLab
    ? zh
      ? '记录保存在此浏览器'
      : 'Records saved in this browser'
    : lab.online
      ? zh
        ? '已连接 Convex'
        : 'Convex connected'
      : lab.ready || lab.error
        ? zh ? 'Convex 暂不可用' : 'Convex unavailable'
        : zh ? '正在连接 Convex' : 'Connecting to Convex';
  const props = { lang, lab, id: route.id };

  return (
    <div className="lab">
      <header className="lab-hud">
        <a className="lab-brand" href="#lobby">
          <Frame tone="plum" />
          {botIcon}
          AI Casino
        </a>
        <nav aria-label={zh ? '主导航' : 'Main'}>
          <a href="#lobby">{zh ? '大厅' : 'Lobby'}</a>
          {nav.map(({ page, label }) => (
            <a key={page} href={`#${page}`} aria-current={active === page ? 'page' : undefined}>
              {label[lang]}
            </a>
          ))}
          <a href="#hall">{zh ? '名人堂' : 'Hall of Fame'}</a>
        </nav>
        <button
          className="lab-lang"
          type="button"
          onClick={toggle}
          aria-label={zh ? 'Switch to English' : '切换到中文'}
        >
          <Frame tone="plum" />
          <span lang={zh ? 'en' : 'zh-CN'}>{zh ? 'EN' : '中文'}</span>
        </button>
        <a className="lab-points" href="#rounds">
          <Frame tone="night" />
          {flaskIcon}
          <span>
            <small>{zh ? '实验室积分' : 'Lab points'}</small>
            {(1000 + lab.balance).toLocaleString('en-US')}
          </span>
        </a>
      </header>
      <main className="lab-main" ref={main} tabIndex={-1}>
        {labConfigured && route.page !== 'clues' && (
          <aside className="lab-storage">
            <span>
              {cloudLab
                ? zh
                  ? '新预测和导入的样本会保存到 Convex，按浏览器区分。请先移除敏感信息。'
                  : 'Convex stores new predictions and imports for this browser. Remove sensitive data before importing.'
                : zh
                  ? '仅保存在此浏览器。切回 Convex 不会上传本地记录。'
                  : 'Records stay in this browser. Switching back to Convex never uploads them.'}
            </span>
            <a href={switchUrl.href}>
              {cloudLab ? (zh ? '查看本地记录' : 'Use browser-only history') : (zh ? '切回 Convex' : 'Use Convex')}
            </a>
          </aside>
        )}
        {lab.error && (
          <p className="notice" role="alert">
            {explain(lab.error)[lang]}
          </p>
        )}
        {route.page === 'explore' && <Hero lang={lang} />}
        {!lab.ready && route.page !== 'clues' ? lab.error ? null : (
          <p className="loading" role="status">
            {zh ? '正在载入记录…' : 'Loading records…'}
          </p>
        ) : (
          <>
            {route.page === 'explore' && <Explore {...props} />}
            {route.page === 'case' && (
              <Suspense
                fallback={
                  <p className="loading" role="status">
                    {zh ? '正在载入记录…' : 'Loading record…'}
                  </p>
                }
              >
                <CaseView key={route.id} {...props} />
              </Suspense>
            )}
            {route.page === 'play' && <Play key={route.id ?? ''} {...props} />}
            {route.page === 'clues' && (
              <Suspense
                fallback={
                  <p className="loading" role="status">
                    {zh ? '正在打开投票实验…' : 'Loading vote review…'}
                  </p>
                }
              >
                <ClueLab key={route.id ?? ''} {...props} />
              </Suspense>
            )}
            {route.page === 'rounds' && <Rounds {...props} />}
          </>
        )}
      </main>
      <footer className="lab-foot">
        <span className={(cloudLab ? lab.online : lab.ready) ? 'is-up' : undefined}>{service}</span>
        <span>
          {route.page === 'clues'
            ? zh
              ? '本局复盘只保存在当前标签页。'
              : 'Your game review stays in this tab.'
            : zh
              ? '标为演示的数据由程序合成。积分没有现金价值。'
              : 'Demo samples are synthetic. Points have no cash value.'}
        </span>
      </footer>
    </div>
  );
}

function App() {
  const [lang, setLang] = useState(readLang);
  const [route, setRoute] = useState(readRoute);
  const toggle = () => setLang((current) => (current === 'zh' ? 'en' : 'zh'));

  useEffect(() => {
    const onHash = (event: HashChangeEvent) => {
      const next = readRoute();
      setRoute(next);
      if (next.page !== 'hall' || new URL(event.oldURL).hash.split('/')[0] !== '#hall') window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    if (route.page === 'choose') rememberTable(route.game);
    if (route.page === 'table') rememberTable(route.mode);
    document.title = routeTitle(route, lang);
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // Without storage the choice lasts for this visit.
    }
  }, [lang, route]);

  if (route.page === 'choose') return <Lobby key={route.game} choice={route.game} lang={lang} toggle={toggle} />;
  if (route.page === 'hall')
    return (
      <Suspense fallback={<main aria-busy="true" />}>
        <HallOfFame lang={lang} id={route.id} toggle={toggle} />
      </Suspense>
    );
  if (route.page === 'lobby') return <Lobby lang={lang} toggle={toggle} />;
  if (route.page === 'table')
    return (
      <>
        <TrialMeter mode={route.mode} lang={lang} />
        <GamePage route={route} lang={lang} toggle={toggle} />
      </>
    );
  return <Lab lang={lang} toggle={toggle} route={route} />;
}

function GamePage({
  route,
  lang,
  toggle,
}: {
  route: Extract<Route, { page: 'table' }>;
  lang: Lang;
  toggle: () => void;
}) {
  if (isArcade(route.mode))
    return (
      <Suspense fallback={<main className="pt" aria-busy="true" />}>
        <Arcade mode={route.mode} key={route.mode} lang={lang} toggle={toggle} />
      </Suspense>
    );
  if (route.mode === 'dice' || route.mode === 'diceRace' || route.mode === 'flower' || route.mode === 'flowerRace')
    return (
      <Suspense fallback={<main className="pt" aria-busy="true" />}>
        <ClubTable
          key={route.mode}
          kind={route.mode.startsWith('dice') ? 'dice' : 'flower'}
          watch={route.mode.endsWith('Race')}
          lang={lang}
          toggle={toggle}
        />
      </Suspense>
    );
  if (route.mode === 'holdem' || route.mode === 'pokerRace')
    return <HoldemTable key={route.mode} watch={route.mode === 'pokerRace'} lang={lang} toggle={toggle} />;
  if (route.mode === 'race')
    return (
      <Suspense fallback={<main className="pt" aria-busy="true" />}>
        <RaceTable lang={lang} toggle={toggle} />
      </Suspense>
    );
  if (route.mode === 'blackjack') return <BlackjackTable lang={lang} toggle={toggle} />;
  return (
    <Suspense fallback={<main className="pt" aria-busy="true" />}>
      <Table key={route.mode} lang={lang} toggle={toggle} mode={route.mode} />
    </Suspense>
  );
}

// Only expose validated route names. In particular, the hash can include a Lab import or model ID.
startMonitoring(() => {
  const route = readRoute();
  if (route.page === 'table') return route.mode;
  if (route.page === 'choose') return 'choose.' + route.game;
  return route.page;
});

class CasinoBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    reportProblem('render', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const zh = readLang() === 'zh';
    return (
      <main className="lab">
        <section className="lab-main" role="alert">
          <h1>{zh ? '游戏暂时中断' : 'Game interrupted'}</h1>
          <p>{zh ? '可以重新加载当前页面，或回到大厅。' : 'Reload this page or return to the casino lobby.'}</p>
          <button className="btn primary" onClick={() => window.location.reload()}>
            {zh ? '重新加载' : 'Reload'}
          </button>{' '}
          <button
            className="btn"
            onClick={() => {
              window.location.hash = 'lobby';
              this.setState({ failed: false });
            }}
          >
            {zh ? '返回大厅' : 'Back to lobby'}
          </button>
        </section>
      </main>
    );
  }
}

// Only tabs with past races need the question bank before visiting the Derby.
try {
  if (Object.keys(sessionStorage).some((key) => key.startsWith('casino:hedra-derby:'))) {
    void import('./hedraDerby')
      .then(({ restoreDerbyRecords }) => restoreDerbyRecords())
      .catch(() => {
        /* A later reload can retry. */
      });
  }
} catch {
  /* Tab storage may be disabled. */
}
createRoot(document.getElementById('root')!, {
  onRecoverableError: (error) => reportProblem('react-recovery', error),
}).render(
  <StrictMode>
    <CasinoBoundary>
      <App />
    </CasinoBoundary>
  </StrictMode>,
);
