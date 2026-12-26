import type { ReactNode } from 'react';
import { pack } from './lab';
import type { Kind, Lang, Outcome, Sample, Text } from './lab';

const verdicts: Record<Outcome, Text> = {
  Regression: { en: 'Regression', zh: '退步' },
  Stable: { en: 'Stable', zh: '稳定' },
  Improved: { en: 'Improved', zh: '进步' },
  Inconclusive: { en: 'Inconclusive', zh: '无法判定' },
};

const origins: Record<Sample['source'], Text> = {
  demo: { en: 'Synthetic demo', zh: '合成演示' },
  import: { en: 'Imported by you', zh: '由你导入' },
  hedra: { en: 'Operator-recorded', zh: '运营方记录' },
};

export function verdict(o: Outcome, lang: Lang): string {
  return verdicts[o][lang];
}

export function origin(s: Sample, lang: Lang): string {
  return origins[s.source][lang];
}

export function download(samples: Sample[]): void {
  const url = URL.createObjectURL(new Blob([pack(samples)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `ai-casino-${samples.length === 1 ? 'sample' : 'samples'}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Badge({ outcome, lang }: { outcome: Outcome; lang: Lang }) {
  return <span className={`ui-badge ui-badge-${outcome.toLowerCase()}`}>{verdict(outcome, lang)}</span>;
}

export function Meter({ value, total }: { value: number; total: number }) {
  const good = total > 0 && value / total >= 0.8;
  return (
    <span className={`ui-meter ${good ? 'is-good' : 'is-bad'}`}>
      <b>{value}/{total}</b>
      <span className="ui-meter-bar" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <i key={i} className={i < value ? 'is-on' : undefined} />)}
      </span>
    </span>
  );
}

const INK = '#17130d';
const CREAM = '#fbf3e3';
const GOLD = '#dda63a';
const RED = '#c63e28';
const GREEN = '#064223';

const cup = (x: number, y: number) => (
  <g transform={`translate(${x} ${y})`}>
    <path d="M4 0h12l4 23H0Z" fill={RED} />
    <path d="M1 18h18l1 5H0Z" fill={GOLD} />
    <path d="M13 3l2 12M10.500 3l1 12M15 6l1 9" strokeWidth=".8" />
    <path d="M6 3 4.500 14" stroke={CREAM} />
  </g>
);

const pips = (points: [number, number][]) =>
  points.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r="1.900" fill={INK} stroke="none" />);

const art: Record<Kind, ReactNode> = {
  cups: (
    <>
      <path d="M7 45h66" stroke={GOLD} />
      {cup(8, 20)}
      {cup(52, 20)}
      {cup(30, 11)}
      <circle cx="40" cy="41" r="4" fill={GOLD} />
      <path d="M40 43.500l2.500-2.500" strokeWidth=".8" />
    </>
  ),
  cards: (
    <>
      <g transform="rotate(-11 30 28)">
        <rect x="17" y="9" width="25" height="36" rx="2.500" fill={GOLD} />
        <path d="M20 12h19v30H20ZM20 19l7-7M20 26l14-14M20 33l19-19M20 40l19-19M25 42l14-14M32 42l7-7" strokeWidth=".9" />
      </g>
      <g transform="rotate(9 50 28)">
        <rect x="37" y="9" width="26" height="37" rx="2.500" fill={CREAM} />
        <path d="M50 18c-3 5-8 7-8 12a4 4 0 0 0 7 2.500L47 38h6l-2-5.500a4 4 0 0 0 7-2.500c0-5-5-7-8-12Z" fill={INK} stroke="none" />
        <path d="M40 17l2-5 2 5M41 15.500h2M56 39l2 4 2-4" strokeWidth="1" />
      </g>
    </>
  ),
  dice: (
    <>
      <path d="M11 47h28M46 44h25" stroke={GOLD} />
      <g transform="rotate(-9 26 30)">
        <path d="M13 20l6-7h23v21l-6 8Z" fill={GOLD} />
        <rect x="13" y="20" width="23" height="23" rx="2.500" fill={CREAM} />
        <path d="M36 20l6-7M38 22v16M40 19v16" strokeWidth=".8" />
        {pips([[18.500, 25.500], [30.500, 25.500], [24.500, 31.500], [18.500, 37.500], [30.500, 37.500]])}
      </g>
      <g transform="rotate(12 58 28)">
        <path d="M46 20l5-6h20v18l-5 7Z" fill={GOLD} />
        <rect x="46" y="20" width="20" height="20" rx="2.500" fill={CREAM} />
        <path d="M66 20l5-6M68 21v14" strokeWidth=".8" />
        {pips([[51, 25], [56, 30], [61, 35]])}
      </g>
    </>
  ),
  rules: (
    <>
      <path d="M22 9h36v33H22Z" fill={CREAM} />
      <path d="M22 6h38a4 4 0 0 1 0 8H22a4 4 0 0 1 0-8ZM20 39h38a4 4 0 0 1 0 8H20a4 4 0 0 1 0-8Z" fill={GOLD} />
      <path d="M28 20h23M28 25h23M28 30h13" />
      <path d="M53 16v21M55.500 16v21M24 10h30M24 43h28" strokeWidth=".8" />
      <circle cx="48" cy="33" r="4.500" fill={RED} />
      <path d="M46 33l1.500 1.500 2.500-3" stroke={CREAM} />
    </>
  ),
};

export function Spot({ kind }: { kind: Kind }) {
  const green = kind === 'cups' || kind === 'dice';
  return (
    <svg className="ui-spot" viewBox="0 0 80 54" width="80" height="54" aria-hidden="true"
      fill="none" stroke={INK} strokeWidth="1.500" strokeLinejoin="round" strokeLinecap="round">
      <rect x="1" y="1" width="78" height="52" rx="4" fill={green ? GREEN : RED} />
      <path d="M4 14L14 4M4 20L20 4M4 26L26 4M54 50l22-22M60 50l16-16M66 50l10-10"
        stroke={CREAM} strokeWidth=".7" opacity=".3" />
      <rect x="3.500" y="3.500" width="73" height="47" rx="2" stroke={GOLD} strokeWidth=".8" />
      {art[kind]}
    </svg>
  );
}
