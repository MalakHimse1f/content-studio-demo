// A quiet receipt when an agent remembers something, with the ways to take it back or widen it.
import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';

export function SavedNote({ note, workspace }: { note: Doc<'note'>; workspace: Doc<'workspace'> }) {
  const everyone = note.data.scope === 'everyone';
  return (
    <div className="saved">
      <b>Saved to {everyone ? 'notes for every client' : `${workspace.data.name} notes`}</b>
      <p>{note.data.text}</p>
      <div>
        <button className="lk" onClick={() => op('note_remove', { id: note.id }, workspace.id).catch(failed)}>Undo</button>
        <button className="lk" onClick={() => op('note_save', { id: note.id, scope: everyone ? 'workspace' : 'everyone', workspaceId: workspace.id }, workspace.id).catch(failed)}>{everyone ? `Only ${workspace.data.name}` : 'Apply to every client'}</button>
      </div>
    </div>
  );
}
