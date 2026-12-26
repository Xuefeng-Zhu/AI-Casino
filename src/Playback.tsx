import { useState } from 'react';
import type { Lang } from './lab';

export function usePlayback(lang: Lang, pos: number, end: number, set: (n: number) => void) {
  const [paused, pause] = useState(false);
  const stop = (at: number) => {
    pause(at < end);
    set(at);
  };
  const zh = lang === 'zh';
  const controls = (
    <div className="playback" role="group" aria-label={zh ? '回放控制' : 'Playback'}>
      <button onClick={() => pause(!paused)}>{paused ? (zh ? '继续' : 'Resume') : zh ? '暂停' : 'Pause'}</button>
      {paused && <button onClick={() => stop(pos + 1)}>{zh ? '下一步' : 'Step'}</button>}
      <button onClick={() => stop(end)}>{zh ? '跳过' : 'Skip'}</button>
    </div>
  );
  return {
    controls,
    paused,
    start: () => {
      pause(false);
      set(0);
    },
  };
}
