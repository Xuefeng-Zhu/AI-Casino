import './neonSeats.css';
import { useRef } from 'react';
import { advise, done } from './blackjack';
import type { Deal, Move } from './blackjack';
import type { Lang, Text } from './lab';
import data from './neonHands.json';

const MOVES: Move[] = ['hit', 'stand', 'double'];
const NAMES: Record<Move, Text> = {
  hit: { en: 'Hit', zh: '要牌' },
  stand: { en: 'Stand', zh: '停牌' },
  double: { en: 'Double', zh: '加倍' },
};

const models: { name: string; short: string }[] = data.models;
const hands: (Deal & { moves: string[][] })[] = data.hands;

// A natural ends the hand before anyone chooses, so it has no opening to compare.
const openings = hands.filter((hand) => !done(hand, []));
const botFirst = openings.map(({ lane, dealer }) => advise(lane.slice(0, 2), dealer[0], true).move);

const summarize = (name: Text, index: number, first: Move[]) => ({
  name,
  index,
  counts: MOVES.map((move) => ({ move, count: first.filter((m) => m === move).length })),
  matches: first.filter((move, i) => move === data.hands[i].best).length,
});
const seats = [
  ...models.map(({ name }, index) =>
    summarize(
      { en: name, zh: name },
      index,
      openings.map(({ moves }) => moves[index][0] as Move),
    ),
  ),
  summarize({ en: 'EV Bot', zh: '策略 AI' }, -1, botFirst),
];

/** Opponent picker. The parent opens it with showModal() between hands. Index -1 is the local EV Bot. */
export function NeonSeats({
  lang,
  selected,
  onSelect,
}: {
  lang: Lang;
  selected: number;
  onSelect: (index: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const total = openings.length;

  return (
    <dialog className="pt-dialog neon-seats" id="neon-seats" ref={dialog} aria-labelledby="neon-seats-title">
      <button
        className="bj-close"
        type="button"
        aria-label={t('Close', '关闭')}
        onClick={() => dialog.current?.close()}
      >
        ×
      </button>
      <h2 id="neon-seats-title">{t('Pick your rival', '选择对手')}</h2>
      <p>
        {t(
          `First moves on the same ${total} hands. Tap to play against it.`,
          `同样的 ${total} 手牌，比较第一步。点选对手开始对战。`,
        )}
      </p>
      <div className="ns-list" role="group" aria-labelledby="neon-seats-title">
        {seats.map(({ name, index, counts, matches }) => (
          <button
            key={index}
            className="ns-seat"
            type="button"
            aria-pressed={selected === index}
            onClick={() => {
              onSelect(index);
              dialog.current?.close();
            }}
          >
            <span className="ns-name">
              <strong>{name[lang]}</strong> {selected === index && <em>{t('Current', '当前')}</em>}
            </span>{' '}
            <span className="ns-counts">
              {counts.map(({ move, count }) => (
                <span key={move} className={move}>
                  {NAMES[move][lang]} {count}{' '}
                </span>
              ))}
            </span>{' '}
            <small>
              {t(`Single-deck best opening: ${matches} of ${total}`, `首步符合单副牌最优策略 ${matches}/${total}`)}
            </small>
          </button>
        ))}
      </div>
      <p className="ns-note">
        {t(
          'Models: real decisions recorded with Neon on the same curated hands. They replay in your browser, with no live calls, and repeat after a full cycle. This is not a general ranking.',
          '模型：通过 Neon 录制的真实决策，使用同一组精选牌局。在你的浏览器中回放，不会实时调用模型，全部打完后循环。这不代表模型的总体排名。',
        )}
        <br />
        {t('EV Bot: plays fresh random hands.', '策略 AI：每手都是全新的随机牌。')}
      </p>
    </dialog>
  );
}
