// Something an agent wants done after reading the web. One tap, either way.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { op } from '../lib/api.ts';
import { useDocs } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';

export function Suggested({ asked }: { asked: Doc<'suggestion'> }) {
  const { summary, detail, status, actor } = asked.data;
  const [sending, setSending] = useState(false);
  const who = actor.type === 'agent' ? actor.provider : actor.name;
  const books = useDocs('playbook');
  const { op: wanted, input } = asked.data;
  // A playbook change is shown as the change itself, not described.
  const book = wanted === 'playbook_save' ? playbooksFor(books, input.scope === 'everyone' ? null : asked.workspaceId).find((b) => b.key === input.key) : undefined;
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
      {wanted === 'playbook_save' && <Changes before={book?.body ?? ''} after={String(input.body ?? '')} />}
      <span>It has been reading the web, so this waits for you.</span>
      <div className="acts">
        <button type="button" className="btn sm pri" disabled={sending} onClick={() => decide(true)}>Yes, do it</button>
        <button type="button" className="btn sm" disabled={sending} onClick={() => decide(false)}>No</button>
      </div>
    </div>
  );
}
