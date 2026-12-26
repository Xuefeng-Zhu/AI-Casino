import './vaultActors.css';

type ActorProps = {
  seat: number | 'player' | 'guard';
  selected?: boolean;
  moving?: boolean;
  cloaked?: boolean;
  frozen?: boolean;
  carrying?: boolean;
  facingLeft?: boolean;
};

const ink = '#0b0920';
const suits = [
  { dark: '#872045', base: '#ee3c52', light: '#ff8468', glint: '#ffde99', eyes: '#ffb685' },
  { dark: '#136273', base: '#0fc0b1', light: '#65fbe0', glint: '#ddfff2', eyes: '#65fff6' },
  { dark: '#9d4a18', base: '#f79c1b', light: '#ffda49', glint: '#fff7b4', eyes: '#ffea78' },
  { dark: '#5723a2', base: '#b837ed', light: '#ee88ff', glint: '#fff1ff', eyes: '#48ffff' },
  { dark: '#226633', base: '#65bd4b', light: '#aafb79', glint: '#eeffd2', eyes: '#caff99' },
  { dark: '#8e2857', base: '#f251a2', light: '#ffa6ce', glint: '#fff0f6', eyes: '#ffbddc' },
];
type Suit = (typeof suits)[number];

// Each costume is drawn on the same 32-pixel grid so that the boots stay grounded.
function Runner({ s, cat }: { s: Suit; cat: boolean }) {
  return (
    <>
      {cat ? (
        <g className="va-tail">
          <path fill={ink} d="M3 16h4v4H5v3h3v-1h5v5H5v-1H2v-2H1v-6h2z" />
          <path fill={s.dark} d="M2 20h2v3h1v1h4v-1h3v3H6v-1H4v-1H2z" />
          <path fill={s.light} d="M4 17h2v2H4v2H2v-2h1v-1h1zM5 24h3v1H5z" />
        </g>
      ) : (
        <g className="va-tail">
          <path fill={ink} d="M0 15h5v1h4v2h5v5H8v-1H4v-2H1l2-2H0z" />
          <path fill={s.base} d="M1 16h4v1h3v1h4v3H7v-1H5v-1H3l2-1H2z" />
          <path fill={s.light} d="M1 16h4v1H1zM5 17h3v1H5zM8 18h3v1H8z" />
          <path fill={s.dark} d="M5 19h2v1h4v1H7v-1H5z" />
        </g>
      )}
      <g className="va-boot">
        <path fill={ink} d="M10 23h7v5h-2v2H7v-2H6v-4h4z" />
        <path fill="#514465" d="M7 25h3v2h4v1H8v-1H7z" />
        <path fill={s.base} d="M8 28h5v1H8z" />
      </g>
      <path fill={ink} d="M16 23h7v3h2v1h2v4h-9v-2h-2z" />
      <path fill="#574c75" d="M19 25h3v2h2v1h-5z" />
      <path fill={s.light} d="M20 29h6v1h-6z" />
      <path fill={ink} d="M11 18h11v8h-2v1H11z" />
      <path fill="#332748" d="M13 20h8v5h-8z" />
      <path fill={s.dark} d="M13 20h4v5h-4zM19 20h2v5h-2z" />
      <path fill={s.base} d="M14 21h3v2h-3zM19 21h2v2h-2z" />
      <path fill="#ffd25a" d="M17 24h2v2h-2z" />
      <path fill={ink} d="M11 18h4v5h-2v2H7v-1H6v-4h3v-1h2zM21 18h7v1h1v4h-2v1h-5v-1h-1z" />
      <path fill="#60597e" d="M7 21h4v2h-1v1H8v-1H7zM23 20h4v-1h1v3h-5z" />
      <path fill={s.base} d="M10 20h4v2h-4zM22 20h2v3h-2z" />
      <path fill={s.glint} d="M8 21h2v1H8zM25 20h2v1h-2z" />
      <path fill={ink} d="M10 17h14v4h-2v1h-6v-1h-4v-1h-2z" />
      <path fill={s.base} d="M11 18h12v2h-2v1h-5v-1h-4v-1h-1z" />
      <path fill={s.light} d="M15 19h7v1h-7z" />
    </>
  );
}

