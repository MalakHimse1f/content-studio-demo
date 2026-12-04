// Which kinds of posts the ideas should be: the same picker wherever ideas are asked for.
import { useState } from 'react';

import type { Data } from '@studio/shared/domain';
import { MAIN_TYPES, POST_TYPES, TYPE_LABEL, typesFor } from '@studio/shared/posts';
import { op } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';

export type Format = Data<'concept'>['format'];

/** The kinds this workspace asks for, and a way to change them that is remembered for next time. */
export function usePostTypes(workspaceId: string) {
  const workspace = useStudio((s) => s.docs.get(workspaceId)) as Parameters<typeof typesFor>[0] | undefined;
  const accounts = useDocs('account', workspaceId);
  const strategies = useDocs('strategy', workspaceId);
  const { types, chosen } = workspace ? typesFor(workspace, accounts, strategies) : { types: [] as Format[], chosen: false };
  const set = (next: Format[]) => op('post_types_set', { workspaceId, formats: next }, workspaceId).catch(failed);
  return { types, chosen, set };
}

/** Chips for each kind. At least one stays picked. */
export function TypePick({ value, onChange, label = 'Kinds of posts', compact = false }: { value: Format[]; onChange: (next: Format[]) => void; label?: string; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? POST_TYPES : POST_TYPES.filter((t) => MAIN_TYPES.includes(t) || value.includes(t));
  const toggle = (t: Format) => {
    const next = value.includes(t) ? value.filter((x) => x !== t) : POST_TYPES.filter((x) => x === t || value.includes(x));
    if (next.length) onChange(next);
  };
  return (
    <div className={`chips types${compact ? ' compact' : ''}`} role="group" aria-label={label}>
      {shown.map((t) => (
        <button type="button" key={t} className={`rchip${value.includes(t) ? ' on' : ''}`} aria-pressed={value.includes(t)} onClick={() => toggle(t)}>{TYPE_LABEL[t] ?? t}</button>
      ))}
      {!all && shown.length < POST_TYPES.length && <button type="button" className="lk" onClick={() => setAll(true)}>More</button>}
    </div>
  );
}

/** The picker bound to what the workspace remembers. */
export function WorkspaceTypes({ workspaceId, compact }: { workspaceId: string; compact?: boolean }) {
  const { types, set } = usePostTypes(workspaceId);
  return <TypePick value={types} onChange={(next) => void set(next)} compact={compact} />;
}
