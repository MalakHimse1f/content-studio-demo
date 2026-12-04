// Before the first ideas: three things no amount of research can find out.
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';
import { WorkspaceTypes } from '../backlog/TypePick.tsx';

const asks = (own: boolean) => [
  { key: 'sells', label: own ? 'What do you sell?' : 'What do they sell?', hint: 'Small-batch coffee, roasted weekly', note: 'What is sold' },
  { key: 'buyers', label: 'Who buys it?', hint: 'People who brew at home and want it to taste like the café', note: 'Who buys it' },
  { key: 'camera', label: 'Who or what can be on camera?', hint: 'The roaster and the shop. No customers.', note: 'What can be on camera' },
];

type Props = { workspace: Doc<'workspace'>; ready: boolean; find: () => void; read: { label: string; run: () => void } | null };

export function FirstAsk({ workspace, ready, find, read }: Props) {
  const [said, setSaid] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const questions = asks(workspace.data.kind === 'brand');
  const given = questions.filter((a) => said[a.key]?.trim());
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      for (const a of given) await op('note_save', { topic: 'facts', text: `${a.note}: ${said[a.key]!.trim()}`, original: said[a.key]!.trim(), workspaceId: workspace.id }, workspace.id);
      find();
    } catch (error) {
      failed(error as Error);
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="firstask" onSubmit={submit}>
      <div><b>A few things make the ideas yours</b><span>Answer what you can. They’re saved for every agent.</span></div>
      {questions.map((a) => (
        <label className="field" key={a.key}><span>{a.label}</span><input className="nin" value={said[a.key] ?? ''} onChange={(e) => setSaid({ ...said, [a.key]: e.target.value })} placeholder={a.hint} maxLength={600} /></label>
      ))}
      <div className="field"><span>What kinds of posts?</span><WorkspaceTypes workspaceId={workspace.id} /></div>
      <div className="form-f">
        {read && <button type="button" className="lk" disabled={!ready} onClick={read.run}>{read.label}</button>}
        <button type="button" className="lk" disabled={!ready} onClick={find}>Skip and find ideas</button>
        <button className="btn pri" disabled={!ready || saving || !given.length}>Save and find ideas</button>
      </div>
    </form>
  );
}
