// The past versions of one record: what each changed, who saved it, and a way back to any of them.
// Restoring writes the old version as a new one, so nothing is ever lost.
import { useEffect, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { versionsOf, type Version } from '@studio/shared/knowledge';
import { op } from '../lib/api.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';

export const whoSaved = (by: string) => (by === 'you' ? 'You' : by === 'studio' ? 'The studio' : by.replace(/^./, (c) => c.toUpperCase()));
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Every version of a record the store still holds, with the one in force added if it is not among them yet. */
export function useVersions(doc: Doc | null | undefined, fields?: string[]) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  useEffect(() => {
    if (!doc) return;
    let live = true;
    op<{ versions: Version[] }>('doc_history', { id: doc.id }, doc.workspaceId ?? doc.id)
      .then((r) => live && setVersions(r.versions))
      .catch(() => live && setVersions([]));
    return () => { live = false; };
  }, [doc?.id, doc?.rev]);
  if (!doc || !versions) return null;
  const all = versions.some((v) => v.rev === doc.rev) ? versions : [...versions, { rev: doc.rev, at: doc.updatedAt, by: doc.updatedBy, data: doc.data }];
  return versionsOf(doc.kind, all, fields);
}

export function History({ doc, fields, locked }: { doc: Doc; fields?: string[]; locked?: string }) {
  const versions = useVersions(doc, fields);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(0);
  if (!versions) return <ul className="vers"><li><b /><div><small>Reading its history</small></div></li></ul>;
  const restore = (rev: number) => {
    setBusy(rev);
    op('doc_restore', { id: doc.id, rev, ...(fields ? { fields } : {}) }, doc.workspaceId ?? doc.id)
      .then(() => toast(`Restored v${rev} as a new version. Nothing is lost.`))
      .catch(failed).finally(() => setBusy(0));
  };
  const shown = all ? versions : versions.slice(0, 5);
  return (
    <>
      <ul className="vers">
        {shown.map((v, i) => (
          <li key={v.rev}>
            <b>v{v.rev}</b>
            <div>
              {v.before ? <Changes before={v.before} after={v.words} first={8} /> : 'Added.'}
              <small>{whoSaved(v.by)}, {dayOf(v.at)}</small>
            </div>
            {i === 0 ? <span className="tag">Now</span>
              : locked ? <span className="tag" title={locked}>Locked</span>
              : <button type="button" className="btn sm" disabled={busy !== 0} onClick={() => restore(v.rev)}>Restore</button>}
          </li>
        ))}
      </ul>
      {!all && versions.length > shown.length && <button type="button" className="lk" onClick={() => setAll(true)}>Show all {versions.length} versions</button>}
    </>
  );
}
