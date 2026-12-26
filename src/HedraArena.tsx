import { recordLiveMatch } from './liveStats';
import { HallLink } from './HallLink';
import { useState } from 'react';
import { Shuffle, Trophy, Eye } from 'lucide-react';
import { useQuiz, type QuizAnswer } from './HedraQuiz';
import { ModelPicker, useEntrants } from './ModelPicker';
import { challenges, type Lang, type Challenge, type Text } from './lab';
import { usePurse, type Mode, type Ticket } from './parlor';
import { shuffle } from './identityRules';
import { useIdentity, IdentityBar, IdentityReveal } from './identity';
import { Portrait, colors } from './CasinoArt';
import { label } from './arcadeKit';
import './arcade.css';
import './hedraArena.css';

type Props = { mode: Mode; lang: Lang; toggle: () => void; title: Text; demo: () => void };
type Entry = { card: Challenge; seat: number };
function draw(mode: Mode) {
  const [a, b] = shuffle(challenges);
  return {
    key: mode + '-hedra-' + crypto.randomUUID(),
    entries: [{ card: a, seat: 0 }, mode === 'trap' ? { card: b, seat: 0 } : { card: a, seat: 1 }],
  };
}
function scores(entries: Entry[], answers: QuizAnswer[], side: 0 | 1) {
  return entries.map(({ seat, card }) => {
    const rows = answers.filter((r) => r.seat === seat && r.id === card.id);
    return { rows, hits: rows.filter((r) => r.move === card.truth[side]).length };
  });
}
export function compareArena(mode: Mode, before: number[], after: number[]) {
  const points = after.map((n, i) => (mode === 'trap' ? before[i] - n : n));
  return points[0] === points[1] ? null : points[0] > points[1] ? (0 as const) : (1 as const);
}

