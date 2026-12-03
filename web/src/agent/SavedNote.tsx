// A quiet receipt when an agent remembers something, with the ways to take it back or widen it.
import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';

export function SavedNote({ note, workspace }: { note: Doc<'note'>; workspace: Doc<'workspace'> }) {
  const { receipt, text, scope } = note.data;
  const everyone = scope === 'everyone';
  const before = receipt?.before ?? null;
  // Undo takes back only what the agent did here; once anyone has changed the words since, it is not offered.
  const untouched = receipt !== null && text === receipt.text;
  const undone = before !== null && text === before.text && text !== receipt?.text;
  const undo = () => (before ? op('note_save', { id: note.id, text: before.text, topic: before.topic, active: before.active, workspaceId: workspace.id }, workspace.id) : op('note_remove', { id: note.id }, workspace.id)).catch(failed);
  return (
    <div className="saved">
      <b>{undone ? 'Put back in' : before ? 'Updated' : 'Saved to'} {everyone ? 'notes for everyone' : `${workspace.data.name} notes`}</b>
      <p>{text}</p>
      <div>
        {untouched && <button className="lk" onClick={undo}>Undo</button>}
        {!untouched && !undone && receipt && <span>Edited since</span>}
        <button className="lk" onClick={() => op('note_save', { id: note.id, scope: everyone ? 'workspace' : 'everyone', workspaceId: workspace.id }, workspace.id).catch(failed)}>{everyone ? `Only ${workspace.data.name}` : 'Apply to all'}</button>
      </div>
    </div>
  );
}
