import { useMemo, useState, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, UsersRound, X } from 'lucide-react';
import { hedraModels, hedraSpyModels, hedraHeistModels, resolveEntrants, type HedraModel } from './hedraRoster';
import { useLiveStats, summarize, gameLabel, recordLabel, type LiveGame, type LiveMode } from './liveStats';
import './modelPicker.css';

function defaultFor(key: string, count: number) {
  return (key.startsWith('undercover') ? hedraSpyModels : hedraHeistModels).slice(0, count);
}
export function useEntrants(
  key: string,
  count: number,
  pool = hedraModels,
): [HedraModel[], (models: HedraModel[]) => void] {
  const storage = 'casino:entrants:1:' + key + ':' + count;
  function load() {
    try {
      const models = resolveEntrants(JSON.parse(sessionStorage.getItem(storage) ?? 'null'), count, pool);
      if (models) return models;
    } catch {
      /* In-memory selection works without storage. */
    }
    return defaultFor(key, count);
  }
  const [stored, set] = useState(() => ({ storage, models: load() }));
  const current = stored.storage === storage ? stored : { storage, models: load() };
  if (stored !== current) set(current);
  return [
    current.models,
    (models) => {
      const ids = models.map((m) => m.id);
      const valid = resolveEntrants(ids, count, pool);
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
};
export function ModelPicker({ zh, models, onChange, pool = hedraModels, game, mode = 'pick' }: Props) {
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
  const count = models.length;
  const title = zh ? '选择参赛模型' : 'Choose models';
  function toggle(m: HedraModel) {
    if (!draft) return;
    if (draft.some((d) => d.id === m.id)) set(draft.filter((d) => d.id !== m.id));
    else if (count === 1) set([m]);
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
        {zh ? '选模型' : 'Models'}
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
              {count === 1
                ? zh
                  ? '选择一位对手。'
                  : 'Select one opponent.'
                : zh
                  ? '先点已选模型腾出位置，再选替补。盲选时座位仍保密。'
                  : 'Deselect a model to make room. Blind seats stay hidden.'}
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
                    disabled={!checked && count > 1 && draft.length >= count}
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
                disabled={draft.length !== count}
                onClick={() => {
                  if (draft.some((m, i) => m.id !== models[i].id)) onChange(draft);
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
