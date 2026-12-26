import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Search, Trophy } from 'lucide-react';
import { botIcon, flaskIcon } from './CasinoArt';
import { type Lang } from './lab';
import { useLab } from './store';
import { hallModels } from './hallData';
import { Champion, tone } from './HallArt';
import { canGuess, roster, seasonStats, liveSeason, type LiveSeason, type Entry, type Heat } from './hallStats';
import { useLiveStats, liveGames, gameNames, recordLabel, gameLabel, derbyLabel, type DerbyProfile } from './liveStats';
import { Modal, Profile, Quiz, medal, elapsed, tx, profileHref } from './HallPanels';
import './hall.css';

function categoriesFor(heats: Heat[]) {
  return [
    { en: 'All', zh: '全部', match: () => true },
    { en: 'Basics', zh: '基础三项', match: (q: Heat) => [0, 1, 4].includes(q.type) },
    { en: 'Cube', zh: '翻骰', match: (q: Heat) => q.type === 2 },
    { en: 'Deck', zh: '倒牌', match: (q: Heat) => q.type === 3 },
    { en: 'Tickets', zh: '选票优化', match: (q: Heat) => q.type === 5 },
    { en: 'Lv.5–6', zh: '高难度', match: (q: Heat) => q.difficulty > 4 },
  ]
    .map((c) => ({ ...c, pool: heats.filter(c.match) }))
    .filter((c) => c.pool.length);
}

