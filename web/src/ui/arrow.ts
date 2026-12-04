// Where a box with a small arrow goes: under what it points at, or over it when there is more room there,
// kept inside the area it belongs to. No DOM, so it can be tested on its own.

export type Rect = { left: number; top: number; right: number; bottom: number };
export type Placed = {
  left: number; top: number; width: number; maxHeight: number;
  /** Which side of the thing the box opened on; null when nothing is pointed at. */
  side: 'below' | 'above' | null;
  /** How far across the box the arrow's tip is. */
  arrow: number;
};

const EDGE = 8;
const GAP = 10;
/** The arrow keeps clear of the rounded corners. */
const CORNER = 20;
/** Less room than this on either side, and the box sits over the thing instead of beside it. */
const LEAST = 150;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, Math.max(lo, hi)));

export function placeArrow(anchor: Rect | null, size: { w: number; h: number }, bounds: Rect, prefer: 'below' | 'above' = 'below'): Placed {
  const width = Math.min(size.w, bounds.right - bounds.left - EDGE * 2);
  const full = bounds.bottom - bounds.top - EDGE * 2;
  const x = anchor ? (anchor.left + anchor.right) / 2 : bounds.right;
  const left = clamp(x - width / 2, bounds.left + EDGE, bounds.right - EDGE - width);
  const below = anchor ? bounds.bottom - EDGE - (anchor.bottom + GAP) : 0;
  const above = anchor ? anchor.top - GAP - (bounds.top + EDGE) : 0;
  const seen = anchor && x >= bounds.left && x <= bounds.right && anchor.bottom >= bounds.top && anchor.top <= bounds.bottom;
  if (!anchor || !seen || Math.max(below, above) < LEAST) {
    // Nothing to point at in view: the top corner nearest to it.
    const top = anchor && seen ? clamp(anchor.bottom + GAP, bounds.top + EDGE, bounds.bottom - EDGE - Math.min(size.h, full)) : bounds.top + EDGE;
    return { left, top, width, maxHeight: full, side: null, arrow: width / 2 };
  }
  const fits = (room: number) => room >= size.h;
  const down = prefer === 'below'
    ? fits(below) || (!fits(above) && below >= above)
    : !(fits(above) || (!fits(below) && above >= below));
  const room = down ? below : above;
  const h = Math.min(size.h, room);
  return {
    left, width, maxHeight: room,
    top: down ? anchor.bottom + GAP : anchor.top - GAP - h,
    side: down ? 'below' : 'above',
    arrow: clamp(x - left, CORNER, width - CORNER),
  };
}
