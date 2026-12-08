// Setting up a brand. Setup is the workflow "Set up a brand", shown as it runs: its steps on the left, the step that
// is open in the middle with what it found and the brand so far, and on the right a tray that takes what the person
// already knows at any time. Each thing added goes to the step that can use it. Setup never stops or starts over.
import { useRef, useState, type FormEvent, type ReactNode } from 'react';

import type { Doc, Step } from '@studio/shared/domain';
import { ALWAYS_BOOKS } from '@studio/shared/playbooks';
import { playbooksOf, workflowsFor } from '@studio/shared/workflows';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { LiveStatus } from '../agent/Activity.tsx';
import { Ask } from '../agent/Parts.tsx';
import { Markdown } from '../agent/Markdown.tsx';
import { Suggested } from '../agent/Suggested.tsx';
import { choiceFor, type Choice } from '../lib/agents.ts';
import { op, upload } from '../lib/api.ts';
import { send, useChoice } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { nameAsset } from '../lib/tasks.ts';
import { chooseWorkspace } from '../lib/workspace.ts';
import { HeadSlot } from '../shell/HeadSlot.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { KindMark } from '../workflows/Flow.tsx';
import { Chips } from '../workflows/Know.tsx';
import { KINDS } from '../workflows/layout.ts';
import { activityFor, madeLink, stateOf } from '../workflows/live.ts';
import { reach } from './Run.tsx';
import { Kind } from './WorkspaceForm.tsx';

type Run = Doc<'workflowRun'>;
type Added = { kind: 'competitor' | 'creator' | 'post' | 'file' | 'note'; label: string; docId?: string; stepId: string; how: 'waits' | 'handed' | 'own' | 'kept'; at: string; runId?: string };
const SETUP = ['set-up-brand', 'fill-missing'];
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const using = (c: Choice) => ({ provider: c.provider || undefined, model: c.model || undefined, effort: c.effort || undefined });

/** The agent, model and effort setup runs on when nothing was picked: the person's default. */
function useDefaultChoice(): [Choice, (c: Choice) => void] {
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const [picked, setPicked] = useState<Choice | null>(null);
  const provider = providers.find((p) => p.id === prefs.provider && p.state === 'ready') ?? providers.find((p) => p.state === 'ready');
  return [picked ?? choiceFor(provider, provider ? prefs.choice[provider.id] : undefined), setPicked];
}

/** Step 1, the basics: a name and a website are all setup needs to start. */
export function SetupStart({ workspace, submit = 'Start setup', onStarted, children }: { workspace?: Doc<'workspace'>; submit?: string; onStarted: (workspaceId: string) => void; children?: ReactNode }) {
  const [name, setName] = useState(workspace?.data.name ?? '');
  const [kind, setKind] = useState<'brand' | 'client'>(workspace?.data.kind === 'client' ? 'client' : 'brand');
  const [website, setWebsite] = useState(workspace?.data.website ?? '');
  const [saving, setSaving] = useState(false);
  const [choice, setChoice] = useDefaultChoice();
  const start = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const input = workspace ? { workspaceId: workspace.id, website: website.trim() } : { name: name.trim(), kind, website: website.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    (choice.provider
      ? op<{ workspaceId: string }>('setup_start', { ...input, ...using(choice) }, workspace?.id)
      // With no agent connected the brand is made and setup waits to be started.
      : workspace ? Promise.reject(new Error('Connect an agent first. Setup is run by an agent, one step at a time.')) : op<{ id: string }>('workspace_create', input).then((made) => ({ workspaceId: made.id })))
      .then((made) => { chooseWorkspace(made.workspaceId); onStarted(made.workspaceId); })
      .catch((error) => { failed(error); setSaving(false); });
  };
  return (
    <form className="form setup-form" onSubmit={start}>
      <label className="field"><span>Name</span><input className="nin" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus={!workspace} required disabled={Boolean(workspace)} /></label>
      {!workspace && <Kind value={kind} onChange={setKind} />}
      <label className="field"><span>Website <em>optional</em></span><input className="nin" value={website} onChange={(e) => setWebsite(e.target.value)} maxLength={300} placeholder="fernwaycoffee.com" inputMode="url" /></label>
      <p className="setup-says">That is all setup needs. Eleven steps read the site, find the accounts, learn the voice, find competitors and creators, and draft a strategy. You look over what was found once, then lock the strategy. Add anything you already know while it runs.</p>
      <div className="form-f">
        {children}
        {choice.provider ? <AgentPicker choice={choice} onChange={setChoice} /> : <button type="button" className="lk" onClick={() => go('settings', 'agents')}>Connect an agent</button>}
        <button className="btn pri" disabled={!name.trim() || saving}>{choice.provider || workspace ? submit : 'Add the brand'}</button>
      </div>
    </form>
  );
}

