// A comment's marker is kept as a share of its card's width and height, so it stays on the same spot
// however the canvas is panned or zoomed and however the card is sized.

type Box = { x: number; y: number; w: number; h: number };
const share = (n: number, start: number, length: number) => Math.round(Math.max(0, Math.min(1, length ? (n - start) / length : 0.5)) * 1000) / 1000;

/** The clicked point on the screen, as a share of the card's rectangle on the screen. */
export const pinOf = (point: { x: number; y: number }, card: { left: number; top: number; width: number; height: number }) =>
  ({ x: share(point.x, card.left, card.width), y: share(point.y, card.top, card.height) });

/** Where that is on the canvas now, given where the card is. */
export const pinAt = (pin: { x: number; y: number }, box: Box) => ({ left: box.x + pin.x * box.w, top: box.y + pin.y * box.h });

