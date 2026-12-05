// A filter or sort on a list: shows the choice, opens on click or arrow keys, and narrows as you type.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';

import { IC, Icon } from './icons.tsx';

export type Choice = { value: string; label: string };

export function Combobox({ label, value, choices, onChange, className }: {
  label: string; value: string; choices: Choice[]; onChange: (value: string) => void; className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const [end, setEnd] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = choices.find((c) => c.value === value);
  const typed = query.trim().toLowerCase();
  const shown = typed ? choices.filter((c) => c.label.toLowerCase().includes(typed)) : choices;
  const longest = choices.reduce((a, c) => (c.label.length > a.length ? c.label : a), '');

  const show = () => {
    setQuery('');
    setActive(Math.max(0, choices.findIndex((c) => c.value === value)));
    setOpen(true);
  };
  const hide = () => { setOpen(false); setQuery(''); };
  const pick = (choice: Choice) => {
    hide();
    if (choice.value !== value) onChange(choice.value);
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && hide();
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return (setUp(false), setEnd(false));
    const room = box.current!.closest('.doc')?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const at = list.current!.getBoundingClientRect();
    setUp(at.bottom > room.bottom - 8 && box.current!.getBoundingClientRect().top > at.height + 16);
    setEnd(at.right > room.right - 8);
  }, [open]);
  useLayoutEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const keys = (e: KeyboardEvent) => {
    const step = (by: number) => { e.preventDefault(); if (!open) return show(); if (shown.length) setActive((active + by + shown.length) % shown.length); };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (open && (e.key === 'Home' || e.key === 'End')) { e.preventDefault(); setActive(e.key === 'Home' ? 0 : shown.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && shown[active]) pick(shown[active]); else if (!open) show(); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); hide(); }
    else if (e.key === 'Tab' && open) hide();
  };

  const mark = (text: string) => {
    const at = typed ? text.toLowerCase().indexOf(typed) : -1;
    return at < 0 ? text : <>{text.slice(0, at)}<mark>{text.slice(at, at + typed.length)}</mark>{text.slice(at + typed.length)}</>;
  };

  return (
    <div className={`cbx${open ? ' on' : ''}${className ? ` ${className}` : ''}`} ref={box}>
      <span className="cbx-size" aria-hidden="true">{longest}</span>
      <input
        role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}l`}
        aria-activedescendant={open && shown[active] ? `${id}o${active}` : undefined}
        autoComplete="off" spellCheck={false}
        value={open ? query : current?.label ?? ''} placeholder={current?.label}
        onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
        onClick={() => (open ? hide() : show())}
        onBlur={hide}
        onKeyDown={keys}
      />
      <Icon svg={IC.chev} />
      {open && (
        <ul className={`cbx-l${up ? ' up' : ''}${end ? ' end' : ''}`} role="listbox" id={`${id}l`} aria-label={label} ref={list}>
          {shown.map((c, i) => (
            <li key={c.value} id={`${id}o${i}`} role="option" aria-selected={c.value === value} className={i === active ? 'act' : undefined}
              onMouseDown={(e) => e.preventDefault()} onPointerMove={() => i !== active && setActive(i)} onClick={() => pick(c)}>
              <span>{mark(c.label)}</span>{c.value === value && <Icon svg={IC.ok} />}
            </li>
          ))}
          {!shown.length && <li className="cbx-none" role="presentation">Nothing matches “{query.trim()}”</li>}
        </ul>
      )}
    </div>
  );
}