/** The parts of Brand setup fills, with the step that fills each, for "the brand so far". */
const SO_FAR: Array<{ label: string; step: string; key: string }> = [
  { label: 'Basics', step: 'basics', key: 'basics' }, { label: 'Accounts', step: 'accounts', key: 'accounts' }, { label: 'Voice', step: 'voice', key: 'voice' },
  { label: 'Styles and colors', step: 'site', key: 'look' }, { label: 'Assets', step: 'site', key: 'assets' }, { label: 'Notes', step: 'site', key: 'notes' },
  { label: 'Competitors', step: 'competitors', key: 'competitors' }, { label: 'Creators', step: 'creators', key: 'creators' }, { label: 'Sources read', step: 'sources', key: 'sources' },
  { label: 'Formats', step: 'sources', key: 'formats' }, { label: 'Strategy', step: 'strategy', key: 'strategy' }, { label: 'First ideas', step: 'ideas', key: 'ideas' },
];

function useCounts(workspace: Doc<'workspace'>): Record<string, number> {
  const mine = <T extends { workspaceId: string | null }>(list: T[]) => list.filter((d) => d.workspaceId === workspace.id);
  const notes = mine(useDocs('note', workspace.id));
  const peers = mine(useDocs('peer', workspace.id));
  const look = workspace.data.look;
  return {
    basics: workspace.data.name ? 1 : 0, accounts: mine(useDocs('account', workspace.id)).length, voice: notes.filter((n) => n.data.topic === 'voice').length,
    look: (look?.palette?.length ?? 0) + (look?.type ? 1 : 0), assets: mine(useDocs('libraryItem', workspace.id)).length, notes: notes.filter((n) => n.data.topic !== 'voice').length,
    competitors: peers.filter((p) => p.data.kind === 'competitor').length, creators: peers.filter((p) => p.data.kind === 'creator').length,
    sources: mine(useDocs('capture', workspace.id)).length, formats: mine(useDocs('recipe', workspace.id)).length, strategy: mine(useDocs('strategy', workspace.id)).length,
    ideas: mine(useDocs('concept', workspace.id)).length,
  };
}

