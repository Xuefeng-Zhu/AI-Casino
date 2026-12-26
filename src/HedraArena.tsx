import { beginTrial, isTrial } from './hostedAccess';
import { podium, recordLiveMatch } from './liveStats';
import { HallLink } from './HallLink';
import { useState } from 'react';
import { Shuffle, Trophy, Eye } from 'lucide-react';
import { useQuiz, type QuizAnswer } from './HedraQuiz';
import { ModelPicker, useLineup } from './ModelPicker';
import { challenges, type Lang, type Challenge, type Text } from './lab';
import { usePurse, type Mode, type Ticket } from './parlor';
import { top } from './arcadeRules';
import { resolveLineup } from './hedraRoster';
import { shuffle, validAssignment, type Assignment } from './identityRules';
import { useIdentity, IdentityBar, IdentityReveal } from './identity';
import { Portrait, colors } from './CasinoArt';
import { label } from './arcadeKit';
import './arcade.css';
import './hedraArena.css';

type Props = { mode: Mode; lang: Lang; toggle: () => void; title: Text; demo: () => void };

function draw(mode: Mode) {
  return {
    key: mode + '-hedra-' + crypto.randomUUID(),
    cards: shuffle(challenges).slice(0, mode === 'trap' ? 2 : 1),
  };
}
export function arenaTasks(
  cards: Challenge[],
  models: { id: string }[],
  side: 'original' | 'modified',
  trials: number,
) {
  return Array.from({ length: trials }, () =>
    cards.flatMap((card) =>
      models.map((model, seat) => ({
        id: card.id,
        seat,
        modelId: model.id,
        side,
      })),
    ),
  ).flat();
}
// In Trap both edits face the entire field. Otherwise one question is shared
// and each model competes on its own score.
export function arenaScores(cards: Challenge[], count: number, answers: QuizAnswer[], side: 0 | 1) {
  const trap = cards.length === 2;
  return Array.from({ length: trap ? 2 : count }, (_, i) => {
    const card = cards[trap ? i : 0];
    const rows = answers.filter((r) => r.id === card.id && (trap || r.seat === i));
    return { card, rows, hits: rows.filter((r) => r.move === card.truth[side]).length };
  });
}
function leaders(mode: Mode, before: number[], after: number[]) {
  return top(after.map((n, i) => (mode === 'trap' ? before[i] - n : n)));
}
export function compareArena(mode: Mode, before: number[], after: number[]) {
  const winners = leaders(mode, before, after);
  return winners.length === 1 ? winners[0] : null;
}
// A betting slip has two sides. The pick faces the best of all other
// contenders. Only a draw for first returns the stake.
export function arenaBet(results: number[], pick: number) {
  const best = Math.max(...results.filter((_, i) => i !== pick));
  const gap = results[pick] - best;
  return {
    winner: gap === 0 ? null : gap > 0 ? (0 as const) : (1 as const),
    margin: Math.abs(gap),
    rivals: results.flatMap((n, i) => (i !== pick && n === best ? [i] : [])),
  };
}

