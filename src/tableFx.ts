export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let audio: AudioContext | undefined;
function play(volume: number, notes: number[]) {
  try {
    if (localStorage.getItem('ai-casino:sound') === 'off') return;
    const ctx = (audio ??= new AudioContext());
    void ctx.resume();
    notes.forEach((hz, i) => {
      const at = ctx.currentTime + i * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(volume, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.1);
    });
  } catch {
    // Sound is optional.
  }
}

export const beep = (...notes: number[]) => play(0.04, notes);
export const loudBeep = (...notes: number[]) => play(0.09, notes);

/** Throws square pixel confetti from the middle of the table. */
export function celebrate(): () => void {
  if (calm()) return () => {};
  const bits = Array.from({ length: 36 }, (_, i) => {
    const bit = document.createElement('span');
    const size = 8 + (i % 3) * 4;
    bit.setAttribute('aria-hidden', 'true');
    bit.style.cssText = `position:fixed;left:50%;top:62%;width:${size}px;height:${size}px;pointer-events:none;z-index:50;background:${['#ffd34d', '#e23b4e', '#fff1cf', '#3fb8af'][i % 4]}`;
    document.body.append(bit);
    const x = (Math.random() - 0.5) * window.innerWidth * 0.8;
    const y = -(0.15 + Math.random() * 0.4) * window.innerHeight;
    bit.animate(
      [
        { transform: 'translate(0, 0)', opacity: 1 },
        { transform: `translate(${x * 0.7}px, ${y}px)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${x}px, ${window.innerHeight * 0.4}px)`, opacity: 0 },
      ],
      { duration: 1100 + Math.random() * 600, easing: 'steps(18)', fill: 'forwards' },
    ).onfinish = () => bit.remove();
    return bit;
  });
  return () => bits.forEach((bit) => bit.remove());
}
