import { beginTrial, hosted, isTrial } from './hostedAccess';
import { hedraEnabled, hedraError } from './hedraGames';
import { useQuiz, type QuizJob } from './HedraQuiz';
import { ModelPicker, useLineup } from './ModelPicker';
import { resolveLineup } from './hedraRoster';
import { derbyLabel } from './liveStats';
import {
  derbyProgress,
  type DerbyPending,
  liveLegs,
  replyProfile,
  raceTasks,
  derbyHistory,
  saveDerby,
} from './hedraDerby';
import { HallLink } from './HallLink';
import { GameHint } from './SeatHint';
import type { ComponentPropsWithoutRef } from 'react';
import type { Lang } from './lab';
import { useState, useMemo, useEffect, useRef } from 'react';
import {
  Eye,
  EyeOff,
  BadgeHelp,
  Wrench,
  Flag,
  Zap,
  Trophy,
  Mountain,
  Route,
  X,
  BookOpen,
  Shuffle,
  CircleHelp,
} from 'lucide-react';
import { colors, useGame, useClock, Outcome, label, type TableProps } from './arcadeKit';
import { drawField, validField, lanesFor, guessFor, type DerbyRun as Run, type Lanes } from './derbyField';
import { DERBY_BONUS, derbyBonus } from './parlor';
import { toolType, tracks, disciplines, legsFor, draw, preview, standings, type Question } from './derby';
import { derbyDelta, legPoints, form } from './derbyForm';
import { beep } from './tableFx';
import './derby.css';
function Horse({ i }: { i: number }) {
  const body = ['#b95029', '#e3e1d0', '#70404a', '#9473c7', '#8caa81', '#cb8c96'][i],
    trim = ['#51223c', '#8895ae', '#271530', '#382d62', '#27574c', '#5f293b'][i];
  return (
    <svg className="ac-horse" viewBox="0 0 46 32" shapeRendering="crispEdges" aria-hidden="true">
      <path fill={trim} d="M13 15H6v2H2v4H0v4h5v-4h4v-2h4zM24 16v-5h3V8h7v7z" />
      <g className="ac-leg" fill={trim}>
        <path d="M15 20v5h-5v3H5v3h7v-2h3v-3h4v-6zM27 20v6h4v3h5v2h4v-4h-6v-3h-3v-4z" />
      </g>
      <path fill={body} d="M10 17h3v-2h15v-3h3V9h4V5h2v4h3v3h2v2h3v5h-6v-2h-4v4h-4v3H13v-2h-3z" />
      <path fill={trim} d="M37 11h2v2h-2zM40 16h5v2h-5zM16 15h11v6H16z" />
      <g className="ac-leg ac-other" fill={body}>
        <path d="M13 21v5h4v3h-2v2h5v-5h-3v-5zM26 20v6h-4v5h4v-3h4v-8z" />
      </g>
      <g className="ac-rider">
        <path fill={colors[i]} d="M16 14v-4h3V8h3V3h2V1h7v2h2v5h-6v3h-2v2h5v2h-8v4h-5v-4z" />
        <path fill="#241533" d="M24 4h9v4h-9zM20 14h5v5h3v2h-6v-5h-2z" />
        <path fill="#adfff7" d="M26 5h2v2h-2zM30 5h2v2h-2z" />
      </g>
    </svg>
  );
}

// On touch screens a short tap selects as usual. Hold to read without redrawing the field.
function RaceButton({
  lang,
  heading,
  hint,
  detail,
  leg,
  onClick,
  children,
  ...props
}: ComponentPropsWithoutRef<'button'> & { lang: Lang; heading: string; hint: string; detail?: string; leg?: boolean }) {
  const touched = useRef<number | undefined>(undefined);
  return (
    <button
      {...props}
      type="button"
      onPointerDown={(e) => {
        touched.current = e.pointerType === 'touch' ? performance.now() : undefined;
      }}
      onPointerCancel={() => {
        touched.current = undefined;
      }}
      onClick={(e) => {
        const start = touched.current;
        touched.current = undefined;
        if (e.detail && start !== undefined && performance.now() - start >= 400) return;
        onClick?.(e);
      }}
    >
      {children}
      <GameHint lang={lang} above={leg}>
        <strong>{heading}</strong>
        <span>{hint}</span>
        {detail && <b>{detail}</b>}
      </GameHint>
    </button>
  );
}

const logos = [Trophy, Zap, Mountain, Route, Wrench];

