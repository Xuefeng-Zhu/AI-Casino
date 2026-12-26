import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { gameLabel, recordLabel } from './liveStats';
import { disciplines } from './derby';
import type { Lang } from './lab';
import { Champion, tone } from './HallArt';
import {
  type LiveSeason,
  headToHead,
  seasonStats,
  chooseHeat,
  canGuess,
  type Heat,
  type Entry,
  type Award,
} from './hallStats';

export const tx = (lang: Lang) => (en: string, zh: string) => (lang === 'zh' ? zh : en);
export const profileHref = (id: string) => '#hall/' + encodeURIComponent(id);
export const elapsed = (ms: number | null) => (ms === null ? '—' : (ms / 1000).toFixed(2) + 's');
export function medal(a: Award, id: string, lang: Lang, seasonTotals: LiveSeason['seasonTotals']) {
  const t = tx(lang),
    s = seasonTotals.get(id)!;
  if (a === 'accuracy')
    return [s.hits === s.n ? t('Perfect run', '全对奖') : t('Most correct', '答对最多'), s.hits + ' / ' + s.n];
  if (a === 'points') return [t('Points leader', '积分冠军'), String(s.points), t('pts', '分')];
  return [t('Most firsts', '赛段之王'), String(s.first), t(s.first === 1 ? 'win' : 'wins', '次第一')];
}
export function Modal({
  lang,
  close,
  title,
  children,
}: {
  lang: Lang;
  close: () => void;
  title: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="hf-dialog"
      aria-labelledby="hf-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <article>
        <div className="hf-row">
          <h2 id="hf-title">{title}</h2>
          <button type="button" className="hf-close" aria-label={tx(lang)('Close', '关闭')} onClick={close}>
            <X size={18} />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  );
}

