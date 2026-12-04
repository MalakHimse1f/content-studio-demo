import { useState } from 'react';

import { IC, Icon } from '../ui/icons.tsx';

const OPTIONS = { system: 'System', light: 'Light', dark: 'Dark' } as const;
type Preference = keyof typeof OPTIONS;

const root = document.documentElement;

export function Appearance({ folded, place }: { folded: boolean; place: (element: HTMLElement) => void }) {
  const [preference, setPreference] = useState<Preference>(() => {
    const saved = root.dataset.appearance;
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  });

  function choose(next: Preference) {
    if (next === 'system') delete root.dataset.appearance;
    else root.dataset.appearance = next;
    root.dispatchEvent(new Event('studio:appearance'));
    setPreference(next);
    try {
      localStorage.setItem('studio.appearance', next);
    } catch {
      // Keep the choice for this visit.
    }
  }

  return (
    <label
      className="nav-i appearance"
      data-tip={folded ? `Appearance · ${OPTIONS[preference]}` : undefined}
      onPointerEnter={(event) => place(event.currentTarget)}
      onFocus={(event) => place(event.currentTarget)}
    >
      <Icon svg={IC.appearance} />
      <span className="lb2">Appearance</span>
      <span className="appearance-value" aria-hidden="true">{OPTIONS[preference]}</span>
      <select aria-label="Appearance" value={preference} onChange={(event) => choose(event.currentTarget.value as Preference)}>
        {Object.entries(OPTIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  );
}
