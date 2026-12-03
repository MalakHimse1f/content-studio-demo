// What stands between a piece and "someone made this on purpose": what the studio's rules flag in the
// words, and what an agent that didn't make it saw. Each thing can be fixed, or waved through.
import { useMemo, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { placesOf } from '@studio/shared/media';
import { lookMark, postedWords, rulesFor, tellsIn } from '@studio/shared/tells';
import { RequestView } from '../agent/RequestView.tsx';
import { requests } from '../agent/requests.ts';
import { send, useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';

type Project = Doc<'project'>;
type Draft = Doc<'draft'>;
type Version = Doc<'version'>;

export type Flag = { key: string; label: string; said: string; fix: string; quote: string; serious: boolean };

/** Everything flagged and not waved through, with the latest fresh look at the same thing. */
export function useChecks(project: Project, draft: Draft | undefined, version: Version | null) {
  const ws = project.workspaceId!;
  const workspace = useStudio((s) => s.docs.get(ws) as Doc<'workspace'> | undefined);
  const playbooks = useDocs('playbook', ws);
  const notes = useDocs('note', ws);
  const captures = useDocs('capture', ws);
  const sheets = useDocs('libraryItem', ws);
  const strategies = useDocs('strategy', ws);
  const checkins = useDocs('checkin', ws);
  const boardItems = useDocs('boardItem', ws);
  const comments = useDocs('comment', ws);
  const reviews = useDocs('review', ws);
  const rules = useMemo(() => (workspace ? rulesFor(project, { workspace, playbooks, notes, captures, sheets, strategies, checkins, boardItems, comments }) : null),
    [project, workspace, playbooks, notes, captures, sheets, strategies, checkins, boardItems, comments]);
  return useMemo(() => {
    const waved = new Set(project.data.waved.map((w) => w.key));
    const placeLabel = (place: string) => (place === 'caption' ? 'Caption' : place === 'body' ? 'The text' : draft ? placesOf(draft.data).find((p) => p.id === place)?.label ?? 'The whole piece' : 'The whole piece');
    const tells: Flag[] = rules && draft ? tellsIn(postedWords(draft.data, version?.data), rules).filter((t) => !waved.has(t.key))
      .map((t) => ({ key: t.key, label: t.label, said: t.why, fix: '', quote: t.quote, serious: false })) : [];
    const look = draft ? reviews.filter((r) => r.data.draftId === draft.id && r.data.versionId === (version?.id ?? null)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null : null;
    const stale = Boolean(look && draft && look.data.status === 'done' && look.data.mark !== lookMark(draft.data, version?.data));
    const seen: Flag[] = look?.data.status === 'done' ? look.data.findings.filter((f) => !waved.has(`look:${f.id}`))
      .map((f) => ({ key: `look:${f.id}`, label: placeLabel(f.place), said: f.seen, fix: f.fix, quote: f.seen, serious: f.serious })) : [];
    return { tells, seen, look, stale, open: tells.length + (stale ? 0 : seen.filter((f) => f.serious).length) };
  }, [rules, draft, version, reviews, project]);
}

const fixText = (draft: Draft, version: Version | null, flags: Flag[]) => `A check of ${version ? `version ${version.data.label} (${version.id})` : `draft ${draft.data.label}`} of draft ${draft.id} flagged:
${flags.map((f) => `- ${f.label}: ${f.said}${f.fix ? ` Suggested: ${f.fix}` : ''}`).join('\n')}
Fix ${flags.length === 1 ? 'it' : 'these'}. Change the words with draft_save. If pictures or video have to change${version ? `, start a new version (version_start from ${version.id}) and remake only the places that need it` : ''}. Don't invent facts or numbers to fill a gap; ask me for what is missing. Reply in two sentences.`;

function Item({ project, flag, onFix, canFix }: { project: Project; flag: Flag; onFix: () => void; canFix: boolean }) {
  const [fine, setFine] = useState(false);
  const [why, setWhy] = useState('');
  const wave = (e: FormEvent) => {
    e.preventDefault();
    void op('flag_wave', { projectId: project.id, key: flag.key, quote: flag.quote, why: why.trim() }, project.workspaceId!)
      .then(() => toast(why.trim() ? 'Left as it is. Agents will know why.' : 'Left as it is')).catch(failed);
  };
  return (
    <li className={`flag${flag.serious ? ' serious' : ''}`}>
      <small>{flag.label}{flag.serious ? ' · gives it away' : ''}</small>
      <p>{flag.said}</p>
      {flag.fix && <p className="flag-fix">{flag.fix}</p>}
      {fine ? (
        <form className="gen-f" onSubmit={wave}>
          <input className="nin" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} placeholder="Why? Agents learn it (optional)" aria-label="Why it is fine" autoFocus />
          <button className="btn sm">It’s fine</button>
          <button type="button" className="lk" onClick={() => setFine(false)}>Cancel</button>
        </form>
      ) : (
        <div className="flag-do">
          {canFix && <button type="button" className="lk" onClick={onFix}>Fix it</button>}
          <button type="button" className="lk" onClick={() => setFine(true)}>It’s fine</button>
        </div>
      )}
    </li>
  );
}

/** The fresh agent while it looks: what it is doing, and anything it needs from them. */
function Looking({ look, workspaceId }: { look: Doc<'review'>; workspaceId: string }) {
  const workspace = useStudio((s) => s.docs.get(workspaceId) as Doc<'workspace'>);
  const threadId = look.data.threadId ?? '';
  const messages = useDocs('message', workspaceId);
  const activity = useStudio((s) => s.activity.get(threadId));
  const thread = useStudio((s) => s.docs.get(threadId) as Doc<'thread'> | undefined);
  const agent = useStudio((s) => s.providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent');
  const request = requests(messages.filter((m) => m.data.threadId === threadId), []).at(-1);
  return (
    <>
      <p>A fresh {agent} is looking. It hasn’t seen how this was made.</p>
      {request && <div className="look-live"><RequestView request={{ ...request, asked: null }} workspace={workspace} activity={activity} agent={agent} /></div>}
      {threadId && <button type="button" className="lk" onClick={() => void op('agent_stop', { threadId }, workspaceId).catch(failed)}>Stop looking</button>}
    </>
  );
}

type Props = {
  project: Project;
  draft: Draft;
  /** The version being looked at; null for a draft that is words only. */
  version: Version | null;
  /** Whether a fresh look can be asked for here, and why not. */
  lookable: boolean;
  notYet?: string;
  /** Where the answer to “fix it” will show. */
  onSent?: () => void;
  /** A final piece shows what was flagged, and changes by being reopened. */
  settled?: boolean;
};

export function Checks({ project, draft, version, lookable, notYet, onSent, settled }: Props) {
  const ws = project.workspaceId!;
  const place = `project:${project.id}`;
  const [choice] = useChoice(ws, place);
  const { tells, seen, look, stale } = useChecks(project, draft, version);
  const [back, setBack] = useState(false);
  const [sending, setSending] = useState(false);
  const flags = [...(stale ? [] : seen), ...tells];
  const fix = (of: Flag[]) => {
    const label = of.length === 1 ? `Fix: ${of[0]!.said.slice(0, 90)}` : `Fix the ${of.length} things flagged`;
    send(ws, place, choice, { label, text: fixText(draft, version, of) }).then(() => { toast('Sent. The answer shows beside the piece.'); onSent?.(); }).catch(failed);
  };
  const start = () => {
    setSending(true);
    op('review_start', { draftId: draft.id, versionId: version?.id ?? null, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, ws)
      .catch(failed).finally(() => setSending(false));
  };
  const looked = look?.data.status === 'done';
  const again = <button type="button" className="btn sm" disabled={!choice.provider || !lookable || sending} onClick={start}>{looked || look?.data.status === 'failed' ? 'Look again' : 'Have a fresh agent look'}</button>;
  const waved = project.data.waved;

  return (
    <section className="in-sec checks">
      <h4>Does {version ? version.data.label : `draft ${draft.data.label}`} hold up?<span>{flags.length ? `${flags.length} flagged` : looked && !stale ? 'Looked at' : ''}</span></h4>
      {look?.data.status === 'looking' ? <Looking look={look} workspaceId={ws} /> : (
        <>
          {looked && !stale && (
            <div className={`verdict${look!.data.passes ? ' ok' : ''}`}>
              <b>{look!.data.passes ? 'A fresh reader believed it' : 'A fresh reader wasn’t convinced'}</b>
              <p>{look!.data.summary}</p>
              <small>{look!.data.by} · {ago(look!.updatedAt)}</small>
            </div>
          )}
          {stale && <p>It changed after the last look.</p>}
          {look?.data.status === 'failed' && <p>{look.data.error}</p>}
          {!look && <p>{lookable ? 'An agent that didn’t make it can look it over like a stranger would. It changes nothing.' : notYet}</p>}
        </>
      )}
      {flags.length > 0 && <ul className="flags">{flags.map((f) => <Item key={f.key} project={project} flag={f} canFix={!settled && Boolean(choice.provider)} onFix={() => fix([f])} />)}</ul>}
      {settled && flags.length > 0 && <p>Reopen the piece to have {flags.length === 1 ? 'it' : 'them'} fixed.</p>}
      {look?.data.status !== 'looking' && (
        <div className="tries">
          {!settled && flags.length > 1 && <button type="button" className="btn sm" disabled={!choice.provider} onClick={() => fix(flags)}>Fix all {flags.length}</button>}
          {(!looked || stale || !settled) && again}
        </div>
      )}
      {waved.length > 0 && (
        <div className="waved">
          <button type="button" className="lk" onClick={() => setBack(!back)} aria-expanded={back}>{back ? 'Hide' : `${waved.length} you said ${waved.length === 1 ? 'is' : 'are'} fine`}</button>
          {back && <ul>{waved.map((w) => <li key={w.key}><span>{w.quote}{w.why ? <small>{w.why}</small> : null}</span><button type="button" className="lk" onClick={() => void op('flag_wave', { projectId: project.id, key: w.key, undo: true }, ws).catch(failed)}>Flag it again</button></li>)}</ul>}
        </div>
      )}
    </section>
  );
}
