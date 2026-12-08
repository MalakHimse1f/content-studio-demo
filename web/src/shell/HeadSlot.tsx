// Buttons a page puts in the bar above it, beside its name.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function HeadSlot({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('head-slot')), []);
  return slot ? createPortal(children, slot) : null;
}
