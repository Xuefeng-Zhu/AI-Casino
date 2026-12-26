import { hedraEnabled } from './hedraGames';
import { botIcon, flaskIcon, Frame, pixels, sparkle, sprite, spyIcon } from './CasinoArt';
import { specials, isArcade, games, gameFor, type GameId } from './games';
import './lobby.css';
import { HedraAccess } from './HedraAccess';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, ReactNode, TouchEvent } from 'react';
import type { Lang, Text } from './lab';
import { usePurse } from './parlor';
import type { Mode, Ticket } from './parlor';

const SOUND_KEY = 'ai-casino:sound';
const LOW_CHIPS = 10;
const LOG_LIMIT = 30;

export const tables: { mode: Mode; name: Text }[] = [
  { mode: 'trap', name: { en: 'Trap the AI', zh: '难倒 AI' } },
  { mode: 'showdown', name: { en: 'Model Showdown', zh: '模型对决' } },
  { mode: 'blind', name: { en: 'Blind Bet', zh: '盲猜' } },
];

const chipIcon = sprite([
  '...KKKKKKKK...',
  '.KKRRWWWWRRKK.',
  'KRRWWRRRRWWRRK',
  'KWWRRRRRRRRWWK',
  'KRRWWRRRRWWRRK',
  'KKKRRWWWWRRKKK',
  'KMRKKKKKKKKRMK',
  'KWWMMRRRRMMWWK',
  'KKKMMWWWWMMKKK',
  'KMRKKKKKKKKRMK',
  'KWWMMRRRRMMWWK',
  '.KKMMWWWWMMKK.',
  '...KKKKKKKK...',
]);

const trophyIcon = sprite([
  '...KYYYYYYYYK...',
  '.KKKYWGGGGGOKKK.',
  'KOOGYWGGGGGOGGOK',
  'KG.KYWGGGGGOK.GK',
  '.KGKYGGYGGGOKGK.',
  '..KOKGYGGGOKOK..',
  '...KKGYGGGOKK...',
  '.....KGGGOK.....',
  '......KGOK......',
  '......KGOK......',
  '.....KYGGOK.....',
  '....KKKKKKKK....',
  '...KOOGYYYOOK...',
  '...KNNNNNNNNK...',
  '...KKKKKKKKKK...',
]);

const cardsIcon = sprite([
  '.KKKKKKKK.......',
  'KWWWWWWKKKKKKKK.',
  'KWRWRWKWWWWWWWWK',
  'KWRRRWKWWWKKWWWK',
  'KWRRRWKWWKKKKWWK',
  'KWWRWWKWKKKKKKWK',
  'KWWWWWKWKKKKKKWK',
  'KWWWWWKWKWKKWKWK',
  'KWWWWWKWWWKKWWWK',
  'KSWWWWKWWKKKKWWK',
  '.KKKKKKWWWWWWWWK',
  '......KSSSSSSSSK',
  '.......KKKKKKKK.',
]);

const pointer = sprite([
  '....KKKKK....',
  '....KYGOK....',
  '....KYGOK....',
  '....KYGOK....',
  'KKKKKYGOKKKKK',
  'KYYYYYGOOOOOK',
  '.KYYYGGOOOOK.',
  '..KYYGGOOOK..',
  '...KYGGOOK...',
  '....KGGOK....',
  '.....KOK.....',
  '......K......',
]);

const laurel = sprite([
  '......GG.',
  '..GG.GO..',
  '.GGOGO...',
  '..GOG.GG.',
  'GG.G.GGO.',
  'GGOG.GO..',
  '.GOGG....',
  '...GO.GG.',
  '.GGGOGGO.',
  '..GOGGO..',
  '....OGGG.',
  '......OOG',
]);

const chevron = sprite([
  '......YY',
  '....YYGG',
  '..YYGGGG',
  'YYGGGGGG',
  'OOGGGGGG',
  '..OOGGGG',
  '....OOGG',
  '......OO',
]);

const soundOn = sprite([
  '....Y...Y...',
  '...YY....Y..',
  'YYYYY.Y..Y..',
  'YYYYY..Y.Y..',
  'YYYYY..Y.Y..',
  'YYYYY.Y..Y..',
  '...YY....Y..',
  '....Y...Y...',
]);

