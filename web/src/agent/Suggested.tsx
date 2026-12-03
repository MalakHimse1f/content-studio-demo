// Something an agent wants done after reading the web. One tap, either way.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';

export function Suggested({ asked }: { asked: Doc<'suggestion'> }) {
  const { summary, detail, status, actor } = asked.data;
  const [sending, setSending] = useState(false);
  const who = actor.type === 'agent' ? actor.provider : actor.name;
  if (status !== 'open') {
    return <div className="saved"><b>{status === 'done' ? 'Done, with your OK' : 'You said no'}</b><p>{summary}</p></div>;
  }
  const decide = (allow: boolean) => {
    setSending(true);
    op('suggestion_decide', { id: asked.id, allow }, asked.workspaceId).catch(failed).finally(() => setSending(false));
  };
  return (
    <div className="saved offered">
      <b>{who.charAt(0).toUpperCase() + who.slice(1)} asks</b>
      <p>{summary}?</p>
      {detail && <p className="lines">{detail}</p>}
      <span>It has been reading the web, so this waits for you.</span>
      <div>
        <button type="button" className="btn sm pri" disabled={sending} onClick={() => decide(true)}>Yes, do it</button>
        <button type="button" className="btn sm" disabled={sending} onClick={() => decide(false)}>No</button>
      </div>
    </div>
  );
}
