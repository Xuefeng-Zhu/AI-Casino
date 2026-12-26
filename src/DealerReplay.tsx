import { advise, done, resolve, value, visible } from './blackjack';
import type { Card, Deal, Move } from './blackjack';
import type { Lang, Text } from './lab';

const NAMES: Record<Move, Text> = {
  hit: { en: 'Hit', zh: '要牌' },
  stand: { en: 'Stand', zh: '停牌' },
  double: { en: 'Double', zh: '加倍' },
};
const SUITS: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const CELL = { padding: '.3em .25em', borderBottom: '2px solid', textAlign: 'right' } as const;
const LEFT = { ...CELL, textAlign: 'left' } as const;
const TAG = { display: 'inline-block', padding: '0 .3em', border: '2px solid var(--ink)', fontSize: '.85em' };

const face = (card: Card) => `${card.slice(0, -1)}${SUITS[card.slice(-1)]}\uFE0E`; // keeps suits from turning into emoji
const signed = (n: number, digits = Number.isInteger(n) ? 0 : 1) => {
  const size = Math.abs(n).toFixed(digits);
  return Number(size) === 0 ? '0' : `${n > 0 ? '+' : '−'}${size}`;
};

/** Compares every move at the first split from the AI, or at the first decision if there was none. Null means no decision. */
export function whatIf(deal: Deal, moves: Move[], allowDouble: boolean, stake: number) {
  if (done(deal, [])) return null;
  const up = deal.dealer[0];
  const advice = (line: Move[]) => advise(visible(deal, line), up, allowDouble);
  const split = moves.findIndex((move, i) => {
    const before = moves.slice(0, i);
    return !done(deal, before) && advice(before).move !== move;
  });
  const before = moves.slice(0, Math.max(split, 0));
  const { move: ai, ev } = advice(before);
  const rows = (Object.keys(ev) as Move[]).map((move) => {
    const line = [...before, move];
    while (!done(deal, line)) line.push(advice(line).move);
    return { move, expected: ev[move]! * stake, actual: resolve(deal, line).net * stake };
  });
  return { agreed: split < 0, step: before.length + 1, cards: visible(deal, before), up, player: moves[before.length], ai, rows };
}

/** Goes inside a .pt-dialog that has its own title. Renders nothing until the hand is over. */
export function DealerReplay({ deal, moves, allowDouble, stake, lang }: {
  deal: Deal; moves: Move[]; allowDouble: boolean; stake: number; lang: Lang;
}) {
  if (!done(deal, moves)) return null;
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const replay = whatIf(deal, moves, allowDouble, stake);

  if (!replay) {
    const [own, house] = [deal.lane, deal.dealer].map((cards) => value(cards.slice(0, 2)).natural);
    const who = own && house ? t('You and the dealer both', '你和庄家都')
      : own ? t('You', '你') : t('The dealer', '庄家');
    return (
      <p>
        {t(`${who} had a natural: 21 with the first two cards. The hand ended before any choice.`,
          `${who}拿到天成 21 点（前两张牌即 21 点）。本局无需选择，直接结束。`)}<br />
        <strong>{t('Your result', '你的结果')} {signed(resolve(deal, []).net * stake)}</strong>
      </p>
    );
  }

  const { agreed, step, cards, up, player, ai, rows } = replay;
  return (
    <>
      <p>
        <strong>
          {agreed
            ? t('Your hand matched EV Bot. First choice below.', '你的打法与本地策略 AI 一致。以下是第一步。')
            : t(`You and EV Bot first differed at choice ${step}.`, `你和本地策略 AI 在第 ${step} 步首次出现分歧。`)}
        </strong><br />
        {t('Hand', '手牌')} {cards.map(face).join(' ')} ({value(cards).total})<br />
        {t('Dealer shows', '庄家明牌')} {face(up)}
      </p>
      <table style={{ width: '100%', margin: '0 0 1em', borderCollapse: 'collapse' }}>
        <caption style={{ textAlign: 'left' }}>{t(`Chips at stake ${stake}`, `筹码（下注 ${stake}）`)}</caption>
        <thead>
          <tr>
            <th scope="col" style={LEFT}>{t('Move', '选择')}</th>
            <th scope="col" style={CELL}>{t('Expected', '预期')}</th>
            <th scope="col" style={CELL}>{t('This deal', '本局')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ move, expected, actual }) => (
            <tr key={move}>
              <th scope="row" style={LEFT}>
                {NAMES[move][lang]}
                {move === player && <>{' '}<span style={{ ...TAG, background: 'var(--ink)', color: 'var(--cream)' }}>{t('You', '你')}</span></>}
                {move === ai && <>{' '}<span style={TAG}>EV</span></>}
              </th>
              <td style={CELL}>{signed(expected, 1)}</td>
              <td style={CELL}>{signed(actual)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ fontSize: '.85em' }}>
        <strong>{t('Expected', '预期')}</strong>{t(
          ': the long-run average for that move, with best play after it. It uses only the cards shown above, treats new cards as drawn from an endless deck, and is rounded.',
          '：选择该动作、之后按最佳打法的长期平均值。只依据上方可见的牌，假设牌堆无限，数值已四舍五入。',
        )}<br />
        <strong>{t('This deal', '本局')}</strong>{t(
          ': the result with the real cards if EV Bot made every later choice. Your own later moves are not used, so your actual result may differ.',
          '：选择该动作后，余下选择都由本地策略 AI 完成，按本局真实牌序结算。不采用你后来的选择，因此可能与你的实际结果不同。',
        )}
      </p>
    </>
  );
}
