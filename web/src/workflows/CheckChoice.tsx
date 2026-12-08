// Who checks finished work for a brand. With one agent connected there is nothing to choose: the same agent looks,
// in a thread that has seen none of the making. With two or more it is the person's choice, kept on the brand, and
// nothing goes to a second agent unless they picked it. Asked the first time it matters, and changeable on the
// step and under Brand, Preferences.
import { useEffect, useState, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { Pop } from '../ui/Pop.tsx';

/** The agents that are connected now. A choice exists only with two or more. */
export const useCheckers = () => useStudio((s) => s.providers).filter((p) => p.state === 'ready');

/** The brand's choice in words. */
export function checkWords(workspace: Doc<'workspace'>, ready: Array<{ id: string; label: string }>): string {
  const by = workspace.data.checkBy;
  const named = ready.find((p) => p.id === by);
  if (named) return `${named.label}, when it did not make the work`;
  if (by && by !== 'same') return 'The agent that made it (the one you chose is not connected)';
  return by === 'same' || ready.length < 2 ? 'The agent that made it' : 'The agent that made it, until you choose';
}

/** The choice itself. Saved to the brand as soon as it is picked. */
export function CheckChoice({ workspace, onPicked }: { workspace: Doc<'workspace'>; onPicked?: () => void }) {
  const ready = useCheckers();
  const [saving, setSaving] = useState(false);
  if (ready.length < 2) return null;
  const by = workspace.data.checkBy;
  const pick = (value: string) => {
    if (saving) return;
    setSaving(true);
    op('workspace_update', { id: workspace.id, patch: { checkBy: value } }, workspace.id).then(() => onPicked?.()).catch(failed).finally(() => setSaving(false));
  };
  return (
    <div className="seg checkby" role="radiogroup" aria-label="Who checks finished work">
      <button type="button" role="radio" aria-checked={by === 'same'} disabled={saving} onClick={() => pick('same')}>The agent that made it</button>
      {ready.map((p) => <button type="button" role="radio" key={p.id} aria-checked={by === p.id} disabled={saving} onClick={() => pick(p.id)}>{p.label}</button>)}
    </div>
  );
}

const ASK = { title: 'Who should check finished work?', sub: 'You have more than one agent connected. A check can be done by the agent that made the work, in a fresh thread that has seen none of the making, or by another agent.' };

/** The question, for a place that holds its own button: it goes straight on when there is nothing to choose. */
export function CheckGate({ workspace, anchor, then, onClose }: { workspace: Doc<'workspace'>; anchor: HTMLElement; then: () => void; onClose: () => void }) {
  const ready = useCheckers();
  const [asked] = useState(() => ready.length > 1 && !workspace.data.checkBy);
  useEffect(() => { if (!asked) then(); }, []);
  if (!asked) return null;
  return (
    <Pop anchor={anchor} title={ASK.title} sub={ASK.sub} onClose={onClose} width={380}>
      <div className="bw kpop">
        <CheckChoice workspace={workspace} onPicked={then} />
        <p className="pop-w">Kept for {workspace.data.name}. Change it any time under Brand, Preferences, or on the step.</p>
      </div>
    </Pop>
  );
}

/**
 * Asks once, before the first check that could go to a second agent. `gate` runs the action straight away when
 * there is nothing to choose or the brand has its answer, and otherwise asks first and runs it after.
 */
export function useCheckGate(workspace: Doc<'workspace'>): { gate: (anchor: HTMLElement | null, then: () => void) => void; pop: ReactNode } {
  const ready = useCheckers();
  const [asking, setAsking] = useState<{ anchor: HTMLElement; then: () => void } | null>(null);
  const gate = (anchor: HTMLElement | null, then: () => void) => {
    if (!anchor || ready.length < 2 || workspace.data.checkBy) return then();
    setAsking({ anchor, then });
  };
  const pop = asking && (
    <Pop anchor={asking.anchor} title={ASK.title} sub={ASK.sub} onClose={() => setAsking(null)} width={380}>
      <div className="bw kpop">
        <CheckChoice workspace={workspace} onPicked={() => { const { then } = asking; setAsking(null); then(); }} />
        <p className="pop-w">Kept for {workspace.data.name}. Change it any time under Brand, Preferences, or on the step.</p>
      </div>
    </Pop>
  );
  return { gate, pop };
}
