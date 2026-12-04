// A box with a small arrow pointing at what it is about. It opens out of that point and closes back into it,
// and follows it every frame, so panning, zooming, scrolling or a moving timeline never leave it behind.
import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

import { placeArrow, type Rect } from './arrow.ts';
import { holdFocus } from './focus.ts';

/** How long a closing box stays on screen, to shrink back into its point. */
export const LEAVE_MS = 200;

type Props = HTMLAttributes<HTMLDivElement> & {
  /** What the arrow points at. Nothing found means no arrow, in the corner of the area. */
  at: () => Element | null;
  /** The area the box stays inside, or the window. */
  within?: () => Element | null;
  prefer?: 'below' | 'above';
  leaving?: boolean;
};

export function ArrowPop({ at, within, prefer = 'below', leaving = false, className = '', children, onKeyDown, ...rest }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const find = useRef({ at, within, prefer });
  find.current = { at, within, prefer };
  const [opened, setOpened] = useState(false);

  useLayoutEffect(() => {
    let last = '';
    const place = () => {
      const el = box.current;
      if (!el) return;
      const area = find.current.within?.()?.getBoundingClientRect();
      const bounds: Rect = {
        left: Math.max(area?.left ?? 0, 0), top: Math.max(area?.top ?? 0, 0),
        right: Math.min(area?.right ?? innerWidth, innerWidth), bottom: Math.min(area?.bottom ?? innerHeight, innerHeight),
      };
      const target = find.current.at()?.getBoundingClientRect();
      // Its natural size first, then its height at the width it will have, before any limit from the room.
      el.style.width = el.style.maxHeight = '';
      const w = el.offsetWidth;
      el.style.width = `${Math.min(w, bounds.right - bounds.left - 16)}px`;
      const p = placeArrow(target ?? null, { w, h: el.offsetHeight }, bounds, find.current.prefer);
      el.style.width = `${p.width}px`;
      el.style.maxHeight = `min(var(--apop-max, 440px), ${p.maxHeight}px)`;
      const next = `${p.left},${p.top},${p.side},${p.arrow}`;
      if (next === last) return;
      last = next;
      Object.assign(el.style, { left: `${p.left}px`, top: `${p.top}px` });
      el.style.setProperty('--ax', `${p.arrow}px`);
      el.dataset.side = p.side ?? 'none';
    };
    place();
    let frame = requestAnimationFrame(function follow() {
      place();
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  // One frame at the point first, so there is something to grow from.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOpened(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return createPortal(
    <div ref={box} role="dialog" {...rest} className={`${className} apop${opened && !leaving ? ' on' : ''}`} inert={leaving || undefined}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => { onKeyDown?.(e); if (!e.defaultPrevented) holdFocus(e); }}>
      <i className="apop-arrow" aria-hidden="true" />
      {children}
    </div>,
    document.body,
  );
}

/** Keeps the last thing shown for a moment after it goes, so its box can close instead of vanishing. */
export function useLeaving<T>(value: T | null): [T | null, boolean] {
  const kept = useRef(value);
  const [, redraw] = useState(0);
  if (value !== null) kept.current = value;
  const gone = value === null;
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(() => { kept.current = null; redraw((n) => n + 1); }, LEAVE_MS);
    return () => clearTimeout(timer);
  }, [gone]);
  return [value ?? kept.current, gone && kept.current !== null];
}
