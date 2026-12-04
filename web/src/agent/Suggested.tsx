// Something an agent wants done after reading the web. One tap, either way.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { askedLines } from '@studio/shared/asked';
import { playbooksFor } from '@studio/shared/playbooks';
import { op } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { zoneOf } from '../schedule/when.ts';
import { failed } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';

// These are fully described by their lines; their stored text may predate the plain wording.
const KNOWN = new Set(['peer_save', 'account_save', 'workspace_update', 'slot_posted', 'plan_save', 'record_set']);

export function Suggested({ asked }: { asked: Doc<'suggestion'> }) {
  const { summary, detail, status, actor } = asked.data;
  const [sending, setSending] = useState(false);
  const who = actor.type === 'agent' ? actor.provider : actor.name;
  const books = useDocs('playbook');
  const { op: wanted, input } = asked.data;
  // A playbook change is shown as the change itself, not described.
  const book = wanted === 'playbook_save' ? playbooksFor(books, input.scope === 'everyone' ? null : asked.workspaceId).find((b) => b.key === input.key) : undefined;
  const sheet = useDocs('libraryItem').find((d) => d.id === input.id);
  const wording = wanted === 'library_save' && sheet ? Object.entries((input.item ?? {}) as Record<string, unknown>) : [];
  const said = (value: unknown) => (Array.isArray(value) ? value.map((s: { name: string; value: string }) => `${s.name}: ${s.value}`).join('\n') : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value ?? ''));
  const label: Record<string, string> = { kind: 'Kind', name: 'Name', promptText: 'In every prompt', labelText: 'Label text', description: 'Notes', specs: 'Details', isAi: 'Made with AI', url: 'Link' };
  // Worked out again from what was asked, so older requests read as plainly as new ones.
  const workspace = useStudio((s) => s.docs.get(asked.workspaceId ?? '') as Doc<'workspace'> | undefined);
  const lines = askedLines(wanted, input, zoneOf(workspace));
  if (status !== 'open') {
    return <div className="saved"><b>{status === 'done' ? 'Done, with your OK' : 'You said no'}</b><p>{summary}</p></div>;
  }
  const decide = (allow: boolean) => {
    setSending(true);
    op('suggestion_decide', { id: asked.id, allow }, asked.workspaceId).catch(failed).finally(() => setSending(false));
  };
  return (
    <div className="saved offered" data-pending-decision={asked.id}>
      <b>{who.charAt(0).toUpperCase() + who.slice(1)} asks</b>
      <p>{summary}?</p>
      {lines.length > 0 && !wording.length && (
        <dl className="asked">
          {lines.map((l, i) => <div key={i}><dt>{l.label}</dt><dd>{l.link ? <a href={l.link} target="_blank" rel="noreferrer">{l.value}</a> : l.value}</dd></div>)}
        </dl>
      )}
      {!lines.length && detail && !wording.length && !KNOWN.has(wanted) && <p className="lines">{detail}</p>}
      {wording.map(([key, value]) => {
        const was = said(sheet?.data[key as keyof Doc<'libraryItem'>['data']]);
        return was === said(value) ? null : <div className="wording" key={key}><small>{label[key] ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}</small><Changes before={was} after={said(value)} /></div>;
      })}
      {wanted === 'library_picture' && (() => {
        const on = sheet?.data.media ?? [];
        const view = String(input.view ?? '').toLowerCase();
        const was = input.remove ? undefined : on.find((m) => view && m.view.toLowerCase() === view && m.media !== input.media);
        const from = input.remove ? undefined : on.find((m) => m.media === input.media && m.view && m.view.toLowerCase() !== view);
        const shot = (media: string, text: string) => <figure><img className="newshot" src={`/media/${media}`} alt="" /><figcaption>{text}</figcaption></figure>;
        return (
          <div className="shots">
            {was && shot(was.media, 'Now')}
            {shot(String(input.media), input.remove ? 'Would be taken off' : from ? `Moves from ${from.view.toLowerCase()}` : 'New')}
          </div>
        );
      })()}
      {wanted === 'playbook_save' && (['title', 'purpose'] as const).map((key) => (book && input[key] && input[key] !== book[key] ? <div className="wording" key={key}><small>{key === 'title' ? 'Name' : 'What it covers'}</small><Changes before={book[key]} after={String(input[key])} /></div> : null))}
      {wanted === 'playbook_save' && !book && Boolean(input.purpose) && <p className="lines">{String(input.purpose)}</p>}
      {wanted === 'playbook_save' && <Changes before={book?.body ?? ''} after={String(input.body ?? '')} first={8} />}
      <span>{wanted === 'slot_posted' ? 'Only you know what went out, so this waits for you.' : 'It has been reading the web, so this waits for you.'}</span>
      <div className="acts">
        <button type="button" className="btn sm" disabled={sending} onClick={() => decide(false)}>No</button>
        <button type="button" className="btn sm pri" disabled={sending} onClick={() => decide(true)}>Yes, do it</button>
      </div>
    </div>
  );
}
