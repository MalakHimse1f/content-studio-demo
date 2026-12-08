// How a canvas is looked around: drag to pan, pinch or Ctrl-scroll to zoom at the pointer. Shared by the piece
// canvas and the workflow canvas, so both move the same way.
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

export type Cam = { x: number; y: number; k: number; anim: boolean };

export const MIN = 0.15;
export const MAX = 2.4;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** The camera after zooming by `factor`, keeping the point under (x, y) where it is. */
export function zoomedAt(c: Cam, factor: number, x: number, y: number): Cam {
  const k = clamp(c.k * factor, MIN, MAX);
  return { x: x - (x - c.x) * (k / c.k), y: y - (y - c.y) * (k / c.k), k, anim: false };
}

/** The dotted grid moves and scales with the camera. */
export const gridOf = (cam: Cam | null) => (cam ? { backgroundPosition: `${cam.x}px ${cam.y}px`, backgroundSize: `${20 * cam.k}px ${20 * cam.k}px` } : undefined);

/** Scrolling pans, Ctrl or a pinch zooms at the pointer. */
export function useWheel(wrap: RefObject<HTMLElement | null>, camera: RefObject<Cam | null>, zoom: (factor: number, x: number, y: number) => void, pan: (next: Cam) => void) {
  const calls = useRef({ zoom, pan });
  calls.current = { zoom, pan };
  useEffect(() => {
    const el = wrap.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = camera.current;
      if (!c) return;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) return calls.current.zoom(Math.exp(-e.deltaY * 0.008), e.clientX - r.left, e.clientY - r.top);
      calls.current.pan({ ...c, x: c.x - (e.shiftKey ? e.deltaY : e.deltaX), y: c.y - (e.shiftKey ? 0 : e.deltaY), anim: false });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
}

/** Follows a drag until the button comes up. */
export function follow(start: ReactPointerEvent, move: (dx: number, dy: number, e: PointerEvent) => void, end: (dragged: boolean, e: PointerEvent) => void) {
  const { clientX: x0, clientY: y0 } = start;
  let dragged = false;
  const during = (e: PointerEvent) => {
    if (!dragged && Math.hypot(e.clientX - x0, e.clientY - y0) < 4) return;
    dragged = true;
    move(e.clientX - x0, e.clientY - y0, e);
  };
  const done = (e: PointerEvent) => {
    removeEventListener('pointermove', during);
    removeEventListener('pointerup', done);
    removeEventListener('pointercancel', done);
    end(dragged, e);
  };
  addEventListener('pointermove', during);
  addEventListener('pointerup', done);
  addEventListener('pointercancel', done);
}