type SheetProps = { lang: Lang; entries: Entry[]; close: () => void };
type ProfileProps = SheetProps & { filter?: ReactNode; season: LiveSeason; entry: Entry; play: (pool: Heat[]) => void };
function Form({ entry, lang, play, season: { heats } }: Pick<ProfileProps, 'entry' | 'lang' | 'play' | 'season'>) {
  const t = tx(lang),
    id = entry.id;
  const byType = Array.from(new Set(heats.map((q) => q.type)))
    .map((type) => {
      const pool = heats.filter((q) => q.type === type && q.runs.some((r) => r.model === id));
      const s = seasonStats(pool).get(id);
      return { type, pool: pool.filter(canGuess), s, avg: s ? s.points / s.n : 0 };
    })
    .filter((x) => x.s)
    .sort((a, b) => b.avg - a.avg || b.pool.length - a.pool.length);
  if (!byType.length) return null;
  const high = byType[0],
    low = byType[byType.length - 1];
  return (
    <div className="hf-form">
      {(high.avg > low.avg ? [high, low] : [high]).map(({ type, pool, s }, i) => (
        <button key={type} disabled={!pool.length} onClick={() => play(pool)}>
          <span>
            {byType.length === 1 || high.avg === low.avg
              ? t('Practice', '练习')
              : i
                ? t('Lowest average', '最低均分')
                : t('Best average', '最高均分')}{' '}
            · <b>{disciplines[type]?.[lang]}</b>
          </span>
          <span>
            {s!.hits}/{s!.n} {t('correct', '答对')} · {s!.first} {t('firsts', '次第一')}
          </span>
          <strong>
            {(s!.points / s!.n).toFixed(2)}/5{pool.length > 0 && <> · {t('Guess', '猜一场')} ▸</>}
          </strong>
        </button>
      ))}
    </div>
  );
}
export function Profile({ entry, entries, lang, play, close, season, filter }: ProfileProps) {
  const { heats, seasonTotals, prizes, byModel } = season;
  const records = byModel.get(entry.id) ?? [];
  const { id, name, short, samples } = entry;
  const t = tx(lang),
    standing = seasonTotals.get(id);
  const candidates = entries.filter((e) => e.id !== id && seasonTotals.has(e.id));
  const [opponent, setOpponent] = useState(candidates[0]?.id);
  const rival = candidates.find((e) => e.id === opponent) ?? candidates[0];
  const duel = rival && headToHead(heats, id, rival.id);
  const honors = prizes.get(id) ?? [];
  const hasGames = records.length > 0;
  return (
    <Modal close={close} lang={lang} title={t('Player profile', '选手档案')}>
      {filter}
      <div className="hf-stamp" style={tone(id)}>
        <Champion id={id} />
        <div>
          <h3>{name}</h3>
          {id !== name && <small>{id}</small>}
          {honors.map((a) => (
            <b key={a}>{medal(a, id, lang, seasonTotals).filter(Boolean).join(' ')}</b>
          ))}
          {!hasGames && (
            <span>
              {samples.length
                ? t('Lab records only', '仅有实验室记录')
                : t('No recorded results yet', '暂无已收录战绩')}
            </span>
          )}
        </div>
      </div>
      {standing && (
        <>
          <p className="hf-line">
            {gameLabel('derby', 'pick', lang === 'zh', season.profile)} · {standing.hits}/{standing.n}{' '}
            {t('correct', '答对')} · {standing.first} {t('firsts', '次第一')} · {standing.points} {t('pts', '分')}
          </p>
          <Form season={season} entry={entry} lang={lang} play={play} />
        </>
      )}
      {hasGames && (
        <div className="hf-matches">
          <h3>Hedra · {t('Live results', '实战记录')}</h3>
          {records.map((r) => (
            <div key={r.game + r.mode}>
              <b>{gameLabel(r.game, r.mode, lang === 'zh', season.profile)}</b>
              <span>{recordLabel(r, lang === 'zh')}</span>
              {r.attempts > 0 && r.game !== 'trap' && (
                <small>
                  {r.game === 'heist'
                    ? t('Retained escapes', '保留版本撤离')
                    : r.game === 'undercover'
                      ? t('First vote hits', '首票命中')
                      : r.game === 'blackjack'
                        ? t('Optimal opener', '首步符合最优')
                        : r.game === 'derby'
                          ? t('Correct', '答对')
                          : t('After edit', '改题答对')}{' '}
                  {r.hits}/{r.attempts}
                </small>
              )}
            </div>
          ))}
        </div>
      )}
      {standing && rival && duel && (
        <div className="hf-duel">
          <label>
            {t('Head-to-head', '同题交锋')}
            <select value={rival.id} onChange={(e) => setOpponent(e.currentTarget.value)}>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.short}
                </option>
              ))}
            </select>
          </label>
          <p aria-live="polite">
            {duel.n
              ? t(
                  `${short} beat ${rival.short} on ${duel.wins} of ${duel.n} shared legs, tied ${duel.ties} and lost ${duel.losses}.`,
                  `${short} 对阵 ${rival.short} · 同场 ${duel.n} 段，${duel.wins} 胜 ${duel.ties} 平 ${duel.losses} 负。`,
                )
              : t('No shared legs.', '暂无共同赛段。')}
          </p>
        </div>
      )}
      {!!samples.length && (
        <details className="hf-evidence" open={!hasGames}>
          <summary>
            {t('Lab records', '实验室记录')} · {samples.length}
          </summary>
          <p>{t('Lab runs are separate from Derby awards.', '实验室记录不参与赛马奖项评选。')}</p>
          {samples.map((s) => (
            <a key={s.id} href={'#case/' + encodeURIComponent(s.id)}>
              {s.source === 'import' ? t('Imported', '导入') : 'Hedra'} · {s.challengeId} · {s.effort} ↗
            </a>
          ))}
        </details>
      )}
      {hasGames && (
        <details className="hf-evidence">
          <summary>{t('How to read these records', '各项战绩怎么算？')}</summary>
          <p>
            {t(
              'Derby form uses points per leg. Head-to-head compares points only on shared history questions.',
              '赛马按每段平均得分找出强弱项。同题交锋只比较双方都参加过的历史赛段得分。',
            )}
          </p>
          <p>
            {t(
              'Each table counts outcomes for the model. Joint winners draw. Undercover uses faction results. Trap counts correct answers after each edit. Sandbox compares escape-rate gains.',
              '按模型的实际结果统计，并列冠军记平局。卧底按阵营胜负，难倒 AI 统计改题后的答对次数。沙箱按撤离率提升幅度决胜。',
            )}
          </p>
        </details>
      )}
      <div className="hf-row hf-actions">
        <a href="#explore">{t('Explore Lab', '实验室')} ↗</a>
        <a className="hf-btn" href={standing ? '#table/derby' : '#lobby'}>
          {standing ? t('Go to Derby', '去赛马') : t('Back to lobby', '返回大厅')} <ChevronRight size={16} />
        </a>
      </div>
    </Modal>
  );
}

