import { useState } from 'react';
import { ArrowRight, ArrowLeft } from 'lucide-react';
import { Portrait, colors } from './CasinoArt';
import { readReview, forgetReview } from './clueReview';
import { lineupFor } from './spyProtocol';
import type { Lang } from './lab';
import './clueLab.css';
const translator = (lang: Lang) => (en: string, zh: string) => (lang === 'zh' ? zh : en);
function Review({ lang }: { lang: Lang }) {
  const t = translator(lang);
  const [data, setData] = useState(readReview);
  const [failed, setFailed] = useState(false);
  if (!data)
    return (
      <>
        <h1>{t('No game saved in this tab', '本标签页暂无复盘')}</h1>
        <p>
          {t(
            'Finish a live game of Undercover and choose “Review this game in Lab”.',
            '完成一局实时「谁是卧底」后，在结算页选择「在实验室复盘本局」。',
          )}
        </p>
        <a className="btn primary" href="#table/undercover">
          {t('Take a seat', '去牌桌')}
        </a>
      </>
    );
  const lineup = lineupFor(data.provider, data.modelIds);
  const name = (i: number) => (i ? lineup[i - 1] : t('You', '你'));
  const rounds = [...new Set(data.ballots.map((v) => v.round))].sort();
  return (
    <>
      <h1>{t('Undercover · Your game', '谁是卧底 · 本局复盘')} · Hedra</h1>
      <p>
        {t(
          'Live game · AI votes only. This review stays in this tab. No points awarded.',
          '实时牌局 · 仅统计 AI 的选票。复盘只保留在本标签页，不计分。',
        )}
      </p>
      <div className="cl-records">
        {data.words.map((w, i) => (
          <div key={i}>
            <b style={{ color: colors[i] }}>
              <Portrait seat={i} />
              {name(i)}
            </b>
            <span>
              <strong>
                {i === data.spy ? t('Spy', '卧底') : t('Citizen', '平民')} · {w[lang]}
              </strong>{' '}
              {data.clues[i].join(' / ')}
            </span>
          </div>
        ))}
      </div>
      {rounds.map((round) => {
        const votes = data.ballots.filter((v) => v.round === round);
        const mine = votes.filter((v) => v.target === 0).length;
        const citizens = votes.filter((v) => v.seat !== data.spy);
        const correct = citizens.filter((v) => v.target === data.spy).length;
        const spyVote = votes.find((v) => v.seat === data.spy);
        return (
          <section className="cl-group" key={round}>
            <h2>
              {t(
                `Round ${round} · ${mine} of ${votes.length} AI votes against you`,
                `第 ${round} 轮 · ${votes.length} 张 AI 选票中，你得了 ${mine} 票`,
              )}
            </h2>
            <p className="cl-note">
              {t(
                `${correct} of ${citizens.length} citizen AIs voted for the spy.`,
                `${citizens.length} 名平民 AI 中，${correct} 名投中了卧底。`,
              )}
              {spyVote && t(` The spy voted for ${name(spyVote.target)}.`, `卧底把票投给了${name(spyVote.target)}。`)}
            </p>
            <div className="cl-records">
              {votes.map((v) => (
                <div key={v.seat}>
                  <b style={{ color: colors[v.seat] }}>
                    {name(v.seat)} → {name(v.target)}
                  </b>
                  <span>{v.reason}</span>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      <div className="cl-actions">
        <a className="btn primary" href="#table/undercover">
          {t('Play again', '再玩一局')} <ArrowRight size={18} />
        </a>
        <button className="btn" onClick={() => (forgetReview() ? setData(undefined) : setFailed(true))}>
          {t('Clear this review', '清除本局复盘')}
        </button>
      </div>
      {failed && <p role="alert">{t('Could not clear the review.', '未能清除复盘。')}</p>}
    </>
  );
}

export default function ClueLab({ lang }: { lang: Lang }) {
  const t = translator(lang);
  return (
    <section className="cl-lab">
      <nav>
        <a href="#table/undercover">
          <ArrowLeft size={16} />
          {t('Undercover table', '谁是卧底牌桌')}
        </a>
        <a href="#play">{t('Lab', '实验室')} ▸</a>
      </nav>
      <Review lang={lang} />
    </section>
  );
}
