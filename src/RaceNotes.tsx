import { advise, value, visible, type Move } from './blackjack';
import type { Lang } from './lab';
import type { Race } from './raceRules';
const moves: Move[] = ['hit', 'stand', 'double'];
function odds(race: Race, k: number, cards: string[]) {
  const { ev } = advise(cards, race.dealer[0], k === 0);
  return moves.flatMap((m) => (ev[m] === undefined ? [] : [ev[m]!]));
}
export function openingOdds(race: Race, seat: number) {
  return odds(race, 0, race.seats[seat].lane.slice(0, 2));
}
export function RaceNotes({ race, lang, order }: { race: Race; lang: Lang; order: number[] }) {
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const label = { hit: t('Hit', '要牌'), stand: t('Stand', '停牌'), double: t('Double', '加倍') };
  return (
    <>
      <h2>{t('Decision review', '决策解读')}</h2>
      <p>
        {t(
          'Hedra chose each move live. The table estimates returns locally using an infinite-deck approximation.',
          '行动来自 Hedra 实时推理。下方预期收益由本地按无限牌堆近似计算。',
        )}
      </p>
      {order.map((i) => {
        const s = race.seats[i];
        return (
          <section key={s.name} className="rc-note">
            <strong>
              {s.name} · {t('Dealer', '庄家')} {race.dealer[0].slice(0, -1)}
            </strong>
            {s.moves.map((m, k) => {
              const cards = visible({ ...race, lane: s.lane }, s.moves.slice(0, k));
              const v = value(cards),
                ev = odds(race, k, cards),
                diff = Math.max(...ev) - ev[moves.indexOf(m)];
              return (
                <div key={k}>
                  <div>
                    {cards.map((c) => c.slice(0, -1)).join(' + ')} = {v.soft ? t('soft ', '软 ') : ''}
                    {v.total} · <b>{label[m]}</b>
                  </div>
                  <div className="rc-ev">
                    {ev.map((e, n) => (
                      <span key={n} className={m === moves[n] ? 'actual' : ''}>
                        {label[moves[n]]} {e.toFixed(3)}
                      </span>
                    ))}
                  </div>
                  <small>
                    {diff < 1e-8
                      ? t('Best expected return', '这一步预期收益最高')
                      : t('Best move: ', '更优选择为') +
                        label[moves[ev.indexOf(Math.max(...ev))]] +
                        t(' · gap ', ' · 预期相差 ') +
                        diff.toFixed(4)}
                  </small>
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}