const soundOff = sprite([
  '....Y.......',
  '...YY.......',
  'YYYYY.R...R.',
  'YYYYY..R.R..',
  'YYYYY...R...',
  'YYYYY..R.R..',
  '...YY.R...R.',
  '....Y.......',
]);

const botBody = [
  '...........GG...........',
  '..........GYOG..........',
  '..........GOOG..........',
  '...........KK...........',
  '...........DK...........',
  '......KKKKKKKKKKKK......',
  '.....KWWWWWWWWWWWSK.....',
  '....KWWWWWWWWWWWWSSK....',
  '..KKKWWWWWWWWWWWWSSKKK..',
  '.KTCKWWWKKKKKKWWWSSKTCK.',
  '.KTCKWWWKDDDDKWWWSSKTCK.',
  '.KTCKWWWKKKKKKWWWSSKTCK.',
  '..KKKWWWWWWWWWWWSSSKKK..',
  '....KSWWWWWWWWWSSSDK....',
  '.....KDSSSSSSSSSSDK.....',
  '......KKKKKKKKKKKK......',
  '.........KDDDDK.........',
  '....KKKKKKKKKKKKKKKK....',
  '..KKWWWWWWWWWWWWWSSKKK..',
  '.KWSKWWWWEEEEWWWWSSKWSK.',
  '.KWSKWWWEFYYFEWWWSSKWSK.',
  '.KWSKWWWEYFFYEWWWSSKWSK.',
  '.KWSKWWWEFYYFEWWWSSKWSK.',
  '.KWSKWWWWEEEEWWWWSSKWSK.',
  '.KDDKSWWWWWWWWWWSSSKDDK.',
  '..KKKGGGGGGGGGGGGOOKKK..',
  '....KDSSSSSSSSSSSSDK....',
  '....KKKKKKKKKKKKKKKK....',
];

const botLegs = {
  stand: [
    '......KSDK....KSDK......',
    '......KSDK....KSDK......',
    '.....KNNNK....KNNNK.....',
    '....KNNNNK....KNNNNK....',
    '....KKKKKK....KKKKKK....',
  ],
  left: [
    '......KSDK....KSDK......',
    '.....KNNNK....KSDK......',
    '....KNNNNK....KNNNK.....',
    '....KKKKKK....KNNNNK....',
    '..............KKKKKK....',
  ],
  right: [
    '......KSDK....KSDK......',
    '......KSDK....KNNNK.....',
    '.....KNNNK....KNNNNK....',
    '....KNNNNK....KKKKKK....',
    '....KKKKKK..............',
  ],
};

const avatar = (
  <svg className="lobby-sprite" viewBox="0 0 24 33" shapeRendering="crispEdges" aria-hidden="true">
    <g className="lobby-legs is-stand">{pixels(botLegs.stand, 28)}</g>
    <g className="lobby-legs is-left">{pixels(botLegs.left, 28)}</g>
    <g className="lobby-legs is-right">{pixels(botLegs.right, 28)}</g>
    <g className="lobby-torso">{pixels(botBody)}</g>
  </svg>
);

// [x %, y %, seconds, delay]
const motes = [
  [6, 58, 9, 0],
  [13, 34, 11, 3],
  [19, 72, 8, 5],
  [27, 46, 12, 1],
  [34, 66, 10, 6],
  [41, 28, 9, 2],
  [47, 54, 13, 4],
  [55, 70, 8, 1],
  [61, 38, 11, 7],
  [68, 60, 9, 3],
  [74, 30, 12, 5],
  [82, 68, 10, 0],
  [89, 44, 8, 6],
  [95, 62, 11, 2],
].map(([x, y, time, delay]) => (
  <i
    key={x}
    style={
      {
        left: `${x}%`,
        top: `${y}%`,
        animationDuration: `${time}s`,
        animationDelay: `-${delay}s`,
      } as CSSProperties
    }
  />
));

/* Original synthesized blips. */
let audio: AudioContext | undefined;

