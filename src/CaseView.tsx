import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, Download, TriangleAlert, X } from 'lucide-react';
import { assess, challenges } from './lab';
import type { Lang, Sample, Trial } from './lab';
import type { useLab } from './store';
import { Badge, Meter, Spot, download, origin } from './ui';
import './case.css';

type Props = { lang: Lang; lab: ReturnType<typeof useLab>; id?: string };
type Say = (en: string, zh: string) => string;

const RECORDER_MODEL = 'glm-5.3'; // the only model operator/record.ts captures
const MIN_PAIRS = 3;

const caseHref = (id: string) => `#case/${encodeURIComponent(id)}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0');
const failed = (trial: Trial) => trial.error !== undefined || trial.answer === '';
const when = (at: number, lang: Lang) =>
  new Date(at).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });

/** Batches with the same challenge, model, effort and source, newest first. */
function repeats(samples: Sample[], s: Sample) {
  const same = samples.filter(
    (x) =>
      x.challengeId === s.challengeId && x.model === s.model && x.effort === s.effort && x.source === s.source,
  );
  const unique = [...new Map(same.map((x) => [x.id, x])).values()].sort((a, b) => b.at - a.at);
  const batches = unique.map((sample) => ({ sample, result: assess(sample) }));
  const counted = batches.filter(({ result }) => result.outcome !== 'Inconclusive');
  const eligible = counted.filter(({ result }) => result.total >= MIN_PAIRS);
  // Any eligible batch without a drop blocks the label, so mixed evidence never reads as repeated.
  const repeatedDrop =
    s.source === 'hedra' &&
    new Set(eligible.map(({ sample }) => sample.at)).size >= 2 &&
    eligible.every(({ result }) => result.after < result.before);
  return { batches, counted, repeatedDrop };
}

function Attempts({ trials, truth, title, say }: { trials: Trial[]; truth: string; title: string; say: Say }) {
  return (
    <table className="case-table">
      <caption>{title}</caption>
      <thead>
        <tr>
          <th scope="col">{say('Trial', '次序')}</th>
          <th scope="col">{say('Answer', '回答')}</th>
          <th scope="col">{say('Latency', '延迟')}</th>
          <th scope="col">{say('Output tokens', '输出 token')}</th>
        </tr>
      </thead>
      <tbody>
        {trials.map((trial, i) => {
          const bad = failed(trial);
          const hit = !bad && trial.answer === truth;
          const state = bad ? say('Error', '错误') : hit ? say('Correct', '正确') : say('Wrong', '错误答案');
          const Icon = bad ? TriangleAlert : hit ? Check : X;
          return (
            <tr key={i} className={bad ? 'case-row-error' : undefined}>
              <th scope="row">{i + 1}</th>
              <td>
                <span className={hit ? 'case-hit' : 'case-miss'}>
                  <Icon size={15} aria-hidden="true" /> <b>{trial.answer || '\u2014'}</b> <small>{state}</small>
                </span>
                {trial.error && <span className="case-error">{trial.error}</span>}
              </td>
              <td>{(trial.ms / 1000).toFixed(2)} s</td>
              <td>{bad && trial.tokens === 0 ? '\u2014' : trial.tokens}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Rerun({ s, say }: { s: Sample; say: Say }) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const command = `node --import tsx ./operator/record.ts ${s.challengeId} ${s.effort} ${MIN_PAIRS}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  };
  return (
    <section className="case-section">
      <h2>{say('Run it again', '再测一次')}</h2>
      <p>
        {say('For the operator, in the project folder. As copied, this makes no calls.', '供运营方在项目目录中使用。按原样运行不会发起任何调用。')}
      </p>
      <div className="case-command">
        <code>{command}</code>
        <button type="button" className="btn" onClick={copy}>
          <Copy size={16} aria-hidden="true" /> {copied === 'done' ? say('Copied', '已复制') : say('Copy', '复制')}
        </button>
      </div>
      <p role="status" className="case-status">
        {copied === 'failed' && say('Copy was blocked. Select the command instead.', '无法复制,请手动选择命令。')}
      </p>
      <p className="case-cost">
        <TriangleAlert size={16} aria-hidden="true" />
        <span>
          <b>{say('Costs money: ', '会产生费用:')}</b>
          {say('adding ', '加上 ')}
          <code>--confirm-billable</code>
          {say(` makes up to ${MIN_PAIRS * 2} paid Hedra calls.`, ` 后,最多发起 ${MIN_PAIRS * 2} 次付费 Hedra 调用。`)}
        </span>
      </p>
      {s.model !== RECORDER_MODEL && (
        <p className="case-note">
          {say(
            `The recorder runs ${RECORDER_MODEL}, so its result will not count as a repeat of ${s.model}.`,
            `录制脚本使用 ${RECORDER_MODEL},其结果不会计为 ${s.model} 的重复测试。`,
          )}
        </p>
      )}
    </section>
  );
}

