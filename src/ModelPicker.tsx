import { isTrial } from './hostedAccess';
import { useMemo, useState, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, UsersRound, X } from 'lucide-react';
import {
  hedraModels,
  hedraSpyModels,
  hedraHeistModels,
  maxEntrants,
  resolveLineup,
  type HedraModel,
} from './hedraRoster';
import { useLiveStats, summarize, gameLabel, recordLabel, type LiveGame, type LiveMode } from './liveStats';
import './modelPicker.css';

export function useLineup(
  key: string,
  count = 3,
  pool = hedraModels,
  min = 3,
): [HedraModel[], (models: HedraModel[]) => void] {
  // Keep each game's previous selection, including the old fixed-size defaults.
  const storage = 'casino:entrants:1:' + key + ':' + count;
  function load() {
    try {
      const legacy = key.startsWith('arena-') ? sessionStorage.getItem('casino:entrants:1:' + key + ':' + min) : null;
      const models = resolveLineup(JSON.parse(sessionStorage.getItem(storage) ?? legacy ?? 'null'), pool, min);
      if (models) return models;
    } catch {
      /* In-memory selection works without storage. */
    }
    // For free play, start with the lowest price ceilings. Keep all models selectable.
    const defaults =
      isTrial() && key !== 'heistSandbox'
        ? [...pool].sort((a, b) => a.input + a.output - b.input - b.output)
        : key.startsWith('undercover')
          ? hedraSpyModels
          : hedraHeistModels;
    return [...new Set([...defaults.filter((m) => pool.includes(m)), ...pool])].slice(0, count);
  }
  const [stored, set] = useState(() => ({ storage, models: load() }));
  const current = stored.storage === storage ? stored : { storage, models: load() };
  if (stored !== current) set(current);
  return [
    current.models,
    (models) => {
      const ids = models.map((m) => m.id);
      const valid = resolveLineup(ids, pool, min);
      if (!valid) return;
      set({ storage, models: valid });
      try {
        sessionStorage.setItem(storage, JSON.stringify(ids));
      } catch {}
    },
  ];
}
type Props = {
  game: LiveGame;
  mode?: LiveMode;
  models: HedraModel[];
  onChange: (models: HedraModel[]) => void;
  zh: boolean;
  pool?: HedraModel[];
  min?: number;
};
export function ModelPicker({ zh, models, onChange, pool = hedraModels, game, mode = 'pick', min = 3 }: Props) {
  const { matches, volatile } = useLiveStats();
  const records = useMemo(() => summarize(matches), [matches]);
  const [draft, set] = useState<HedraModel[]>();
  const ref = useRef<HTMLDialogElement>(null);
  const open = !!draft;
  useLayoutEffect(() => {
    if (!open) return;
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, [open]);
  const count = Math.min(pool.length, maxEntrants);
  const title = zh ? '选择参赛模型' : 'Choose models';
  function toggle(m: HedraModel) {
    if (!draft) return;
    if (draft.some((d) => d.id === m.id)) set(draft.filter((d) => d.id !== m.id));
    else if (draft.length < count) set([...draft, m]);
  }
  return (
    <>
      <button
        className="hmp-trigger"
        type="button"
        aria-haspopup="dialog"
        aria-label={title}
        onClick={() => set(models)}
      >
        <UsersRound />
        {zh ? '选模型' : 'Models'}· {models.length}
      </button>
      {draft &&
        createPortal(
          <dialog ref={ref} onCancel={() => set(undefined)} className="hmp" aria-label={title} lang={zh ? 'zh' : 'en'}>
            <div className="hmp-top">
              <div>
                <small>HEDRA · {zh ? '赛前阵容' : 'LINEUP'}</small>
                <h2>
                  {title}{' '}
                  <b>
                    {draft.length}/{count}
                  </b>
                </h2>
              </div>
              <button type="button" aria-label={zh ? '关闭' : 'Close'} onClick={() => set(undefined)}>
                <X />
              </button>
            </div>
            <p>
              {isTrial() && pool === hedraModels
                ? zh
                  ? `选 ${min}–${count} 个模型。所有模型共用 1 局体验。`
                  : `Choose ${min}–${count} models. All entrants share one free game.`
                : zh
                  ? `选 ${min}–${count} 个模型。模型越多，付费请求越多。盲选时座位仍保密。`
                  : `Choose ${min}–${count} models. More entrants use more paid calls. Blind seats stay hidden.`}
            </p>
            <div className="hmp-source">
              {gameLabel(game, mode, zh)} · {zh ? '本浏览器实战' : 'This browser'}
              {volatile && (zh ? ' · 部分战绩仅本页可见' : ' · Some results are temporary')}
            </div>
            <div className="hmp-list">
              {pool.map((m) => {
                const rows = records.get(m.id) ?? [];
                const row = rows.find((r) => r.game === game && r.mode === mode);
                const other = rows.reduce((n, r) => n + r.games, 0);
                const checked = draft.some((d) => d.id === m.id);
                return (
                  <button
                    type="button"
                    key={m.id}
                    aria-pressed={checked}
                    disabled={!checked && draft.length >= count}
                    onClick={() => toggle(m)}
                  >
                    <span>{checked && <Check />}</span>
                    <div>
                      {m.name}
                      <strong className="hmp-record" data-has={!!row}>
                        {row
                          ? recordLabel(row, zh)
                          : other
                            ? zh
                              ? '本桌暂无 · 其他 ' + other + ' 局'
                              : 'New here · ' + other + ' elsewhere'
                            : zh
                              ? '暂无战绩'
                              : 'No results yet'}
                      </strong>
                      <small>
                        ${m.input} / ${m.output}
                      </small>
                    </div>
                  </button>
                );
              })}
            </div>
            <p>
              {zh
                ? '输入 / 输出美元价，每百万 tokens 计。选模型免费。'
                : 'USD per million tokens · input / output. Selection is free.'}
            </p>
            <div className="hmp-bottom">
              <button type="button" onClick={() => set([])}>
                {zh ? '清空' : 'Clear'}
              </button>
              <button
                type="button"
                disabled={draft.length < min || draft.length > count}
                onClick={() => {
                  if (draft.length !== models.length || draft.some((m, i) => m.id !== models[i].id)) onChange(draft);
                  set(undefined);
                }}
              >
                {zh ? '确认阵容' : 'Apply lineup'} ▸
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
