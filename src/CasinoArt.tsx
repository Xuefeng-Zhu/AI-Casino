/* Pixel art: one character per pixel. */
const palette: Record<string, string> = {
  K: '#1b0b14',
  W: '#f8f3e6',
  S: '#c9cbd8',
  D: '#858aa3',
  N: '#4a2a1d',
  Y: '#fff3b0',
  G: '#ffc94d',
  O: '#d98a1f',
  R: '#dd2c40',
  M: '#8c1228',
  T: '#46e6d4',
  C: '#17918f',
  E: '#46c766',
  F: '#1c7a3c',
};

export function pixels(rows: string[], top = 0) {
  return rows.flatMap((row, y) =>
    Array.from(row.matchAll(/([A-Z])\1*/g), (run) => (
      <rect
        key={`${run.index}-${y}`}
        x={run.index}
        y={y + top}
        width={run[0].length}
        height={1}
        fill={palette[run[0].charAt(0)]}
      />
    )),
  );
}

export function sprite(rows: string[]) {
  return (
    <svg
      className="lobby-sprite"
      viewBox={`0 0 ${rows[0]?.length ?? 1} ${rows.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {pixels(rows)}
    </svg>
  );
}

export const botIcon = sprite([
  '......GG......',
  '......KK......',
  '..KKKKKKKKKK..',
  '.KWWWWWWWWWWK.',
  'KKWKKKKKKKKWKK',
  'TKWKTTKKTTKWKT',
  'TKWKTTKKTTKWKT',
  'KKWKKKKKKKKWKK',
  '.KWWWKRRKWWWK.',
  '.KSWWWWWWWWSK.',
  '..KKKKKKKKKK..',
]);

export const flaskIcon = sprite([
  '...KKKKKK...',
  '...KWWWSK...',
  '....KWSK....',
  '....KWSK....',
  '....KWSK....',
  '...KWWWSK...',
  '...KTWTTK...',
  '..KTTTTTCK..',
  '..KTWTTTCK..',
  '.KTTTTWTCCK.',
  '.KTTWTTTCCK.',
  'KTTTTTTTCCCK',
  'KCCCCCCCCCCK',
  '.KKKKKKKKKK.',
]);

export const sparkle = sprite(['...Y...', '...Y...', '..YWY..', 'YYWWWYY', '..YWY..', '...Y...', '...Y...']);

export function Frame({ tone }: { tone: 'plum' | 'green' | 'crimson' | 'night' }) {
  return (
    <span className={`lobby-frame is-${tone}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

export const spyIcon = sprite([
  '........KKKKKKKK........',
  '.......KDSWWWWSSK.......',
  '......KDSSWWWWSSDK......',
  '......KKMMMMMMMMKK......',
  '...KKKDDSSSSSSSSDDKKK...',
  '..KDDDSSSSSSSSSSSSDDDK..',
  '...KKKKKKKKKKKKKKKKKK...',
  '....KGOKKKKKKKKKKOGK....',
  '....KSKKTTTKKTTTKKSK....',
  '....KDKKTTEKKETTKKDK....',
  '.....KDKKKKKKKKKKDK.....',
  '......KKSSSSSSSSKK......',
  '....KGGKDDDDDDDDKGGK....',
  '....KOGGKKKKKKKKGGOK....',
  '.....KOGGKMMMMKGGOK.....',
  '....KKOOGGKRRGGGOOKK....',
  '...KMKKOOGKRRKGOOKKMK...',
  '..KMMMKOKGKMKKGOKKMMMK..',
  '..KMMMKOKKKKKKKOKKMMMK..',
  '...KKKKKKKKKKKKKKKKKK...',
]);

export const colors = ['#ff7068', '#62e4dd', '#ffcd54', '#c4a2ff', '#95db78', '#ff9ec8', '#8dbbff'];
export function Portrait({ seat }: { seat: number }) {
  return (
    <svg className="ac-face" viewBox="0 0 24 22" shapeRendering="crispEdges" aria-hidden="true">
      <path fill={colors[seat]} d="M2 10h20v7h-3v3H5v-3H2zM5 4h14v3h2v4H3V7h2z" />
      <path fill="#160f2b" d="M5 9h14v6H5zM8 20h8v2H8z" />
      <path fill="#fff4b6" d={seat % 2 ? 'M7 11h3v2H7zm7 0h3v2h-3z' : 'M8 10h2v4H8zm6 0h2v4h-2z'} />
      {seat % 3 === 0 ? (
        <path fill="#60306e" d="M6 1h12v5h5v2H1V6h5z" />
      ) : seat % 3 === 1 ? (
        <path fill="#ffda53" d="M6 1l4 2 2-3 2 3 4-2v5H6z" />
      ) : (
        <path fill="#eef" d="M11 0h2v5h-2z" />
      )}
    </svg>
  );
}