function Mask({ s, cat }: { s: Suit; cat: boolean }) {
  return (
    <>
      <path fill={ink} d="M10 6h13v1h3v2h2v2h1v5h-2v2h-3v1H12v-1H9v-1H7v-2H6v-5h2V8h2z" />
      <path fill={s.dark} d="M11 8h13v1h2v2h2v4h-2v2h-3v1H13v-1H9v-2H7v-4h2V9h2z" />
      <path fill={s.base} d="M10 9h15v1h2v5h-1v1h-2v1H14v-1h-4v-2H8v-3h2z" />
      <path fill={s.glint} d="M13 9h12v1h2v5h-1v1h-2v1h-8v-1h-3v-1h-1v-4h1z" />
      <path fill="#080b20" d="M14 9h10v1h2v1h1v3h-1v1h-2v1H14v-1h-2v-4h1v-1h1z" />
      <path fill="#372c53" d="M14 10h10v1H14zM13 11h1v2h-1z" />
      <path
        fill={s.eyes}
        d={cat ? 'M14 11h2v1h2v3h-2v-1h-1v-1h-1zM24 11h2v2h-1v1h-1v1h-2v-3h2z' : 'M15 11h3v4h-3zM22 11h3v4h-3z'}
      />
      <path fill="white" d={cat ? 'M16 12h2v1h-2zM22 12h2v1h-2z' : 'M16 11h2v2h-2zM23 11h2v2h-2z'} />
      <path fill={ink} d="M7 11h4v5H7z" />
      <path fill={s.light} d="M8 11h2v3H8zM15 17h7v1h-7z" />
    </>
  );
}

// The cardsharp's plume and broad, sloping brim.
function Cavalier() {
  return (
    <>
      <path fill={ink} d="M10 3h3V2h8v1h3v2h1v2h5v3h-3v1H14v1H4v-2H3V8h5V6h2z" />
      <path fill="#bf2345" d="M11 4h3V3h7v1h2v2h1v2H10V6h1z" />
      <path fill="#ff574f" d="M14 3h7v1h2v2h-9zM5 9h7V8h10V7h7v2h-4v1H13v1H5z" />
      <path fill="#ffac78" d="M16 3h5v1h-5zM11 8h11v1H11zM22 7h6v1h-6z" />
      <path fill="#771738" d="M13 6h11v1H13zM6 10h8v1H6z" />
      <path fill={ink} d="M2 0h5v1h3v2h2v2h2v4H9V7H6V5H4V3H2z" />
      <path fill="#ffb737" d="M4 1h3v1h2v1h2v2h1v2H9V6H7V4H5V3H4zM11 7h2v2h-2z" />
      <path fill="#fff7c0" d="M3 1h4v1H3zM7 2h2v1H7zM9 3h2v2H9zM11 7h1v1h-1z" />
    </>
  );
}

function Cat() {
  return (
    <>
      <path fill={ink} d="M6 1h3v1h2v1h2v1h7V3h2V2h2V1h3v10H7z" />
      <path fill="#139d9d" d="M7 2h2v1h2v1h2v1h8V4h2V3h2V2h1v8H8z" />
      <path fill="#45f6cf" d="M7 2h2v1h2v1H9v3H7zM13 5h8v1h-8zM21 4h2v1h-2zM23 3h2v1h-2zM25 2h1v3h-1zM10 7h3v1h-3z" />
      <path fill="#145575" d="M9 4h1v1h2v1h-2v2H9zM24 5h1v3h-1V7h-2V6h2zM10 9h5V8h8v1h3v1H10z" />
      <path fill="#e0fff3" d="M15 5h5v1h-5zM17 7h4v1h-1v1h-2V8h-1zM10 14h2v1h-2zM26 14h3v1h-3z" />
    </>
  );
}

function Aviator() {
  return (
    <>
      <path fill={ink} d="M10 3h2V2h10v1h2v1h2v3h4v3h-2v1H8v2H5v-2H3V9H1V6h6V5h3z" />
      <path fill="#dd7119" d="M9 6h3V4h2V3h7v1h2v2h2v3H11v1H9z" />
      <path fill="#ffc63e" d="M10 6h2V4h3V3h6v1h2v1H11v2h-1zM11 9h14v1H11z" />
      <path fill="#ffed91" d="M2 7h5v1H3zM4 9h4v1H4zM6 11h3v1H6zM25 8h4v1h-4z" />
      <path fill="#ffb125" d="M4 8h4v1H4zM6 10h3v1H6zM15 4h6v1h-6z" />
      <path fill={ink} d="M10 5h2V4h5v1h3V4h5v1h2v4h-2v1h-5V9h-3v1h-5V9h-2z" />
      <path fill="#ffa01f" d="M11 6h1V5h5v4h-5V8h-1zM20 5h5v1h1v2h-1v1h-5z" />
      <path fill="#643c73" d="M12 6h4v2h-4zM21 6h4v2h-4z" />
      <path fill="#fff8ce" d="M12 5h3v1h-2v1h-1zM21 5h3v1h-2v1h-1z" />
    </>
  );
}

