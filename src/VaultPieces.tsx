type Token = 'key' | 'gem' | 'exit' | 'lock' | 'heart';
export function Piece({ kind }: { kind: Token }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" shapeRendering="crispEdges" className={'vh-icon vh-' + kind}>
      {kind === 'key' ? (
        <>
          <path fill="#e28325" d="M11 2h6v2h2v7h-2v2h-6v-1h-1v2H8v3H6v2H1v-5l7-7V4h3z" />
          <path fill="#ffcd43" d="M11 1h6v2h2v6h-2v2h-6V9H9V3h2zM1 14l8-8 3 3-6 6v2H1z" />
          <path fill="#fff8ad" d="M11 1h6v2h-6zM1 14l8-8 1 1-8 8zM9 3h2v3H9z" />
          <path fill="#563039" d="M12 4h4v4h-4zM5 13h2v2H5z" />
        </>
      ) : kind === 'gem' ? (
        <>
          <path fill="#0981d3" d="M1 8l4-5h10l4 5-9 10z" />
          <path fill="#30f2fc" d="M5 3h10l4 5H1zM6 8h8l-4 10z" />
          <path fill="#b1ffff" d="M5 3h5L6 8H1zM10 3l4 5h-4v10L6 8h4z" />
          <path fill="#fff" d="M2 7h16v1H2zM5 3h10v1H5zM15 1h1v5h-1zM13 3h5v1h-5z" />
        </>
      ) : kind === 'lock' ? (
        <>
          <path fill="#c4cbda" d="M7 2h6v2h2v6h-2V5H7v5H5V4h2z" />
          <path fill="#de9440" d="M3 8h14v10H3z" />
          <path fill="#fee07c" d="M3 8h14v7H3z" />
          <path fill="#582a38" d="M8 10h4v3h-1v2H9v-2H8z" />
        </>
      ) : kind === 'heart' ? (
        <>
          <path fill="#a92449" d="M1 5h2V3h5v2h4V3h5v2h2v6l-9 8-9-8z" />
          <path fill="#ff5662" d="M1 5h2V3h5v2h4V3h5v2h2v4l-9 7-9-7z" />
          <path fill="#ffceaf" d="M4 5h3v2H4z" />
        </>
      ) : (
        <>
          <path fill="#5de8a5" d="M3 2h12v5h-2V4H5v12h8v-3h2v5H3zM8 9h7V6l5 4-5 4v-3H8z" />
        </>
      )}
    </svg>
  );
}
export const mapNames = ['天鹅绒金库', '齿轮密室', '皇冠展厅'];