const KIND_WORD: Record<Added['kind'], string> = { competitor: 'A competitor', creator: 'A creator you like', post: 'A video or post you like', file: 'A file', note: 'A note' };
const QUICK: Array<{ kind: Added['kind']; label: string; hint: string }> = [
  { kind: 'competitor', label: 'A competitor', hint: 'A name or a link to a competitor' },
  { kind: 'creator', label: 'A creator you like', hint: 'A link to a creator or influencer' },
  { kind: 'post', label: 'A video or post you like', hint: 'A link, or drop the file' },
  { kind: 'file', label: 'Logo, guidelines, photos', hint: 'Drop the files' },
  { kind: 'note', label: 'A note', hint: 'Anything the studio should know' },
];
const isLink = (words: string) => /^(https?:\/\/|www\.)\S+$/i.test(words) || /^[\w-]+(\.[\w-]+)+\/\S*$/.test(words);
const linked = (words: string) => (/^https?:\/\//i.test(words) ? words : `https://${words}`);
const nameOf = (words: string) => {
  if (!isLink(words)) return words;
  const url = new URL(linked(words));
  const handle = url.pathname.split('/').filter(Boolean).find((p) => p.startsWith('@')) ?? url.pathname.split('/').filter(Boolean).pop();
  return handle ? (handle.startsWith('@') ? handle : `@${handle}`) : url.hostname.replace(/^www\./, '');
};
const platformOf = (words: string) => (['tiktok', 'instagram', 'youtube', 'linkedin', 'facebook'].find((p) => words.toLowerCase().includes(p)) ?? (words.toLowerCase().includes('x.com') ? 'x' : 'instagram'));

/** "Add what you know": saves the thing to Brand, then hands it to the step that can use it. */
function Tray({ workspace, run }: { workspace: Doc<'workspace'>; run: Run }) {
  const [kind, setKind] = useState<Added['kind'] | ''>('');
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [choice] = useChoice(workspace.id, 'setup');
  const picker = useRef<HTMLInputElement>(null);
  const added = (Array.isArray(run.data.inputs.added) ? run.data.inputs.added as Added[] : []);
  const hint = QUICK.find((q) => q.kind === kind)?.hint ?? 'Paste a link, a name, or drop a file';
  const route = (what: Added['kind'], label: string, docId?: string) =>
    op<{ said: string }>('setup_add', { runId: run.id, kind: what, label: label.slice(0, 300), ...(docId ? { docId } : {}) }, workspace.id).then((r) => toast(r.said));

  const addWords = async (given: string) => {
    const what: Added['kind'] = kind || (isLink(given) ? 'post' : 'note');
    if (what === 'competitor' || what === 'creator') {
      const name = nameOf(given);
      const made = await op<{ id: string }>('peer_save', { workspaceId: workspace.id, peer: { kind: what, name, ...(isLink(given) ? { url: linked(given), platform: platformOf(given) } : {}), ...(name.startsWith('@') ? { handle: name } : {}) } }, workspace.id);
      return route(what, name, made.id);
    }
    if (what === 'post' || (what === 'file' && isLink(given))) {
      if (!isLink(given)) throw new Error('Paste the link to the post, or drop the file.');
      const found = await op<{ id: string }>('capture_url', { url: linked(given) }, workspace.id);
      return route('post', given, found.id);
    }
    if (what === 'file') throw new Error('Drop the files here, or choose them.');
    const saved = await op<{ id: string }>('note_save', { workspaceId: workspace.id, text: given, original: given.slice(0, 2000) }, workspace.id);
    return route('note', given, saved.id);
  };
  const addFiles = async (files: File[]) => {
    for (const file of files) {
      if (file.type.startsWith('image/') && kind !== 'post') {
        const made = await op<{ id: string }>('library_save', { workspaceId: workspace.id, item: { kind: 'reference', name: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80) || 'New asset', named: false } }, workspace.id);
        await op('library_picture', { id: made.id, media: (await upload(file)).id }, workspace.id);
        if (choice.provider) void send(workspace.id, 'brand', choice, nameAsset(made.id, file.name)).catch(() => {});
        await route('file', file.name, made.id);
      } else {
        const source = await op<{ id: string }>('capture_import', { media: (await upload(file)).id, title: file.name }, workspace.id);
        await route(kind === 'post' || file.type.startsWith('video/') ? 'post' : 'file', file.name, source.id);
      }
    }
  };
  const run1 = (job: Promise<unknown>) => { setBusy(true); job.then(() => { setWords(''); setKind(''); }).catch(failed).finally(() => setBusy(false)); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (words.trim().length >= 2 && !busy) run1(addWords(words.trim())); };
  const where = (a: Added) => {
    const at = run.data.steps.findIndex((s) => s.id === a.stepId) + 1;
    const status = a.stepId ? stateOf(run.data, a.stepId).status : 'done';
    if (a.how === 'kept') return { ok: true, words: 'Saved to Brand. Every step still to run reads it.' };
    if (a.how === 'own') return { ok: true, words: `Read on its own, because step ${at} was done. What is found lands in the review.` };
    if (a.how === 'handed') return { ok: true, words: `Handed to step ${at} while it ran.` };
    return status === 'todo' || status === 'waiting' ? { ok: false, words: `Waiting for step ${at}` } : { ok: true, words: `Step ${at} started from it` };
  };
  return (
    <aside className="tray" aria-label="Add what you know">
      <div className="tray-h"><b>Add what you know</b><p>Optional, at any time. Each thing goes to the step that can use it. Setup does not stop or start over.</p></div>
      <div className="tray-b">
        <div className="quick">
          {QUICK.map((q) => <button type="button" key={q.kind} className={`btn sm${kind === q.kind ? ' on' : ''}`} aria-pressed={kind === q.kind} onClick={() => { setKind(kind === q.kind ? '' : q.kind); if (q.kind === 'file' && kind !== 'file') picker.current?.click(); }}><Icon svg={W.plus} />{q.label}</button>)}
        </div>
        <form className={`anyb${over ? ' over' : ''}`} onSubmit={submit}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const files = [...e.dataTransfer.files]; if (files.length) run1(addFiles(files)); }}>
          <input value={words} onChange={(e) => setWords(e.target.value)} maxLength={2000} placeholder={hint} aria-label="Add what you know" disabled={busy} />
          <button className="btn sm pri" disabled={busy || words.trim().length < 2}>{busy ? 'Adding' : 'Add'}</button>
        </form>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) run1(addFiles(files)); }} />
        <h5>Added by you</h5>
        {added.length === 0 ? <p className="mono">Nothing yet. Setup runs without it.</p> : (
          <ul className="added">
            {[...added].reverse().map((a, i) => { const w = where(a); return <li key={`${a.at}${i}`}><b>{a.label}</b><small><Icon svg={w.ok ? W.check : W.wait} /><span>{KIND_WORD[a.kind]}. {w.words}</span></small></li>; })}
          </ul>
        )}
      </div>
    </aside>
  );
}

