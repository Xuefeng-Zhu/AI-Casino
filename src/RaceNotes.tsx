import { value, visible, type Move } from './blackjack';
import type { Lang } from './lab';
import type { Race } from './raceRules';
import evs from './raceOdds.json';
const moves: Move[] = ['hit', 'stand', 'double'];
export function RaceNotes({ race, lang }: { race: Race; lang: Lang }) {
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const label = { hit: t('Hit', '要牌'), stand: t('Stand', '停牌'), double: t('Double', '加倍') };
  const scores = (evs as Record<string, number[][][]>)[race.id];
  return (
    <>
      <h2>{t('Decision review', '决策解读')}</h2>
      <p>
        {t(
          'Model actions from Neon. The table estimates net units for each legal move from the visible cards. No private reasoning is recorded.',
          '动作来自 Neon 实测。以下为系统根据当时可见的牌做的单副牌精算，数字是每下注 1 枚的预期净收益。',
        )}
      </p>
      {race.seats.map((s, i) => (
        <section key={s.name} className="rc-note">
          <strong>
            {s.name} · {t('Dealer', '庄家')} {race.dealer[0].slice(0, -1)}
          </strong>
          {s.moves.map((m, k) => {
            const cards = visible({ ...race, lane: s.lane }, s.moves.slice(0, k));
            const v = value(cards),
              ev = scores[i][k],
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
      ))}
    </>
  );
}
