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

// Two screen pixels per grid unit at the standard thumbnail size.
const palette: Record<string, string> = {
  K: '#1c0c23', N: '#43304c', W: '#fffdf1', I: '#ffebc6', B: '#e2b486', D: '#a36a56',
  Y: '#fff5a1', G: '#ffbd3d', O: '#d6762d', H: '#ff9d84', R: '#f53950', M: '#a71840',
};

// Batch each shade into one path so a long list of cases stays lightweight.
function tile(rows: string[]) {
  const paths = new Map<string, string>();
  rows.forEach((row, y) => {
    for (const { 0: run, index } of row.matchAll(/([A-Z])\1*/g)) {
      const color = run[0];
      paths.set(color, (paths.get(color) ?? '') + `M${index} ${y}h${run.length}v1H${index}Z`);
    }
  });
  return Array.from(paths, ([color, d]) => <path key={color} fill={palette[color]} d={d} />);
}

const cup = tile([
  '..KKKKKKK..',
  '..KHHHRRK..',
  '..KHRRRMK..',
  '..KWRRRMK..',
  '.KRHRRRMMK.',
  '.KRHRRRMMK.',
  '.KHRRRRMMK.',
  '.KHRRRRMMK.',
  'KRRRRRRMMMK',
  'KYYGGGGGGOK',
  'KMMRRRRMMMK',
  'KKKKKKKKKKK',
]);

const heart = tile([
  '.KKKKKK.........',
  '.KWWWWKKKKK.....',
  'KWWIWWWWWWKKKKK.',
  'KWIIIIIIIWWWWWK.',
  'KIIIIIIIIIIIIRBK',
  'KIIIIIIIIIIIRRRK',
  'KIIIIIIIIIIIIRBK',
  'KIIIIRRIRRIIIIBK',
  'KIIIRRRRRRRIIIBK',
  'KIIIRRRRRRRIIIBK',
  'KIIIIRRRRRIIIIBK',
  'KIIIIIRRRIIIIIBK',
  'KIIIIIIRIIIIIIBK',
  'KIIIIIIIIIIIIIBK',
  'KIIIIIIIIIIIIIBK',
  'KKKKKIIIIIIIIIBK',
  '....KKKKKIIIIIBK',
  '........KKKKKIBK',
  '............KKK.',
]);

const spade = tile([
  '.........KKKKKK.',
  '....KKKKKWWWWWK.',
  '.KKKWWWWWWWWWWWK',
  '.KWWWWWWIIIIIIIK',
  'KWWIIIIIIIIIIIIK',
  'KWIKIIIIIIIIIIIK',
  'KWKKKIIIIIIIIIIK',
  'KWIKIIIIKIIIIIIK',
  'KWIIIIIKKKIIIIIK',
  'KWIIIIKKKKKIIIIK',
  'KWIIIKKKKKKKIIIK',
  'KWIIIKKKKKKKIIIK',
  'KWIIIIKIKIKIIIIK',
  'KWIIIIIKKKIIKIIK',
  'KWIIIIIIIIIKKKIK',
  'KWIIIIIIIIIIKIBK',
  'KWIIIIIIIIIBBBBK',
  'KWIIIIBBBBBKKKK.',
  'KIBBBBKKKKK.....',
  '.KKKKK..........',
]);

const die = tile([
  '....KKKKKKKKKK.',
  '...KWWWWWWWWWWK',
  '..KWWWWWWWWWWDK',
  '.KWWWWWWWWWWDDK',
  'KWWWWWWWWWWBDDK',
  'KWIIIIIIIIIBDDK',
  'KWIIIIIIIIIBDDK',
  'KWIIIIIIIIIBDDK',
  'KWIIIIIIIIIBDDK',
  'KWIIIIIIIIIBDDK',
  'KWIIIIIIIIIBDK.',
  'KWIIIIIIIIIBK..',
  'KWIIIIIIIIIK...',
  'KWBBBBBBBBBK...',
  '.KKKKKKKKKK....',
]);

