import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Download, Search, Upload } from 'lucide-react';
import { Comparison, seriesKey, seriesLabel } from './Comparison';
import { assess, challenges, parseBatches } from './lab';
import type { Kind, Lang, Outcome, Sample, Text } from './lab';
import type { useLab } from './store';
import { Badge, Meter, Spot, download, verdict } from './ui';
import './explore.css';

type Props = { lang: Lang; lab: ReturnType<typeof useLab>; id?: string };
type Tab = 'cases' | 'compare' | 'method';
type Source = Sample['source'];

const MAX_FILE_BYTES = 1024 * 1024;
const FILE_BATCHES = 50; // parseBatches accepts at most 50 per file
const KINDS: Kind[] = ['cups', 'cards', 'dice', 'rules'];
const OUTCOMES: Outcome[] = ['Regression', 'Stable', 'Improved', 'Inconclusive'];
const SOURCES: Source[] = ['demo', 'import', 'hedra'];

const tabNames: Record<Tab, Text> = {
  cases: { en: 'Cases', zh: '案例' },
  compare: { en: 'Model comparison', zh: '模型对比' },
  method: { en: 'Method', zh: '方法' },
};
const kindNames: Record<Kind, Text> = {
  cups: { en: 'Cups', zh: '杯子' },
  cards: { en: 'Cards', zh: '纸牌' },
  dice: { en: 'Dice', zh: '骰子' },
  rules: { en: 'Rules', zh: '规则' },
};
const sourceNames: Record<Source, Text> = {
  demo: { en: 'Demo data', zh: '演示数据' },
  import: { en: 'Imported', zh: '用户导入' },
  hedra: { en: 'Hedra', zh: 'Hedra' },
};
const sourceNotes: Record<Source, Text> = {
  demo: { en: 'Synthetic examples, not real model output.', zh: '合成示例，并非真实模型输出。' },
  import: { en: 'Supplied by you and not verified.', zh: '由你提供，未经核实。' },
  hedra: { en: 'Recorded by the operator through the Hedra API.', zh: '由运营方通过 Hedra API 录制。' },
};

const reasons: [RegExp, string][] = [
  [/must be an? (?:plain )?object$/, '必须是对象'],
  [/must have (\d+)-(\d+) items$/, '必须包含 $1 到 $2 项'],
  [/must be text$/, '必须是文本'],
  [/must be (\d+)-(\d+) characters$/, '长度必须为 $1 到 $2 个字符'],
  [/contains unsupported characters$/, '包含不支持的字符'],
  [/must be an integer from (\d+) to (\d+)$/, '必须是 $1 到 $2 之间的整数'],
  [/must be one of (.+), or empty with an error$/, '必须是 $1 之一；若为空则须附带 error'],
  [/is required when the answer is empty$/, '在答案为空时必填'],
  [/must be 1-120 letters.*$/, '必须为 1 到 120 个字母、数字或 : . _ -'],
  [/is not a known challenge$/, '不是已知题目'],
  [/must be low or high$/, '必须是 low 或 high'],
  [/must have matching original and modified trials$/, '的原题与改题次数必须相同'],
  [/must have unique ids$/, '的 id 不能重复'],
  [/must be 1$/, '必须为 1'],
  [/^Could not load Lab records from Convex/, '无法从 Convex 载入实验室记录。'],
  [/^Cannot reach Convex.*$/, '无法连接 Convex，正在重试。'],
  [/^Sample limit reached \((\d+)\)\.$/, '已达到样本上限（$1）。'],
  [/^Sample (\S+) is larger than 32 KB\.$/, '样本 $1 超过 32 KB。'],
  [/^Sample ID is too long\.$/, '样本 ID 过长。'],
];

export function explain(cause: unknown): Text {
  const en = cause instanceof Error ? cause.message : String(cause);
  const match = reasons.find(([pattern]) => pattern.test(en));
  const zh = match ? en.replace(match[0], match[1]) : en;
  return { en, zh: zh.replace('Invalid import: ', '导入无效：') };
}