export function HedraArena({ mode, lang, toggle, title, demo }: Props) {
  const zh = lang === 'zh',
    t = (en: string, cn: string) => (zh ? cn : en);
  const { chips, settle, refill } = usePurse();
  const [round, setRound] = useState(() => draw(mode));
  const { entries, key } = round;
  const [trials, count] = useState(3);
  const [original, record] = useState<QuizAnswer[]>([]);
  const [modified, reveal] = useState<QuizAnswer[]>([]);
  const [ticket, show] = useState<Ticket>();
  const [pick, choose] = useState<0 | 1>();
  const [amount, wager] = useState(10);
  const [bold, boost] = useState(false);
  const [match, score] = useState([0, 0]);
  const [peek, look] = useState(false);
  const [peekUsed, spend] = useState(false);
  const trap = mode === 'trap';
  const [models, setModels] = useEntrants('arena-' + mode, trap ? 1 : 2);
  const names = entries.map((e) => models[e.seat].name);
  const mask = useIdentity(key, trap ? [names[0]] : names, lang, { single: trap, pick: trap ? 0 : pick });
  const order = trap ? [0, 1] : mask.order;
  const quiz = useQuiz('arena', zh);
  const stake = chips < amount ? 10 : amount;
  const before = scores(entries, original, 0),
    after = scores(entries, modified, 1);
  const ready = !!original.length;
  const done = !!ticket;
  const isOver = match.some((n) => n >= 2);
  const tasks = (side: 'original' | 'modified', n = trials) =>
    Array.from({ length: n }, () =>
      entries.map((e) => ({ side, id: e.card.id, seat: e.seat, modelId: models[e.seat].id })),
    ).flat();
  function reset() {
    setRound(draw(mode));
    record([]);
    reveal([]);
    show(undefined);
    choose(undefined);
    look(false);
    if (isOver) {
      score([0, 0]);
      spend(false);
    }
  }
  function lock() {
    if (pick === undefined || !ready || done || chips < stake) return;
    const remaining = tasks('modified', trials - modified.length / 2);
    quiz.begin(remaining, (rows) => {
      const all = [...modified, ...rows];
      const results = scores(entries, all, 1).map((e) => e.hits);
      const winner = compareArena(
        mode,
        before.map((e) => e.hits),
        results,
      );
      const labels = entries.map(({ card }, i) => (trap ? card.title : label(names[i], names[i])));
      const line = results.map((n, i) => before[i].hits + ' → ' + n).join('  /  ');
      const slip = settle(
        {
          key,
          mode,
          title: label('Hedra · ' + title.en, 'Hedra · ' + title.zh),
          left: labels[0],
          right: labels[1],
          winner,
          prompt: entries[0].card.modified,
          question: trap ? label('Larger drop', '下滑更多') : label('Higher score', '分数更高'),
          sampleIds: [],
          clue: label(names.join(' / '), names.join(' / ')),
          verdict: label(line, line),
          ...(bold ? { margin: Math.abs(results[0] - results[1]) } : {}),
        },
        pick,
        stake,
      );
      const resultsByModel = trap
        ? [{ model: models[0].id, outcome: 'scored' as const, hits: results[0] + results[1], attempts: 2 * trials }]
        : entries.map((e, i) => ({
            model: models[e.seat].id,
            outcome: winner === null ? ('tie' as const) : winner === i ? ('win' as const) : ('loss' as const),
            hits: results[i],
            attempts: trials,
          }));
      recordLiveMatch({ id: key, game: mode, mode: 'pick', results: resultsByModel });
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
          <strong>HEDRA · {t('LIVE', '实时')}</strong>
          {!ready && !quiz.busy && !match.some(Boolean) && (
            <ModelPicker
              game={mode}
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
                  'One model, two edits. Compare the drop from its original score.',
                  '同一模型挑战两道题。比较改题前后答对次数的降幅。',
                )
              : t(
                  'Both models face the same question. Bet on the changed version.',
                  '两个模型回答同一道题。先看原题成绩，再押改题后的赢家。',
                )}
          </p>
        </div>
        <div className="ac-panel">
          <div inert={quiz.busy} className="ha-field">
            {!ready && !done && <IdentityBar mask={mask} onChange={() => choose(undefined)} />}
            {trap && <strong>{done ? names[0] : mask.name(0)}</strong>}
            {!trap && (
              <details open className="ha-question">
                <summary>
                  {entries[0].card.title[lang]} · {entries[0].card.change[lang]}
                </summary>
                <p>{entries[0].card.modified[lang]}</p>
              </details>
            )}
            <div className="ha-sides">
              {order.map((i) => {
                const { card } = entries[i],
                  color = mask.color(trap ? 0 : i);
                return (
                  <section key={i}>
                    <button
                      disabled={!ready || done}
                      className="ha-fighter"
                      aria-pressed={pick === i}
                      onClick={() => choose(i as 0 | 1)}
                    >
                      <Portrait seat={color} />
                      <b style={{ color: colors[color] }}>{trap ? card.title[lang] : done ? names[i] : mask.name(i)}</b>
                      {trap && <span>{card.change[lang]}</span>}
                      <span>
                        {t('Before', '原题')} · {ready ? before[i].hits + '/' + trials : '—'}
                      </span>
                      <div className="ha-tiles">
                        {Array.from({ length: trials }, (_, j) => {
                          const move = after[i].rows[j]?.move;
                          return (
                            <span key={j} data-hit={move ? move === card.truth[1] : undefined}>
                              {move ?? '?'}
                            </span>
                          );
                        })}
                      </div>
                      {done && (
                        <strong>
                          {t('After', '改题后')} · {after[i].hits}/{trials} {ticket?.hand.winner === i && '★'}
                        </strong>
                      )}
                    </button>
                    <details>
                      <summary>{t('Question & results', '题面与作答')}</summary>
                      <p>{card.original[lang]}</p>
                      {ready && (
                        <p>
                          {before[i].rows.map((r) => r.move).join(' · ')}　✓ {card.truth[0]}
                        </p>
                      )}
                      <p>{card.modified[lang]}</p>
                      {done && (
                        <p>
                          {after[i].rows.map((r) => r.move).join(' · ')}　✓ {card.truth[1]}
                        </p>
                      )}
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
                      ? models[0].id
                      : ticket?.hand.winner != null
                        ? models[entries[ticket.hand.winner].seat].id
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
                  <button className="ac-go" onClick={() => quiz.begin(tasks('original'), record)}>
                    {t('Run originals · Paid', '原题实测 · 付费')} ▸
                  </button>
                </div>
                <small>
                  {t('Prepaid Hedra credit. Each stage uses ', '消耗 Hedra 预付额度。原题与改题两阶段各 ')}
                  {trials * 2}
                  {t(' calls. Retries also cost credit.', ' 次调用。重试也计费。')}
                </small>
              </>
            ) : (
              <>
                {trap && !peekUsed && (
                  <button
                    onClick={() =>
                      quiz.begin(tasks('modified', 1), (answers) => {
                        reveal(answers);
                        look(true);
                        spend(true);
                      })
                    }
                  >
                    <Eye />
                    {t('Peek · 2 paid calls', '偷看首答 · 付费 2 次')}
                  </button>
                )}
                {mode === 'showdown' && (
                  <button aria-pressed={bold} onClick={() => boost(!bold)}>
                    {t('Win by 2+ · double profit', '至少赢 2 题 · 双倍收益')}
                  </button>
                )}
                <div className="ac-row ac-bet">
                  {[10, 25, 50].map((n) => (
                    <button key={n} disabled={n > chips} aria-pressed={stake === n} onClick={() => wager(n)}>
                      {n}
                    </button>
                  ))}
                  <button className="ac-go" disabled={pick === undefined} onClick={lock}>
                    {t('Lock pick · Paid', '确认竞猜 · 付费')} ▸
                  </button>
                </div>
                <small>
                  {2 * trials - (peek ? 2 : 0)} {t('paid calls', '次付费调用')} ·{' '}
                  {bold ? t('Ties and smaller margins lose', '平局或分差不足均输') : t('Ties refund', '平局退回')}
                </small>
              </>
            ))}
        </div>
      </div>
    </main>
  );
}
