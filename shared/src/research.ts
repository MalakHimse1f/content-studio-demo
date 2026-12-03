// Sums about sources that the app and the server must agree on.
import type { Data } from './domain.ts';

/** How a post did against what is usual for its account: 4.2 means 4.2 times the usual views. */
export function timesUsual(capture: Data<'capture'>): number | null {
  const views = capture.stats.views;
  const usual = capture.baseline?.medianViews ?? 0;
  return views !== null && usual > 0 ? Math.round((views / usual) * 10) / 10 : null;
}