const FOUND_KINDS = new Set(['peer', 'account', 'note', 'libraryItem', 'recipe', 'capture']);
const FOUND_WORD: Record<string, string> = { peer: 'found on the web', account: 'linked from the website', note: 'read on the web', libraryItem: 'started from the website', recipe: 'learned from posts read', capture: 'a post that was read' };

/** One pass over everything the agents found: keep it or drop it. Nothing here was typed by the person. */
function Review({ workspace, run, found }: { workspace: Doc<'workspace'>; run: Run; found: Array<{ kind: string; id: string }> }) {
  const docs = useStudio((s) => s.docs);
  const [busy, setBusy] = useState('');
  const reviewed = (run.data.inputs.reviewed ?? {}) as Record<string, string>;
  const find = (id: string) => docs.get(id);
  const decide = (m: { kind: string; id: string }, keep: boolean) => {
    const doc = find(m.id);
    setBusy(m.id);
    const data = (doc?.data ?? {}) as { proposed?: boolean };
    const act: Promise<unknown> = !doc ? Promise.resolve()
      : m.kind === 'note' && data.proposed ? op('note_decide', { id: m.id, rev: doc.rev, keep }, workspace.id)
      : keep ? Promise.resolve()
      : m.kind === 'peer' ? op('peer_save', { id: m.id, peer: { active: false } }, workspace.id)
      : m.kind === 'recipe' ? op('recipe_save', { id: m.id, format: { active: false } }, workspace.id)
      : m.kind === 'note' ? op('note_remove', { id: m.id }, workspace.id)
      : m.kind === 'libraryItem' ? op('library_remove', { id: m.id }, workspace.id)
      : m.kind === 'capture' ? op('capture_remove', { id: m.id }, workspace.id)
      : m.kind === 'account' ? op('account_remove', { id: m.id }, workspace.id)
      : Promise.resolve();
    const label = madeLink(m, find).title;
    act.then(() => op('setup_decide', { runId: run.id, docId: m.id, keep, label }, workspace.id))
      .then(() => toast(keep ? 'Kept. It is in Brand with its source.' : 'Dropped. It stays in history.')).catch(failed).finally(() => setBusy(''));
  };
  const left = found.filter((m) => !reviewed[m.id]).length;
  const asks = useDocs('suggestion').filter((d) => d.workspaceId === workspace.id && d.data.status === 'open');
  // Going on keeps everything not dropped. A note an agent read on the web only counts once it is kept, so each
  // one still waiting is kept here, by this press.
  const done = async () => {
    setBusy('all');
    try {
      for (const m of found) {
        const doc = find(m.id);
        if (m.kind === 'note' && !reviewed[m.id] && doc && (doc.data as { proposed?: boolean }).proposed) await op('note_decide', { id: m.id, rev: doc.rev, keep: true }, workspace.id);
      }
      await op('setup_reviewed', { runId: run.id }, workspace.id);
      toast('Setup goes on.');
    } catch (e) { failed(e); } finally { setBusy(''); }
  };
  const names = (run.data.inputs.droppedNames ?? {}) as Record<string, string>;
  const row = (m: { kind: string; id: string }) => {
    const link = madeLink(m, find);
    const said = reviewed[m.id];
    return (
      <div key={m.id} className={`krow flat${said === 'dropped' ? ' dropped' : ''}`}>
        <b>{find(m.id) ? link.title : names[m.id] ?? link.title}</b>
        <span className="w-src">{link.what}, {FOUND_WORD[m.kind] ?? 'found by an agent'}{link.opens && said !== 'dropped' && <button type="button" className="lk" onClick={() => reach(link.opens!)}>Open</button>}</span>
        <span className="w-rt">
          {said ? <span className={`tag${said === 'kept' ? ' ink' : ''}`}>{said === 'kept' ? 'Kept' : 'Dropped'}</span> : (
            <>
              <button type="button" className="btn sm pri" disabled={Boolean(busy)} onClick={() => decide(m, true)}>Keep</button>
              <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={() => decide(m, false)}>No</button>
            </>
          )}
        </span>
      </div>
    );
  };
  // What matters most comes first. The posts that were read are many, so they fold away under the rest.
  const ORDER = ['account', 'note', 'libraryItem', 'peer', 'recipe'];
  const main = found.filter((m) => m.kind !== 'capture').sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const sources = found.filter((m) => m.kind === 'capture');
  return (
    <>
      {asks.length > 0 && (
        <>
          <h5>Changes that wait for your OK<span className="mono" style={{ marginLeft: 'auto' }}>{asks.length}</span></h5>
          <p className="w-live">An agent that has read the web cannot change the basics or the accounts by itself. Say yes or no to each.</p>
          <div className="su-asks">{asks.map((a) => <Suggested key={a.id} asked={a} />)}</div>
        </>
      )}
      <h5>What was found<span className="mono" style={{ marginLeft: 'auto' }}>{left ? `${left} to look at` : 'all looked at'}</span></h5>
      {found.length === 0 ? <p className="mono">The agents found nothing to keep or drop.</p> : (
        <>
          <div className="krows">{main.map(row)}</div>
          {sources.length > 0 && (
            <details className="su-more">
              <summary>{counted(sources.length, 'post')} and pages that were read<span className="mono">kept unless you drop one</span></summary>
              <div className="krows">{sources.map(row)}</div>
            </details>
          )}
        </>
      )}
      <div className="addrow"><button type="button" className="btn pri" disabled={Boolean(busy)} onClick={() => void done()}>{left ? `Keep the other ${left} and go on` : 'Done looking, go on'}</button><span className="mono">{run.data.steps.some((x) => x.id === 'strategy') ? 'Then the strategy is drafted from what you kept.' : 'What you kept stays in Brand.'}</span></div>
    </>
  );
}