const seconds = (ms: number) => (ms ? (ms / 1000).toFixed(2) + 's' : '—');
const price = (odds: number) => odds.toFixed(1) + '×';
const difficulty = (d: number) => 'Lv.' + d;
const pct = (a: number, b: number) => (b ? Math.round((a * 100) / b) + '%' : '—');
function result(q: Question, seat: number, zh: boolean) {
  const r = q.runs[seat];
  return r.status === 'limit'
    ? zh
      ? '生成超限'
      : 'Token limit'
    : r.answer === null
      ? zh
        ? '无效答案'
        : 'Invalid'
      : String(r.answer);
}
function Answers({ q, zh, lanes }: { q: Question; zh: boolean; lanes: Lanes }) {
  const wins = legPoints(q);
  return (
    <div className="dr-answers">
      <p>{zh ? q.zh : q.en}</p>
      <p className="dr-data">{q.data}</p>
      <b>
        {zh ? '正确答案' : 'Correct answer'} · {q.answer}
      </b>
      {lanes.map(({ model: i, silk, name }) => {
        const r = q.runs[i];
        return (
          <div className="dr-answer" key={i}>
            <span style={{ color: colors[silk] }}>{name}</span>
            <span className={wins[i] ? 'good' : 'miss'}>
              {wins[i] ? '✓' : '✕'} {result(q, i, zh)}
            </span>
            <span>{seconds(r.ms)}</span>
            <strong>+{wins[i]}</strong>
            {r.tool && r.evidence && (
              <small>
                {zh ? '查询' : 'Lookup'} · {r.tool} ·{' '}
                {zh ? r.evidence.replace('required', '必填').replace('optional', '可选') : r.evidence}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
function RacingForm({
  history,
  runners,
  lanes,
  ids,
  zh,
  close,
  initial,
  focus,
}: {
  history: Question[];
  runners: ReturnType<typeof form>;
  lanes: Lanes;
  ids: string[];
  focus: number;
  zh: boolean;
  close: () => void;
  initial: number;
}) {
  const el = useRef<HTMLDialogElement>(null);
  const [idx, select] = useState(initial);
  const { legs } = useMemo(() => preview(ids, lanes.length), [ids, lanes.length]);
  const runner = runners[idx];
  const selected = lanes.find((l) => l.model === idx)!;
  const lang = zh ? 'zh' : 'en';
  const [filter, show] = useState(legs[Math.max(0, focus)].type);
  const rows = history.filter((q) => q.type === filter);
  useEffect(() => {
    const dialog = el.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={el}
      onCancel={close}
      onClick={(e) => {
        if (e.target === el.current) close();
      }}
      className="dr-form"
      aria-label={zh ? '马匹战绩' : 'Racing form'}
    >
      <section>
        <header>
          <h2>{zh ? '赛前马经' : 'Racing form'}</h2>
          <button aria-label={zh ? '关闭' : 'Close'} onClick={close}>
            <X />
          </button>
        </header>
        <div className="dr-tabs">
          {lanes.map(({ model: i, silk, name: n }) => (
            <button key={n} aria-pressed={idx === i} onClick={() => select(i)}>
              <Horse i={silk} />
              <span>{n}</span>
              <b>{price(runners[i].odds)}</b>
            </button>
          ))}
        </div>
        <p>
          {zh ? '本场同类同档' : 'Matching type and tier'} · {runner.n ? runner.correct + '/' + runner.n : '—'}{' '}
          {zh ? '答对' : 'correct'} · {runner.wins} {zh ? '段第一' : 'leg wins'} · {seconds(runner.ms)}{' '}
          {zh ? '正确用时中位数' : 'median on correct'}
        </p>
        <div className="dr-table">
          <div>
            <span>{zh ? '题型' : 'Discipline'}</span>
            <span>{zh ? '均分 / 5' : 'Avg / 5'}</span>
            <span>{zh ? '答对' : 'Correct'}</span>
            <span>{zh ? '第一' : 'Wins'}</span>
            <span>{zh ? '中位数' : 'Median'}</span>
          </div>
          {runner.categories.map((c) => (
            <button key={c.type} aria-pressed={filter === c.type} onClick={() => show(c.type)}>
              <span>
                {legs.some((l) => l.type === c.type) ? '◆ ' : ''}
                {disciplines[c.type][lang]}
              </span>
              <span>
                <i style={{ width: c.avgPoints * 20 + '%', background: colors[selected.silk] }} />
                {c.avgPoints.toFixed(1)}
              </span>
              <span>
                {c.correct}/{c.n}
              </span>
              <span>{c.wins}</span>
              <span>{seconds(c.ms)}</span>
            </button>
          ))}
        </div>
        <small>
          {zh
            ? '◆ 本场题型。表中统计各题型全部历史题，点一行可查原题。'
            : '◆ On this course. Rows show all past difficulties. Choose a row for answers.'}
        </small>
        <h3>
          {disciplines[filter][lang]} · {zh ? '历史赛段' : 'Past legs'}
        </h3>
        {rows.map((q, j) => (
          <details key={q.id + '-' + j}>
            <summary>
              {difficulty(q.difficulty)} · {selected.name} {legPoints(q)[idx] ? '✓' : '✕'} {result(q, idx, zh)} ·{' '}
              {seconds(q.runs[idx].ms)}
            </summary>
            <Answers q={q} zh={zh} lanes={lanes} />
          </details>
        ))}
        <small>
          {zh
            ? '赔率含本金，按同题型的普通档（1–4）或挑战档（5–6）历史记录估算，同级权重加倍。样本有限。'
            : 'Prices include stake. We use past legs of the same type and tier (1–4 or 5–6), with extra weight for exact levels. Samples are small.'}
        </small>
      </section>
    </dialog>
  );
}
function ranks(values: number[]) {
  return (
    <span className="dr-ranks">
      {values.map((rank, i) => (
        <b key={i} data-rank={rank}>
          {rank || '×'}
        </b>
      ))}
    </span>
  );
}
function checkedRace(game?: Run | null) {
  if (!game || !Array.isArray(game.odds) || !Array.isArray(game.ids)) return;
  const count = game.odds.length;
  const seat = (n: number) => Number.isInteger(n) && n >= 0 && n < count;
  if (
    !seat(game.pick) ||
    (game.guess !== undefined && !seat(game.guess)) ||
    ![10, 20, 50].includes(game.stake) ||
    typeof game.id !== 'string' ||
    !game.id ||
    !Number.isInteger(game.course) ||
    !game.odds.every((n) => Number.isInteger(n * 10) && n >= 1.1 && n <= 9) ||
    !Number.isInteger(game.pos) ||
    game.pos < 0 ||
    game.pos > 4 ||
    !tracks[game.course] ||
    (game.field !== undefined && !validField(game.field, count))
  )
    return;
  try {
    if (game.pending) {
      if (!/^derby-[\da-f-]{36}$/i.test(game.id) || game.hedra || game.derbyProfile !== 'reasoning' || !game.field)
        return;
      const partial = derbyProgress(game.ids, game.pending);
      if (partial.models.length !== count || game.pos > partial.questions.length) return;
      return { game, ...partial };
    }
    if (!game.hedra || replyProfile(game.hedra) !== (game.derbyProfile ?? 'legacy')) return;
    const models = resolveLineup(game.hedra.slice(0, count).map((v) => v.model));
    if (!models) return;
    return { game, models, questions: liveLegs(game.ids, game.hedra, models), job: undefined };
  } catch {
    // An invalid or retired question must never settle a restored race.
    return;
  }
}
export default function Derby(props: TableProps) {
  const { lang } = props;
  const { run: saved, start, update, patch, finish, bet, stake, zh } = useGame<Run>(props);
  const [end, setEnd] = useState<{ game: Run; delta: number | null }>();
  const race = useMemo(() => checkedRace(saved ?? end?.game), [saved, end]);
  const game = race?.game;
  const run = saved ? game : undefined;
  const profile = game ? (game.derbyProfile ?? 'legacy') : 'reasoning';
  const [picked, setPicked] = useLineup('derby', 3);
  const models = race?.models ?? picked;
  const count = models.length;
  const names = models.map((m) => m.short);
  const fullNames = models.map((m) => m.name);
  const quiz = useQuiz('derby', zh);
  const trial = isTrial();
  const [history, refresh] = useState(() => derbyHistory(models, profile));
  const [course, setCourse] = useState(game?.course ?? 0);
  const [ids, setIds] = useState(() => game?.ids ?? draw(course));
  const [field, setField] = useState(
    () =>
      game?.field ??
      (game
        ? { blind: false, lanes: names.map((_, i) => ({ model: i, silk: i })) }
        : drawField(true, Math.random, count)),
  );
  const [pick, setPick] = useState(game?.pick ?? -1);
  const [guess, setGuess] = useState<number | undefined>(game?.guess);
  const lanes = lanesFor(field, lang, !!end, names);
  const chosen = lanes.find((l) => l.model === pick);
  const prediction = game && guessFor(game);
  const bonus = derbyBonus(prediction);
  const [focus, setFocus] = useState(-1);
  const [guide, open] = useState<number>();
  const legs = useMemo(() => legsFor(ids).map(({ type, difficulty }) => ({ type, difficulty })), [ids]);
  const runners = useMemo(() => form(history, legs, count), [history, legs, count]);
  const display = useMemo(
    () => (focus < 0 ? runners : form(history, [legs[focus]], count)),
    [focus, runners, legs, history, count],
  );
  const odds = game?.odds ?? runners.map((s) => s.odds);
  const pos = game?.pos ?? 0;
  const revealed = race?.questions.slice(0, pos) ?? [];
  const last = revealed.at(-1);
  const points = last ? legPoints(last) : [];
  const { scores, winners, best } = standings(revealed, count);
  const leaders = lanes.filter((l) => winners.includes(l.model));
  const title = leaders.map((l) => l.name).join(' / ') || (zh ? '全部失手' : 'No finish');
  const name = tracks[course][lang];
  const ready = race?.questions.length ?? 0;
  const canAdvance = pos < ready || (pos === legs.length && !!run?.hedra);
  const controls = useClock(
    !!run,
    pos === 0 ? 0 : 2380,
    () => {
      if (!run || !canAdvance) return;
      if (pos < legs.length) {
        patch(run.id, { pos: pos + 1 });
        beep(pos + 1 === legs.length ? 990 : 610);
      } else {
        const victor = leaders.map((l) => names[l.model]).join(' / ');
        function ticket(lang: 'en' | 'zh') {
          const chinese = lang === 'zh';
          const horse = lanesFor(field, lang, false, names).find((l) => l.model === pick)!;
          const entrant = field.blind ? horse.horse + ' → ' + names[horse.model] : horse.name;
          const result = prediction
            ? (chinese ? ' · 猜 ' : ' · Guessed ') + names[prediction.guess] + ' +' + bonus
            : '';
          return (
            tracks[course][lang] +
            ' · ' +
            derbyLabel(profile, chinese) +
            ' · ' +
            entrant +
            ' ' +
            price(odds[pick]) +
            result
          );
        }
        const delta = finish(
          derbyDelta(winners, pick, run.stake, odds[pick], count),
          label(ticket('en'), ticket('zh')),
          label(victor ? 'Winner · ' + victor : 'No finish', victor ? '冠军 · ' + victor : '全部失手'),
          prediction,
        );
        if (run.hedra && delta !== null) saveDerby(run.id, ids, run.hedra, models);
        setEnd({ game: run, delta });
      }
    },
    zh,
    { index: pos, ready: canAdvance },
  );
  function choose(c: number, blind = field.blind, size = picked.length) {
    setField(drawField(blind, Math.random, size));
    setGuess(undefined);
    setIds(draw(c));
    setCourse(c);
    setPick(-1);
    setFocus(-1);
    beep(440);
  }
  function collect(locked: Run, job: QuizJob) {
    const modelIds = models.map((m) => m.id);
    quiz.begin(
      job,
      (results) => {
        if (replyProfile(results) !== 'reasoning') throw Error('model');
        liveLegs(locked.ids, results, models);
        patch(locked.id, { pending: undefined, hedra: results });
      },
      ({ done, tools }) => {
        const pending: DerbyPending = { modelIds, done: [...done], tools: [...tools] };
        // Check the model, seat and question before saving a batch.
        derbyProgress(locked.ids, pending);
        patch(locked.id, { pending });
      },
    );
  }
  function launch() {
    if (!hedraEnabled || quiz.busy || run || pick < 0) return;
    const roundId = crypto.randomUUID();
    if (!beginTrial('derby', roundId)) return;
    setFocus(-1);
    const pending: DerbyPending = { modelIds: models.map((m) => m.id), done: [], tools: [] };
    const locked = start(
      {
        course,
        ids,
        pick,
        pos: 0,
        odds,
        field,
        guess: field.blind ? guess : undefined,
        derbyProfile: 'reasoning',
        pending,
      },
      roundId,
    );
    if (locked) collect(locked, { tasks: raceTasks(ids, models), done: new Map(), tools: new Map() });
  }
  function cancelRace() {
    quiz.cancel();
    update(null);
    choose(course);
  }
  const oddsLabel = pick >= 0 ? price(odds[pick]) : '';
  const quote = pick >= 0 ? Math.round((game?.stake ?? stake) * odds[pick]) : 0;
  const previewing = !game;
  const tools = legs.some((l) => l.type === toolType);
  const calls = count * (tools ? 5 : 4);
  const nextLeg = Math.min(ready + 1, legs.length);
  const progress = run?.pending?.done.filter(([i]) => Math.floor(i / count) === nextLeg - 1).length ?? 0;
  return (
    <div className="dr">
      {run?.pending && race?.job && (
        <div className="dr-live">
          <div className="ac-row hq-status" role="status">
            <span className="dr-progress">
              {quiz.error
                ? hedraError(quiz.error, zh)
                : !quiz.busy
                  ? zh
                    ? '答题已暂停，已完成的回答已保留。'
                    : 'Answers saved. Inference paused.'
                  : quiz.wait
                    ? zh
                      ? `每分钟限 60 次 · ${quiz.wait} 秒后继续`
                      : `60 calls/min · resuming in ${quiz.wait}s`
                    : zh
                      ? `${ready ? '后台答题' : '准备起跑'} · 第 ${nextLeg} 段 · ${progress}/${count} 已答`
                      : `${ready ? 'Answering' : 'At the gates'} · Leg ${nextLeg} · ${progress}/${count} in`}
            </span>
            {(!quiz.busy || !!quiz.error) && (
              <button
                disabled={!hedraEnabled}
                onClick={() => {
                  if (quiz.busy) quiz.retry();
                  else if (race.job) collect(run, race.job);
                }}
              >
                {quiz.busy ? (zh ? '仅重试缺失回答' : 'Retry missing') : zh ? '继续答题' : 'Resume answers'}
                {!trial && (zh ? ' · 付费' : ' · Paid')}
              </button>
            )}
            <button onClick={cancelRace}>{zh ? '取消 · 不扣筹码' : 'Cancel · No chips'}</button>
          </div>
        </div>
      )}
      {previewing && !hedraEnabled && (
        <p className="ac-row" role="status">
          {hosted ? (
            <a href="#connect">{zh ? '连接 Hedra 后开始实时对局' : 'Connect Hedra to play live'}</a>
          ) : zh ? (
            '赛马需在本机启用 Hedra 实时推理。'
          ) : (
            'This race requires live Hedra on the local server.'
          )}
        </p>
      )}
      {previewing && hedraEnabled && (
        <div className="dr-live">
          <div className="ac-row">
            <strong>{trial ? (zh ? 'Hedra · 免费体验' : 'Hedra · Trial') : zh ? 'Hedra · 付费' : 'Hedra · Paid'}</strong>
            <ModelPicker
              game="derby"
              mode="pick"
              zh={zh}
              models={picked}
              onChange={(next) => {
                setPicked(next);
                refresh(derbyHistory(next));
                choose(course, field.blind, next.length);
              }}
            />
            <small>
              {trial ? (zh ? '全程算 1 局体验' : 'One trial per race') : zh ? '开跑后消耗预付额度' : 'Prepaid credit'} ·{' '}
              {zh
                ? `${tools ? '最多 ' : ''}${calls} 次推理 · low · 每次最多 2048 tokens`
                : `${tools ? 'up to ' : ''}${calls} calls per race · low · 2048 tokens per call`}
            </small>
          </div>
        </div>
      )}
      <div className="dr-board">
        {previewing && (
          <nav lang={lang} className="dr-tracks" aria-label={zh ? '选择赛事' : 'Choose a race'}>
            {tracks.map((t, i) => {
              const Icon = logos[i];
              return (
                <RaceButton
                  key={t.en}
                  lang={lang}
                  heading={t[lang] + ' · Lv.' + t.min + '–' + t.max}
                  hint={t.hint[lang]}
                  aria-pressed={i === course}
                  onClick={() => {
                    if (i !== course) choose(i);
                  }}
                >
                  <Icon />
                  {t[lang]}
                </RaceButton>
              );
            })}
          </nav>
        )}
        {previewing && (
          <small className="dr-hold">
            {zh ? '长按赛制或赛段看说明，轻点选择。' : 'Hold a race or leg for details. Tap to select.'}
          </small>
        )}
        <section className="ac-stadium" aria-live="polite">
          <div className="dr-marquee">
            <span>
              {hedraEnabled || game ? (zh ? 'HEDRA · 实时' : 'HEDRA · LIVE') : 'HEDRA'} · {derbyLabel(profile, zh)}
              {game ? ' · ' + name : ''} ·{' '}
              {field.blind ? (end ? (zh ? '身份揭晓' : 'REVEAL') : zh ? '盲选' : 'BLIND') : zh ? '明牌' : 'OPEN'}
            </span>
            <h2>
              {end
                ? '★ ' + title
                : last
                  ? pos + ' / ' + legs.length + ' · ' + disciplines[last.type][lang]
                  : game
                    ? zh
                      ? '各就各位'
                      : 'At the gates'
                    : name}
            </h2>
          </div>
        </section>
        <div className="dr-legs">
          {legs.map((l, j) => (
            <RaceButton
              leg
              key={ids[j]}
              lang={lang}
              heading={disciplines[l.type][lang] + (zh ? ' · 难度 ' : ' · Difficulty ') + difficulty(l.difficulty)}
              hint={disciplines[l.type].hint[lang]}
              detail={
                previewing
                  ? (zh ? '查看同题型战绩 · ' : 'Matching history · ') + (l.difficulty > 4 ? 'Lv.5–6' : 'Lv.1–4')
                  : undefined
              }
              aria-disabled={!!game}
              data-ready={run && j >= pos && j < ready ? true : undefined}
              aria-current={j + 1 === pos ? 'step' : undefined}
              aria-pressed={focus === j}
              onClick={() => {
                if (!game) setFocus(focus === j ? -1 : j);
              }}
            >
              <span>0{j + 1}</span>
              <strong>{disciplines[l.type][lang]}</strong>
              <small>{difficulty(l.difficulty)}</small>
            </RaceButton>
          ))}
        </div>
        {tools && previewing && (
          <p className="dr-tools">
            {zh
              ? '1 段 Treg 查询 + 3 段推理。选工具和答题两次推理均计时，本地读取目录快照不另计时。'
              : 'One Treg lookup and three puzzles. Tool selection and answering are both timed. Reading the local snapshot adds no time.'}
          </p>
        )}
        {previewing && (
          <div className="dr-scope">
            <div className="dr-modes" role="group" aria-label={zh ? '身份模式' : 'Model visibility'}>
              <button
                aria-pressed={field.blind}
                onClick={() => {
                  if (!field.blind) choose(course, true);
                }}
              >
                <EyeOff />
                {zh ? '盲选赛' : 'Blind Race'}
              </button>
              <button
                aria-pressed={!field.blind}
                onClick={() => {
                  if (field.blind) choose(course, false);
                }}
              >
                <Eye />
                {zh ? '明牌赛' : 'Open Race'}
              </button>
            </div>
            <span>
              {!display[0].n
                ? zh
                  ? '暂无同档战绩 · 等赔率起步'
                  : 'No matching form yet · Equal starting odds'
                : focus < 0
                  ? zh
                    ? '同题型、同难度档战绩'
                    : 'Type & tier history'
                  : disciplines[legs[focus].type][lang] +
                    ' · ' +
                    (legs[focus].difficulty > 4 ? 'Lv.5–6' : 'Lv.1–4')}{' '}
              · {display[0].n} {zh ? '题' : 'legs'}
            </span>
            <button onClick={() => (focus < 0 ? choose(course) : setFocus(-1))}>
              {focus < 0 ? (
                <>
                  <Shuffle />
                  {zh ? '换赛程' : 'New draw'}
                </>
              ) : zh ? (
                '查看全场'
              ) : (
                'All legs'
              )}
            </button>
          </div>
        )}
        <section className={'ac-track' + (run && pos ? ' racing' : '') + (game ? ' dr-started' : '')}>
          {lanes.map(({ model: i, silk, name: n, horse }, lane) => {
            const value = display[i],
              gain = points[i];
            const distance = pos === legs.length && best ? scores[i] / best : scores[i] / (legs.length * 5);
            const winner = end && winners.includes(i);
            const missed = !!last && !gain;
            return (
              <div key={n} className={'dr-row' + (missed ? ' dr-stopped' : '')}>
                <button
                  className="ac-lane"
                  aria-pressed={pick === i}
                  aria-disabled={!!game}
                  onClick={() => {
                    if (previewing) {
                      if (pick !== i) setGuess(undefined);
                      setPick(i);
                      beep(510);
                    }
                  }}
                >
                  <span className="ac-name" style={{ color: colors[silk] }}>
                    {pick === i ? '★ ' : ''}
                    {field.blind && end ? horse : n}
                    <small>
                      {game && !end
                        ? (zh ? '已锁定 ' : 'Locked ') + price(odds[i])
                        : zh
                          ? '第 ' + (lane + 1) + ' 道'
                          : 'LANE 0' + (lane + 1)}
                    </small>
                  </span>
                  {field.blind && end ? (
                    <span className="dr-reveal" style={{ animationDelay: lane * 130 + 'ms' }}>
                      <Horse i={silk} />
                      <span>
                        <small>{winner ? (zh ? '★ 冠军' : '★ Winner') : zh ? '真实身份' : 'Identity'}</small>
                        {fullNames[i]}
                      </span>
                    </span>
                  ) : (
                    <span className="ac-course">
                      <span className="ac-runner" style={{ left: distance * 100 + '%' }}>
                        <Horse i={silk} />
                      </span>
                      {previewing && (
                        <span className="dr-formline">
                          <span>
                            {pct(value.correct, value.n)}
                            <small>{zh ? '答对率' : 'Accuracy'}</small>
                          </span>
                          <span>
                            {seconds(value.ms)}
                            <small>{zh ? '用时中位数' : 'Median'}</small>
                          </span>
                          <span>
                            {ranks(value.recent)}
                            <small>{zh ? '近期名次 →' : 'Last ranks →'}</small>
                          </span>
                        </span>
                      )}
                    </span>
                  )}
                  <span className="ac-times">
                    {game ? (
                      <>
                        {winner && !field.blind ? '★ ' : ''}
                        {scores[i]} {zh ? '分' : 'pts'}
                        <small>
                          {end
                            ? price(odds[i])
                            : !last
                              ? '—'
                              : missed
                                ? last.runs[i].status === 'limit'
                                  ? zh
                                    ? '超限'
                                    : 'Limit'
                                  : zh
                                    ? '失误'
                                    : 'Miss'
                                : '+' + gain + ' · ' + seconds(last.runs[i].ms)}
                        </small>
                      </>
                    ) : (
                      <>
                        {price(odds[i])}
                        <small>{value.n ? value.wins + '/' + value.n + (zh ? ' 第一' : ' wins') : '—'}</small>
                      </>
                    )}
                  </span>
                </button>
                {previewing && (
                  <button className="dr-info" aria-label={(zh ? '查看战绩 ' : 'Form for ') + n} onClick={() => open(i)}>
                    <BookOpen />
                    <span>{zh ? '战绩' : 'Form'}</span>
                  </button>
                )}
              </div>
            );
          })}
        </section>
        <section className="ac-panel dr-action">
          {previewing ? (
            <>
              {field.blind && chosen && (
                <div className="dr-guess" role="group" aria-label={zh ? '猜模型' : 'Guess the Model'}>
                  <div>
                    <strong>
                      <BadgeHelp />
                      {zh ? '猜模型' : 'Guess the Model'} <b>+{DERBY_BONUS}</b>
                    </strong>
                    <small>
                      {zh
                        ? '谁是' + chosen.horse + '？可跳过，猜错不扣。'
                        : 'Who is ' + chosen.horse + '? Optional, no penalty.'}
                    </small>
                  </div>
                  <div className="dr-options">
                    {(field.choices ?? field.lanes.map((l) => l.model)).map((i) => (
                      <button key={i} aria-pressed={guess === i} onClick={() => setGuess(guess === i ? undefined : i)}>
                        {names[i]}
                      </button>
                    ))}
                    <button aria-pressed={guess === undefined} onClick={() => setGuess(undefined)}>
                      {zh ? '跳过' : 'Skip'}
                    </button>
                  </div>
                </div>
              )}
              <div className="dr-ticket">
                <div>
                  {pick < 0 ? (
                    <strong>{zh ? '选一匹马押冠军' : 'Pick your winner'}</strong>
                  ) : (
                    <>
                      <strong>
                        {chosen?.name} · {oddsLabel}
                      </strong>
                      <span>
                        {zh ? '独赢返还 ' : 'Payout '}◉ {quote}
                      </span>
                    </>
                  )}
                  <small>
                    {pick < 0
                      ? field.blind
                        ? zh
                          ? '选马后可猜模型，猜中 +' + DERBY_BONUS + '，赛后揭晓。'
                          : 'Pick a horse, then guess its model for +' + DERBY_BONUS + '. Reveal at the finish.'
                        : zh
                          ? '点赛段看专项战绩，点马匹选冠军。'
                          : 'Tap a leg for form, then choose a horse.'
                      : zh
                        ? '含本金，押中并列退回。'
                        : 'Includes stake. Tied picks refund.'}
                  </small>
                </div>
                {bet(trial ? (zh ? '开跑' : 'Race') : zh ? '付费开跑' : 'Race · Paid', launch, hedraEnabled && pick >= 0)}
              </div>
            </>
          ) : end ? (
            <>
              {prediction && (
                <p className="dr-guess-result" role="status">
                  {zh ? '你猜' : 'You guessed'} {names[prediction.guess]} · {chosen?.horse} → {names[pick]}{' '}
                  <b className={bonus ? 'good' : ''}>
                    {end.delta === null
                      ? zh
                        ? '未结算'
                        : 'Unsettled'
                      : bonus
                        ? (zh ? '猜中 +' : 'Correct +') + bonus
                        : zh
                          ? '猜错 +0'
                          : 'Miss +0'}
                  </b>
                </p>
              )}
              <Outcome
                zh={zh}
                title={end.delta === null ? title : zh ? '本局合计' : 'Net result'}
                reset={() => {
                  refresh(derbyHistory(picked));
                  setEnd(undefined);
                  choose(course);
                }}
                delta={end.delta}
              />
            </>
          ) : (
            <>
              <div className="dr-call" role="status">
                {last ? (
                  <>
                    {winners.length ? title + ' ' + (zh ? '领先' : 'leads') : zh ? '暂无领先' : 'No leader'} ·{' '}
                    {last.runs.some((r, i) => !points[i])
                      ? lanes
                          .filter((l) => !points[l.model])
                          .map((l) => l.name)
                          .join(' / ') + (zh ? ' 失误停步' : ' stalled')
                      : zh
                        ? '全员过关'
                        : 'All clear'}
                  </>
                ) : zh ? (
                  '锁定选择'
                ) : (
                  'Pick locked'
                )}
              </div>
              {pos > 0 && controls}
              {run?.pending && (
                <small>
                  {zh
                    ? (pos ? '暂停仅停赛道演示，后台继续答题。' : '首段全员答完就起跑。') + '已发出的请求可能计费。'
                    : (pos
                        ? 'Pause only stops playback. Questions continue in the background. '
                        : 'Racing starts as soon as everyone answers the first leg. ') +
                      'Sent requests may still be billed.'}
                </small>
              )}
            </>
          )}
        </section>
        {end && (
          <section className="dr-review">
            <div className="hall-report-title">
              <h2>
                <Flag /> {zh ? '终点复盘' : 'Finish report'}
              </h2>
              <HallLink zh={zh} model={winners.length === 1 ? models[winners[0]].id : undefined} />
            </div>
            <p>
              {name} · {field.blind ? chosen?.horse + ' → ' : ''}
              {names[pick]} {oddsLabel} · {zh ? '投注' : 'Stake'} {end.game.stake} · {zh ? '赛马返还' : 'Race payout'}{' '}
              {end.delta === null ? '—' : end.game.stake + end.delta - bonus}
              {prediction && end.delta !== null && ' · ' + (zh ? '猜模型奖励' : 'Guess bonus') + ' +' + bonus}
            </p>
            {revealed.map((q, j) => (
              <details key={q.id}>
                <summary>
                  0{j + 1} · {disciplines[q.type][lang]} {difficulty(q.difficulty)} ·{' '}
                  {lanes.map(({ name, model }) => name + ' +' + legPoints(q)[model]).join(' / ')}
                </summary>
                <Answers q={q} zh={zh} lanes={lanes} />
              </details>
            ))}
          </section>
        )}
        <details className="dr-rules">
          <summary>
            <CircleHelp /> {zh ? '规则与数据来源' : 'Scoring & sources'}
          </summary>
          <p>
            {zh
              ? '4 段总分最高者胜。每段最快答对得 5 分，每多一位更快答对的对手减 1 分，最低 1 分，同速同分。答错或生成超限得 0 分。独赢按锁定赔率返还，含本金。押中并列或全员零分退回，其余输掉下注。'
              : 'Highest total wins over four legs. The fastest correct answer earns 5. Subtract 1 per faster correct rival, down to 1. Equal times tie. Wrong answers and token limits earn zero. Solo wins pay the locked odds including stake. Tied picks or no finish refund. Other picks lose.'}
          </p>
          <p>
            {zh
              ? '盲选赛每场随机分配马匹和跑道。选马后可以猜它的模型，猜对额外奖励 ' +
                DERBY_BONUS +
                ' 枚筹码，与名次无关。猜错或跳过不扣。明牌赛直接展示模型，不能猜。切换模式会重新抽签。'
              : 'Blind Race shuffles horses and lanes. Guess your horse’s model for ' +
                DERBY_BONUS +
                ' extra chips regardless of its finish. A miss or skip costs nothing. Open Race shows the models without a guessing bonus. Switching modes draws a fresh race.'}
          </p>
          <p>
            {zh
              ? '赔率只参考本标签页中同版本、同阵容和顺序的完赛记录。初始赔率相同。旧版战绩可在名人堂查看。Treg 接力使用公开参数快照。'
              : 'Odds start equal and use only finished races in this tab with the same settings, lineup and order. Find legacy results in the Hall of Fame. Treg uses public schema snapshots.'}
          </p>
          {(!field.blind || end) && <p>{fullNames.join(' · ')}</p>}
        </details>
        {guide !== undefined && (
          <RacingForm
            history={history}
            runners={runners}
            lanes={lanes}
            focus={focus}
            ids={ids}
            zh={zh}
            initial={guide}
            close={() => open(undefined)}
          />
        )}
      </div>
    </div>
  );
}