const scroll = tile([
  '..KKKKKKKKKKKKKKKKKKKK..',
  '.KGGGGGGGGGGGGGGGGGGGYK.',
  'KGYYYYYYYYYYYYYYYYYYYOGK',
  'KGGGGGGGGGGGGGGGGGGGGOKK',
  '.KOOOOOOOOOOOOOOOOOOOOK.',
  '..KKIIIIIIIIIIIIIIIIBK..',
  '...KWIIIIIIIIIIIIIIIBK..',
  '...KWIDDDDDDDDDDDDIIBK..',
  '...KWIIIIIIIIIIIIIIIBK..',
  '...KWIDDDDDDDDDIIIIIBK..',
  '...KWIIIIIIIIIIKKKKIBK..',
  '...KWIDDDDDIIIKHRRRMKK..',
  '...KWIIIIIIIIKHRRGRRMK..',
  '...KWIDDDDDIIKRRGYGRMK..',
  '...KWIIIIIIIIKRRRGRMMK..',
  '..KKBBBBBBBBBBKRMMMMKK..',
  '.KYYYYYYYYYYYYYKKKKRKK..',
  'KGGOOGGGGGGGGGKRMKMRKK..',
  'KOGKOGGGGGGGGGKMMKKRMK..',
  '.KOOOOOOOOOOOKKMK.KKMK..',
  '..KKKKKKKKKKKKKK...KKK..',
]);

const art: Record<Kind, ReactNode> = {
  cups: (
    <>
      <path fill="#122533" d="M4 21h32v2H4z" />
      <g transform="translate(15 3)">{cup}</g>
      <g transform="translate(4 10)">{cup}</g>
      <g transform="translate(26 10)">{cup}</g>
      <g transform="translate(17 16)">
        {tile(['..KKK..', '.KYYGK.', 'KYWYGOK', 'KYGGGOK', 'KGGGOOK', '.KOOOK.', '..KKK..'])}
      </g>
    </>
  ),
  cards: (
    <>
      <path fill="#321c3c" d="M8 20h26v3H8z" />
      <g transform="translate(22 4) scale(-1 1)">{heart}</g>
      <g transform="translate(34 4) scale(-1 1)">{spade}</g>
    </>
  ),
  dice: (
    <>
      <path fill="#171939" d="M7 21h25v3H7z" />
      <g transform="translate(20 4)">
        {die}
        <path fill={palette.N} d="M4 2h2v1H4zM10 2h2v1h-2zM13 4h1v1h-1zM12 7h1v1h-1zM12 10h1v1h-1z" />
        <path fill={palette.M} d="M4 7h4v4H4z" />
        <path fill={palette.R} d="M5 7h3v3H5z" />
      </g>
      <g transform="translate(5 8)">
        {die}
        <path fill={palette.N} d="M8 2h2v1H8zM13 4h1v1h-1zM12 7h1v1h-1zM12 10h1v1h-1z" />
        <path fill={palette.K} d="M2 5h2v2H2zM8 5h2v2H8zM5 8h2v2H5zM2 11h2v2H2zM8 11h2v2H8z" />
      </g>
    </>
  ),
  rules: <g transform="translate(8 3)">{scroll}</g>,
};

const plates: Record<Kind, [string, string]> = {
  cups: ['#126463', '#0a4249'],
  cards: ['#b23d57', '#702445'],
  dice: ['#4557a7', '#303074'],
  rules: ['#78428b', '#4a275e'],
};

export function Spot({ kind }: { kind: Kind }) {
  const [light, shade] = plates[kind];
  return (
    <svg className="ui-spot" viewBox="0 0 40 27" width="80" height="54" aria-hidden="true" shapeRendering="crispEdges">
      <path fill={palette.K} d="M2 0h36v1h1v1h1v23h-1v1h-1v1H2v-1H1v-1H0V2h1V1h1z" />
      <path fill={shade} d="M2 1h36v1h1v23h-1v1H2v-1H1V2h1z" />
      <path fill={light} d="M2 1h36v1h1v12H1V2h1z" />
      <path fill="#ffda87" opacity=".55" d="M2 1h36v1H2zM1 2h1v22H1z" />
      <path fill={palette.Y} d="M5 4h1v1h1v1H6v1H5V6H4V5h1zM36 22h1v1h1v1h-1v1h-1v-1h-1v-1h1z" />
      {art[kind]}
    </svg>
  );
}