function chirp(notes: number[]) {
  try {
    const ctx = (audio ??= new AudioContext());
    void ctx.resume();
    notes.forEach((frequency, i) => {
      const at = ctx.currentTime + i * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.035, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.11);
    });
  } catch {
    // The lobby works without audio.
  }
}

function readSound(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

function Sheet({
  title,
  close,
  onClose,
  children,
}: {
  title: string;
  close: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  // Closing through the dialog returns focus to the button that opened it.
  const dismiss = () => ref.current?.close();
  const onBackdrop = (event: MouseEvent) => {
    if (event.target === event.currentTarget) dismiss();
  };
  return (
    <dialog
      className="lobby-dialog"
      ref={ref}
      aria-labelledby="lobby-sheet-title"
      onClose={onClose}
      onClick={onBackdrop}
    >
      <div className="lobby-sheet">
        <Frame tone="plum" />
        <header>
          <h2 id="lobby-sheet-title">{title}</h2>
          <button className="lobby-btn lobby-close" type="button" onClick={dismiss} aria-label={close}>
            <Frame tone="crimson" />
            <span aria-hidden="true">X</span>
          </button>
        </header>
        <div className="lobby-sheet-body" tabIndex={0} role="group" aria-labelledby="lobby-sheet-title">
          {children}
        </div>
      </div>
    </dialog>
  );
}

function Log({ lang, history }: { lang: Lang; history: Ticket[] }) {
  const zh = lang === 'zh';
  if (!history.length) return <p>{zh ? '还没有牌局。选一张桌子开始吧。' : 'No games yet. Pick a table to start.'}</p>;
  const recent = [...history].sort((a, b) => b.at - a.at).slice(0, LOG_LIMIT);
  return (
    <ol className="lobby-log">
      {recent.map(({ id, hand, pick, stake, delta, at }) => (
        <li key={id}>
          <div>
            <strong>{hand.title[lang]}</strong>
            {gameFor(hand.mode) || isArcade(hand.mode) ? (
              <>
                <span>
                  {hand.verdict[lang]} {hand.prompt[lang]}
                </span>
                <span>
                  {hand.left[lang]} · {hand.right[lang]}
                </span>
              </>
            ) : (
              <>
                <span>{tables.find((t) => t.mode === hand.mode)?.name[lang]}</span>
                <span>
                  {zh ? '选择：' : 'Pick: '}
                  {(pick === 0 ? hand.left : hand.right)[lang]}
                </span>
              </>
            )}
            <time dateTime={new Date(at).toISOString()}>
              {new Date(at).toLocaleString(zh ? 'zh-CN' : 'en-US', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>
          </div>
          <div className="lobby-log-sum">
            <b className={delta > 0 ? 'is-win' : delta < 0 ? 'is-loss' : undefined}>
              {delta > 0 ? '+' : ''}
              {delta.toLocaleString('en-US')}
            </b>
            <span>
              {zh ? '下注' : 'Stake'} {stake.toLocaleString('en-US')}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Help({ zh }: { zh: boolean }) {
  return (
    <>
      <ol className="lobby-steps">
        <li>{zh ? '选一张桌子，然后开始。' : 'Choose a table, then press Play.'}</li>
        <li>{zh ? '亲自上桌或选一位冠军，使用虚拟筹码。' : 'Play or back a champion with virtual chips.'}</li>
        <li>{zh ? '揭晓结果，结算筹码。' : 'See the result and settle your chips.'}</li>
      </ol>
      <p>
        {zh
          ? '默认盲选，每局打乱座位和代号，开局前可切明牌。只有 AI 赛马可根据战绩猜模型，猜中加 5 筹码，猜错或跳过不扣。其他桌在终局揭晓身份。'
          : 'Blind play shuffles seats and aliases. Switch to Open before the deal. Only AI Derby lets you guess the model from past results. A hit earns 5 chips. A miss or skip is free. Other tables reveal identities at the finish.'}
      </p>
      {hedraEnabled && (
        <p>
          {zh
            ? '在 Hedra 桌点「选模型」，最多选 6 款模型。参赛模型越多，付费请求越多。选模型免费，开局后锁定阵容。'
            : 'Choose Models at a Hedra table. Select up to six models. Larger fields make more paid requests. Selection is free. The lineup locks at the start.'}
        </p>
      )}
      <p>
        {zh
          ? '模型对决先看原题战绩，再押改题后谁答对更多。平局退注。选择「至少赢 2 题」后，必须净胜至少 2 题才能赢得双倍收益。'
          : 'In Showdown, compare original scores and back whoever gets more answers right after the edit. A tie refunds a standard pick. The double-profit bet requires a lead of at least two.'}
      </p>
      <p>
        {zh
          ? '难倒 AI 里，所有参赛模型都挑战两道题。押哪道题修改后总答对次数下滑更多，先赢两手者胜。每场可偷看一次。'
          : 'In Trap the AI, predict which edit causes a bigger drop in correct answers across the lineup. First to two wins. You can peek once per match.'}
      </p>
      <p>
        {zh
          ? '21 点：你和 AI 共用庄家，可选各自发牌或同牌对照，净收益更高者胜。筹码只按你自己的手牌结算，天生 21 点赔 3:2。'
          : 'Blackjack: choose separate or identical hands against the same dealer. The higher net result wins the duel. Your chips follow your own hand, and a natural blackjack pays 3:2.'}
      </p>
      <p>
        {zh
          ? '21 点押冠军：看各家的起手牌，选一家押它赢。每赢过一名对手净赚一份下注，须独赢，押中并列冠军或全部爆牌时退回筹码。'
          : 'Blackjack, Pick the Champ. Study the opening hands, then back a model. A solo win earns one stake per rival. A shared win for your pick or all seats busting returns your stake.'}
      </p>
      <p>
        {zh
          ? '德州扑克：亲自上桌对战最多六位对手，或押哪一家净收益最高。'
          : 'Play Texas Hold’em against up to six opponents or pick the top earner.'}
      </p>
      <p>
        {zh
          ? '三楼：吹牛骰开盅淘汰，炸金花可以闷牌、加注或指定对手比牌。'
          : 'On 3F, call a bluff in Liar’s Dice or play blind and challenge a rival in Zha Jin Hua.'}
      </p>
      <p>
        {zh
          ? '上下键换楼，左右键选桌，回车开始。'
          : 'Use up and down to change floors, left and right to choose a table, and Enter to play.'}
      </p>
      <p>
        {zh
          ? '单人游戏，虚拟筹码没有现金价值。实时对局由 Hedra 提供，开局和重试会消耗 API 预付额度。回放、本地练习和擂台演示不发起推理请求。'
          : 'Solo play with virtual chips and no cash value. Live games and retries use prepaid Hedra API credit. Replays, local practice and Arena demos use no inference credit.'}
      </p>
    </>
  );
}

// Returning from a table keeps the player where they left.
const entry = (mode: GameId) => ({ mode, name: games[mode] });
const floors = [
  [entry('blackjack'), entry('holdem')],
  [
    { mode: 'derby', name: specials.derby },
    { mode: 'arena', name: { en: 'Model Arena', zh: '模型擂台' } },
    entry('heist'),
  ],
  [entry('dice'), { mode: 'undercover', name: specials.undercover }, entry('flower')],
];
const FL_KEY = 'ai-casino:floor';
function savedFloor() {
  try {
    const f = Number(sessionStorage.getItem(FL_KEY));
    return f === 1 || f === 2 ? f : 0;
  } catch {
    return 0;
  }
}
let lastFloor = savedFloor();
const picks = [0, 0, 1];
function setLastFloor(f: number) {
  lastFloor = f;
  try {
    sessionStorage.setItem(FL_KEY, String(f));
  } catch {}
}
export function rememberTable(mode: string) {
  const target = tables.some((t) => t.mode === mode) ? 'arena' : (gameFor(mode) ?? mode);
  const f = floors.findIndex((row) => row.some((t) => t.mode === target));
  if (f < 0) return;
  const i = floors[f].findIndex((t) => t.mode === target);
  if (i >= 0) {
    picks[f] = i;
    setLastFloor(f);
  }
}
export function Lobby({ lang, toggle, choice }: { lang: Lang; toggle: () => void; choice?: GameId }) {
  const { chips, history, refill } = usePurse();
  const initialFloor = choice ? floors.findIndex((row) => row.some((t) => t.mode === choice)) : lastFloor;
  const [floor, setFloor] = useState(initialFloor);
  const [pick, setPick] = useState(
    choice ? floors[initialFloor].findIndex((t) => t.mode === choice) : picks[lastFloor],
  );
  const options = floors[floor];
  const ride = (f: number) => {
    if (f === floor) return;
    setWalking(false);
    setLastFloor(f);
    setFloor(f);
    setPick(picks[f]);
    play(f > floor ? [440, 659, 880] : [880, 659, 440]);
  };
  const [walking, setWalking] = useState(false);
  const [sound, setSound] = useState(readSound);
  const [panel, setPanel] = useState<'log' | 'help' | 'arena' | null>(null);
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const zh = lang === 'zh';
  const mode = options[pick]?.mode ?? 'showdown';

  const play = (notes: number[]) => {
    if (sound) chirp(notes);
  };
  const move = (next: number) => {
    if (next === pick || !options[next]) return;
    picks[floor] = next;
    setPick(next);
    setWalking(true);
    play([330, 440]);
  };
  const open = (next: 'log' | 'help') => {
    play([520]);
    setPanel(next);
  };
  const flipSound = () => {
    const next = !sound;
    setSound(next);
    if (next) chirp([440, 660]);
    try {
      localStorage.setItem(SOUND_KEY, next ? 'on' : 'off');
    } catch {
      // Without storage the choice lasts for this visit.
    }
  };

  useEffect(() => {
    if (!walking) return;
    const timer = window.setTimeout(() => setWalking(false), 650);
    return () => window.clearTimeout(timer);
  }, [walking, pick]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (choice || panel || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        ride(Math.min(floors.length - 1, Math.max(0, floor + (event.key === 'ArrowUp' ? 1 : -1))));
        return;
      }
      const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
      const step = steps[event.key] ?? 0;
      if (step) {
        event.preventDefault();
        const next = Math.min(options.length - 1, Math.max(0, pick + step));
        move(next);
        radios.current[next]?.focus({ preventScroll: true });
      } else if (event.key === 'Enter' && !event.repeat) {
        const control = event.target instanceof Element ? event.target.closest('a, button') : null;
        // Other focused controls keep their own Enter behaviour.
        if (control && control.getAttribute('role') !== 'radio') return;
        event.preventDefault();
        play([440, 660, 880]);
        if (mode === 'arena') setPanel('arena');
        else window.location.hash = `table/${mode}`;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const onTouchStart = (event: TouchEvent) => {
    const point = event.touches.length === 1 ? event.touches[0] : undefined;
    touch.current = point ? { x: point.clientX, y: point.clientY } : null;
  };
  const onTouchEnd = (event: TouchEvent) => {
    const start = touch.current;
    const end = event.changedTouches[0];
    touch.current = null;
    if (!start || !end) return;
    const dx = end.clientX - start.x;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(end.clientY - start.y)) move(pick + (dx < 0 ? 1 : -1));
  };

  return (
    <main
      className={`lobby${walking ? ' is-walking' : ''}`}
      data-pick={pick}
      data-floor={floor + 1}
      lang={zh ? 'zh-CN' : 'en'}
    >
      <div key={floor} className="lobby-world" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="lobby-glow" aria-hidden="true" />
        <div className="lobby-motes" aria-hidden="true">
          {motes}
        </div>
        <div role="radiogroup" aria-label={zh ? '选择牌桌' : 'Choose a table'}>
          {options.map((table, i) => (
            <button
              key={table.mode}
              ref={(node) => {
                radios.current[i] = node;
              }}
              className={`lobby-table is-${table.mode}`}
              type="button"
              role="radio"
              aria-checked={i === pick}
              tabIndex={i === pick ? 0 : -1}
              onClick={() => move(i)}
            >
              {table.mode === 'undercover' && (
                <span aria-hidden="true" className="spy-guest">
                  {spyIcon}
                </span>
              )}
              <span className="lobby-plaque">
                <Frame tone={i === pick ? 'crimson' : 'green'} />
                <span className="lobby-laurel">{laurel}</span>
                <span className="lobby-name">{table.name[lang]}</span>
                <span className="lobby-laurel is-flipped">{laurel}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="lobby-pointer" aria-hidden="true">
          {pointer}
        </div>
        <div className="lobby-avatar" aria-hidden="true">
          {avatar}
        </div>
      </div>

      <h1 className="lobby-brand">
        <Frame tone="plum" />
        {botIcon}
        <span>AI Casino</span>
      </h1>

      <nav className="floors" aria-label={zh ? '选择楼层' : 'Choose a floor'}>
        {[
          ['1F', zh ? '经典牌桌' : 'Classic'],
          ['2F', zh ? 'AI 竞技厅' : 'AI Arena'],
          ['3F', zh ? '心理博弈' : 'Bluff Club'],
        ].map(([number, name], i) => (
          <button key={number} type="button" aria-pressed={floor === i} onClick={() => ride(i)}>
            <b>{number}</b> {name}
          </button>
        ))}
      </nav>
      <div className="lobby-hud">
        <button
          className="lobby-btn lobby-sound"
          type="button"
          onClick={flipSound}
          aria-pressed={sound}
          aria-label={zh ? '音效' : 'Sound effects'}
        >
          <Frame tone="plum" />
          {sound ? soundOn : soundOff}
        </button>
        <button
          className="lobby-btn lobby-lang"
          type="button"
          onClick={() => {
            play([520]);
            toggle();
          }}
          aria-label={zh ? 'Switch to English' : '切换到中文'}
        >
          <Frame tone="plum" />
          <span lang={zh ? 'en' : 'zh-CN'}>{zh ? 'EN' : '中文'}</span>
        </button>
        <button
          className="lobby-btn lobby-chips"
          type="button"
          onClick={() => open('log')}
          aria-haspopup="dialog"
          aria-label={
            zh
              ? `${chips.toLocaleString('en-US')} 筹码，打开牌局记录`
              : `${chips.toLocaleString('en-US')} chips, open game log`
          }
        >
          <Frame tone="night" />
          {chipIcon}
          <span>{chips.toLocaleString('en-US')}</span>
        </button>
      </div>

      <button
        className="lobby-btn lobby-step is-prev"
        type="button"
        disabled={pick === 0}
        onClick={() => move(pick - 1)}
        aria-label={zh ? '上一张桌子' : 'Previous table'}
      >
        <Frame tone="plum" />
        {chevron}
      </button>
      <button
        className="lobby-btn lobby-step is-next"
        type="button"
        disabled={pick === options.length - 1}
        onClick={() => move(pick + 1)}
        aria-label={zh ? '下一张桌子' : 'Next table'}
      >
        <Frame tone="plum" />
        {chevron}
      </button>

      <a
        className="lobby-btn lobby-play"
        href={mode === 'arena' ? '#lobby' : `#table/${mode}`}
        onClick={(event) => {
          play([440, 660, 880]);
          if (mode === 'arena') {
            event.preventDefault();
            setPanel('arena');
          }
        }}
      >
        <Frame tone="crimson" />
        {sparkle}
        <span>{zh ? '开始' : 'Play'}</span>
        {sparkle}
      </a>
      <div className="lobby-links">
        <a className="lobby-btn lobby-lab" href="#explore" onClick={() => play([520])}>
          <Frame tone="plum" />
          {flaskIcon}
          <span>{zh ? '实验室' : 'Lab'}</span>
        </a>
        <a className="lobby-btn lobby-hall" href="#hall" onClick={() => play([520, 660])}>
          <Frame tone="night" />
          {trophyIcon}
          <span>{zh ? '名人堂' : 'Hall of Fame'}</span>
        </a>
        <HedraAccess lang={lang} />
        <button
          className="lobby-btn lobby-help"
          aria-label={zh ? '帮助' : 'Help'}
          type="button"
          onClick={() => open('help')}
          aria-haspopup="dialog"
        >
          <Frame tone="plum" />
          <b aria-hidden="true">?</b>
          <span>{zh ? '帮助' : 'Help'}</span>
        </button>
      </div>

      {panel === 'arena' && (
        <Sheet title={zh ? '模型擂台' : 'Model Arena'} close={zh ? '关闭' : 'Close'} onClose={() => setPanel(null)}>
          <p className="mode-invite">
            {hedraEnabled
              ? zh
                ? 'Hedra 实时对决 · 可切换免费演示'
                : 'Hedra live · Free demos available'
              : zh
                ? '经典评测桌 · 模拟数据'
                : 'Classic challenges · demo data'}
          </p>
          <div className="mode-choice legacy-games">
            {tables.map((t, i) => (
              <a key={t.mode} href={'#table/' + t.mode}>
                <span>{[cardsIcon, botIcon, flaskIcon][i]}</span>
                <strong>{t.name[lang]}</strong>
                <small>
                  {
                    (zh
                      ? ['找出能难倒 AI 的改动', '看战绩，押哪家答得更好', '隐藏模型名，猜哪边得分更高']
                      : [
                          'Spot the tougher twist',
                          'Study form and back a model',
                          'Back the higher score with names hidden',
                        ])[i]
                  }
                </small>
              </a>
            ))}
          </div>
        </Sheet>
      )}
      {choice && (
        <Sheet
          title={games[choice][lang]}
          close={zh ? '关闭' : 'Close'}
          onClose={() => window.location.replace('#lobby')}
        >
          <p className="mode-invite">{zh ? '选择玩法' : 'Choose your mode'}</p>
          <div className="mode-choice">
            <a href={'#table/' + choice + '/play'}>
              <span aria-hidden="true">{botIcon}</span>
              <strong>{zh ? '亲自上桌' : 'Play'}</strong>
              <small>
                {choice === 'heist'
                  ? zh
                    ? '指挥小队，绕过守卫，带着钻石撤离'
                    : 'Guide your crew past guards and escape with the diamond.'
                  : choice === 'blackjack'
                    ? zh
                      ? '与 AI 共用庄家，比谁赢得多'
                      : 'Play against AI at the same dealer’s table.'
                    : choice === 'dice'
                      ? zh
                        ? '和 AI 轮流叫骰，抓住虚张声势的对手'
                        : 'Bid or challenge AI opponents.'
                      : choice === 'flower'
                        ? zh
                          ? '与 AI 闷牌、加注、比牌'
                          : 'Play blind, raise or duel AI opponents.'
                        : zh
                          ? '和 AI 对战，赢下底池'
                          : 'Take the pot against AI opponents.'}
              </small>
            </a>
            <a href={'#table/' + choice + '/champ'}>
              <span aria-hidden="true">
                {laurel}
                {sparkle}
                {laurel}
              </span>
              <strong>{zh ? '押冠军' : 'Pick the Champ'}</strong>
              <small>
                {choice === 'heist'
                  ? zh
                    ? '押哪款模型能最先带着钻石撤离。'
                    : 'Pick the first model to escape with the diamond.'
                  : zh
                    ? '押一款模型，观看同桌对决。'
                    : 'Back a model and watch them compete.'}
              </small>
            </a>
          </div>
        </Sheet>
      )}
      {panel === 'log' && (
        <Sheet title={zh ? '牌局记录' : 'Game log'} close={zh ? '关闭' : 'Close'} onClose={() => setPanel(null)}>
          {chips < LOW_CHIPS && (
            <button
              className="lobby-btn lobby-refill"
              type="button"
              onClick={() => {
                play([660, 880]);
                refill();
              }}
            >
              <Frame tone="green" />
              {chipIcon}
              <span>{zh ? '补充筹码' : 'Refill chips'}</span>
            </button>
          )}
          <Log lang={lang} history={history} />
        </Sheet>
      )}
      {panel === 'help' && (
        <Sheet title={zh ? '玩法' : 'How to play'} close={zh ? '关闭' : 'Close'} onClose={() => setPanel(null)}>
          <Help zh={zh} />
        </Sheet>
      )}
    </main>
  );
}
