import { useEffect, useState } from 'react';

/** Draws again every so often, for things that fall due while nothing else changes. */
export function useTick(ms = 60_000): void {
  const [, set] = useState(0);
  useEffect(() => {
    const every = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(every);
  }, [ms]);
}