function Detail({ workspace, run, step, n, found }: { workspace: Doc<'workspace'>; run: Run; step: Step; n: number; found: Array<{ kind: string; id: string }> }) {
  const docs = useStudio((s) => s.docs);
  const activities = useStudio((s) => s.activity);
  const provider = useStudio((s) => s.providers.find((p) => p.id === run.data.provider));
  const [busy, setBusy] = useState(false);
  const state = stateOf(run.data, step.id);
  const counts = useCounts(workspace);
  const find = (id: string) => docs.get(id);
  const activity = activityFor(activities.values(), state.messageId);
  const added = (Array.isArray(run.data.inputs.added) ? run.data.inputs.added as Added[] : []).filter((a) => a.stepId === step.id && a.how !== 'own');
  const made = (state.result?.made ?? []).filter((m) => m.kind !== 'workflowRun').map((m) => ({ m, link: madeLink(m, find) }));
  const tag = state.status === 'done' ? <span className="tag">Done</span> : state.status === 'running' ? <span className="tag ink">Running now</span> : state.status === 'waiting' ? <span className="tag ink">Your turn</span>
    : state.status === 'failed' ? <span className="tag warn">Failed</span> : state.status === 'skipped' ? <span className="tag">Skipped</span> : <span className="tag">Not yet</span>;
  const fills = [...new Set((step.writes ?? []).map((w) => w.to).filter((to) => to.startsWith('brand:')).map((to) => to.slice(6)))];
  const books = playbooksOf(step);
  const act = (name: string, said: string) => { setBusy(true); op(name, { runId: run.id, stepId: step.id }, workspace.id).then(() => toast(said)).catch(failed).finally(() => setBusy(false)); };
  const names = added.map((a) => a.label).join(', ');
  // An agent that needs an OK (to run a command, say) asks here, so setup never waits where nobody is looking.
  const asks = state.status !== 'running' ? [] : ([...docs.values()].filter((d) => d.kind === 'message' && d.workspaceId === workspace.id) as Array<Doc<'message'>>).filter((m) => m.data.role === 'agent')
    .flatMap((m) => m.data.parts.filter((part): part is Extract<typeof part, { type: 'ask' }> => part.type === 'ask' && part.state === 'waiting'));
  return (
    <div className="su-main" key={step.id}>
      <div className="stepk" style={{ marginTop: 0 }}><KindMark kind={step.kind} />Step {n} of {run.data.steps.length} · {KINDS[step.kind].name}{tag}</div>
      <h1>{step.title}</h1>
      <p className="w-sub">{step.says}</p>
      {added.length > 0 && <div className="fromyou"><Icon svg={W.user} />{state.status === 'todo' ? `Will start from what you added: ${names}.` : `Uses what you added: ${names}.`}</div>}
      {state.status === 'running' && asks.map((part) => <div className="su-ask" key={part.askId}><Ask part={part} /></div>)}
      {state.status === 'running' && <div className="su-live">{activity ? <LiveStatus activity={activity} agent={provider?.label ?? 'The agent'} /> : <div className="w-live"><i />Working</div>}</div>}
      {state.status === 'failed' && <><h5>Why it failed</h5><p className="wf-why">{state.error}</p><div className="addrow"><button type="button" className="btn sm pri" disabled={busy} onClick={() => act('step_run', `Running “${step.title}” again.`)}>Try again</button><button type="button" className="btn sm" disabled={busy} onClick={() => act('step_skip', 'Skipped. Setup goes on.')}>Skip it</button></div></>}
      {step.id === 'review' && state.status === 'waiting' && <Review workspace={workspace} run={run} found={found} />}
      {step.id === 'review' && state.status === 'todo' && <p className="w-live">You will see everything the agents found here, each with Keep and No. One pass.</p>}
      {step.id === 'lock' && state.status === 'waiting' && <div className="addrow"><button type="button" className="btn pri" onClick={() => go('brand', 'strategy')}>Open the strategy</button><span className="mono">Locking it there answers this step.</span></div>}
      {step.id === 'ideas' && (state.status === 'waiting' || state.status === 'running') && <div className="addrow"><button type="button" className="btn sm" onClick={() => go('backlog')}>Open the Backlog</button><span className="mono">Ideas land there. Setup is done once each one is kept or turned down.</span></div>}
      {made.length > 0 && (
        <>
          <h5>{state.status === 'running' ? 'What it found so far' : 'What it found'}</h5>
          <div className="krows">
            {made.map(({ m, link }) => (
              <div key={`${m.kind}:${m.id}`} className="krow flat">
                <b>{link.title}</b>
                <span className="w-src"><Icon svg={W.link} />{link.what}</span>
                <span className="w-rt">{link.opens ? <button type="button" className="lk" onClick={() => reach(link.opens!)}>Open</button> : <Icon svg={W.check} />}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {state.result?.text && step.kind !== 'you' && <><h5>What it said</h5><div className="run-said"><Markdown text={state.result.text} /></div></>}
      {state.status === 'todo' && step.kind !== 'you' && <div className="addrow"><span className="w-live" style={{ marginTop: 0 }}>Runs after the steps before it. You can skip it.</span><button type="button" className="lk" disabled={busy} onClick={() => act('step_skip', `Skipped “${step.title}”.`)}>Skip this step</button></div>}
      {fills.length > 0 && <><h5>Fills in Brand</h5><div className="kcs"><Chips workspace={workspace} brand={fills} /></div></>}
      {(step.kind === 'agent' || step.kind === 'check') && (
        <>
          <h5>How it does it<button type="button" className="lk" onClick={() => go('workflow', run.data.workflowKey)}>Open this step</button></h5>
          <div className="kcs"><Chips workspace={workspace} books={[...books, ...ALWAYS_BOOKS.filter((k) => !books.includes(k))]} /><span className="tag">{state.used ? [state.used.model, state.used.effort].filter(Boolean).join(' · ') : step.model ? 'Model set on this step' : 'Your default model'}</span></div>
        </>
      )}
      <h5>The brand so far</h5>
      <div className="sofar">
        {SO_FAR.filter((s) => run.data.steps.some((x) => x.id === s.step)).map((s) => {
          const at = run.data.steps.findIndex((x) => x.id === s.step) + 1;
          const status = stateOf(run.data, s.step).status;
          const count = counts[s.key] ?? 0;
          const look = status === 'running' ? 'run' : count > 0 ? 'done' : 'later';
          return <span key={s.label} className={look}>{look === 'done' && <Icon svg={W.check} />}{s.label}<em>{count > 0 ? (s.key === 'basics' ? 'filled' : count) : status === 'done' || status === 'skipped' ? 'none' : `step ${at}`}</em></span>;
        })}
      </div>
    </div>
  );
}

export function SetupPage({ workspace, sub }: { workspace: Doc<'workspace'>; sub: string }) {
  const runs = useDocs('workflowRun', workspace.id).filter((r) => r.workspaceId === workspace.id && SETUP.includes(r.data.workflowKey)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const docs = useStudio((s) => s.docs);
  const flows = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const run = sub === 'new' ? undefined : runs[0];
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);

  if (!run) {
    const flow = flows.find((w) => w.key === 'set-up-brand');
    const fresh = sub === 'new';
    return (
      <div className="bw su-page">
        <div className="su su-new">
          <div className="su-steps">
            <p>{flow?.steps.length ?? 11} steps, from the shipped defaults</p>
            {(flow?.steps ?? []).map((s, i) => <div key={s.id} className={`sus todo${i === 0 ? ' on' : ''}`}><i>{i + 1}</i><span><b>{s.title}</b><small>{s.kind === 'you' ? 'You' : ''}</small></span></div>)}
          </div>
          <div className="su-main">
            <div className="stepk" style={{ marginTop: 0 }}><KindMark kind="you" />Step 1 of {flow?.steps.length ?? 11} · You<span className="tag ink">Your turn</span></div>
            <h1>{fresh ? 'A new brand or client' : `Set up ${workspace.data.name}`}</h1>
            <p className="w-sub">{fresh ? 'Give a name and a website. That is all setup needs to start. Each brand keeps its own knowledge, workflows and pieces, and starts from the shipped defaults.' : 'Setup has not run for this brand. It reads the website, finds the accounts, competitors and creators, and drafts a strategy. Nothing already in Brand is replaced.'}</p>
            <SetupStart key={fresh ? 'new' : workspace.id} workspace={fresh ? undefined : workspace} onStarted={() => go('setup')}>
              <button type="button" className="lk" onClick={() => go('workflow', 'set-up-brand')}>Read the workflow first</button>
              <span className="grow" />
            </SetupStart>
          </div>
          <aside className="tray"><div className="tray-h"><b>Add what you know</b><p>Opens when setup starts. Competitors, creators, posts you like, files and notes: each goes to the step that can use it.</p></div></aside>
        </div>
      </div>
    );
  }

  const steps = run.data.steps;
  const live = run.data.status === 'running' || run.data.status === 'waiting';
  const at = steps.find((s) => s.id === picked) ?? steps.find((s) => s.id === run.data.at) ?? steps.find((s) => ['running', 'waiting', 'failed'].includes(stateOf(run.data, s.id).status)) ?? steps.find((s) => stateOf(run.data, s.id).status === 'todo') ?? steps[steps.length - 1]!;
  const done = steps.filter((s) => ['done', 'skipped'].includes(stateOf(run.data, s.id).status)).length;
  const added = (Array.isArray(run.data.inputs.added) ? run.data.inputs.added as Added[] : []);
  // Everything the agents found, for the one review pass: what the steps made, and what the things added late turned up.
  const mine = new Set(added.map((a) => a.docId).filter(Boolean));
  const madeBy = (r: Run | undefined) => (r ? r.data.steps.flatMap((s) => stateOf(r.data, s.id).result?.made ?? []) : []);
  const seen = new Set<string>();
  const found = [...madeBy(run), ...added.flatMap((a) => (a.runId ? madeBy(docs.get(a.runId) as Run | undefined) : []))]
    .filter((m) => FOUND_KINDS.has(m.kind) && !mine.has(m.id) && (docs.has(m.id) || (run.data.inputs.reviewed as Record<string, string> | undefined)?.[m.id]) && !seen.has(m.id) && Boolean(seen.add(m.id)));
  const word = (s: Step) => {
    const state = stateOf(run.data, s.id);
    const waits = added.filter((a) => a.stepId === s.id && a.how === 'waits').length;
    if (state.status === 'running') return 'Running now';
    if (state.status === 'waiting') return 'Your turn';
    if (state.status === 'failed') return 'Failed';
    if (state.status === 'skipped') return 'Skipped';
    if (state.status === 'done') { const n = (state.result?.made ?? []).filter((m) => m.kind !== 'workflowRun').length; return s.kind === 'you' ? 'Done by you' : n ? `${counted(n, 'thing')} found` : 'Done'; }
    return waits ? `Has ${waits} from you` : s.kind === 'you' ? 'You' : '';
  };
  const stop = () => { setBusy(true); op('run_stop', { id: run.id }, workspace.id).then(() => toast('Stopped. What was found stays in Brand.')).catch(failed).finally(() => setBusy(false)); };
  return (
    <div className="bw su-page">
      <HeadSlot>
        <span className="head-tag">{workspace.data.name}</span><span className="head-note">{run.data.status === 'done' ? (run.data.workflowKey === 'fill-missing' ? 'filled what was missing' : 'set up') : !live ? 'setup stopped' : run.data.workflowKey === 'fill-missing' ? 'filling what is missing' : 'being set up'}</span>
        {live && <button type="button" className="lk" disabled={busy} onClick={stop}>Stop setup</button>}
        {!live && run.data.status !== 'done' && <button type="button" className="btn sm" disabled={busy} onClick={() => { setBusy(true); op('step_run_from', { runId: run.id, stepId: (steps.find((s) => !['done', 'skipped'].includes(stateOf(run.data, s.id).status)) ?? steps[0]!).id }, workspace.id).then(() => toast('Setup goes on from where it stopped.')).catch(failed).finally(() => setBusy(false)); }}>Carry on with setup</button>}
        <button type="button" className="btn sm" onClick={() => go('workflow', run.data.workflowKey)}><Icon svg={W.workflows} />Open the workflow</button>
        <button type="button" className="btn sm pri" onClick={() => { toast(live ? 'Setup keeps running. The Backlog fills when it is done.' : 'Setup is where you left it.'); go('backlog'); }}>{live ? 'Carry on in the background' : 'Open the Backlog'}</button>
      </HeadSlot>
      <div className="su">
        <div className="su-steps" role="navigation" aria-label="The steps of setup">
          <p>{done} of {steps.length} steps done</p>
          {steps.map((s, i) => {
            const status = stateOf(run.data, s.id).status;
            const look = status === 'done' || status === 'skipped' ? 'done' : status === 'running' || status === 'waiting' ? 'run' : 'todo';
            return <button type="button" key={s.id} className={`sus ${look}${s.id === at.id ? ' on' : ''}`} aria-current={s.id === at.id ? 'step' : undefined} onClick={() => setPicked(s.id)}><i>{look === 'done' ? <Icon svg={W.check} /> : i + 1}</i><span><b>{s.title}</b><small>{word(s)}</small></span></button>;
          })}
        </div>
        <Detail workspace={workspace} run={run} step={at} n={steps.indexOf(at) + 1} found={found} />
        <Tray workspace={workspace} run={run} />
      </div>
    </div>
  );
}