function Beanie() {
  return (
    <>
      <path fill={ink} d="M8 5h2V3h3V2h8v1h3v2h2v2h2v4H6V7h2z" />
      <path fill="#4e456e" d="M9 5h2V4h3V3h7v1h3v2h1v2H9z" />
      <path fill="#8982ab" d="M14 3h6v1h-6zM11 4h2v1h-2zM9 6h2v1H9z" />
      <path fill="#2f254a" d="M13 5h1v2h-1zM17 4h1v3h-1zM22 5h1v2h-1zM7 8h19V7h1v3H7z" />
      <path fill="#6d638e" d="M8 8h12v1H8zM20 7h6v1h-6z" />
      <path fill="#ba9bda" d="M23 7h3v1h-3z" />
      <path fill="#a35bd0" d="M9 8h3v2H9z" />
    </>
  );
}
function Sentry({ frozen }: { frozen: boolean }) {
  const s = frozen ? ['#31539c', '#20bafa', '#8cffff', '#edffff'] : ['#942340', '#fb3e4e', '#ff9075', '#fff4ac'];
  return (
    <>
      <path
        fill={ink}
        d="M12 4h1V2h6v2h1v4h3v2h2v2h2v3h4v9h-5v-2h-3v2h-2v2h-3v2h-4v-2h-3v-2H9v-2H6v2H1v-9h4v-3h2v-2h2V8h3z"
      />
      <path fill="#39324d" d="M6 13h2v-2h2V9h12v2h2v2h2v8h-4v2h-3v2h-6v-2h-3v-2H6z" />
      <path fill="#a69ab6" d="M8 11h3V9h10v2h3v2H8zM10 21h12v1h-2v1h-8v-1h-2z" />
      <path fill={s[0]} d="M13 4h1V3h4v1h1v4h-6zM3 16h4v5H5v2H2v-6h1zM25 16h5v7h-3v-2h-2z" />
      <path fill={s[1]} d="M6 12h20v2H6zM2 16h4v4H2zM26 16h4v4h-4zM14 4h4v3h-4zM13 22h6v2h-6z" />
      <path className="va-beacon" fill={s[2]} d="M14 3h4v3h-4zM3 16h2v2H3zM27 16h2v2h-2zM9 12h14v1H9z" />
      <path fill={ink} d="M7 14h18v5h-2v2H9v-2H7zM12 9h8v2h-8z" />
      <path fill={s[1]} d="M9 15h4v1h2v3h-4v-2H9zM19 15h4v2h-2v2h-4v-3h2z" />
      <path
        fill={s[3]}
        d="M14 4h2v1h-2zM15 9h2v2h-2zM10 15h3v1h2v2h-2v-1h-2v-1h-1zM19 15h3v1h-1v1h-2v1h-2v-2h2zM15 23h2v1h-2z"
      />
      <path fill={s[2]} d="M15 26h2v2h-2zM10 6H6V5h4zM22 5h4v1h-4zM8 1h2v2H8zM22 1h2v2h-2z" />
    </>
  );
}

export function VaultActor({ seat, selected, moving, cloaked, frozen, carrying, facingLeft }: ActorProps) {
  const s = suits[typeof seat === 'number' ? seat : 3] ?? suits[3];
  const cat = seat === 1 || seat === 4;
  return (
    <svg
      aria-hidden="true"
      className={[
        'va-actor',
        selected && 'va-selected',
        moving && 'va-moving',
        cloaked && 'va-cloaked',
        frozen && 'va-frozen',
        seat === 'guard' && 'va-guard',
      ]
        .filter(Boolean)
        .join(' ')}
      viewBox="0 0 32 32"
    >
      <ellipse cx={16} cy={29} rx={12} ry={2.6} fill="#07051b" opacity={0.43} />
      <g transform={facingLeft ? 'translate(32 0) scale(-1 1)' : undefined} shapeRendering="crispEdges">
        <g className="va-figure">
          {seat === 'guard' ? (
            <Sentry frozen={!!frozen} />
          ) : (
            <>
              <Runner s={s} cat={cat} />
              <Mask s={s} cat={cat} />
              {seat === 0 ? <Cavalier /> : cat ? <Cat /> : seat === 2 || seat === 5 ? <Aviator /> : <Beanie />}
            </>
          )}
        </g>
        {carrying && (
          <g>
            <path fill={ink} d="M19 21l3-4h7l3 4-7 8z" />
            <path fill="#29edff" d="M20 21l3-3h5l3 3-6 6z" />
            <path fill="#0b85ec" d="M20 21h3l2 6zM27 21h4l-6 6z" />
            <path fill="white" d="M23 18h3l-3 3h-3zM22 21h7v1h-7z" />
          </g>
        )}
        {selected && <path fill="#fff8ac" stroke="#411a35" strokeWidth=".7" d="M4 7l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />}
      </g>
    </svg>
  );
}
