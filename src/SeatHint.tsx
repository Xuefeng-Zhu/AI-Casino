import { useEffect, useLayoutEffect, useRef, useState, useId } from 'react';
import { createPortal } from 'react-dom';
import type { Lang } from './lab';
import './seatHint.css';

// Mounted directly in a seat, including seats that double as prediction buttons.
export function SeatHint({
  lang,
  name,
  action,
  note,
  model = false,
}: {
  lang: Lang;
  name: string;
  action: string;
  note: string;
  model?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const seat = ref.current!.parentElement!;
    const enter = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') setOpen(true);
    };
    const hide = () => setOpen(false);
    const focus = () => {
      if (seat.matches(':focus-visible')) setOpen(true);
    };
    const tap = (e: PointerEvent) => {
      if (e.pointerType === 'touch') setOpen((current) => !current);
    };
    const outside = (e: PointerEvent) => {
      if (!seat.contains(e.target as Node)) hide();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    seat.addEventListener('pointerenter', enter);
    seat.addEventListener('pointerleave', eLeave);
    function eLeave(e: PointerEvent) {
      if (e.pointerType !== 'touch') hide();
    }
    seat.addEventListener('pointerdown', tap);
    seat.addEventListener('focus', focus);
    seat.addEventListener('blur', hide);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      seat.removeEventListener('pointerenter', enter);
      seat.removeEventListener('pointerleave', eLeave);
      seat.removeEventListener('pointerdown', tap);
      seat.removeEventListener('focus', focus);
      seat.removeEventListener('blur', hide);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, []);
  useLayoutEffect(() => {
    const el = box.current,
      seat = ref.current!.parentElement!;
    if (!open || !el) return;
    const rect = seat.getBoundingClientRect();
    const y =
      rect.bottom + 10 + el.offsetHeight < window.innerHeight ? rect.bottom + 10 : rect.top - 10 - el.offsetHeight;
    el.style.top = Math.max(6, y) + 'px';
    el.style.left =
      Math.max(10, Math.min(window.innerWidth - el.offsetWidth - 10, rect.left + (rect.width - el.offsetWidth) / 2)) +
      'px';
    seat.setAttribute('aria-describedby', id);
    return () => seat.removeAttribute('aria-describedby');
  }, [open, note, name, action, id]);
  return (
    <>
      <span className="seat-hint-anchor" ref={ref} hidden />
      {open &&
        createPortal(
          <div role="tooltip" id={id} className="seat-hint" lang={lang} ref={box}>
            <b>
              {name} ·{' '}
              {model ? (lang === 'zh' ? '模型简评' : 'Model comment') : lang === 'zh' ? '局面解读' : 'Table read'}
            </b>
            <strong>{action}</strong>
            <span>{note}</span>
          </div>,
          document.body,
        )}
    </>
  );
}