function Repeats({ s, samples, lang, say }: { s: Sample; samples: Sample[]; lang: Lang; say: Say }) {
  const { batches, counted, repeatedDrop } = repeats(samples, s);
  const excluded = batches.length - counted.length;
  const drops = counted.filter(({ result }) => result.after < result.before).length;
  const status =
    s.source === 'demo'
      ? say('Illustrative only, cannot be verified', '仅为示例,无法验证')
      : s.source === 'import'
        ? say('Unverified import, needs an independent rerun', '未经验证的导入数据,需要独立重测')
        : repeatedDrop
          ? say('Repeated drop', '重复下降')
          : say('Needs an independent rerun', '需要独立重测');
  return (
    <section className="case-section">
      <h2>{say('Does it repeat?', '结果能重现吗?')}</h2>
      <p className="case-verdict">{status}</p>
      <p>
        {say(
          `${drops} of ${counted.length} complete batches dropped. ${excluded} inconclusive excluded.`,
          `${counted.length} 个完整批次中有 ${drops} 个下降,已排除 ${excluded} 个无定论批次。`,
        )}
      </p>
      {repeatedDrop && (
        <p className="case-note">
          {say('Describes these batches only. It is not a statistical test.', '仅描述这些批次,并非统计检验。')}
        </p>
      )}
      <ul className="case-batches">
        {batches.map(({ sample, result }, i) => {
          const label =
            sample.source === 'demo' ? say(`Demo batch ${i + 1}`, `示例批次 ${i + 1}`) : when(sample.at, lang);
          return (
            <li key={sample.id}>
              {sample.id === s.id ? (
                <b aria-current="page">{label} {say('(this one)', '(当前)')}</b>
              ) : (
                <a href={caseHref(sample.id)}>{label}</a>
              )}
              <span>{result.before}/{result.total} → {result.after}/{result.total}</span>
              <Badge outcome={result.outcome} lang={lang} />
              {result.outcome === 'Inconclusive' && <small>{say('Excluded', '已排除')}</small>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function CaseView({ lang, lab, id }: Props) {
  const say: Say = (en, zh) => (lang === 'zh' ? zh : en);
  const s = lab.samples.find((x) => x.id === id);
  const c = challenges.find((x) => x.id === s?.challengeId);
  const back = (
    <a className="case-back" href="#explore">
      <ArrowLeft size={17} aria-hidden="true" /> {say('Back to cases', '返回案例')}
    </a>
  );

  if (!s || !c) {
    return (
      <article className="case-page">
        {back}
        <h1>{lab.ready ? say('Case not found', '未找到案例') : say('Loading case', '正在加载案例')}</h1>
        {lab.ready && <p>{say('It may not be saved in this browser.', '此浏览器中可能没有保存该案例。')}</p>}
      </article>
    );
  }

  const result = assess(s);
  const incomplete = result.outcome === 'Inconclusive';
  const sourceNote = {
    demo: say('Made-up results that show how a case works. No model was run.', '虚构结果,仅用于演示。未运行任何模型。'),
    import: say('Supplied by a user. Model, date and answers are unverified.', '由用户提供。模型、日期和回答均未经验证。'),
    hedra: say('Recorded by the operator through Hedra.', '由运营方通过 Hedra 录制。'),
  }[s.source];
  const sides = [
    { key: 'original', title: say('Original', '原题'), text: c.original, truth: c.truth[0], trials: s.original, correct: result.before },
    { key: 'modified', title: say('Modified', '改动后'), text: c.modified, truth: c.truth[1], trials: s.modified, correct: result.after },
  ];
  const next = lab.ready
    ? lab.samples.find(
        (x) => x.challengeId !== s.challengeId && !lab.rounds.some((round) => round.sampleId === x.id),
      )
    : undefined;

  return (
    <article className="case-page">
      {back}
      <header className="case-head">
        <Spot kind={c.kind} />
        <div>
          <h1>{c.title[lang]}</h1>
          <p className="case-meta">
            <span>{origin(s, lang)}</span>
            <span>{s.model}</span>
            <span>{s.effort === 'high' ? say('High effort', '高推理强度') : say('Low effort', '低推理强度')}</span>
            {s.source !== 'demo' && <time dateTime={new Date(s.at).toISOString()}>{when(s.at, lang)}</time>}
          </p>
          <p className="case-note">{sourceNote}</p>
        </div>
        <button type="button" className="btn" onClick={() => download([s])}>
          <Download size={17} aria-hidden="true" /> {say('Export JSON', '导出 JSON')}
        </button>
      </header>

      {incomplete && (
        <div className="case-alert" role="note">
          <TriangleAlert size={19} aria-hidden="true" />
          <div>
            <b>{say('Incomplete capture', '采集不完整')}</b>
            <p>
              {say(
                `Failed or missing attempts: ${result.errors}. The counts below cannot support a comparison.`,
                `失败或缺失的测试:${result.errors} 次。以下计数不能用于比较。`,
              )}
            </p>
          </div>
        </div>
      )}

      <section className="case-change">
        <div>
          <span className="case-label">{say('What changed', '改动之处')}</span>
          <p className="case-change-text">{c.change[lang]}</p>
        </div>
        <div className="case-delta">
          <Badge outcome={result.outcome} lang={lang} />
          <strong>{incomplete ? '\u2014' : signed(result.after - result.before)}</strong>
          <span className="case-label">{say('change in correct answers', '正确回答数变化')}</span>
        </div>
      </section>

      <div className="case-pair">
        {sides.map((side) => (
          <section className="case-side" key={side.key}>
            <h2>{side.title}</h2>
            <blockquote lang="en">
              {lang === 'zh' && <span className="case-label" lang="zh">英文原文</span>}
              {side.text.en}
            </blockquote>
            {lang === 'zh' && (
              <blockquote lang="zh">
                <span className="case-label">中文翻译(仅供参考)</span>
                {side.text.zh}
              </blockquote>
            )}
            <p className="case-key">{say('Correct answer: ', '正确答案:')}<b>{side.truth}</b></p>
            <Meter value={side.correct} total={result.total} />
          </section>
        ))}
      </div>

      <section className="case-section">
        <h2>{say('Every attempt', '逐次记录')}</h2>
        <div className="case-tables">
          {sides.map((side) => (
            <Attempts key={side.key} trials={side.trials} truth={side.truth} title={side.title} say={say} />
          ))}
        </div>
      </section>

      <Repeats s={s} samples={lab.samples} lang={lang} say={say} />
      <Rerun key={s.id} s={s} say={say} />

      <footer className="case-next">
        <a className="btn primary" href={next ? `#play/${encodeURIComponent(next.id)}` : '#play'}>
          {say('Play another round', '再玩一局')} <ArrowRight size={17} aria-hidden="true" />
        </a>
      </footer>
    </article>
  );
}