/** Demos alternate between the four kinds; recorded data is newest first. */
function arrange(samples: Sample[], source: Source): Sample[] {
  if (source !== 'demo') return [...samples].sort((a, b) => b.at - a.at);
  const kindOf = (s: Sample) => challenges.find((c) => c.id === s.challengeId)?.kind;
  const groups = KINDS.map((kind) => samples.filter((s) => kindOf(s) === kind));
  const longest = Math.max(...groups.map((g) => g.length));
  return Array.from({ length: longest }, (_, i) => groups.flatMap((g) => g[i] ?? [])).flat();
}

const VIEW_KEY = 'ai-casino:explore';

/** Restores this browser tab's last view, replacing anything invalid with its default. */
function readView() {
  let saved: Record<string, unknown> = {};
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? '{}');
    if (typeof raw === 'object' && raw !== null) saved = raw as Record<string, unknown>;
  } catch {
    // Missing or unreadable storage starts from the defaults.
  }
  const oneOf = <T extends string, D extends string>(allowed: T[], value: unknown, fallback: D): T | D =>
    allowed.find((item) => item === value) ?? fallback;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    tab: oneOf(Object.keys(tabNames) as Tab[], saved.tab, 'cases'),
    source: oneOf(SOURCES, saved.source, 'demo'),
    query: text(saved.query),
    kind: oneOf(KINDS, saved.kind, ''),
    model: text(saved.model), // checked against the loaded samples when used
    outcome: oneOf(OUTCOMES, saved.outcome, ''),
  };
}

function Method({ lang }: { lang: Lang }) {
  const sections: [Text, Text][] = [
    [
      { en: 'What a case measures', zh: '案例衡量什么' },
      {
        en: 'A model answers an original question and a version with one meaningful change. Each is asked the same number of times, from 1 to 10. A score of 4/5 means four correct answers in five attempts.',
        zh: '模型分别回答原题和一个有关键改动的版本，两者提问次数相同，为 1 到 10 次。4/5 表示五次中答对四次。',
      },
    ],
    [
      { en: 'How outcomes are decided', zh: '如何判定结果' },
      {
        en: 'Fewer correct answers after the change is a regression, the same number is stable, and more is improved. If any attempt failed or is missing, the case is inconclusive. Answers are checked against the fixed answer key in this app.',
        zh: '改动后答对次数减少为退步，相同为稳定，增加为进步。只要有一次尝试失败或缺失，该案例即为无法判定。答案均按本应用内固定的标准答案核对。',
      },
    ],
    [
      { en: 'Where the data comes from', zh: '数据来源' },
      {
        en: 'Demo data is synthetic: House A and House B are not real models. Imported data comes from your files; the app checks its format and recomputes scores, but cannot confirm that a model produced it. Hedra data is recorded by the operator with the English prompts. Sources are never combined.',
        zh: '演示数据为合成数据，House A 与 House B 并非真实模型。导入数据来自你的文件；应用会检查格式并重新计分，但无法确认答案确实由模型生成。Hedra 数据由运营方使用英文题目录制。不同来源的数据不会混合。',
      },
    ],
    [
      { en: 'How models are compared', zh: '如何比较模型' },
      {
        en: 'The comparison uses only challenges with conclusive results for every selected model and effort level. Each challenge has equal weight. Latency and output tokens are averages of the recorded values.',
        zh: '对比仅使用所有选中模型及推理强度都有有效结果的题目，每题权重相同。延迟和输出 token 为记录值的平均数。',
      },
    ],
    [
      { en: 'What this cannot show', zh: '局限' },
      {
        en: 'Samples are small, so a single answer can change an outcome. No significance test is applied. Results describe these prompts at the time of recording, not general model ability.',
        zh: '样本量很小，一次回答就可能改变结果，且未做显著性检验。结果只反映录制时这些题目的表现，不代表模型的整体能力。',
      },
    ],
  ];
  return (
    <section className="ex-method">
      {sections.map(([heading, body]) => (
        <div key={heading.en}>
          <h2>{heading[lang]}</h2>
          <p>{body[lang]}</p>
        </div>
      ))}
    </section>
  );
}

