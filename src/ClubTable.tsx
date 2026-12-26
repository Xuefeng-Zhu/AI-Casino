import { HallLink } from './HallLink';
import { recordLiveMatch } from './liveStats';
import { ClubUnavailable } from './ClubUnavailable';
import { IdentityBar, IdentityReveal } from './identity';
import { roles } from './identityRules';
import { pokerResults, usePokerSeats } from './pokerSeats';
import { useState, useRef, useEffect } from 'react';
import type { Lang } from './lab';
import { Fan } from './BlackjackTable';
import { usePurse } from './parlor';
import { Modes } from './Modes';
import { SeatHint } from './SeatHint';
import {
  apply,
  bidParts,
  clubBot,
  viewForActor,
  cost,
  createClub,
  profit,
  potOf,
  options,
  type Club,
  type Kind,
  type Entry,
} from './clubGame';
import { clubEntrants, clubModelSeat, hedraClubMatch, nextMatch, restore } from './clubRun';
import { hedraEnabled, hedraError, requestMove } from './hedraGames';
import { beginTrial, isTrial } from './hostedAccess';
import { ModelPicker, useLineup } from './ModelPicker';
import { rankThree } from './threeCard';
import { beep } from './tableFx';
import './club.css';
const sign = (n: number) => (n > 0 ? '+' + n : String(n));
const dots = ['', '5', '19', '159', '1379', '13579', '134679'];
function Die({ value, hot = false }: { value: number; hot?: boolean }) {
  return (
    <span className={'club-die v' + value + (hot ? ' hot' : '')} role="img" aria-label={String(value)}>
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} className={dots[value].includes(String(i + 1)) ? 'pip' : ''} />
      ))}
    </span>
  );
}
function BidBar({ g, lang, move }: { g: Club; lang: Lang; move: (v: string) => void }) {
  const zh = lang === 'zh';
  const legal = options(g);
  const opening = legal.find((x) => x.startsWith('bid:'));
  const [number, face] = opening ? bidParts(opening) : [0, 0];
  const [n, setN] = useState(number);
  const [v, setV] = useState(face);
  const change = (next: number) => {
    setN(next);
    if (!legal.includes('bid:' + next + ':' + v)) setV(face);
  };
  return (
    <>
      {opening && (
        <div className="club-bids">
          <button aria-label={zh ? '减少数量' : 'Fewer'} disabled={n <= number} onClick={() => change(n - 1)}>
            −
          </button>
          <strong>{n} ×</strong>
          <button
            aria-label={zh ? '增加数量' : 'More'}
            disabled={n >= g.active.length * 5}
            onClick={() => change(n + 1)}
          >
            +
          </button>
          {[1, 2, 3, 4, 5, 6].map((x) => (
            <button
              aria-label={(zh ? '点数 ' : 'Face ') + x}
              key={x}
              disabled={!legal.includes('bid:' + n + ':' + x)}
              aria-pressed={v === x}
              onClick={() => setV(x)}
            >
              <Die value={x} />
            </button>
          ))}
        </div>
      )}
      {opening && (
        <button className="ht-move" onClick={() => move('bid:' + n + ':' + v)}>
          {zh ? '叫骰 ' : 'Bid '}
          {n} × {v}
        </button>
      )}
      {g.bid && (
        <button className="ht-move allin" onClick={() => move('challenge')}>
          {zh ? '开盅' : 'Challenge'}
        </button>
      )}
    </>
  );
}
export function ClubTable({
  kind,
  watch,
  lang,
  toggle,
}: {
  kind: Kind;
  watch: boolean;
  lang: Lang;
  toggle: () => void;
}) {
  const zh = lang === 'zh',
    dice = kind === 'dice';
  const t = (en: string, cn: string) => (zh ? cn : en);
  const storage = 'ai-casino:club-v1-' + kind + watch;
  const [run, setRun] = useState(() => restore(kind, storage, watch));
  const [entrants, chooseEntrants] = useLineup(watch ? kind + 'Race' : kind, 3);
  const [duel, setDuel] = useState(false);
  // Never restore authorization to spend from storage. A resumed hand needs a fresh click.
  const [confirmed, confirm] = useState(false);
  const [failure, fail] = useState<Error>();
  const { chips, settlePoker, settleEliminatedPick, refill, history } = usePurse();
  const help = useRef<HTMLDialogElement>(null),
    review = useRef<HTMLDialogElement>(null);
  const receipt = run.receipt ?? history.find((t) => t.id === run.id);
  const started = !!receipt || !!run.game;
  const paid = started ? run.hedra === true : hedraEnabled && (watch || run.hedra !== false);
  const picking = watch && !started;
  const g = run.game;
  const done = !!g?.winners.length;
  const { mask, profiles, names, name, style, opponents } = usePokerSeats(
    run.id,
    lang,
    watch,
    run.pick,
    started,
    done,
    run.profiles,
    paid,
    started ? clubEntrants(run) : entrants,
    run.assignment,
  );
  const stake =
    receipt?.stake ??
    (paid && watch && started ? run.stake : Math.min(run.stake, chips >= 50 ? 50 : chips >= 20 ? 20 : 10));
  const unsettled = watch && paid && !receipt && chips < stake;
  const actor = g?.actor ?? -1;
  const last = g?.log.at(-1);
  const moves = g ? options(g) : [];
  const delta = done ? profit(g!) : [];
  const multiple = opponents.length - 1;
  const results =
    paid && done && g.log.some((e) => watch || e.actor !== 0)
      ? pokerResults(watch, profiles, clubEntrants(run), g.winners)
      : undefined;
  const picked = run.pick;
  const eliminated = watch && paid && !!g && !done && picked !== undefined && !g.active.includes(picked);
  const lostLabel = eliminated
    ? mask.blind
      ? roles[mask.assignment.roles[profiles[picked]]]
      : { en: names[picked], zh: names[picked] }
    : undefined;
  const exitLabel = eliminated ? t('Stop watching', '停止观战') : t('Cancel hand', '取消本局');
  const category = (cards: string[]) =>
    (zh
      ? ['散牌', '对子', '顺子', '金花', '同花顺', '豹子']
      : ['High card', 'Pair', 'Straight', 'Flush', 'Straight flush', 'Trips'])[rankThree(cards).category];
  const labels: Record<string, string> = {
    look: t('Look', '看牌'),
    call: t('Call', '跟注'),
    raise: t('Raise', '加注'),
    fold: t('Fold', '弃牌'),
    challenge: t('Challenge', '开盅'),
  };
  function action(m: string) {
    if (m.startsWith('bid:')) return t('Bid ', '叫 ') + bidParts(m).join(' × ');
    if (m.startsWith('duel:')) return t('Duel ', '比 ') + name(Number(m.slice(5)));
    return labels[m];
  }
  const describe = (e: Entry) =>
    name(e.actor) +
    ' · ' +
    action(e.move) +
    (e.cost ? ' ' + e.cost : '') +
    (e.count !== undefined ? t(' · Actual ', ' · 实有 ') + e.count + ' × ' + bidParts(e.bid!)[1] : '');
  const losers = last?.out !== undefined ? name(last.out) + t(' out', ' 出局') : '';
  const visibleLast = !dice || last?.round === g?.round ? last : undefined;
  const live = !!g && !done && !picking;
  const suspended = live && paid && (!confirmed || !hedraEnabled);
  const modelTurn = live && paid && !g?.pause && (watch || actor !== 0);
  const trial = isTrial();
  const hedraLabel = trial ? t('Hedra · Trial', 'Hedra · 体验') : t('Hedra · Paid', 'Hedra · 付费');
  const source = paid ? hedraLabel : t('Local bots', '本地 AI');
  useEffect(() => {
    try {
      sessionStorage.setItem(storage, JSON.stringify(run));
    } catch {}
  }, [storage, run]);
  useEffect(() => {
    const { game, pick, stake, id } = run;
    if (!game || run.receipt || unsettled) return;
    if (lostLabel && pick !== undefined) {
      const loss = receipt ?? settleEliminatedPick(id, game, pick, stake, lostLabel);
      if (loss) setRun({ ...run, receipt: loss });
      return;
    }
    if (!game.winners.length) return;
    const settled =
      receipt ??
      settlePoker(id, names, profit(game), watch ? stake : game.limit, watch ? pick : undefined, {
        kind,
        winners: game.winners,
      });
    if (settled) setRun({ ...run, receipt: settled });
  }, [run, receipt, unsettled, lostLabel, settleEliminatedPick, settlePoker, names, watch, kind]);
  // A lost pick settles the wallet, but the Hall needs the actual final standings.
  useEffect(() => {
    if (done && receipt && results) recordLiveMatch({ id: run.id, game: kind, mode: watch ? 'pick' : 'play', results });
  }, [done, receipt, results, run.id, kind, watch]);
  useEffect(() => {
    if (paid || watch || !g || done || g.pause || actor === 0) return;
    const timer = setTimeout(
      () => {
        beep(395, 515);
        setRun({ ...run, game: apply(g, clubBot(g, Math.random, profiles[g.actor])) });
      },
      last?.move.startsWith('duel:') ? 2400 : 1050,
    );
    return () => clearTimeout(timer);
  }, [actor, g, run, done, watch, paid]);

  useEffect(() => {
    if (!paid || !hedraEnabled || !confirmed || !run.game || done) return;
    const game = run.game;
    // Dice players decide when to roll again. In spectator mode rerolls are free.
    if (!watch && (game.pause || game.actor === 0)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const advance = async () => {
      try {
        let next: Club;
        if (game.pause) next = apply(game, 'roll');
        else {
          const seat = clubModelSeat(game, run.profiles!, watch);
          const view = { ...viewForActor(game), limit: game.limit };
          const modelId = clubEntrants(run)[seat].id;
          const answer = await requestMove(kind, seat, view, signal, modelId);
          if (signal.aborted) return;
          if (answer.model !== modelId || !view.moves.includes(answer.move)) throw Error('model');
          next = apply(game, answer.move, answer.en && answer.zh ? { en: answer.en, zh: answer.zh } : undefined);
        }
        if (!signal.aborted) {
          setRun({ ...run, game: next });
          beep(395, 515);
        }
      } catch (error) {
        if (!signal.aborted) {
          fail(error instanceof Error ? error : Error('offline'));
          confirm(false);
        }
      }
    };
    // One request per actor turn. Toggling the language does not restart it.
    const timer = window.setTimeout(advance, game.pause ? 2200 : 450);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [run, kind, watch, paid, confirmed, done]);

  function startHedra() {
    if (!hedraEnabled || started || chips < 10 || (watch && picked === undefined)) return;
    if (!beginTrial(kind, run.id.slice(kind.length + 1))) return;
    setRun(
      hedraClubMatch({ ...run, assignment: mask.assignment }, watch, kind, chips, profiles, stake, undefined, entrants),
    );
    fail(undefined);
    confirm(true);
    beep(345, 560);
  }
  function next() {
    setRun({ ...nextMatch(kind, run), hedra: paid });
    setDuel(false);
    fail(undefined);
    confirm(false);
  }
  function play(move: string) {
    if (!g || watch || done || (!g.pause && actor !== 0)) return;
    setDuel(false);
    setRun({ ...run, game: apply(g, move) });
    beep(475, 580);
  }
  function finishSpectating() {
    let current = run.game;
    if (paid || watch || !current || current.active.includes(0)) return;
    while (!current.winners.length)
      current = apply(current, current.pause ? 'roll' : clubBot(current, Math.random, profiles[current.actor]));
    setRun({ ...run, game: current });
  }
  const showAll = done || g?.pause;
  function seat(i: number) {
    const out = g && !g.active.includes(i);
    const reveal = g && (showAll || (!watch && i === 0 && (dice || g.seen[i])) || watch);
    const cards = reveal ? g.hands[i] : [];
    const latest = g?.log
      .slice()
      .reverse()
      .find((e) => e.actor === i && (done || !dice || e.round === g.round));
    const comment = done ? latest?.[lang] : undefined;
    const bid = g?.bid ? bidParts(g.bid) : [];
    const matches = cards.filter((c) => +c === bid[1]).length;
    const detail = out
      ? t('Out', '出局')
      : picking
        ? picked === i
          ? t('Your pick', '已选中')
          : t('Pick', '选我')
        : !g
          ? style(i)
          : dice
            ? latest
              ? action(latest.move)
              : t('Ready', '就绪')
            : cards.length
              ? category(cards)
              : g.seen[i]
                ? t('Seen', '已看牌')
                : t('Blind', '闷牌');
    const note =
      comment ??
      (out && dice && !cards.length
        ? t('Eliminated in a previous round', '此前已出局')
        : !g
          ? source + ' · ' + detail
          : !dice
            ? (done ? category(g.hands[i]) + ' · ' : '') +
              (g.seen[i]
                ? t('Looked · pays double', '已看牌 · 跟注翻倍')
                : t('Blind · base price', '闷牌 · 按底价跟注')) +
              t(' · Paid ', ' · 已投 ') +
              g.paid[i]
            : showAll && cards.length
              ? t('Matching dice: ', '本轮命中 ') + matches + ' / 5'
              : t('Dice in play: ', '场上骰子 ') +
                g.active.length * 5 +
                (g.bid ? t(' · Bid ', ' · 当前叫骰 ') + bid.join(' × ') : t(' · No wilds', ' · 无万能点')));
    const cls =
      'ht-seat ' +
      (out ? 'folded ' : '') +
      (live && !g?.pause && i === actor ? 'active ' : '') +
      (picked === i ? 'chosen ' : '') +
      (g?.winners.includes(i) ? 'won' : '');
    const body = (
      <>
        {!picking && (watch || i !== 0) && (
          <SeatHint
            lang={lang}
            name={name(i)}
            action={latest ? describe(latest) : detail}
            note={note}
            model={!!comment}
          />
        )}
        {dice ? (
          <div className="club-cup" key={run.id + '-' + g?.round}>
            {cards.length ? (
              cards.map((v, j) => <Die key={j} value={Number(v)} hot={!!showAll && Number(v) === bid[1]} />)
            ) : out ? (
              <span className="club-out">×</span>
            ) : (
              <span
                className={'cup-art cup-' + (i === 0 && !watch ? 0 : 1 + mask.color(profiles[i]))}
                aria-label={t('Covered cup', '未开盅')}
              >
                ◆
              </span>
            )}
          </div>
        ) : (
          <Fan cards={cards.length ? cards : [null, null, null]} id={run.id + i} seat={0} lang={lang} label={name(i)} />
        )}
        <span className="bj-ribbon">
          {name(i)} {g && <strong>{done ? sign(delta[i]) : !dice ? g.paid[i] : ''}</strong>}
        </span>
        <span className="ht-detail">{detail}</span>
      </>
    );
    return picking ? (
      <button
        key={i}
        className={cls}
        aria-pressed={picked === i}
        onClick={() => {
          setRun({ ...run, hedra: paid, pick: i });
          beep(520);
        }}
      >
        {body}
      </button>
    ) : (
      <div className={cls} key={i} tabIndex={watch || i > 0 ? 0 : undefined}>
        {body}
      </div>
    );
  }
  const banner = done
    ? g!.winners.map(name).join(' + ') + t(' wins', ' 获胜')
    : picking
      ? t('Pick the champion', '选择冠军')
      : !g
        ? dice
          ? t('Five dice each', '每人五枚骰子')
          : t('Three cards each', '每人三张牌')
        : visibleLast
          ? describe(visibleLast)
          : dice
            ? t('Opening bid', '本轮首叫')
            : t('Cards dealt face down', '闷牌开局');
  const sub = done
    ? unsettled
      ? t('Insufficient chips. No settlement.', '筹码不足，本局未结算。')
      : watch && !receipt
        ? t('Settling…', '结算中…')
        : t('Your net ', '你的净收益 ') + sign(receipt?.delta ?? delta[0])
    : picking
      ? picked === undefined
        ? t(`Select a seat · Win ${multiple} to 1`, `点选座位 · 独赢净赚 ${multiple} 倍`)
        : t('Backing ', '押 ') + name(picked) + ' · ' + sign(stake * multiple)
      : !g
        ? dice
          ? t('Entry 10 · Last one wins ', '每人 10 · 最后赢家拿 ') + names.length * 10
          : t('Ante 1 · Limit ', '底注 1 · 最多投入 ') + Math.min(97, chips)
        : g.pause
          ? losers
          : (!dice && losers ? losers + ' · ' : '') +
            (!watch && !actor ? t('Your turn', '轮到你了') : name(actor) + t(' to act', ' 行动'));
  const duels = moves.filter((m) => m.startsWith('duel:'));
  if (watch && !g && !hedraEnabled) return <ClubUnavailable game={kind} lang={lang} toggle={toggle} />;
  return (
    <main className={'pt bj hold club ' + kind} lang={lang}>
      <div className="pt-scene" aria-hidden="true" />
      <a href="#lobby" className="pt-lobby">
        ‹ {t('Lobby', '大厅')}
      </a>
      <button className="pt-lang" onClick={toggle}>
        {t('中文', 'English')}
      </button>
      <Modes game={kind} lang={lang} watch={watch} />
      <div className="pt-wallet">
        <i className="pt-coin" />
        {chips.toLocaleString('en-US')}
      </div>
      <button className="bj-rules" aria-label={t('Rules', '规则')} onClick={() => help.current?.showModal()}>
        ? <span>{t('Rules', '规则')}</span>
      </button>
      <section className="ht-room">
        <div className={watch || paid ? 'ht-heading' : 'ht-heading local'}>
          {(!g || picking) && (
            <IdentityBar
              mask={mask}
              onChange={() => {
                if (watch) setRun({ ...run, pick: undefined });
              }}
            />
          )}
          {!started && !watch && hedraEnabled ? (
            <div className="id-bar club-source" role="group" aria-label={t('Opponent source', '对手来源')}>
              {[true, false].map((value) => (
                <button
                  type="button"
                  key={String(value)}
                  aria-pressed={paid === value}
                  onClick={() => {
                    if (value !== paid)
                      setRun({ ...run, id: kind + '-' + crypto.randomUUID(), hedra: value, pick: undefined });
                  }}
                >
                  {value ? hedraLabel : t('Local bots', '本地 AI')}
                </button>
              ))}
            </div>
          ) : (
            <div className="ht-source">
              {source} · {t('Round ', '第 ')}
              {g?.round ?? 1}
              {zh ? ' 轮' : ''}
            </div>
          )}
          {!started && paid && (
            <ModelPicker
              game={kind}
              mode={watch ? 'pick' : 'play'}
              zh={zh}
              models={entrants}
              onChange={(nextRoster) => {
                chooseEntrants(nextRoster);
                setRun({ ...run, id: kind + '-' + crypto.randomUUID(), pick: undefined });
              }}
            />
          )}
        </div>
        <div className="ht-rivals" data-rivals={opponents.length}>
          {opponents.map(seat)}
        </div>
        <div className="ht-pot">
          {g && dice && g.bid ? (
            <>
              {t('Bid', '叫骰')} <b>{bidParts(g.bid)[0]} × </b>
              <Die value={bidParts(g.bid)[1]} />
            </>
          ) : (
            <>
              {dice ? t('No wilds', '无万能点') : t('Blind ', '闷注 ') + (g?.price ?? 1)}{' '}
              <b>
                {t('Pot ', '底池 ')}
                {g ? potOf(g) : 0}
              </b>
            </>
          )}
        </div>
        <div className="ht-announcement" role="status">
          <strong>{banner}</strong>
          <span>{sub}</span>
          {paid && !started && (
            <small>
              {trial
                ? t('All AI moves count as one game.', '整场 AI 行动只计 1 局体验。')
                : t('Each AI turn uses prepaid Hedra credit.', '每次 AI 行动都会消耗 Hedra 预付额度。')}
            </small>
          )}
          {suspended && (
            <small role="alert">
              {!hedraEnabled
                ? t('Hedra offline', 'Hedra 未启用')
                : failure
                  ? hedraError(failure, zh)
                  : trial
                    ? t('Game paused.', '对局已暂停。')
                    : t('Paused. Resume to spend Hedra credit.', '已暂停，继续将消耗 Hedra 额度。')}
            </small>
          )}
          {watch && !done && !dice && (
            <small>
              {t('Spectator view · Bots must look to see their cards', '观众视角 · 看牌后模型才知道自己的牌')}
            </small>
          )}
          {done && last && <small>{describe(last)}</small>}
          {done && !dice && g && (
            <small>{g.winners.map((i) => name(i) + ' · ' + category(g.hands[i])).join(' / ')}</small>
          )}
          {watch && started && (
            <small>
              {eliminated && receipt
                ? name(picked!) + t(' out · Settled ', ' 已出局 · 已结算 ') + sign(receipt.delta)
                : t('Your pick · ', '你押了 ') + name(picked!) + ' · ' + stake}
            </small>
          )}
        </div>
        {!watch && seat(0)}
        {done && <IdentityReveal mask={mask} />}
        <div className="ht-controls">
          {done ? (
            <>
              {receipt && results && <HallLink zh={zh} model={results.find((r) => r.outcome === 'win')?.model} />}
              <button className="bj-review" onClick={() => review.current?.showModal()}>
                {t('Decisions', '决策解读')}
              </button>
              <button className="pt-primary" disabled={!receipt && !unsettled} onClick={next}>
                {t('Next hand', '下一局')}
              </button>
            </>
          ) : suspended ? (
            <>
              {hedraEnabled && (
                <button
                  className="pt-primary"
                  onClick={() => {
                    if (!failure && !beginTrial(kind, run.id.slice(kind.length + 1))) return;
                    fail(undefined);
                    confirm(true);
                  }}
                >
                  {trial
                    ? failure
                      ? t('Retry', '重试')
                      : t('Resume', '继续')
                    : failure
                      ? t('Retry · Paid', '重试 · 付费')
                      : t('Resume · Paid', '继续 · 付费')}
                </button>
              )}
              <button className="bj-review" onClick={next}>
                {exitLabel}
              </button>
            </>
          ) : paid && (modelTurn || (watch && g?.pause)) ? (
            <>
              <span>{g?.pause ? t('Rerolling', '准备重摇') : t('Waiting for ', '等待 ') + name(actor)} …</span>
              <button className="bj-review" onClick={next}>
                {exitLabel}
              </button>
            </>
          ) : (!g || picking) && chips < 10 ? (
            <button className="pt-primary" onClick={refill}>
              {t('Refill', '补充筹码')}
            </button>
          ) : picking ? (
            <>
              {[10, 20, 50].map((n) => (
                <button
                  key={n}
                  className={'pt-chip ' + (stake === n ? 'chosen' : '')}
                  aria-label={t('Stake ', '下注 ') + n}
                  data-value={n}
                  disabled={chips < n}
                  aria-pressed={stake === n}
                  onClick={() => setRun({ ...run, stake: n })}
                />
              ))}
              <button className="pt-primary" onClick={startHedra} disabled={picked === undefined}>
                {trial ? t('Lock pick', '确认下注') : t('Bet · Paid', '确认下注 · 付费')}
              </button>
            </>
          ) : !g ? (
            <button
              className="pt-primary"
              onClick={() => {
                if (paid) return startHedra();
                setRun({
                  ...run,
                  hedra: false,
                  profiles,
                  game: createClub(
                    kind,
                    4,
                    Math.floor(Math.random() * 2147483646) + 1,
                    run.first % 4,
                    dice ? 10 : Math.min(97, chips),
                  ),
                });
                beep(345, 560);
              }}
            >
              {dice ? t('Roll dice', '摇骰子') : t('Deal', '发牌')}
              {paid && !trial && t(' · Paid', ' · 付费')}
            </button>
          ) : !g.active.includes(0) ? (
            <>
              {g.pause ? (
                <button className="ht-move" onClick={() => play('roll')}>
                  {t('Next roll', '下一轮')}
                </button>
              ) : (
                <span>{t('Spectating', '观战中')}</span>
              )}
              {!paid && (
                <button className="bj-review" onClick={finishSpectating}>
                  {t('See result', '查看结果')}
                </button>
              )}
            </>
          ) : g.pause ? (
            <button className="pt-primary" onClick={() => play('roll')}>
              {t('Next roll', '下一轮')}
            </button>
          ) : actor !== 0 ? (
            <span>{t('Waiting for ', '等待 ') + name(actor)} …</span>
          ) : dice ? (
            <BidBar key={g.log.length} g={g} lang={lang} move={play} />
          ) : duel ? (
            <>
              {duels.map((m) => (
                <button className="ht-move allin" key={m} onClick={() => play(m)}>
                  {action(m)} · {cost(g, m)}
                </button>
              ))}
              <button className="ht-move" onClick={() => setDuel(false)}>
                {t('Back', '返回')}
              </button>
            </>
          ) : (
            <>
              {moves
                .filter((m) => !m.startsWith('duel:'))
                .map((m) => (
                  <button key={m} className={'ht-move ' + m} onClick={() => play(m)}>
                    {action(m)}
                    {cost(g, m) ? ' ' + cost(g, m) : ''}
                  </button>
                ))}
              {!!duels.length && (
                <button className="ht-move allin" onClick={() => setDuel(true)}>
                  {t('Duel ', '比牌 ') + cost(g, duels[0])}
                </button>
              )}
            </>
          )}
        </div>
      </section>
      <dialog ref={help} className="pt-dialog">
        <button className="bj-close" onClick={() => help.current?.close()}>
          ×
        </button>
        <h2>{dice ? t('Liar’s Dice', '吹牛骰') : t('Zha Jin Hua', '炸金花')}</h2>
        {dice ? (
          <>
            <p>
              {t(
                'Each player puts in 10 and rolls five dice. No wilds. A bid of 4 × 3 claims at least four threes across all cups. Open with at least as many dice as players.',
                '每人放入 10 枚虚拟筹码，摇五枚骰子。没有万能点。叫 4 × 3 表示全场至少有四个三点。首叫数量不能低于在场人数。',
              )}
            </p>
            <p>
              {t(
                'Raise the count, or keep it and raise the face. Challenge to reveal the dice. If the claim holds, the challenger is out. Otherwise the bidder is out. Survivors reroll until one wins the pot.',
                '加数量，或保持数量提高点数。开盅后，叫骰成立则挑战者出局，否则叫骰者出局。幸存者重摇，最后一人赢走底池。',
              )}
            </p>
          </>
        ) : (
          <>
            <p>
              {t(
                'Ante 1. Play blind, or look and pay twice the blind rate. A raise doubles the base, up to 4. From round two, duel a rival for twice the call cost. The weaker hand leaves. The challenger loses a tie.',
                '底注 1。闷牌按底价跟注，看牌后跟注翻倍。加注让底价翻倍，最高 4。第二轮起可支付两倍跟注额指定比牌，弱者出局，平手发起者出局。',
              )}
            </p>
            <p>
              {t(
                'Trips > straight flush > flush > straight > pair > high card. A23 is lowest. After six rounds or if a player cannot cover the next call, remaining hands show down and equal hands split the pot.',
                '豹子 ＞ 同花顺 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 散牌。A23 最小。满六轮或有人不够下次跟注时自动摊牌，同牌力平分底池。',
              )}
            </p>
          </>
        )}
        <p>
          {paid && trial
            ? t(
                'Play and Pick share three free games. Retrying a move stays in the same game.',
                '亲自上桌和押冠军共用 3 局免费体验。同局重试不额外计次。',
              )
            : paid
              ? t(
                  `${opponents.length} Hedra models play live. Each model action and retry spends prepaid API credit. Calls already sent may still be billed after cancellation.`,
                  `${opponents.length} 位 Hedra 模型实时决策。每次 AI 行动和重试都会消耗 API 预付额度。取消后已发出的请求仍可能计费。`,
                )
              : t('Three local bots. Hover or tap a seat for details.', '对手为三位本地 AI。悬停或点按座位查看解读。')}
        </p>
        {paid && !watch && <p>{t('Cancelling an unfinished hand costs no chips.', '取消未完对局不扣筹码。')}</p>}
        {paid && watch && (
          <p>
            {t(
              `A sole winner pays ${multiple} to 1. Shared wins refund your stake. If your pick is eliminated, you lose your stake immediately. Cancel before elimination to keep it.`,
              `押中独赢净赚 ${multiple} 倍，押中并列退注。所押选手出局时立即扣除下注，出局前取消不扣筹码。`,
            )}
          </p>
        )}
        <p>
          {t(
            'Blind play reveals each opponent’s identity when the hand ends. Open play shows names from the start.',
            '盲选模式在本局结束时揭晓对手身份，明牌模式从开局就显示名字。',
          )}
        </p>
        <p>{t('Virtual chips only. No cash value.', '仅限虚拟筹码，无现金价值。')}</p>
      </dialog>
      {done && (
        <dialog ref={review} className="pt-dialog ht-notes">
          <button className="bj-close" onClick={() => review.current?.close()}>
            ×
          </button>
          <h2>{t('Decisions', '决策解读')}</h2>
          <p>
            {paid
              ? t('Hedra · Moves and optional public comments', 'Hedra · 动作和可选公开简评')
              : t('Action history · Local bots', '公开行动记录 · 本地 AI')}
          </p>
          {!dice &&
            g &&
            g.hands.map((cards, i) => (
              <p key={name(i)}>
                {name(i)} · {cards.join(' ')} · {category(cards)}
              </p>
            ))}
          {g!.log.map((e, j) => (
            <p key={j}>
              <b>
                {t('Round ', '第 ') + e.round + (zh ? ' 轮' : '')} · {describe(e)}
              </b>
              {e.out !== undefined && (
                <span>
                  {' '}
                  · {name(e.out)} {t('out', '出局')}
                </span>
              )}
              <br />
              {e[lang]}
            </p>
          ))}
        </dialog>
      )}
    </main>
  );
}
