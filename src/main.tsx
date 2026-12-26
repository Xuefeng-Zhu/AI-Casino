import { isArcade, arcadeTitle, parseGame, games, gameFor, type GameId } from './games';
import { lazy, Suspense } from 'react';
const Arcade = lazy(() => import('./Arcade'));
const ClubTable = lazy(() => import('./ClubTable').then((m) => ({ default: m.ClubTable })));
import { HoldemTable } from './HoldemTable';
import './style.css';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight, Globe } from 'lucide-react';
const RaceTable = lazy(() => import('./RaceTable').then((m) => ({ default: m.RaceTable })));
import { BlackjackTable } from './BlackjackTable';
import { CaseView } from './CaseView';
import { Explore } from './Explore';
import { Lobby, tables, rememberTable } from './Lobby';
import { Play, Rounds } from './Play';
import { Table } from './Table';
import type { Lang, Text } from './lab';

import type { TableMode } from './parlor';
import { useLab } from './store';

type LabPage = 'explore' | 'play' | 'rounds' | 'case';
type LabRoute = { page: LabPage; id?: string };
type Route = { page: 'choose'; game: GameId } | LabRoute | { page: 'lobby' } | { page: 'table'; mode: TableMode };

const LANG_KEY = 'ai-casino:lang';
const hosted = Boolean(import.meta.env.VITE_CONVEX_URL);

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
  if (page === 'table') {
    const room = parseGame(id ?? '');
    if (room) return room;
    if (id === 'derby' || id === 'undercover') return { page, mode: id };
    if (id === 'race') return { page, mode: 'race' };
    const table = tables.find((t) => t.mode === id);
    if (table) return { page, mode: table.mode };
  }
  if (page === 'case') return id ? { page, id } : { page: 'explore' };
  if (page === 'play') return { page, id };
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

function Spade() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <path
        fill="currentColor"
        d="M16 1C12 8 3 12 3 19.500a6.300 6.300 0 0 0 11 4.200C14 27 12.500 29 10 31h12c-2.500-2-4-4-4-7.300a6.300 6.300 0 0 0 11-4.200C29 12 20 8 16 1Z"
      />
    </svg>
  );
}

function Hero({ lang }: { lang: Lang }) {
  const zh = lang === 'zh';
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1>{zh ? '失误探索馆' : 'Failure Explorer'}</h1>
        <p>{zh ? '看看哪些细微改动会难倒模型。' : 'See which small changes trip up a model.'}</p>
        <a className="hero-cta" href="#play">
          {zh ? '开始挑战' : 'Play a challenge'} <ArrowUpRight size={20} aria-hidden="true" />
        </a>
      </div>
      <img src="/dealer.png" alt="" />
    </section>
  );
}

// Only the Lab opens the Convex store, so the game routes work without a connection.
function Lab({ lang, toggle, route }: { lang: Lang; toggle: () => void; route: LabRoute }) {
  const lab = useLab();
  const main = useRef<HTMLElement>(null);
  const zh = lang === 'zh';
  const active = route.page === 'case' ? 'explore' : route.page;

  useEffect(() => {
    const onHash = () => main.current?.focus({ preventScroll: true });
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const service = !hosted
    ? zh
      ? '本地模式：记录保存在此浏览器'
      : 'Local mode: records stay in this browser'
    : lab.online
      ? zh
        ? '已连接 Convex'
        : 'Convex connected'
      : zh
        ? '正在连接 Convex'
        : 'Connecting to Convex';
  const props = { lang, lab, id: route.id };

  return (
    <>
      <header className="top">
        <div className="top-in">
          <a className="brand" href="#lobby">
            <Spade />
            AI Casino
          </a>
          <nav aria-label={zh ? '主导航' : 'Main'} style={{ gap: 'clamp(14px, 3vw, 38px)' }}>
            <a href="#lobby">{zh ? '大厅' : 'Lobby'}</a>
            {nav.map(({ page, label }) => (
              <a key={page} href={`#${page}`} aria-current={active === page ? 'page' : undefined}>
                {label[lang]}
              </a>
            ))}
          </nav>
          <button className="lang" type="button" onClick={toggle} aria-label={zh ? 'Switch to English' : '切换到中文'}>
            <Globe size={20} aria-hidden="true" /> {zh ? '中文' : 'EN'}
          </button>
          <div className="balance">
            <span style={{ display: 'grid', lineHeight: 1.15 }}>
              <small style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{zh ? '实验室积分' : 'Lab points'}</small>
              {(1000 + lab.balance).toLocaleString('en-US')}
            </span>
          </div>
        </div>
      </header>
      <main className="wrap" ref={main} tabIndex={-1}>
        {lab.error && (
          <p className="notice" role="alert">
            {lab.error}
          </p>
        )}
        {route.page === 'explore' && <Hero lang={lang} />}
        {!lab.ready && !lab.error ? (
          <p className="loading" role="status">
            {zh ? '正在载入记录…' : 'Loading records…'}
          </p>
        ) : (
          <>
            {route.page === 'explore' && <Explore {...props} />}
            {route.page === 'case' && <CaseView key={route.id} {...props} />}
            {route.page === 'play' && <Play key={route.id ?? ''} {...props} />}
            {route.page === 'rounds' && <Rounds {...props} />}
          </>
        )}
      </main>
      <footer className="foot">
        <span className={!hosted || lab.online ? 'is-up' : undefined}>{service}</span>
        <span>
          {zh
            ? '演示数据为合成数据，并非真实模型结果。实验室积分没有现金价值。'
            : 'Demo data is synthetic, not real model results. Lab points have no cash value.'}
        </span>
      </footer>
    </>
  );
}

function App() {
  const [lang, setLang] = useState(readLang);
  const [route, setRoute] = useState(readRoute);
  const toggle = () => setLang((current) => (current === 'zh' ? 'en' : 'zh'));

  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute());
      window.scrollTo(0, 0);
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
  if (route.page === 'lobby') return <Lobby lang={lang} toggle={toggle} />;
  if (route.page === 'table') {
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
    return <Table key={route.mode} lang={lang} toggle={toggle} mode={route.mode} />;
  }
  return <Lab lang={lang} toggle={toggle} route={route} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