// Only completed stages are resumable. Never issue a request
// on reload. Reconstruct prompts and model names from the shipped catalogs.
type Stage = {
  key: string;
  ids: string[];
  models: string[];
  assignment: Assignment;
  trials: number;
  original: QuizAnswer[];
  modified: QuizAnswer[];
  match: number[];
  peekUsed: boolean;
};
const stageKey = (mode: Mode) => 'casino:hedra-arena:1:' + mode;
export function restoreArena(mode: Mode, history: Ticket[]) {
  try {
    const s: Stage = JSON.parse(sessionStorage.getItem(stageKey(mode)) ?? 'null');
    const trap = mode === 'trap';
    if (
      !s ||
      !s.key.startsWith(mode + '-hedra-') ||
      history.some((t) => t.id === s.key) ||
      ![3, 5].includes(s.trials) ||
      s.ids.length !== (trap ? 2 : 1) ||
      new Set(s.ids).size !== s.ids.length ||
      typeof s.peekUsed !== 'boolean' ||
      !Array.isArray(s.match) ||
      s.match.length !== 2 ||
      !s.match.every((n) => n === 0 || (trap && n === 1))
    )
      return;
    const models = resolveLineup(s.models, undefined, trap ? 1 : 2);
    if (!models || !validAssignment(s.assignment, models.length)) return;
    const cards = s.ids.map((id) => challenges.find((c) => c.id === id)!);
    if (!cards.every(Boolean)) return;
    const complete = (rows: QuizAnswer[], side: 'original' | 'modified', n: number) => {
      const tasks = arenaTasks(cards, models, side, n);
      return (
        Array.isArray(rows) &&
        rows.length === tasks.length &&
        tasks.every((task, i) => {
          const r = rows[i];
          return (
            r &&
            r.id === task.id &&
            r.seat === task.seat &&
            r.model === task.modelId &&
            Number.isSafeInteger(r.ms) &&
            r.ms > 0 &&
            cards.some((c) => c.id === r.id && c.options.includes(r.move))
          );
        })
      );
    };
    if (
      !complete(s.original, 'original', s.trials) ||
      !complete(s.modified, 'modified', s.modified.length && trap && s.peekUsed ? 1 : 0)
    )
      return;
    return { ...s, models, round: { cards, key: s.key } };
  } catch {
    return;
  }
}
function saveStage(mode: Mode, stage?: Stage) {
  try {
    if (stage) sessionStorage.setItem(stageKey(mode), JSON.stringify(stage));
    else sessionStorage.removeItem(stageKey(mode));
  } catch {
    /* Play is still available without tab storage. */
  }
}
export function HedraArena({ mode, lang, toggle, title, demo }: Props) {
  const zh = lang === 'zh',
    t = (en: string, cn: string) => (zh ? cn : en);
  const { chips, settle, refill, history } = usePurse();
  const [saved, forget] = useState(() => restoreArena(mode, history));
  const [round, setRound] = useState(() => saved?.round ?? draw(mode));
  const { cards, key } = round;
  const [trials, count] = useState(saved?.trials ?? 3);
  const [original, record] = useState<QuizAnswer[]>(saved?.original ?? []);
  const [modified, reveal] = useState<QuizAnswer[]>(saved?.modified ?? []);
  const [ticket, show] = useState<Ticket>();
  const [pick, choose] = useState<number>();
  const [amount, wager] = useState(10);
  const [bold, boost] = useState(false);
  const [match, score] = useState(saved?.match ?? [0, 0]);
  const [peekUsed, spend] = useState(saved?.peekUsed ?? false);
  const trap = mode === 'trap';
  const min = trap ? 1 : 2;
  const [lineup, setModels] = useLineup('arena-' + mode, 3, undefined, min);
  const models = saved?.models ?? lineup;
  const size = models.length;
  const names = models.map((m) => m.name);
  const mask = useIdentity(key, names, lang, { pick: trap ? null : pick, assignment: saved?.assignment });
  const order = trap ? [0, 1] : mask.order;
  const quiz = useQuiz('arena', zh);
  const trial = isTrial();
  const stake = chips < amount ? 10 : amount;
  const before = arenaScores(cards, size, original, 0);
  const after = arenaScores(cards, size, modified, 1);
  const ready = !!original.length;
  const done = !!ticket;
  const winners = done
    ? leaders(
        mode,
        before.map((r) => r.hits),
        after.map((r) => r.hits),
      )
    : [];
  const isOver = match.some((n) => n >= 2);
  const attempts = trials * (trap ? size : 1);
  const perTrial = cards.length * size;
  const calls = perTrial * trials;
  const tasks = (side: 'original' | 'modified', n = trials) => arenaTasks(cards, models, side, n);
  function checkpoint(first: QuizAnswer[], peek: QuizAnswer[] = []) {
    saveStage(mode, {
      key,
      ids: cards.map((c) => c.id),
      models: models.map((m) => m.id),
      assignment: mask.assignment,
      trials,
      original: first,
      modified: peek,
      match,
      peekUsed: peekUsed || peek.length > 0,
    });
  }
  function reset() {
    forget(undefined);
    saveStage(mode);
    setRound(draw(mode));
    record([]);
    reveal([]);
    show(undefined);
    choose(undefined);
    if (isOver) {
      score([0, 0]);
      spend(false);
    }
  }
  function lock() {
    if (pick === undefined || !ready || done || chips < stake) return;
    const remaining = tasks('modified', trials - modified.length / perTrial);
    quiz.begin(remaining, (rows) => {
      const all = [...modified, ...rows];
      const results = arenaScores(cards, size, all, 1).map((e) => e.hits);
      const prior = before.map((e) => e.hits);
      const winners = leaders(mode, prior, results);
      const bet = arenaBet(results, pick);
      const trapWinner = trap ? compareArena(mode, prior, results) : null;
      const opponent = bet.rivals.map((i) => names[i]).join(' / ');
      const line = results.map((n, i) => prior[i] + ' → ' + n).join('  /  ');
      const slip = settle(
        {
          key,
          mode,
          title: label('Hedra · ' + title.en, 'Hedra · ' + title.zh),
          left: trap ? cards[0].title : label(names[pick], names[pick]),
          right: trap ? cards[1].title : label(opponent, opponent),
          winner: trap ? (trapWinner === null ? null : trapWinner === 0 ? 0 : 1) : bet.winner,
          prompt: cards[0].modified,
          question: trap ? label('Larger drop', '下滑更多') : label('Higher score', '分数更高'),
          sampleIds: [],
          clue: label(names.join(' / '), names.join(' / ')),
          verdict: label(line, line),
          ...(!trap && { fieldSize: size }),
          ...(bold && mode === 'showdown' && { margin: bet.margin }),
        },
        trap && pick === 1 ? 1 : 0,
        stake,
      );
      const resultsByModel = models.map((m, seat) => ({
        model: m.id,
        outcome: trap ? ('scored' as const) : podium(seat, winners),
        hits: trap
          ? all.filter((r) => r.seat === seat && cards.find((c) => c.id === r.id)?.truth[1] === r.move).length
          : results[seat],
        attempts: cards.length * trials,
      }));
      recordLiveMatch({ id: key, game: mode, mode: 'pick', results: resultsByModel });
      saveStage(mode);
      reveal(all);
      show(slip);
      if (trap && slip.delta) score((m) => [m[0] + Number(slip.delta > 0), m[1] + Number(slip.delta < 0)]);
    });
  }
  return (
    <main className="ac ha" lang={lang}>
      <header>
        <a href="#lobby">‹ {t('Lobby', '大厅')}</a>
        <h1>{title[lang]}</h1>
        <strong>◉ {chips}</strong>
        <button onClick={toggle}>{zh ? 'EN' : '中文'}</button>
      </header>
      <div className="ac-wrap">
        <div className="ha-ribbon">
          <strong>HEDRA · {trial ? t('TRIAL', '免费体验') : t('LIVE', '实时')}</strong>
          {!ready && !quiz.busy && !match.some(Boolean) && (
            <ModelPicker
              game={mode}
              min={min}
              zh={zh}
              models={models}
              onChange={(m) => {
                setModels(m);
                reset();
              }}
            />
          )}
          {!ready && !quiz.busy && <button onClick={demo}>{t('Free demo', '免费演示')}</button>}
          {trap && (
            <span>
              {t('First to two', '两胜制')} · {match.join(' : ')}
            </span>
          )}
        </div>
        <div className="ha-heading">
          <h2>
            {trap
              ? t('Which edit hurts more?', '哪处改动让正确率下降更多？')
              : t('Who handles the twist better?', '改题之后，谁能答对更多？')}
          </h2>
          <p>
            {trap
              ? t(
                  `${size} ${size === 1 ? 'model answers' : 'models answer'} both questions. Pick the edit that costs the most correct answers in total.`,
                  `${size} 位模型各答两道题。押哪次改题让全组答对的总次数下降更多。`,
                )
              : t(
                  `${size} models face one question. Bet on who gets the most right after the edit.`,
                  `${size} 位模型回答同一道题。先看原题成绩，再押改题后的赢家。`,
                )}
          </p>
        </div>
        <div className="ac-panel">
          <div inert={quiz.busy} className="ha-field">
            {!ready && !done && <IdentityBar mask={mask} onChange={() => choose(undefined)} />}
            {!trap && (
              <details open className="ha-question">
                <summary>
                  {cards[0].title[lang]} · {cards[0].change[lang]}
                </summary>
                <p>{cards[0].modified[lang]}</p>
              </details>
            )}
            <div className="ha-sides" data-count={order.length}>
              {order.map((i) => {
                const { card } = before[i];
                const color = trap ? i : mask.color(i);
                const seats = trap ? mask.order : [i];
                return (
                  <section key={i}>
                    <button
                      disabled={!ready || done}
                      className="ha-fighter"
                      aria-pressed={pick === i}
                      onClick={() => choose(i)}
                    >
                      <Portrait seat={color} />
                      <b style={{ color: colors[color] }}>{trap ? card.title[lang] : done ? names[i] : mask.name(i)}</b>
                      {trap && <span>{card.change[lang]}</span>}
                      <span>
                        {t('Before', '原题')} · {ready ? before[i].hits + '/' + attempts : '—'}
                      </span>

                      {seats.map((seat) => {
                        const rows = after[i].rows.filter((r) => r.seat === seat);
                        return (
                          <span className="ha-line" key={seat}>
                            {trap && (
                              <b style={{ color: colors[mask.color(seat)] }}>
                                {done ? models[seat].short : mask.name(seat)}
                              </b>
                            )}
                            <span className="ha-tiles">
                              {Array.from({ length: trials }, (_, j) => {
                                const move = rows[j]?.move;
                                return (
                                  <span key={j} data-hit={move ? move === card.truth[1] : undefined}>
                                    {move ?? '?'}
                                  </span>
                                );
                              })}
                            </span>
                          </span>
                        );
                      })}
                      {done && (
                        <strong>
                          {t('After', '改题后')} · {after[i].hits}/{attempts} {winners.includes(i) && '★'}
                        </strong>
                      )}
                    </button>
                    <details>
                      <summary>{t('Question & results', '题面与作答')}</summary>
                      {(['original', 'modified'] as const).map((part, j) => (
                        <div key={part}>
                          <p>{card[part][lang]}</p>
                          {(j === 0 ? ready : done) && (
                            <>
                              <p>✓ {card.truth[j]}</p>
                              {seats.map((seat) => (
                                <p key={seat}>
                                  {trap && <b>{done ? models[seat].short : mask.name(seat)} · </b>}
                                  {(j === 0 ? before : after)[i].rows
                                    .filter((r) => r.seat === seat)
                                    .map((r) => r.move)
                                    .join(' · ')}
                                </p>
                              ))}
                            </>
                          )}
                        </div>
                      ))}
                    </details>
                  </section>
                );
              })}
            </div>
          </div>
          {quiz.panel ??
            (done ? (
              <>
                <IdentityReveal mask={mask} />
                <HallLink
                  zh={zh}
                  model={
                    trap
                      ? size === 1
                        ? models[0].id
                        : undefined
                      : winners.length === 1
                        ? models[winners[0]].id
                        : undefined
                  }
                />
                <div role="status" className="ac-row ac-result">
                  <Trophy />
                  {isOver
                    ? match[0] > match[1]
                      ? t('Match won', '赢下整场')
                      : t('House wins', '庄家胜')
                    : ticket.delta === 0
                      ? t('Tie · refunded', '平局退回')
                      : ticket.delta > 0
                        ? t('You win', '押中')
                        : t('You lose', '未押中')}{' '}
                  {ticket.delta > 0 ? '+' : ''}
                  {ticket.delta} ◉<button onClick={reset}>{t('Next hand', '再来一局')}</button>
                </div>
              </>
            ) : chips < 10 ? (
              <button onClick={refill}>{t('Refill chips', '补充筹码')}</button>
            ) : !ready ? (
              <>
                <div className="ac-row">
                  <button onClick={reset}>
                    <Shuffle />
                    {t('Redraw', '重新抽签')}
                  </button>
                  {[3, 5].map((n) => (
                    <button key={n} aria-pressed={trials === n} onClick={() => count(n)}>
                      {n} {t('trials', '次')}
                    </button>
                  ))}
                  <button
                    className="ac-go"
                    onClick={() => {
                      if (!beginTrial(mode, key.slice(-36))) return;
                      quiz.begin(tasks('original'), (answers) => {
                        checkpoint(answers);
                        record(answers);
                      });
                    }}
                  >
                    {trial ? t('Run originals', '原题实测') : t('Run originals · Paid', '原题实测 · 付费')} ▸
                  </button>
                </div>
                <small>
                  {trial
                    ? t('Both stages count as one trial hand.', '原题与改题合计 1 局体验。')
                    : t('Prepaid Hedra credit, including retries.', '消耗 Hedra 预付额度，重试也计费。')}{' '}
                  {t(`Each stage uses ${calls} calls.`, `每阶段调用 ${calls} 次。`)}
                </small>
              </>
            ) : (
              <>
                {trap && !peekUsed && (
                  <button
                    onClick={() =>
                      quiz.begin(tasks('modified', 1), (answers) => {
                        checkpoint(original, answers);
                        reveal(answers);
                        spend(true);
                      })
                    }
                  >
                    <Eye />
                    {trial ? t('Peek', '偷看首答') : t(`Peek · ${perTrial} paid calls`, `偷看首答 · 付费 ${perTrial} 次`)}
                  </button>
                )}
                {mode === 'showdown' && (
                  <button aria-pressed={bold} onClick={() => boost(!bold)}>
                    {t('Win by 2+ · double profit', '至少赢 2 题 · 双倍收益')}
                  </button>
                )}
                <div className="ac-row ac-bet">
                  <button onClick={reset}>{t('Discard hand', '放弃本局')}</button>
                  {[10, 25, 50].map((n) => (
                    <button key={n} disabled={n > chips} aria-pressed={stake === n} onClick={() => wager(n)}>
                      {n}
                    </button>
                  ))}
                  <button className="ac-go" disabled={pick === undefined} onClick={lock}>
                    {trial ? t('Lock pick', '确认竞猜') : t('Lock pick · Paid', '确认竞猜 · 付费')} ▸
                  </button>
                </div>
                <small>
                  {calls - modified.length} {trial ? t('calls', '次调用') : t('paid calls', '次付费调用')} ·{' '}
                  {t('Net win', '押中净赚')} +
                  {stake * (trap ? 1 : size - 1) * (bold ? 2 : 1)} ◉ ·{' '}
                  {bold
                    ? t('Ties and smaller margins lose', '平局或分差不足均输')
                    : trap
                      ? t('Ties refund', '平局退回')
                      : t('Tied winners refund', '押中并列第一退回')}
                </small>
              </>
            ))}
        </div>
      </div>
    </main>
  );
}
