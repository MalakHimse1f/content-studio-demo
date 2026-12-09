// What stands between a piece and "someone made this on purpose": what the studio's rules flag in the
// words, and what an agent that didn't make it saw. Each thing can be fixed, or waved through.
import { useMemo, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { placesOf } from '@studio/shared/media';
import { lookMark, pictureTells, postedWords, rulesFor, tellsIn } from '@studio/shared/tells';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { InChat } from '../agent/InChat.tsx';
import { send, useChoice, useReader } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { CheckGate } from '../workflows/CheckChoice.tsx';
import { IC, Icon } from '../ui/icons.tsx';

type Project = Doc<'project'>;
type Draft = Doc<'draft'>;
type Version = Doc<'version'>;

export type Flag = { id: string; key: string; place: string; label: string; said: string; fix: string; quote: string; serious: boolean };

/** How many are listed before the rest are asked for. */
const SHOWN = 3;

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
  const photos = useDocs('startPhoto', ws);
  const rules = useMemo(() => (workspace ? rulesFor(project, { workspace, playbooks, notes, captures, sheets, strategies, checkins, boardItems, comments }) : null),
    [project, workspace, playbooks, notes, captures, sheets, strategies, checkins, boardItems, comments]);
  return useMemo(() => {
    const waved = new Set(project.data.waved.map((w) => w.key));
    const placeLabel = (place: string) => (place === 'caption' ? 'Caption' : place === 'body' ? 'The text' : draft ? placesOf(draft.data).find((p) => p.id === place)?.label ?? 'The whole piece' : 'The whole piece');
    const tells: Flag[] = rules && draft ? [...tellsIn(postedWords(draft.data, version?.data), rules, version?.data), ...pictureTells(draft.data, version?.data, photos).filter((t) => !t.key.startsWith('disclose:'))].filter((t) => !waved.has(t.key))
      .map((t) => ({ id: t.id, key: t.key, place: t.place, label: t.label, said: t.why, fix: '', quote: t.quote, serious: false })) : [];
    const look = draft ? reviews.filter((r) => r.data.draftId === draft.id && r.data.versionId === (version?.id ?? null)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null : null;
    const stale = Boolean(look && draft && look.data.status === 'done' && look.data.mark !== lookMark(draft.data, version?.data));
    const seen: Flag[] = look?.data.status === 'done' ? look.data.findings.filter((f) => !waved.has(`look:${f.id}`))
      .map((f) => ({ id: f.id, key: `look:${f.id}`, place: f.place, label: placeLabel(f.place), said: f.seen, fix: f.fix, quote: f.seen, serious: f.serious })) : [];
    return { tells, seen, look, stale, open: tells.length + (stale ? 0 : seen.filter((f) => f.serious).length), noCutList: Boolean(rules && !rules.phrases.length) };
  }, [rules, draft, version, reviews, project, photos]);
}

const fixText = (draft: Draft, version: Version | null, flags: Flag[]) => `A check of ${version ? `version ${version.data.label} (${version.id})` : `draft ${draft.data.label}`} of draft ${draft.id} flagged:
${flags.map((f) => `- ${f.label}: ${f.said}${f.fix ? ` Suggested: ${f.fix}` : ''}`).join('\n')}
Fix ${flags.length === 1 ? 'it' : 'these'}. Change the words with draft_save. If pictures or video have to change${version ? `, start a new version (version_start from ${version.id}) and remake only the places that need it. A moving clip that goes wrong part way is trimmed or patched, not redone (playbook_get video, “Use what you paid for”), and anything that costs money is priced with estimate_propose first` : ''}. Don't invent facts or numbers to fill a gap; ask me for what is missing. Reply in two sentences.`;

type ItemProps = { project: Project; flag: Flag; on: boolean; onPick: () => void; onShow?: () => void; onFix: () => void; canFix: boolean };

function Item({ project, flag, on, onPick, onShow, onFix, canFix }: ItemProps) {
  const [fine, setFine] = useState(false);
  const [why, setWhy] = useState('');
  const wave = (e: FormEvent) => {
    e.preventDefault();
    void op('flag_wave', { projectId: project.id, key: flag.key, quote: flag.quote, why: why.trim() }, project.workspaceId!)
      .then(() => toast(why.trim() ? 'Left as it is. Agents will know why.' : 'Left as it is')).catch(failed);
  };
  return (
    <li className={`flag${flag.serious ? ' serious' : ''}${on ? ' on' : ''}`}>
      <button type="button" className="flag-say" aria-expanded={on} onClick={onPick}>
        <small>{flag.label}{flag.serious ? ' · gives it away' : ''}</small>
        <span>{flag.said}</span>
      </button>
      {on && flag.fix && <p className="flag-fix">{flag.fix}</p>}
      {fine ? (
        <form className="gen-f" onSubmit={wave}>
          <input className="nin" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} placeholder="Why? Agents learn it (optional)" aria-label="Why it is fine" autoFocus />
          <button type="button" className="lk" onClick={() => setFine(false)}>Cancel</button>
          <button className="btn sm">It’s fine</button>
        </form>
      ) : (
        <div className="flag-do">
          {onShow && <button type="button" className="lk" onClick={onShow}>Show it</button>}
          <button type="button" className="lk" onClick={() => setFine(true)}>It’s fine</button>
          {canFix && <button type="button" className="lk" onClick={onFix}>Fix it</button>}
        </div>
      )}
    </li>
  );
}

