import { useLayoutEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { Lang } from './lab';
import { assign, validAssignment, roles, type Assignment } from './identityRules';
import './identity.css';

type Options = {
  local?: boolean;
  offset?: number;
  pick?: number | null;
  single?: boolean;
  rotation?: boolean;
  legacy?: boolean;
  demo?: boolean;
  assignment?: Assignment;
};
const storageKey = 'casino:identities:1';
type Stored = { id: string; state: Assignment };
function cache(): Stored[] {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(value) ? value.filter((r) => typeof r?.id === 'string') : [];
  } catch {
    return [];
  }
}

export function useIdentity(key: string, roster: readonly string[], lang: Lang, opts: Options = {}) {
  const { offset = 0, local = false, single = false, rotation = false, legacy = false, demo = false } = opts;
  const id = JSON.stringify([key, roster, offset, single, rotation, local, demo]);
  function load(blind: boolean): Stored {
    // A locked hand owns its aliases even after the bounded table cache evicts it.
    if (opts.assignment && validAssignment(opts.assignment, roster.length)) return { id, state: opts.assignment };
    const saved = cache().find((r) => r.id === id);
    if (saved && validAssignment(saved.state, roster.length)) {
      // Preserve seats across upgrades without reviving an old side bet.
      const { blind, order, roles, colors } = saved.state;
      return { id, state: { blind, order, roles, colors } };
    }
    return { id, state: assign(roster.length, legacy ? false : blind, rotation) };
  }
  const [stored, save] = useState(() => load(true));
  // A table can move straight from one ticket to the next without remounting.
  const current = stored.id === id ? stored : load(stored.state.blind);
  if (current !== stored) save(current);
  const s = current.state;
  const selected = opts.pick === undefined && single ? s.order[0] + offset : opts.pick;
  const target = selected != null && roster[selected - offset] ? selected : null;
  useLayoutEffect(() => {
    try {
      const prior = cache().filter((r) => r.id !== id);
      sessionStorage.setItem(storageKey, JSON.stringify([current, ...prior.slice(0, 47)]));
    } catch {
      /* Storage is optional during play. */
    }
  }, [current, id]);

  function setBlind(blind: boolean) {
    save({ id, state: assign(roster.length, blind, rotation) });
  }
  function name(seat: number) {
    const i = seat - offset;
    return s.blind ? (roles[s.roles[i]]?.[lang] ?? '—') : (roster[i] ?? '—');
  }
  function scrub(text: string) {
    if (!s.blind) return text;
    return roster.reduce((value, n, i) => {
      const literal = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return value.replace(new RegExp('(?<![a-z])' + literal + '(?![a-z])', 'gi'), () => name(i + offset));
    }, text);
  }
  const order = s.order.map((i) => i + offset);
  return {
    order,
    assignment: s,
    name,
    scrub,
    blind: s.blind,
    setBlind,
    lang,
    local,
    demo,
    single,
    roster,
    offset,
    color: (seat: number) => s.colors[seat - offset] ?? 0,
    target,
  };
}
export type Identity = ReturnType<typeof useIdentity>;

export function ArenaIdentity({
  mask,
  locked,
  revealed,
  reset,
}: {
  mask: Identity;
  locked: boolean;
  revealed: boolean;
  reset: () => void;
}) {
  return (
    <div className="arena-id">
      {!locked && <IdentityBar mask={mask} onChange={reset} />}
      {revealed && <IdentityReveal mask={mask} />}
    </div>
  );
}
export function IdentityBar({ mask, onChange }: { mask: Identity; onChange?: (blind: boolean) => void }) {
  const zh = mask.lang === 'zh';
  return (
    <div className="id-bar" aria-label={zh ? '身份模式' : 'Identities'} role="group">
      {[true, false].map((blind) => (
        <button
          type="button"
          key={String(blind)}
          aria-pressed={mask.blind === blind}
          onClick={() => {
            if (mask.blind === blind) return;
            mask.setBlind(blind);
            onChange?.(blind);
          }}
        >
          {blind ? <EyeOff /> : <Eye />}
          {blind ? (zh ? '盲选' : 'Blind') : zh ? '明牌' : 'Open'}
        </button>
      ))}
      <span>
        {mask.local
          ? zh
            ? '本地策略'
            : 'Local bots'
          : mask.demo
            ? zh
              ? '模拟角色'
              : 'Demo players'
            : mask.blind
              ? zh
                ? '赛后揭晓'
                : 'Reveal at finish'
              : zh
                ? '模型公开'
                : 'Models visible'}
      </span>
    </div>
  );
}

export function IdentityReveal({ mask }: { mask: Identity }) {
  if (!mask.blind) return null;
  const seats = mask.single && mask.target !== null ? [mask.target] : mask.order;
  return (
    <div className="id-reveal" role="status">
      <div className="id-flips">
        {seats.map((i, k) => (
          <span key={i} className={i === mask.target ? 'id-picked' : ''} style={{ animationDelay: k * 90 + 'ms' }}>
            {mask.name(i)} <b>→ {mask.roster[i - mask.offset]}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
