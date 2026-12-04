// A small box that opens from a button: under it on a wide screen, as a sheet from the bottom on a phone.
// Closes on Escape, on a press outside, or from its own buttons, and gives the focus back to what opened it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { holdFocus } from './focus.ts';
import { IC, Icon } from './icons.tsx';

const GAP = 6;
const EDGE = 12;
const NARROW = 560;

export function Pop({ anchor, title, sub, onClose, children, width = 380, align = 'end' }: {
  anchor: HTMLElement | null; title: string; sub?: string; onClose: () => void; children: ReactNode; width?: number;
  /** Which edge of the button the box lines up with: its right (for buttons at the end of a row) or its left (for a header control). */
  align?: 'start' | 'end';
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const sheet = innerWidth < NARROW;
  const close = useRef(onClose);
  close.current = onClose;

  // Placed against the button, flipped above it when there is no room below.
  useLayoutEffect(() => {
    if (sheet || !anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const h = box.current?.offsetHeight ?? 0;
      const w = Math.min(width, innerWidth - EDGE * 2);
      const left = Math.max(EDGE, Math.min(align === 'start' ? r.left : r.right - w, innerWidth - w - EDGE));
      const up = r.bottom + GAP + h > innerHeight - EDGE && r.top - GAP - h > EDGE;
      setAt({ left, top: up ? r.top - GAP - h : r.bottom + GAP, up });
    };
    place();
    const ro = new ResizeObserver(place);
    if (box.current) ro.observe(box.current);
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => { ro.disconnect(); removeEventListener('scroll', place, true); removeEventListener('resize', place); };
  }, [anchor, sheet, width, align]);

  useEffect(() => {
    const find = (q: string) => box.current?.querySelector<HTMLElement>(q);
    // A frame later: until it has been placed the box is hidden, and a hidden button can't take the focus.
    const frame = requestAnimationFrame(() => {
      const first = find('[data-first]') ?? find('.fly-b :is(input:not([type="hidden"]), textarea, select)') ?? find('.fly-b button');
      (first ?? box.current)?.focus({ preventScroll: true });
    });
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor?.contains(t)) return;
      close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key, true);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('pointerdown', away, true);
      removeEventListener('keydown', key, true);
      if (anchor?.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchor]);

  const style = sheet ? undefined : { left: at?.left ?? -9999, top: at?.top ?? -9999, width: Math.min(width, innerWidth - EDGE * 2), visibility: at ? undefined : ('hidden' as const) };
  return createPortal(
    <>
      {sheet && <div className="fly-veil" aria-hidden="true" />}
      <div ref={box} className={`fly${sheet ? ' low' : ''}${at?.up ? ' up' : ''}${align === 'start' ? ' start' : ''}`} style={style} role="dialog" aria-modal={sheet || undefined} aria-label={title} tabIndex={-1} onKeyDown={holdFocus}>
        <header className="fly-h">
          <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
          <button type="button" className="fly-x" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button>
        </header>
        <div className="fly-b">{children}</div>
      </div>
    </>,
    document.querySelector('.app') ?? document.body,
  );
}
