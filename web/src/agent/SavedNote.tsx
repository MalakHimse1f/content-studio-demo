// A quiet receipt when an agent remembers something, with the ways to take it back or widen it.
import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';

export function SavedNote({ note, workspace }: { note: Doc<'note'>; workspace: Doc<'workspace'> }) {
  const everyone = note.data.scope === 'everyone';
  const changed = note.rev > 1;
  // Undo takes back only what just happened: a new note goes, a changed one returns to how it was.
  const undo = () => (changed ? op('restore', { id: note.id, rev: note.rev - 1 }, workspace.id) : op('note_remove', { id: note.id }, workspace.id)).catch(failed);
  return (
    <div className="saved">
      <b>{changed ? 'Updated' : 'Saved to'} {everyone ? 'notes for everyone' : `${workspace.data.name} notes`}</b>
      <p>{note.data.text}</p>
      <div>
        <button className="lk" onClick={undo}>Undo</button>
        <button className="lk" onClick={() => op('note_save', { id: note.id, scope: everyone ? 'workspace' : 'everyone', workspaceId: workspace.id }, workspace.id).catch(failed)}>{everyone ? `Only ${workspace.data.name}` : 'Apply to all'}</button>
      </div>
    </div>
  );
}
