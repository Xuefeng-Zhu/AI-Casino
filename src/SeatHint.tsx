import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useId } from 'react';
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
  return (
    <GameHint lang={lang}>
      <b>
        {name} · {model ? (lang === 'zh' ? '模型简评' : 'Model comment') : lang === 'zh' ? '局面解读' : 'Table read'}
      </b>
      <strong>{action}</strong>
      <span>{note}</span>
    </GameHint>
  );
}

// Attach to the parent control so the full button is the hover and focus target.
export function GameHint({ lang, children, above = false }: { lang: Lang; children: ReactNode; above?: boolean }) {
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
    seat.addEventListener('pointerenter', enter);
    seat.addEventListener('pointerleave', eLeave);
    function eLeave(e: PointerEvent) {
      if (e.pointerType !== 'touch') hide();
    }
    seat.addEventListener('pointerdown', tap);
    seat.addEventListener('focus', focus);
    seat.addEventListener('blur', hide);
    return () => {
      seat.removeEventListener('pointerenter', enter);
      seat.removeEventListener('pointerleave', eLeave);
      seat.removeEventListener('pointerdown', tap);
      seat.removeEventListener('focus', focus);
      seat.removeEventListener('blur', hide);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const seat = ref.current!.parentElement!;
    const hide = () => setOpen(false);
    const outside = (e: Event) => {
      if (!seat.contains(e.target as Node)) hide();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('focusin', outside);
    document.addEventListener('pointerover', outside);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('focusin', outside);
      document.removeEventListener('pointerover', outside);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, [open]);
  useLayoutEffect(() => {
    const el = box.current,
      seat = ref.current!.parentElement!;
    if (!open || !el) return;
    const rect = seat.getBoundingClientRect();
    const top = rect.top - 10 - el.offsetHeight;
    const bottom = rect.bottom + 10;
    const maxY = window.innerHeight - el.offsetHeight - 10;
    const y = (above && top >= 10) || bottom > maxY ? top : bottom;
    el.style.top = Math.max(10, Math.min(y, maxY)) + 'px';
    el.style.left =
      Math.max(10, Math.min(window.innerWidth - el.offsetWidth - 10, rect.left + (rect.width - el.offsetWidth) / 2)) +
      'px';
    seat.setAttribute('aria-describedby', id);
    return () => seat.removeAttribute('aria-describedby');
  }, [open, children, id, above]);
  return (
    <>
      <span className="seat-hint-anchor" ref={ref} hidden />
      {open &&
        createPortal(
          <div role="tooltip" id={id} className="seat-hint" lang={lang} ref={box}>
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