/** The fresh agent while it looks: what it is doing, and anything it needs from them. */
function Looking({ look, workspaceId }: { look: Doc<'review'>; workspaceId: string }) {
  const threadId = look.data.threadId ?? '';
  const activity = useStudio((s) => s.activity.get(threadId));
  const thread = useStudio((s) => s.docs.get(threadId) as Doc<'thread'> | undefined);
  const agent = useStudio((s) => s.providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent');
  return (
    <>
      <p>A fresh {agent} is looking{activity ? `: ${activity.label || 'working'}` : ''}. It hasn’t seen how this was made. What it says is in the Agent chat.</p>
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
  /** It has been posted: what was flagged is kept for next time, folded away. */
  out?: boolean;
  /** Where the preview is on screen: picking a flag turns it to the place. */
  onPick?: (place: string) => void;
  /** Where it isn't: a picked flag offers to open it there. */
  onShow?: (place: string) => void;
  /** A look running on something other than what is on screen. */
  elsewhere?: { label: string; show: () => void } | null;
};

/**
 * The check of a piece is in the Agent popover: asking for a fresh look, the verdict and what it flags are the agent's
 * words, and saying a flag is fine or to fix it is the person's answer to it. The page keeps one line that leads there.
 */
const openChat = () => dispatchEvent(new Event('studio:open-chat'));

export function Checks(props: Props) {
  const { tells, seen, stale } = useChecks(props.project, props.draft, props.version);
  const flagged = tells.length + (stale ? 0 : seen.length);
  const what = props.version ? props.version.data.label : `draft ${props.draft.data.label}`;
  const waits = flagged > 0 && !props.settled && !props.out;
  if (props.out && !flagged) return null;
  return (
    <>
      <section className="in-sec checks-here">
        <h4>Does {what} hold up?</h4>
        {waits
          ? <button type="button" className="you-go" data-you onClick={openChat}><Icon svg={IC.you} /><span><b>{flagged === 1 ? 'One thing flagged' : `${flagged} things flagged`}</b>: say it is fine or have it fixed</span><span className="you-go-k">In the Agent chat</span></button>
          : <p>{flagged ? `${flagged} flagged. ` : ''}A fresh look and what it finds are in the Agent chat. <button type="button" className="lk" onClick={openChat}>Open it</button></p>}
      </section>
      <InChat id={`checks:${props.draft.id}`} waiting={waits ? `${flagged === 1 ? 'One thing' : `${flagged} things`} flagged on ${what}` : undefined}>
        <ChecksBody {...props} />
      </InChat>
    </>
  );
}

function ChecksBody({ project, draft, version, lookable, notYet, onSent, settled, out, onPick, onShow, elsewhere }: Props) {
  const ws = project.workspaceId!;
  const place = `project:${project.id}`;
  const [choice] = useChoice(ws, place);
  const [reader, setReader] = useReader(ws, place);
  const who = useStudio((s) => s.providers.find((p) => p.id === reader.provider)?.label);
  const { tells, seen, look, stale, noCutList } = useChecks(project, draft, version);
  const [picked, setPicked] = useState('');
  const [all, setAll] = useState(false);
  const [back, setBack] = useState(false);
  const [sending, setSending] = useState(false);
  const fresh = stale ? [] : seen;
  const flags = [...fresh.filter((f) => f.serious), ...tells, ...fresh.filter((f) => !f.serious)];
  // One over the limit is shown rather than hidden behind “1 more”.
  const listed = all || flags.length <= SHOWN + 1 ? flags : flags.slice(0, SHOWN);
  const places = new Set(placesOf(draft.data).map((p) => p.id));
  const pickFlag = (f: Flag) => {
    setPicked(picked === f.id ? '' : f.id);
    if (picked !== f.id) onPick?.(f.place);
  };
  const fix = (of: Flag[]) => {
    const label = of.length === 1 ? `Fix: ${of[0]!.said.slice(0, 90)}` : `Fix the ${of.length} things flagged`;
    send(ws, place, choice, { label, text: fixText(draft, version, of) }).then(() => { dispatchEvent(new Event('studio:open-chat')); onSent?.(); }).catch(failed);
  };
  const start = () => {
    setSending(true);
    op('review_start', { draftId: draft.id, versionId: version?.id ?? null, provider: reader.provider || undefined, model: reader.model || undefined, effort: reader.effort || undefined }, ws)
      .catch(failed).finally(() => setSending(false));
  };
  const looked = look?.data.status === 'done';
  const before = looked || look?.data.status === 'failed';
  const brand = useDoc('workspace', ws);
  const [asking, setAsking] = useState<HTMLElement | null>(null);
  const again = <button type="button" className="btn sm" disabled={!reader.provider || !lookable || sending} onClick={(e) => setAsking(e.currentTarget)}>{!who ? 'Have a fresh agent look' : before ? `Look again with ${who}` : `Have a fresh ${who} look`}</button>;
  const offered = !out && look?.data.status !== 'looking' && (!looked || stale || !settled);
  const waved = project.data.waved.filter((w) => !w.key.startsWith('disclose:'));
  const [later, setLater] = useState(false);

  if (out && !later) {
    if (!flags.length) return null;
    return (
      <section className="in-sec checks">
        <h4>For next time<span>{flags.length} noted</span></h4>
        <div className="tries"><button type="button" className="lk" onClick={() => setLater(true)} aria-expanded={false}>Read {flags.length === 1 ? 'it' : 'them'}</button></div>
      </section>
    );
  }

  return (
    <section className="in-sec checks">
      <h4>{out ? 'For next time' : `Does ${version ? version.data.label : `draft ${draft.data.label}`} hold up?`}<span>{flags.length ? `${flags.length} flagged` : looked && !stale ? 'Looked at' : ''}</span></h4>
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
      {elsewhere && <p>{elsewhere.label} is being looked at. <button type="button" className="lk" onClick={elsewhere.show}>Show</button></p>}
      {flags.length > 0 && (
        <ul className="flags">
          {listed.map((f) => <Item key={f.id} project={project} flag={f} on={picked === f.id} onPick={() => pickFlag(f)} onShow={onShow && picked === f.id && places.has(f.place) ? () => onShow(f.place) : undefined} canFix={!settled && Boolean(choice.provider)} onFix={() => fix([f])} />)}
        </ul>
      )}
      {flags.length > SHOWN + 1 && <button type="button" className="lk" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `${flags.length - SHOWN} more`}</button>}
      {settled && !out && flags.length > 0 && <p>Reopen the piece to have {flags.length === 1 ? 'it' : 'them'} fixed.</p>}
      {out && <div className="tries"><button type="button" className="lk" onClick={() => setLater(false)} aria-expanded>Put away</button></div>}
      {look?.data.status !== 'looking' && (
        <div className="tries">
          {!settled && flags.length > 1 && <button type="button" className="btn sm" disabled={!choice.provider} onClick={() => fix(flags)}>Fix all {flags.length}</button>}
          {offered && again}
        </div>
      )}
      {asking && brand && <CheckGate workspace={brand} anchor={asking} then={() => { setAsking(null); start(); }} onClose={() => setAsking(null)} />}
      {offered && lookable && reader.provider && <div className="reader"><AgentPicker choice={reader} onChange={setReader} /></div>}
      {offered && !reader.provider && <p>No agent is ready to look. <button type="button" className="lk" onClick={() => go('settings', 'agents')}>Connect one under Agents</button></p>}
      {noCutList && <p>The writing playbook quotes no phrases under “Cut on sight”, so stock phrases aren’t checked. <button type="button" className="lk" onClick={() => go('playbook', 'writing')}>Open it</button></p>}
      {waved.length > 0 && (
        <div className="waved">
          <button type="button" className="lk" onClick={() => setBack(!back)} aria-expanded={back}>{back ? 'Hide' : `${waved.length} you said ${waved.length === 1 ? 'is' : 'are'} fine`}</button>
          {back && <ul>{waved.map((w) => <li key={w.key}><span>{w.quote}{w.why ? <small>{w.why}</small> : null}</span><button type="button" className="lk" onClick={() => void op('flag_wave', { projectId: project.id, key: w.key, undo: true }, ws).catch(failed)}>Flag it again</button></li>)}</ul>}
        </div>
      )}
    </section>
  );
}