export function Quiz({ lang, entries, close, pool }: { pool: Heat[] } & SheetProps) {
  const t = tx(lang);
  const [q, deal] = useState(() => chooseHeat(pool));
  const [pick, setPick] = useState<string>();
  const names = new Map(entries.map((e) => [e.id, e.short]));
  const fastest = q.runs.filter((r) => r.points === 5);
  const won = fastest.some((r) => r.model === pick);
  const leg = disciplines[q.type]?.[lang] ?? t('Derby', '赛马');
  const prompt = leg + ' · Lv.' + q.difficulty;
  return (
    <Modal
      lang={lang}
      close={close}
      title={
        !pick
          ? t('Pick the fastest correct answer', '猜谁最先答对')
          : won
            ? t('You called it!', '猜中了！')
            : t('Finish report', '赛段揭晓')
      }
    >
      <p className="hf-line">
        {prompt}
        {pick && (
          <>
            {' '}
            · {t('Answer', '正确答案')} {q.answer}
          </>
        )}
      </p>
      <div className="hf-question">
        {q[lang]}
        <code>{q.data}</code>
      </div>
      {!pick ? (
        <div className="hf-picks">
          {q.runs.map((r) => (
            <button key={r.model} style={tone(r.model)} onClick={() => setPick(r.model)}>
              <Champion id={r.model} />
              {names.get(r.model) ?? r.model}
            </button>
          ))}
        </div>
      ) : (
        <>
          <p role="status" className="hf-line">
            {t('First correct', '最先答对')} · {fastest.map((r) => names.get(r.model)).join(' / ')}
          </p>
          <table>
            <thead>
              <tr>
                <th>{t('Model', '模型')}</th>
                <th>{t('Reply', '作答')}</th>
                <th>{t('Time', '用时')}</th>
                <th>{t('Pts', '积分')}</th>
              </tr>
            </thead>
            <tbody>
              {[...q.runs]
                .sort((a, b) => a.ms - b.ms)
                .map((r) => (
                  <tr key={r.model} style={tone(r.model)}>
                    <td className="hf-human">
                      {names.get(r.model)}
                      {pick === r.model && <small> · {t('Your pick', '你选的')}</small>}
                    </td>
                    <td>{r.answer ?? (r.status === 'limit' ? t('Limit', '超限') : t('Invalid', '无效'))}</td>
                    <td>{elapsed(r.ms)}</td>
                    <td>{r.points}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <div className="hf-row hf-actions">
            <button onClick={close} className="hf-close">
              {t('Back', '返回')}
            </button>
            {pool.length > 1 && (
              <button
                className="hf-btn"
                onClick={() => {
                  deal(chooseHeat(pool, q));
                  setPick(undefined);
                }}
              >
                {t('Next leg', '再猜一场')} ▸
              </button>
            )}
          </div>
        </>
      )}
      <p className="hf-note">
        {t('Recorded practice · No chips or Lab points at stake', '历史回放练习 · 不影响筹码和实验室积分')}
        <br />
        {q.id}
      </p>
    </Modal>
  );
}
