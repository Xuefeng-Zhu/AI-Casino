import type { CSSProperties } from 'react';

const colors = ['#ffd16e', '#7cead9', '#c4a1ff', '#ff9980', '#86caff', '#c9ec82'];
const hats = [
  <>
    <path fill="#e29a2e" d="M5 2h3v3h3V2h2V0h2v2h2v3h3V2h3v8H5z" />
    <path fill="#ffe7a1" d="M5 2h2v5h14V2h2v7H5zM13 0h2v4h-2z" />
    <path fill="#eb3951" d="M13 5h2v3h-2z" />
  </>,
  <>
    <path fill="#2a909f" d="M9 3h10v2h3v2h3v5H3V7h3V5h3z" />
    <path fill="#78f2dc" d="M10 2h8v2h3v2h2v3H5V6h2V4h3z" />
    <path fill="#fff9dc" d="M9 4h7v2H9zM7 6h2v2H7z" />
    <path fill="#ffc054" d="M2 7h3v3H2zM23 7h3v3h-3z" />
  </>,
  <>
    <path fill="#7b4cab" d="M3 9h3V6h2V2h10v2h3v5h4v3H3z" />
    <path fill="#c29dfc" d="M4 9h20v2H4zM9 2h8v2H9z" />
    <path fill="#ffcc65" d="M7 6h14v2H7z" />
    <path fill="#56e6d2" d="M19 4h2V2h2V0h3v3h-2v2h-3v2h-2z" />
  </>,
  <>
    <path fill="var(--tone)" d="M6 6h6V4h1V1h2v3h1v2h6v6H6z" />
    <path fill="#fffbce" d="M10 8h8v2h-8z" />
  </>,
];
function look(id: string) {
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return hash % colors.length;
}
export function tone(id: string) {
  return { '--tone': colors[look(id)] } as CSSProperties;
}
export function Champion({ id }: { id: string }) {
  const hat = hats[look(id)] ?? hats[hats.length - 1];
  return (
    <svg viewBox="0 0 28 26" shapeRendering="crispEdges" aria-hidden="true">
      <path fill="#120b20" d="M4 8h20v4h2v9h-4v2h3v3H3v-3h3v-2H2v-9h2z" />
      <path fill="var(--tone)" d="M5 9h18v4h2v6h-3v2h-4v2h-8v-2H6v-2H3v-6h2zM5 24h5v2H5zM18 24h5v2h-5z" />
      <path fill="#171029" d="M6 12h16v6H6z" />
      <path fill="#fff1bd" d="M9 13h3v4H9zM16 13h3v4h-3z" />
      <path fill="#251839" opacity=".28" d="M6 19h16v2H6z" />
      {hat}
    </svg>
  );
}
