import { useState } from 'react';
import { assess, challenges } from './lab';
import type { Lang, Sample } from './lab';

type Tally = { pairs: number; before: number; after: number; ms: [number, number]; tokens: [number, number] };
type Series = { key: string; label: string; tallies: Map<string, Tally> };

const TICKS = [0, 25, 50, 75, 100];

export const seriesKey = (s: Sample) => JSON.stringify([s.model, s.effort]);
export function seriesLabel(s: Sample, lang: Lang): string {
  const effort = lang === 'zh' ? { low: '低', high: '高' } : { low: 'Low', high: 'High' };
  return `${s.model} / ${effort[s.effort]}`;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const round1 = (value: number) => Math.round(value * 10) / 10;
const percent = (rate: number) => `${round1(rate * 100)}%`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

function collect(samples: Sample[], lang: Lang) {
  const series = new Map<string, Series>();
  const excluded: Sample[] = [];
  for (const s of samples) {
    const { before, after, total, outcome } = assess(s);
    if (outcome === 'Inconclusive') {
      excluded.push(s);
      continue;
    }
    const key = seriesKey(s);
    const entry = series.get(key) ?? { key, label: seriesLabel(s, lang), tallies: new Map<string, Tally>() };
    const t = entry.tallies.get(s.challengeId) ?? { pairs: 0, before: 0, after: 0, ms: [0, 0], tokens: [0, 0] };
    t.pairs += total;
    t.before += before;
    t.after += after;
    [s.original, s.modified].forEach((trials, side) => {
      t.ms[side] += sum(trials.map((trial) => trial.ms));
      t.tokens[side] += sum(trials.map((trial) => trial.tokens));
    });
    entry.tallies.set(s.challengeId, t);
    series.set(key, entry);
  }
  return { series: [...series.values()], excluded };
}

/** Averages per challenge first, so repeated runs of one challenge add no weight. */
function summarize({ key, label, tallies }: Series, matched: string[]) {
  const rows = matched.flatMap((id) => tallies.get(id) ?? []);
  const mean = (pick: (t: Tally) => number) => sum(rows.map((t) => pick(t) / t.pairs)) / rows.length;
  return {
    key,
    label,
    pairs: sum(rows.map((t) => t.pairs)),
    before: mean((t) => t.before),
    after: mean((t) => t.after),
    ms: [mean((t) => t.ms[0]), mean((t) => t.ms[1])],
    tokens: [mean((t) => t.tokens[0]), mean((t) => t.tokens[1])],
  };
}

export function Comparison({ samples, lang }: { samples: Sample[]; lang: Lang }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const { series, excluded } = collect(samples, lang);
  const shown = series.filter((s) => !hidden.includes(s.key));
  const all = [...new Set(samples.map((s) => s.challengeId))];
  const matched = shown.length ? all.filter((id) => shown.every((s) => s.tallies.has(id))) : [];
  const rows = matched.length ? shown.map((s) => summarize(s, matched)) : [];
  const title = (id: string) => challenges.find((c) => c.id === id)?.title[lang] ?? id;

  if (!samples.length) return null;
  return (
    <section className="ex-compare">
      <h2>{t('Correct answers, original to modified', '正确率：原题到改题')}</h2>
      <p>
        {t(
          `${matched.length} of ${all.length} challenges have conclusive results for every selected model. Only those are compared, with equal weight.`,
          `${all.length} 道题中有 ${matched.length} 道在所有选中模型上都有有效结果。仅比较这些题，每题权重相同。`,
        )}
      </p>

      {series.length > 1 && (
        <fieldset className="ex-models">
          <legend>{t('Models compared', '参与比较的模型')}</legend>
          {series.map(({ key, label }) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={!hidden.includes(key)}
                onChange={() =>
                  setHidden(hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key])
                }
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}

      {rows.length === 0 ? (
        <p className="ex-empty">
          {shown.length
            ? t('The selected models share no challenge. Clear a model to compare the rest.', '所选模型没有共同的题目。取消一个模型后再比较。')
            : t('No model with conclusive results is selected.', '没有选中具有有效结果的模型。')}
        </p>
      ) : (
        <>
          <div className="ex-legend">
            <span><i className="ex-dot" />{t('Original', '原题')}</span>
            <span><i className="ex-dot ex-solid" />{t('Modified', '改题')}</span>
          </div>
          <div className="ex-chart">
            {rows.map((r) => (
              <div className="ex-bar" key={r.key}>
                <strong>{r.label}</strong>
                <div
                  className="ex-track"
                  role="img"
                  aria-label={`${r.label}: ${t('original', '原题')} ${percent(r.before)}, ${t('modified', '改题')} ${percent(r.after)}`}
                >
                  <div className="ex-plot">
                    {TICKS.map((x) => <i className="ex-grid" key={x} style={{ left: `${x}%` }} />)}
                    <i
                      className="ex-link"
                      style={{
                        left: `${Math.min(r.before, r.after) * 100}%`,
                        width: `${Math.abs(r.after - r.before) * 100}%`,
                      }}
                    />
                    <i className="ex-dot" style={{ left: `${r.before * 100}%` }} />
                    <i className="ex-dot ex-solid" style={{ left: `${r.after * 100}%` }} />
                    <span className="ex-above" style={{ left: `${r.before * 100}%` }}>{percent(r.before)}</span>
                    <span className="ex-below" style={{ left: `${r.after * 100}%` }}>{percent(r.after)}</span>
                  </div>
                </div>
              </div>
            ))}
            <div className="ex-bar ex-axis" aria-hidden="true">
              <span />
              <div className="ex-track">
                <div className="ex-plot">
                  {TICKS.map((x) => <span key={x} style={{ left: `${x}%` }}>{x}%</span>)}
                </div>
              </div>
            </div>
          </div>

          <table className="ex-stats" role="table">
            <caption>{t('Averages per answer: original → modified', '每次回答的平均值：原题 → 改题')}</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">{t('Model', '模型')}</th>
                <th role="columnheader" scope="col">{t('Change', '变化')}</th>
                <th role="columnheader" scope="col">{t('Latency', '延迟')}</th>
                <th role="columnheader" scope="col">{t('Output tokens', '输出 token')}</th>
                <th role="columnheader" scope="col">{t('Pairs', '配对数')}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rows.map((r) => {
                const change = round1((r.after - r.before) * 100);
                return (
                  <tr role="row" key={r.key}>
                    <th role="rowheader" scope="row">{r.label}</th>
                    <td role="cell" data-label={t('Change', '变化')}>
                      {change > 0 ? '+' : ''}{change} {t('points', '个百分点')}
                    </td>
                    <td role="cell" data-label={t('Latency', '延迟')}>{seconds(r.ms[0])} → {seconds(r.ms[1])}</td>
                    <td role="cell" data-label={t('Output tokens', '输出 token')}>
                      {Math.round(r.tokens[0])} → {Math.round(r.tokens[1])}
                    </td>
                    <td role="cell" data-label={t('Pairs', '配对数')}>{r.pairs}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="ex-note">{t('Challenges compared: ', '参与比较的题目：')}{matched.map(title).join(t(', ', '、'))}</p>
        </>
      )}

      {excluded.length > 0 && (
        <p className="ex-note">
          {t('Excluded as inconclusive: ', '因无法判定而排除：')}
          {excluded.map((s) => `${title(s.challengeId)} (${seriesLabel(s, lang)})`).join(t(', ', '、'))}
        </p>
      )}
    </section>
  );
}