export function Explore({ lang, lab }: Props) {
  const [initial] = useState(readView);
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [source, setSource] = useState<Source>(initial.source);
  const [query, setQuery] = useState(initial.query);
  const [kind, setKind] = useState<string>(initial.kind);
  const [savedModel, setModel] = useState(initial.model);
  const [outcome, setOutcome] = useState<string>(initial.outcome);
  const [notice, setNotice] = useState<{ text: Text; bad?: boolean }>();
  const fileInput = useRef<HTMLInputElement>(null);
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);

  useEffect(() => {
    try {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify({ tab, source, query, kind, model: savedModel, outcome }));
    } catch {
      // Without storage the view lasts until the page is left.
    }
  }, [tab, source, query, kind, savedModel, outcome]);

  const inSource = lab.samples.filter((s) => s.source === source);
  const models = new Map(inSource.map((s) => [seriesKey(s), seriesLabel(s, lang)]));
  // Ignored rather than cleared if absent, since samples may still be loading.
  const model = models.has(savedModel) ? savedModel : '';
  const needle = query.trim().toLowerCase();
  const filtered = arrange(inSource, source).filter((s) => {
    const c = challenges.find((item) => item.id === s.challengeId);
    if (!c) return false;
    const words = [c.title.en, c.title.zh, c.category.en, c.category.zh, s.model].join(' ').toLowerCase();
    return (
      words.includes(needle) &&
      (!kind || c.kind === kind) &&
      (!model || seriesKey(s) === model) &&
      (!outcome || assess(s).outcome === outcome)
    );
  });
  // Case filters are only visible on the Cases tab, so they only apply there.
  const exportable = tab === 'cases' ? filtered : inSource;

  const reset = () => {
    setQuery('');
    setKind('');
    setModel('');
    setOutcome('');
  };
  const changeSource = (next: Source) => {
    setSource(next);
    reset();
  };

  const importFile = async (file: File) => {
    setNotice(undefined);
    if (file.size > MAX_FILE_BYTES) {
      setNotice({ bad: true, text: { en: 'The file is larger than 1 MiB.', zh: '文件超过 1 MiB。' } });
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      setNotice({ bad: true, text: { en: 'The file is not readable JSON.', zh: '文件不是可读取的 JSON。' } });
      return;
    }
    try {
      const batches = parseBatches(raw);
      const added = await lab.ingest(batches);
      const skipped = batches.length - added;
      if (added > 0) {
        changeSource('import');
        setTab('cases');
      }
      setNotice({
        text: {
          en: `Imported: ${added}. Already present and skipped: ${skipped}.`,
          zh: `已导入 ${added} 条，跳过已有的 ${skipped} 条。`,
        },
      });
    } catch (cause) {
      setNotice({ bad: true, text: explain(cause) });
    }
  };

  const exportFiles = () => {
    let files = 0;
    for (let i = 0; i < exportable.length; i += FILE_BATCHES) {
      download(exportable.slice(i, i + FILE_BATCHES));
      files += 1;
    }
    setNotice({
      text: {
        en: `Exported cases: ${exportable.length}. Files: ${files}.`,
        zh: `已导出 ${exportable.length} 个案例，共 ${files} 个文件。`,
      },
    });
  };

  const sourceSelect = (
    <select
      aria-label={t('Data source', '数据来源')}
      value={source}
      onChange={(e) => changeSource(e.target.value as Source)}
    >
      {SOURCES.map((s) => <option key={s} value={s}>{sourceNames[s][lang]}</option>)}
    </select>
  );

  return (
    <div className="ex">
      <div className="ex-bar-top">
        <nav className="ex-tabs" aria-label={t('Explore views', '浏览视图')}>
          {(Object.keys(tabNames) as Tab[]).map((name) => (
            <button
              type="button"
              key={name}
              aria-current={tab === name ? 'page' : undefined}
              onClick={() => setTab(name)}
            >
              {tabNames[name][lang]}
            </button>
          ))}
        </nav>
        <div className="ex-actions">
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // lets the same file be chosen again
              if (file) void importFile(file);
            }}
          />
          <button type="button" disabled={!lab.canWrite || lab.busy} onClick={() => fileInput.current?.click()}>
            <Upload size={18} aria-hidden="true" />{t('Import', '导入')}
          </button>
          <button type="button" disabled={!exportable.length} onClick={exportFiles}>
            <Download size={18} aria-hidden="true" />{t('Export', '导出')}
          </button>
        </div>
      </div>

      <div role="status">
        {notice && <p className={notice.bad ? 'ex-notice ex-bad' : 'ex-notice'}>{notice.text[lang]}</p>}
      </div>

      {tab === 'method' && <Method lang={lang} />}

      {tab === 'compare' && (
        <>
          <div className="ex-filters ex-single">{sourceSelect}</div>
          <p className="ex-count">{sourceNotes[source][lang]}</p>
          {inSource.length
            ? <Comparison key={source} samples={inSource} lang={lang} />
            : <p className="ex-empty">{lab.ready ? t('No data from this source yet.', '此来源暂无数据。') : t('Loading…', '加载中…')}</p>}
        </>
      )}

      {tab === 'cases' && (
        <>
          <div className="ex-filters">
            <label className="ex-search">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Search challenges', '搜索题目')}
                aria-label={t('Search challenges', '搜索题目')}
              />
            </label>
            <select aria-label={t('Task', '任务')} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">{t('Task', '任务')}</option>
              {KINDS.map((k) => <option key={k} value={k}>{kindNames[k][lang]}</option>)}
            </select>
            <select aria-label={t('Model', '模型')} value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">{t('Model', '模型')}</option>
              {[...models].map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select aria-label={t('Outcome', '结果')} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              <option value="">{t('Outcome', '结果')}</option>
              {OUTCOMES.map((o) => <option key={o} value={o}>{verdict(o, lang)}</option>)}
            </select>
            {sourceSelect}
          </div>
          <p className="ex-count">
            <strong>{t(`${filtered.length} of ${inSource.length} cases`, `${filtered.length} / ${inSource.length} 个案例`)}</strong>{' '}
            {sourceNotes[source][lang]}
            {(query || kind || model || outcome) && (
              <button type="button" onClick={reset}>{t('Reset filters', '重置筛选')}</button>
            )}
          </p>

          {filtered.length === 0 ? (
            <p className="ex-empty">
              {!lab.ready
                ? t('Loading…', '加载中…')
                : inSource.length
                  ? t('No cases match these filters.', '没有符合筛选条件的案例。')
                  : t('No data from this source yet.', '此来源暂无数据。')}
            </p>
          ) : (
            <table className="ex-table" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">{t('Challenge', '题目')}</th>
                  <th role="columnheader" scope="col">{t('Model', '模型')}</th>
                  <th role="columnheader" scope="col">{t('Original', '原题')}</th>
                  <th role="columnheader" scope="col">{t('Modified', '改题')}</th>
                  <th role="columnheader" scope="col">{t('Outcome', '结果')}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {filtered.map((s) => {
                  const c = challenges.find((item) => item.id === s.challengeId)!;
                  const { before, after, total, outcome: result } = assess(s);
                  return (
                    <tr role="row" key={s.id}>
                      <td role="cell">
                        <div className="ex-challenge">
                          <Spot kind={c.kind} />
                          <div>
                            {/* The link covers the whole row through CSS. */}
                            <a href={`#case/${encodeURIComponent(s.id)}`}>{c.title[lang]}</a>
                            <small>{c.category[lang]}</small>
                          </div>
                        </div>
                      </td>
                      <td role="cell" className="ex-model">{seriesLabel(s, lang)}</td>
                      <td role="cell" data-label={t('Original', '原题')}><Meter value={before} total={total} /></td>
                      <td role="cell" data-label={t('Modified', '改题')}><Meter value={after} total={total} /></td>
                      <td role="cell">
                        <div className="ex-outcome">
                          <Badge outcome={result} lang={lang} />
                          <ArrowRight size={20} aria-hidden="true" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