function Honors({
  entries,
  lang,
  season: { prizes, seasonTotals },
}: {
  season: LiveSeason;
  entries: Entry[];
  lang: Lang;
}) {
  const t = tx(lang);
  const byId = new Map(entries.map((m) => [m.id, m]));
  if (!prizes.size) return null;
  return (
    <section className="hf-wall" aria-label={t('Derby awards', '赛马荣誉')}>
      {[...prizes].map(([id, awards]) => {
        const model = byId.get(id)!;
        const version = model.name.includes(model.short) ? model.name.split(model.short).pop()?.trim() : '';
        return (
          <a className="hf-card" href={profileHref(id)} key={id} style={tone(id)}>
            <div className="hf-portrait">
              <Champion id={id} />
            </div>
            <div className="hf-name">
              {model.short}
              {version && <small>{version}</small>}
            </div>
            <div className="hf-prizes">
              {awards.map((award) => {
                const [title, value, suffix] = medal(award, id, lang, seasonTotals);
                return (
                  <div className="hf-prize" key={award}>
                    {title}
                    <span>
                      {value} {suffix && <small>{suffix}</small>}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="hf-peek">
              {t('View profile', '查看档案')} <ChevronRight size={15} />
            </div>
          </a>
        );
      })}
    </section>
  );
}

function Directory({
  lang,
  entries,
  season: { byModel, profile },
}: {
  season: LiveSeason;
  lang: Lang;
  entries: Entry[];
}) {
  const t = tx(lang);
  const [query, search] = useState('');
  const [scope, filter] = useState('all');
  const played = (entry: Entry) =>
    (byModel.get(entry.id) ?? []).reduce((n, r) => n + (scope === 'all' || scope === r.game ? r.games : 0), 0);
  const results = entries
    .filter((m) => {
      const matches = [m.id, m.name, m.short].some((v) => v.toLowerCase().includes(query.toLowerCase().trim()));
      return (
        matches &&
        (scope === 'all' ||
          (scope === 'lab' && m.samples.length > 0) ||
          byModel.get(m.id)?.some((r) => r.game === scope))
      );
    })
    .sort((a, b) => played(b) - played(a));
  return (
    <>
      <div className="hf-row hf-tools">
        <label>
          <Search aria-hidden size={17} />
          <input
            type="search"
            aria-label={t('Search models', '搜索模型')}
            placeholder={t('Search model or version', '搜索模型或版本号')}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select aria-label={t('Filter by table', '按牌桌筛选')} value={scope} onChange={(e) => filter(e.target.value)}>
          <option value="all">{t('All tables', '全部牌桌')}</option>
          {liveGames.map((game) => (
            <option key={game} value={game}>
              {gameNames[game][lang === 'zh' ? 1 : 0]}
            </option>
          ))}
          <option value="lab">{t('Lab records', '实验室记录')}</option>
        </select>
      </div>
      <div className="hf-grid">
        {results.map((m) => {
          const records = byModel.get(m.id) ?? [];
          const selected = records.filter((r) => scope === 'all' || scope === r.game);
          const total = records.reduce((n, r) => n + r.games, 0);
          const tags: string[] =
            scope === 'all'
              ? records
                  .map((r) => gameNames[r.game][lang === 'zh' ? 1 : 0])
                  .filter((v, i, list) => i === list.indexOf(v))
              : [];
          if (m.samples.length) tags.push(t('Lab records', '实验室记录'));
          return (
            <a key={m.id} style={tone(m.id)} href={profileHref(m.id)}>
              <Champion id={m.id} />
              <div>
                <b>{m.short}</b>
                {m.id !== m.short && <span>{m.name === m.short ? m.id : m.name}</span>}
                {scope === 'all' && total > 0 && (
                  <small className="hf-live-count">{t(total + ' live games', total + ' 局实战')}</small>
                )}
                {scope !== 'all' &&
                  selected.map((r) => (
                    <small className="hf-live-count" key={r.mode}>
                      {gameLabel(r.game, r.mode, lang === 'zh', profile)} · {recordLabel(r, lang === 'zh')}
                    </small>
                  ))}
                {(tags.length > 0 || !selected.length) && (
                  <small>{tags.join(' · ') || t('No live results yet', '暂无实战记录')}</small>
                )}
              </div>
              <ChevronRight size={17} />
            </a>
          );
        })}
      </div>
      {!results.length && (
        <p role="status" className="hf-line">
          {t('No matching players.', '未找到匹配的选手。')}{' '}
          <button
            className="hf-close"
            onClick={() => {
              filter('all');
              search('');
            }}
          >
            {t('Clear filters', '清空筛选')}
          </button>
        </p>
      )}
      <p className="hf-note">
        {t(
          'Profiles come from recorded matches, the model catalog and your non-demo Lab runs. Imported samples never count toward awards.',
          '名单来自比赛记录、模型目录和你的非演示 Lab 记录。导入样本不参与评奖。',
        )}
      </p>
    </>
  );
}

function Standings({
  lang,
  entries,
  play,
  categories,
}: {
  categories: ReturnType<typeof categoriesFor>;
  lang: Lang;
  entries: Entry[];
  play: (pool: Heat[]) => void;
}) {
  const t = tx(lang);
  const [filter, setFilter] = useState(0);
  const selected = categories[filter] ?? categories[0];
  const { pool } = selected;
  const rows = useMemo(() => seasonStats(pool), [pool]);
  const byId = new Map(entries.map((m) => [m.id, m.short]));
  const leaders = [...rows].sort(([, a], [, b]) => b.points - a.points);
  const high = leaders[0][1].points;
  const tied = leaders.filter(([, s]) => s.points === high);
  const best = tied.map(([id]) => byId.get(id)).join(' / ');
  const max = Math.max(...leaders.map(([, s]) => s.first));
  const noMisses = leaders.filter(([, s]) => s.n === pool.length && s.hits === s.n);
  const insights = [
    selected.en === 'Basics' ? t('Arithmetic, Cups and Balances.', '心算、换杯、转账。') : null,
    noMisses.length === 1
      ? t(
          `${byId.get(noMisses[0][0])} alone answered every question correctly.`,
          `仅 ${byId.get(noMisses[0][0])} 全部答对。`,
        )
      : null,
    max > 0 && leaders.filter(([, s]) => s.first === max).length === 1
      ? t(
          `${byId.get(leaders.find(([, s]) => s.first === max)![0])} took first place ${max} times.`,
          `${byId.get(leaders.find(([, s]) => s.first === max)![0])} 拿下 ${max} 次第一。`,
        )
      : null,
    high > 0
      ? tied.length > 1
        ? t(`${best} tied on ${high} points.`, `${best} 以 ${high} 分并列领先。`)
        : t(`${best} led on ${high} points.`, `${best} 以 ${high} 分领先。`)
      : t('No correct answers.', '本组无人答对。'),
  ]
    .filter(Boolean)
    .join(lang === 'zh' ? '' : ' ');
  const playable = pool.filter(canGuess);
  return (
    <>
      <nav className="hf-tabs" aria-label={t('Discipline', '赛段题型')}>
        {categories.map((c, i) => (
          <button key={c.en} aria-pressed={filter === i} onClick={() => setFilter(i)}>
            {c[lang]}
          </button>
        ))}
      </nav>
      <div aria-live="polite">
        <table aria-label={t('Derby results', '赛马战绩')}>
          <thead>
            <tr>
              <th>{t('Runner', '参赛模型')}</th>
              <th>{t('Correct', '答对')}</th>
              <th>{t('Firsts', '第一')}</th>
              <th>{t('Median', '用时中位数')}</th>
              <th className="hf-pts">
                {t('Points', '积分')}
                <span> / {pool.length * 5}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {leaders.map(([id, row]) => (
              <tr key={id} style={tone(id)}>
                <td>
                  <a className="hf-rank" href={profileHref(id)}>
                    <Champion id={id} />
                    {byId.get(id)}
                  </a>
                </td>
                <td>
                  {row.hits}/{row.n}
                </td>
                <td>{row.first}</td>
                <td>{elapsed(row.median)}</td>
                <td>
                  <div className="hf-bar">
                    <i>
                      <b style={{ width: (100 * row.points) / (5 * pool.length) + '%' }} />
                    </i>
                    <span>{row.points}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="hf-row hf-bottom">
        <p>{insights}</p>
        {playable.length > 0 && (
          <button className="hf-btn" onClick={() => play(playable)}>
            {t('Guess a leg', '猜一场')} ▸
          </button>
        )}
      </div>
    </>
  );
}

export default function HallOfFame({ lang, toggle, id }: { lang: Lang; toggle: () => void; id?: string }) {
  const t = tx(lang);
  const lab = useLab();
  const { matches, volatile } = useLiveStats();
  const [profile, selectProfile] = useState<DerbyProfile>('reasoning');
  const season = useMemo(() => liveSeason(matches, profile), [matches, profile]);
  const hasLegacy = matches.some((m) => m.game === 'derby' && (m.derbyProfile ?? 'legacy') === 'legacy');
  const filter = (hasLegacy || profile === 'legacy') && (
    <div className="hf-tabs hf-derby-filter" role="group" aria-label={t('Derby results', '赛马战绩')}>
      <span>{t('AI Derby', 'AI 赛马')}</span>
      {(['reasoning', 'legacy'] as const).map((p) => (
        <button key={p} aria-pressed={profile === p} onClick={() => selectProfile(p)}>
          {derbyLabel(p, lang === 'zh')}
        </button>
      ))}
    </div>
  );
  const { heats } = season;
  const categories = useMemo(() => categoriesFor(heats), [heats]);
  const entries = useMemo(() => roster(hallModels, lab.samples, [...season.byModel.keys()]), [lab.samples, season]);
  const [directory, setDirectory] = useState(true);
  const [quiz, play] = useState<Heat[]>();
  const player = entries.find((m) => m.id === id);
  const close = () => window.location.replace('#hall');
  useEffect(() => {
    play(undefined);
  }, [id]);
  return (
    <div className="hf" lang={lang === 'zh' ? 'zh-CN' : 'en'}>
      <header>
        <a href="#lobby" className="hf-brand" aria-label={t('Back to lobby', '返回大厅')}>
          <ArrowLeft size={16} />
          {botIcon} AI CASINO
        </a>
        <nav>
          <a href="#table/derby">{t('AI Derby', 'AI 赛马')}</a>
          <a href="#explore">
            {flaskIcon}
            {t('Lab', '实验室')}
          </a>
          <button className="hf-close" onClick={toggle} aria-label={t('切换到中文', 'Switch to English')}>
            {t('中文', 'EN')}
          </button>
        </nav>
      </header>
      <main>
        <h1>HALL OF FAME</h1>
        <p className="hf-sub">
          {t(
            `Hedra · ${season.games} live ${season.games === 1 ? 'game' : 'games'} shown · ${heats.length} Derby legs`,
            `Hedra · 本浏览器当前显示 ${season.games} 局实战 · ${heats.length} 个赛段`,
          )}
        </p>
        {volatile && (
          <p className="hf-note" role="status">
            {t('Storage unavailable. Some results last only until you reload.', '存储不可用，部分战绩刷新后会丢失。')}
          </p>
        )}
        {filter}
        <Honors season={season} entries={entries} lang={lang} />
        <section className="hf-board">
          <div className="hf-switch">
            {categories.length > 0 && (
              <button aria-pressed={!directory} onClick={() => setDirectory(false)}>
                <Trophy size={19} />
                {t('Derby form', '赛马战绩')}
              </button>
            )}
            <button aria-pressed={directory || !categories.length} onClick={() => setDirectory(true)}>
              {t('All players', '全部选手')} <span>{entries.length}</span>
            </button>
          </div>
          {directory || !categories.length ? (
            <Directory season={season} lang={lang} entries={entries} />
          ) : (
            <Standings key={profile} categories={categories} lang={lang} entries={entries} play={play} />
          )}
        </section>
        <details className="hf-evidence">
          <summary>{t('Scoring and sources', '计分规则与数据来源')}</summary>
          <p>
            {t(
              'Finished Hedra games update each model’s profile in this browser. Practice, demos and Lab imports are excluded. Derby awards require every leg under the selected settings. Other games are unaffected. Ties share a title.',
              'Hedra 实战结算后自动更新本浏览器的选手档案。练习、演示和实验室导入不计入。参加所选版本全部已完赛赛段才可获奖，并列共享奖项。切换版本不影响其他游戏。',
            )}
          </p>
          <p>
            {t(
              'The fastest correct answer earns 5 points. Subtract 1 for each faster correct rival, down to 1. Equal times tie. Incorrect, invalid and over-limit answers earn zero. Median time includes network latency and covers correct answers only.',
              '最快答对得 5 分。每多一位更快答对的对手，少得 1 分，答对最低 1 分。同速同分，答错、无效或超限得 0 分。用时取答对题目的中位数，含网络延迟。结果仅代表本批样本。',
            )}
          </p>
        </details>
      </main>
      {quiz ? (
        <Quiz pool={quiz} entries={entries} lang={lang} close={() => play(undefined)} />
      ) : (
        id &&
        (player ? (
          <Profile
            filter={filter}
            season={season}
            key={id}
            entry={player}
            entries={entries}
            play={play}
            lang={lang}
            close={close}
          />
        ) : (
          <Modal lang={lang} close={close} title={t('Player profile', '选手档案')}>
            <p className="hf-line">
              {lab.ready || lab.error
                ? t('No records for this model.', '未找到这位选手的记录。')
                : t('Loading records…', '正在载入记录…')}
            </p>
            <a href="#hall">{t('Return to Hall', '返回名人堂')}</a>
          </Modal>
        ))
      )}
    </div>
  );
}
