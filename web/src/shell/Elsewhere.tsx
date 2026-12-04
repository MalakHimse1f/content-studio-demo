// A link to something that belongs to another client: say whose it is, and offer to go there.
import type { Doc } from '@studio/shared/domain';
import { go } from '../lib/route.ts';
import { chooseWorkspace } from '../lib/workspace.ts';

const WHAT: Record<string, string> = {
  libraryItem: 'This sheet', concept: 'This idea', project: 'This piece', slot: 'This post', recipe: 'This format', capture: 'This source',
  note: 'This note', account: 'This account', peer: 'This profile', strategy: 'This strategy', playbook: 'This playbook',
};

function nameOf(thing: Doc): string {
  const data = thing.data as Record<string, unknown>;
  const name = [data.title, data.name, data.summary, data.text].find((v) => typeof v === 'string' && v.trim()) as string | undefined;
  return name ? (name.length > 90 ? `${name.slice(0, 89)}…` : name) : '';
}

export function Elsewhere({ thing, owner, back }: { thing: Doc; owner: Doc<'workspace'> | null; back: string }) {
  const name = nameOf(thing);
  const client = owner?.data.name ?? 'another client';
  return (
    <div className="doc-in elsewhere">
      <div className="else-card">
        <small>{WHAT[thing.kind] ?? 'This'} belongs to {client}</small>
        {name && <h2>{name}</h2>}
        <p>It isn’t part of this workspace, so it isn’t shown here.</p>
        <div className="acts">
          <button type="button" className="btn sm" onClick={() => go(back)}>Stay here</button>
          {owner && <button type="button" className="btn sm pri" onClick={() => chooseWorkspace(owner.id)}>Open in {client}</button>}
        </div>
      </div>
    </div>
  );
}
