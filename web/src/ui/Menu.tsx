// The "..." on a card or a row, or the chevron half of a split button.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

import { IC, Icon } from './icons.tsx';

export type Item = { label: string; icon: string; run: () => void; apart?: boolean };

export function Menu({ about, items, trigger }: { about: string; items: Item[]; trigger?: { className: string; icon: string; label: string } }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const stops = () => [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return setUp(false);
    const room = box.current!.closest('.doc')?.getBoundingClientRect().bottom ?? innerHeight;
    setUp(list.current!.getBoundingClientRect().bottom > room - 8);
    stops()[0]?.focus({ preventScroll: true });
  }, [open]);

  const keys = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); }
      return;
    }
    const all = stops();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current!.focus(); }
    else if (e.key === 'Tab') { button.current!.focus(); setOpen(false); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); all.at(e.key === 'Home' ? 0 : -1)?.focus(); }
  };

  return (
    <div className="kmenu" ref={box} onKeyDown={keys}>
      <button type="button" ref={button} className={`${trigger?.className ?? 'kmenu-b'}${open ? ' on' : ''}`} aria-label={trigger?.label ?? `Actions for ${about}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon svg={trigger?.icon ?? IC.more} /></button>
      {open && (
        <div className={`kmenu-l${up ? ' up' : ''}`} role="menu" ref={list}>
          {items.map((item) => (
            <button type="button" role="menuitem" tabIndex={-1} key={item.label} className={item.apart ? 'apart' : ''} onClick={() => { setOpen(false); button.current!.focus({ preventScroll: true }); item.run(); }}>
              <Icon svg={item.icon} />{item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
