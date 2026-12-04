// Asked just after turning one down. One tap answers; skipping it is fine.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';
import { Reason } from './Reason.tsx';

export function WhyNot({ idea, onDone }: { idea: Doc<'concept'>; onDone: () => void }) {
  const [sending, setSending] = useState(false);
  const say = (reason: string) => {
    setSending(true);
    op('concept_decide', { id: idea.id, decision: 'reject', reason }, idea.workspaceId).then(onDone).catch(failed).finally(() => setSending(false));
  };
  return (
    <section className="whyask" aria-label="Why not">
      <h4>Why not this one?</h4>
      <p className="whose">{idea.data.title}</p>
      <Reason pick sending={sending} onSave={say} onCancel={onDone} cancelLabel="Skip" saveLabel="Save" />
    </section>
  );
}
