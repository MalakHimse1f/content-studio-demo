// Whether the sidebar is open or folded to its icons. It stays as the person left it; until they say,
// making a piece folds it. A narrow window keeps it folded and opens it over the page.
import { useEffect, useState } from 'react';

import type { Route } from '../lib/route.ts';

type Kept = 'open' | 'shut' | null;

const KEY = 'studio.nav';
const NARROW = '(max-width: 1000px)';

function read(): Kept {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'open' || value === 'shut' ? value : null;
  } catch {
    return null;
  }
}

export function useSidebar(route: Route) {
  const [kept, setKept] = useState<Kept>(read);
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  const [over, setOver] = useState(false);

  useEffect(() => {
    const query = matchMedia(NARROW);
    const changed = () => { setNarrow(query.matches); setOver(false); };
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);

  // Opened over the page, it gets out of the way once a place is picked or something else is pressed.
  useEffect(() => setOver(false), [route.page, route.id]);
  useEffect(() => {
    if (!over) return;
    const away = (e: PointerEvent) => !(e.target as Element).closest?.('.nav, .scrim') && setOver(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOver(false);
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key);
    return () => { removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); };
  }, [over]);

  const folded = narrow ? !over : kept ? kept === 'shut' : route.page === 'project';

  const toggle = () => {
    if (narrow) return setOver(!over);
    const next: Kept = folded ? 'open' : 'shut';
    setKept(next);
    try { localStorage.setItem(KEY, next); } catch { /* it still holds until the page is closed */ }
  };

  return { folded, over: narrow && over, toggle };
}
