// Before ideas for a brand little is known about: three things no amount of research can find out.
import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';

const asks = (own: boolean) => [
  { key: 'sells', label: own ? 'What do you sell?' : 'What do they sell?', hint: 'Small-batch coffee, roasted weekly', note: 'What is sold' },
  { key: 'buyers', label: 'Who buys it?', hint: 'People who brew at home and want it to taste like the café', note: 'Who buys it' },
  { key: 'camera', label: 'Who or what can be on camera?', hint: 'The roaster and the shop. No customers.', note: 'What can be on camera' },
];

export type Said = Record<string, string>;

/** Little is saved about the brand yet: nothing about it, and no facts in the notes. */
export const thinBrand = (workspace: Doc<'workspace'>, notes: Doc<'note'>[]) => !workspace.data.about && !notes.some((n) => n.data.active && n.data.topic === 'facts');

/** Saves what was answered as notes every agent reads. */
export async function saveAnswers(workspace: Doc<'workspace'>, said: Said) {
  for (const a of asks(workspace.data.kind === 'brand')) {
    const text = said[a.key]?.trim();
    if (text) await op('note_save', { topic: 'facts', text: `${a.note}: ${text}`, original: text, workspaceId: workspace.id }, workspace.id);
  }
}

export function FirstAsk({ workspace, said, onSaid }: { workspace: Doc<'workspace'>; said: Said; onSaid: (next: Said) => void }) {
  return (
    <>
      {asks(workspace.data.kind === 'brand').map((a) => (
        <label className="field" key={a.key}><span>{a.label}</span><input className="nin" value={said[a.key] ?? ''} onChange={(e) => onSaid({ ...said, [a.key]: e.target.value })} placeholder={a.hint} maxLength={600} /></label>
      ))}
    </>
  );
}
