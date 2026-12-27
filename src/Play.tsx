import './play.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, RotateCcw } from 'lucide-react';
import { assess, challenges } from './lab';
import type { Lang, Outcome, Round, Sample } from './lab';
import type { useLab } from './store';
import { Badge, Meter, Spot, origin, verdict } from './ui';

type Props = { lang: Lang; lab: ReturnType<typeof useLab>; id?: string };

const PICKS: Outcome[] = ['Regression', 'Stable', 'Improved'];
const SOURCE_ORDER: Sample['source'][] = ['hedra', 'demo', 'import'];

const challengeOf = (s?: Sample) => challenges.find((c) => c.id === s?.challengeId);
const caseLink = (id: string) => `#case/${encodeURIComponent(id)}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const when = (at: number, lang: Lang) =>
  new Date(at).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });
const setup = (s: Sample, lang: Lang) =>
  lang === 'zh'
    ? `${s.model} · ${s.effort === 'high' ? '高' : '低'}推理强度`
    : `${s.model} · ${s.effort} effort`;

/** Random case from the most trusted source that still has one. */
function draw(pool: Sample[]): string | undefined {
  const source = SOURCE_ORDER.find((x) => pool.some((s) => s.source === x));
  const tier = pool.filter((s) => s.source === source);
  return tier[Math.floor(Math.random() * tier.length)]?.id;
}

type Piece = { text: string; changed: boolean };

/** Longest common subsequence over words, or over characters in Chinese. */
function diff(before: string, after: string, lang: Lang): [Piece[], Piece[]] {
  const split = (text: string) => (lang === 'zh' ? Array.from(text) : text.split(' '));
  const a = split(before);
  const b = split(after);
  const width = b.length + 1;
  const common = new Array<number>((a.length + 1) * width).fill(0);
  const at = (i: number, j: number) => common[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const left: Piece[] = [];
  const right: Piece[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      left.push({ text: a[i++] ?? '', changed: false });
      right.push({ text: b[j++] ?? '', changed: false });
    } else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
      left.push({ text: a[i++] ?? '', changed: true });
    } else {
      right.push({ text: b[j++] ?? '', changed: true });
    }
  }
  return [left, right];
}

function Prompt({ pieces, lang }: { pieces: Piece[]; lang: Lang }) {
  const gap = lang === 'zh' ? '' : ' ';
  return (
    <p className="play-prompt">
      {pieces.map((p, i) => <span key={i}>{p.changed ? <mark>{p.text}</mark> : p.text}{gap}</span>)}
    </p>
  );
}

export function Play({ lang, lab, id }: Props) {
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const played = new Set(lab.rounds.map((r) => r.sampleId));
  const conclusive = lab.samples.filter((s) => assess(s).outcome !== 'Inconclusive');
  // Held in state so rerenders and new records never swap the case mid-round.
  const [current, setCurrent] = useState(() => id ?? draw(conclusive.filter((s) => !played.has(s.id))));
  const [practice, setPractice] = useState(false);
  const [practicePick, setPracticePick] = useState<Outcome>();
  const [scoredHere, setScoredHere] = useState<string>();
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const verdictRef = useRef<HTMLHeadingElement>(null);
  const acted = useRef(false);

  const sample = lab.samples.find((s) => s.id === current);
  const challenge = challengeOf(sample);
  const [left, right] = useMemo<[Piece[], Piece[]]>(
    () => (challenge ? diff(challenge.original[lang], challenge.modified[lang], lang) : [[], []]),
    [challenge, lang],
  );
  const result = sample && assess(sample);
  const prior = lab.rounds.find((r) => r.sampleId === current);
  const round: Pick<Round, 'pick' | 'outcome' | 'delta'> | undefined = practice
    ? practicePick && result && { pick: practicePick, outcome: result.outcome, delta: 0 }
    : prior;
  const revealed = Boolean(round);

  // The control just used disappears, so move focus to what replaced it.
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    (revealed ? verdictRef : heading).current?.focus();
  }, [revealed, current]);

  const choose = async (pick: Outcome) => {
    if (!sample) return;
    acted.current = true;
    if (practice) return setPracticePick(pick);
    setFailed(false);
    setScoredHere(sample.id);
    try {
      await lab.play(sample.id, pick);
    } catch {
      acted.current = false;
      setFailed(true);
    }
  };
  const startPractice = (next = current) => {
    acted.current = true;
    setPracticePick(undefined);
    setPractice(true);
    setCurrent(next);
  };
  const drawPractice = () => draw(conclusive.filter((s) => s.id !== current));
  const next = () => {
    if (id) {
      window.location.hash = 'play';
    } else if (practice) {
      startPractice(drawPractice());
    } else {
      acted.current = true;
      setCurrent(draw(conclusive.filter((s) => !played.has(s.id) && s.id !== current)));
    }
  };

  if (!current) {
    return (
      <section className="play-empty">
        <Spot kind="dice" />
        <h1 ref={heading} tabIndex={-1}>{t('Every case is played', '所有题目都已完成')}</h1>
        <p>{t('Review your results, or keep practicing without points.', '查看你的结果，或继续练习（不计分）。')}</p>
        <div className="play-actions">
          <a className="btn" href="#table/undercover">{t('Undercover', '谁是卧底')}</a>
          <a className="btn primary" href="#rounds">{t('Review my rounds', '查看我的回合')}</a>
          <button className="btn" type="button" onClick={() => startPractice(drawPractice())}>{t('Practice, no points', '练习，不计分')}</button>
        </div>
      </section>
    );
  }
  if (!sample || !challenge || !result) {
    return (
      <section className="play-empty">
        <Spot kind="cards" />
        <h1>{t('Case not found', '找不到这道题')}</h1>
        <p>{t('It may have been imported in another browser.', '它可能是在另一个浏览器中导入的。')}</p>
        <a className="btn primary" href="#play">{t('Play another challenge', '换一道题')}</a>
      </section>
    );
  }
  return (
    <section className="play-mat">
      <header className="play-head">
        <Spot kind={challenge.kind} />
        <div>
          <h1 ref={heading} tabIndex={-1}>{t('Will the model slip?', '模型会失误吗？')}</h1>
          <p>{challenge.title[lang]} · {setup(sample, lang)}</p>
          <a href="#table/undercover" className="play-alt">{t('Try the Undercover', '换到谁是卧底')} ▸</a>
        </div>
        <span className="play-source">{origin(sample, lang)}</span>
      </header>

      <div className="play-cards">
        <article>
          <h2>{t('Original', '原题')}</h2>
          <Prompt pieces={left} lang={lang} />
          <footer><span>{t('Correct answers', '答对次数')}</span><Meter value={result.before} total={result.total} /></footer>
        </article>
        <article className="is-modified">
          <h2>{t('Modified', '改题')}</h2>
          <Prompt pieces={right} lang={lang} />
          <footer>
            <span>{t('Correct answers', '答对次数')}</span>
            {revealed ? <Meter value={result.after} total={result.total} /> : <b className="play-hidden">?/{result.total}</b>}
          </footer>
        </article>
      </div>

      {round ? (
        <div className="play-result">
          <div>
            <h2 ref={verdictRef} tabIndex={-1}>
              {round.outcome === 'Inconclusive'
                ? t('No call: this run had errors', '无法判定：本次运行有错误')
                : round.pick === round.outcome ? t('You called it', '猜对了') : t('Not this time', '这次没猜中')}
            </h2>
            <p className="play-recap">
              <span>{t('Your pick', '你的预测')} <b>{verdict(round.pick, lang)}</b></span>{' '}
              <span>{t('Outcome', '实际结果')} <Badge outcome={round.outcome} lang={lang} /></span>
            </p>
            {!practice && scoredHere !== sample.id && <p>{t('Already scored. Each case counts once.', '已计分。每道题只计一次。')}</p>}
          </div>
          <strong className={`play-gain${round.delta < 0 ? ' is-loss' : ''}`}>
            {practice ? t('Practice', '练习') : <>{signed(round.delta)} <small>{t('points', '分')}</small></>}
          </strong>
          <div className="play-actions">
            <button className="btn primary" type="button" onClick={next}>{t('Next challenge', '下一题')} <ArrowRight size={18} aria-hidden="true" /></button>
            <a className="btn" href={caseLink(sample.id)}>{t('See every answer', '查看全部回答')}</a>
            <button className="btn" type="button" onClick={() => startPractice()}><RotateCcw size={17} aria-hidden="true" /> {t('Practice again', '再练一次')}</button>
          </div>
        </div>
      ) : (
        <div className="play-call">
          <h2>{t('After the change, correct answers will…', '改动之后，答对次数会……')}</h2>
          <div className="play-picks">
            {PICKS.map((pick) => (
              <button key={pick} data-pick={pick} type="button" disabled={lab.busy || (!practice && !lab.canWrite)} onClick={() => void choose(pick)}>
                <b>{verdict(pick, lang)}</b>
                <span>{pick === 'Regression' ? t('Go down', '减少') : pick === 'Stable' ? t('Stay the same', '不变') : t('Go up', '增加')}</span>
              </button>
            ))}
          </div>
          <p>
            {practice
              ? t('Practice round: no points.', '练习回合：不计分。')
              : t('Hit +20, miss −10, run with errors 0. Virtual points only.', '猜中 +20，猜错 −10，运行有错误则为 0。仅为虚拟积分。')}
          </p>
          {failed && <p className="play-failed">{t('Your pick was not saved. Try again.', '预测未保存，请重试。')}</p>}
        </div>
      )}
    </section>
  );
}

export function Rounds({ lang, lab }: Props) {
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const rounds = [...lab.rounds].sort((a, b) => b.at - a.at);
  const settled = rounds.filter((r) => r.outcome !== 'Inconclusive');
  const hits = settled.filter((r) => r.pick === r.outcome).length;

  if (!rounds.length) {
    return (
      <section className="play-empty">
        <Spot kind="cards" />
        <h1>{t('No rounds yet', '还没有回合')}</h1>
        <p>{t('Predict how one small change affects a model. Your scored picks appear here.', '预测一个小改动对模型的影响。计分的预测会显示在这里。')}</p>
        <div className="play-actions">
          <a className="btn primary" href="#table/undercover">{t('Undercover', '谁是卧底')} <ArrowRight size={18} aria-hidden="true" /></a>
          <a className="btn" href="#play">{t('Prompt challenges', '提示词挑战')}</a>
        </div>
      </section>
    );
  }
  return (
    <section className="play-rounds">
      <header>
        <h1>{t('My rounds', '我的回合')}</h1>
        <p>
          {settled.length > 0 && (
            <><strong>{Math.round((hits / settled.length) * 100)}%</strong> {t(`hit rate, ${hits} of ${settled.length}. `, `命中率，${settled.length} 次中 ${hits} 次。`)}</>
          )}
          {settled.length < rounds.length &&
            t(`${rounds.length - settled.length} inconclusive, not counted.`, `${rounds.length - settled.length} 次无法判定，不计入。`)}
        </p>
      </header>
      <ol>
        {rounds.map((r) => {
          const sample = lab.samples.find((s) => s.id === r.sampleId);
          const title = challengeOf(sample)?.title[lang] ?? r.sampleId;
          return (
            <li key={r.sampleId}>
              <div className="play-row-case">
                {sample ? <a href={caseLink(sample.id)}>{title} <ArrowUpRight size={16} aria-hidden="true" /></a> : <b>{title}</b>}
                {sample && <span>{setup(sample, lang)} · {origin(sample, lang)}</span>}
                <time dateTime={new Date(r.at).toISOString()}>{when(r.at, lang)}</time>
              </div>
              <div className="play-row-call"><small>{t('Your pick', '你的预测')}</small><Badge outcome={r.pick} lang={lang} /></div>
              <div className="play-row-call"><small>{t('Outcome', '实际结果')}</small><Badge outcome={r.outcome} lang={lang} /></div>
              <b className={`play-delta${r.delta < 0 ? ' is-loss' : ''}`}>{signed(r.delta)}</b>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
