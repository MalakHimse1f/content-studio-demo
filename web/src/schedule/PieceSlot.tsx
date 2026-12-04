// Beside a finished piece: when it goes out.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { SetTime } from './SetTime.tsx';
import { MovedNote, pieceSlot, useMoved } from './moved.tsx';
import { findTime } from './tasks.ts';
import { fullIn, zoneOf } from './when.ts';

export function PieceSlot({ project }: { project: Doc<'project'> }) {
  const ws = project.workspaceId!;
  const workspace = useStudio((s) => s.docs.get(ws) as Doc<'workspace'> | undefined);
  const slot = pieceSlot(useDocs('slot', ws), project.id);
  const moved = useMoved(slot);
  const task = useTask(ws, `project:${project.id}`);
  const [setting, setSetting] = useState(false);
  const zone = zoneOf(workspace);
  const ask = findTime(project);
  if (!slot && project.data.stage !== 'done') return null;
  return (
    <section className="in-sec">
      <h4>Schedule<span>{slot ? (slot.data.status === 'posted' ? 'posted' : slot.data.status === 'proposed' ? 'needs your yes' : 'scheduled') : 'no time yet'}</span></h4>
      {slot ? (
        <>
          <p className="slot-when">{fullIn(slot.data.postedAt ?? slot.data.at, zone)}</p>
          {!slot.data.previous && <MovedNote moved={moved} zone={zone} />}
          {slot.data.status !== 'posted' && slot.data.reason && <p>{slot.data.reason}</p>}
          <div className="tries"><button type="button" className="btn sm pri" onClick={() => go('schedule', slot.id)}>{slot.data.status === 'posted' ? 'See how it did' : 'Open to post it'}</button></div>
        </>
      ) : setting ? (
        <SetTime zone={zone} label="Schedule" onCancel={() => setSetting(false)} onSave={(at) => op('slot_save', { projectId: project.id, at }, ws).then(() => setSetting(false)).catch(failed)} />
      ) : (
        <div className="tries">
          <button type="button" className="btn sm" onClick={() => setSetting(true)}>Set it myself</button>
          <button type="button" className="btn sm pri" disabled={!task.ready || task.busy} onClick={() => void task.run(ask.label, ask.text)}>{task.doing(ask.label) ? 'Finding a time' : 'Find a time'}</button>
        </div>
      )}
    </section>
  );
}
