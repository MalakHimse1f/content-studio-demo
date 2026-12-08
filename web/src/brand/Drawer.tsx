// One piece of what the studio knows, opened beside the Brand page: its words, where it came from, which steps read
// it, and every past version with a way back. The same drawer opens for every kind of knowledge.
import { useEffect, useState, type ReactNode } from 'react';

import { FORMATS, noteRev, type Data, type Doc } from '@studio/shared/domain';
import { originOf, originWords, usedBy, VOICE_KIND_LABEL, WORKSPACE_FIELDS, isLesson, knowledge, LOOK_TOPICS } from '@studio/shared/knowledge';
import { FORMAT_LABEL, LIBRARY_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { workflowsFor } from '@studio/shared/workflows';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { compact } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { readPeer } from '../lib/tasks.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { CheckChoice, useCheckers } from '../workflows/CheckChoice.tsx';
import { IC, Icon, W } from '../ui/icons.tsx';
import { AccountForm, OwnPosts } from './Accounts.tsx';
import { dayOf, History } from './History.tsx';

type Topic = Data<'note'>['topic'];
const TOPIC_HOME: Array<[Topic, string]> = [['voice', 'Voice'], ['visual', 'Styles and colors'], ['video', 'Styles and colors, for video'], ['facts', 'General notes: a fact'], ['taste', 'General notes: taste'], ['process', 'General notes: how you work'], ['other', 'General notes']];
const ORIGIN_ICON = { user: W.user, web: W.web, flow: W.workflows, link: W.link, file: W.file, spark: W.spark } as const;

/** The knowledge key a record is read under, which decides where it sits on Brand and which steps use it. */
export function keyOf(doc: Doc): string {
  if (doc.kind === 'note') { const n = doc as Doc<'note'>; return n.data.topic === 'voice' ? 'voice' : LOOK_TOPICS.includes(n.data.topic) ? 'look' : isLesson(n) ? 'lessons' : 'notes'; }
  if (doc.kind === 'peer') return (doc as Doc<'peer'>).data.kind === 'creator' ? 'creators' : 'competitors';
  return ({ recipe: 'formats', capture: 'sources', libraryItem: 'assets', account: 'accounts', strategy: 'strategy', concept: 'lessons' } as Record<string, string>)[doc.kind] ?? 'notes';
}

const Head = ({ children }: { children: ReactNode }) => <h5>{children}</h5>;

function NoteBody({ note, workspace }: { note: Doc<'note'>; workspace: Doc<'workspace'> }) {
  const [title, setTitle] = useState(note.data.title);
  const [text, setText] = useState(note.data.text);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => { setTitle(note.data.title); setText(note.data.text); }, [note.id, note.rev]);
  const dirty = title.trim() !== note.data.title || text.trim() !== note.data.text;
  const run = (name: string, input: Record<string, unknown>, said: string) => {
    setBusy(true);
    return op(name, input, workspace.id).then(() => toast(said)).catch(failed).finally(() => setBusy(false));
  };
  return (
    <>
      <input className="nin dr-t" value={title} maxLength={80} placeholder="A short title" aria-label="Title" onChange={(e) => setTitle(e.target.value)} />
      <textarea className="nin" style={{ marginTop: 8 }} value={text} maxLength={1500} aria-label="The note" onChange={(e) => setText(e.target.value)} />
      {note.data.proposed ? (
        <div className="addrow">
          <button type="button" className="btn sm pri" disabled={busy} onClick={() => void run('note_decide', { id: note.id, rev: noteRev(note), keep: true }, 'Kept. Workflow steps can read it from now on.')}>Keep it</button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => void run('note_decide', { id: note.id, rev: noteRev(note), keep: false }, 'Dropped.').then(() => go('brand'))}>No</button>
        </div>
      ) : (
        <div className="addrow">
          <button type="button" className="btn sm" disabled={busy || !dirty || text.trim().length < 3} onClick={() => void run('note_save', { id: note.id, text: text.trim(), title: title.trim() }, `Saved as v${note.rev + 1}. v${note.rev} stays in history.`)}>Save as v{note.rev + 1}</button>
          <button type="button" className="lk" disabled={busy} onClick={() => void run('note_save', { id: note.id, active: !note.data.active }, note.data.active ? 'Turned off. Steps stop reading it. It stays here and in history.' : 'Turned on. Steps read it again.')}>{note.data.active ? 'Turn off' : 'Turn on'}</button>
          {removing
            ? <><button type="button" className="lk" onClick={() => void run('note_remove', { id: note.id }, 'Removed.').then(() => go('brand'))}>Yes, remove</button><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep</button></>
            : <button type="button" className="lk" onClick={() => setRemoving(true)}>Remove</button>}
        </div>
      )}
      {!note.data.proposed && (
        <>
          <Head>Filed under</Head>
          <select className="nin" value={note.data.topic} aria-label="Filed under" disabled={busy} onChange={(e) => void run('note_save', { id: note.id, topic: e.target.value }, 'Moved.')}>
            {TOPIC_HOME.map(([t, name]) => <option key={t} value={t}>{name}</option>)}
          </select>
        </>
      )}
    </>
  );
}

function PeerBody({ peer, workspace }: { peer: Doc<'peer'>; workspace: Doc<'workspace'> }) {
  const d = peer.data;
  const [name, setName] = useState(d.name);
  const [summary, setSummary] = useState(d.summary);
  const [removing, setRemoving] = useState(false);
  const task = useTask(workspace.id, 'brand');
  useEffect(() => { setName(d.name); setSummary(d.summary); }, [peer.id, peer.rev]);
  const dirty = name.trim() !== d.name || summary.trim() !== d.summary;
  const save = (patch: Partial<Data<'peer'>>, said: string) => op('peer_save', { id: peer.id, peer: patch }, workspace.id).then(() => toast(said)).catch(failed);
  const who = [d.platform ? PLATFORM_LABEL[d.platform] : '', d.handle !== d.name ? d.handle : '', d.audience !== null ? `${compact(d.audience)} followers` : '', d.perWeek !== null ? `${d.perWeek} posts a week` : ''].filter(Boolean).join(' · ');
  return (
    <>
      <input className="nin dr-t" value={name} maxLength={120} aria-label="Name" onChange={(e) => setName(e.target.value)} />
      {who && <p className="mono" style={{ marginTop: 6 }}>{who}</p>}
      <textarea className="nin" style={{ marginTop: 8 }} value={summary} maxLength={1500} placeholder="What they do and what works for them" aria-label="Summary" onChange={(e) => setSummary(e.target.value)} />
      {d.worksForThem.length > 0 && <p className="dr-say">{d.worksForThem.map((w) => `Works: ${w}`).join('\n')}</p>}
      {d.style && <p className="dr-say">Style: {d.style}</p>}
      {d.fit && <p className="dr-say">Why them: {d.fit}</p>}
      <div className="addrow">
        <button type="button" className="btn sm" disabled={!dirty || !name.trim()} onClick={() => void save({ name: name.trim(), summary: summary.trim() }, `Saved as v${peer.rev + 1}. v${peer.rev} stays in history.`)}>Save as v{peer.rev + 1}</button>
        {d.kind === 'creator' && <button type="button" className={`btn sm${d.inUse ? '' : ' pri'}`} aria-pressed={d.inUse} onClick={() => void save({ inUse: !d.inUse }, d.inUse ? 'No longer borrowed from.' : 'In use for structure and pacing. Never footage or words.')}>{d.inUse ? 'Stop borrowing' : 'Use as inspiration'}</button>}
        <button type="button" className="lk" onClick={() => void save({ active: !d.active }, d.active ? 'Turned off. Steps stop reading it. It stays here and in history.' : 'Turned on. Steps read it again.')}>{d.active ? 'Turn off' : 'Turn on'}</button>
      </div>
      <div className="addrow">
        <button type="button" className="btn sm" disabled={!task.ready || task.busy} title="Runs the workflow Read a peer's posts" onClick={() => void task.run(readPeer(peer))}><Icon svg={W.workflows} />Read their posts</button>
        {removing
          ? <><button type="button" className="lk" onClick={() => op('peer_remove', { id: peer.id }, workspace.id).then(() => { toast('Removed. Research never reads, cites or adds them again.'); go('brand'); }).catch(failed)}>Yes, never cite them</button><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep</button></>
          : <button type="button" className="lk" onClick={() => setRemoving(true)}>Remove and never cite</button>}
      </div>
    </>
  );
}

function RecipeBody({ recipe, workspace }: { recipe: Doc<'recipe'>; workspace: Doc<'workspace'> }) {
  const d = recipe.data;
  const [name, setName] = useState(d.name);
  const [summary, setSummary] = useState(d.summary);
  useEffect(() => { setName(d.name); setSummary(d.summary); }, [recipe.id, recipe.rev]);
  const dirty = name.trim() !== d.name || summary.trim() !== d.summary;
  const save = (patch: Record<string, unknown>, said: string) => op('recipe_save', { id: recipe.id, format: patch }, workspace.id).then(() => toast(said)).catch(failed);
  return (
    <>
      <input className="nin dr-t" value={name} maxLength={160} aria-label="Name" onChange={(e) => setName(e.target.value)} />
      <p className="mono" style={{ marginTop: 6 }}>{FORMAT_LABEL[d.format]} for {PLATFORM_LABEL[d.platform]}, learned from {d.captureIds.length} real posts</p>
      <textarea className="nin" style={{ marginTop: 8 }} value={summary} maxLength={1000} aria-label="Summary" onChange={(e) => setSummary(e.target.value)} />
      <p className="dr-say">{d.skeleton.map((s) => `${s.when}: ${s.what}`).join('\n')}</p>
      <div className="addrow">
        <button type="button" className="btn sm" disabled={!dirty || !name.trim() || !summary.trim()} onClick={() => void save({ name: name.trim(), summary: summary.trim() }, `Saved as v${recipe.rev + 1}. v${recipe.rev} stays in history.`)}>Save as v{recipe.rev + 1}</button>
        <button type="button" className="btn sm" onClick={() => go('research', recipe.id)}>Open the format</button>
        <button type="button" className="lk" onClick={() => void save({ active: !d.active }, d.active ? 'Turned off. Steps stop reading it. It stays here and in history.' : 'Turned on. Steps read it again.')}>{d.active ? 'Turn off' : 'Turn on'}</button>
      </div>
    </>
  );
}

function AssetBody({ item, workspace }: { item: Doc<'libraryItem'>; workspace: Doc<'workspace'> }) {
  const d = item.data;
  const [name, setName] = useState(d.name);
  const [description, setDescription] = useState(d.description);
  useEffect(() => { setName(d.name); setDescription(d.description); }, [item.id, item.rev]);
  const dirty = name.trim() !== d.name || description.trim() !== d.description || !d.named;
  const save = () => op('library_save', { id: item.id, item: { name: name.trim(), description: description.trim(), named: true } }, workspace.id)
    .then(() => toast(d.named ? `Saved as v${item.rev + 1}. v${item.rev} stays in history.` : 'Named. Steps and prompts can call it now.')).catch(failed);
  return (
    <>
      <input className="nin dr-t" value={name} maxLength={160} aria-label="Name" onChange={(e) => setName(e.target.value)} />
      <p className="mono" style={{ marginTop: 4 }}>The name is yours. Steps and prompts call this asset by its name.</p>
      <textarea className="nin" style={{ marginTop: 8 }} value={description} maxLength={4000} placeholder="What it is, in a few words" aria-label="Notes" onChange={(e) => setDescription(e.target.value)} />
      {d.promptText && <p className="dr-say">In every prompt: {d.promptText}</p>}
      <p className="mono" style={{ marginTop: 6 }}>{d.media.length} {d.media.length === 1 ? 'picture' : 'pictures'}. {d.approved ? 'Approved: steps can make from it.' : 'A draft: approve it on its sheet before steps make from it.'}</p>
      <div className="addrow">
        <button type="button" className={`btn sm${d.named ? '' : ' pri'}`} disabled={!dirty || !name.trim()} onClick={() => void save()}>{d.named ? `Save as v${item.rev + 1}` : 'Use this name'}</button>
        <button type="button" className="btn sm" onClick={() => go('library', item.id)}>Open the sheet</button>
      </div>
    </>
  );
}

function LookBody({ workspace }: { workspace: Doc<'workspace'> }) {
  const [look, setLook] = useState(workspace.data.look);
  useEffect(() => setLook(workspace.data.look), [workspace.rev]);
  const dirty = JSON.stringify(look) !== JSON.stringify(workspace.data.look);
  const color = (i: number, patch: Partial<{ name: string; hex: string }>) => setLook({ ...look, palette: look.palette.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const clean = { ...look, palette: look.palette.filter((c) => /^#[0-9a-f]{3,8}$/i.test(c.hex.trim())).map((c) => ({ name: c.name.trim(), hex: c.hex.trim() })) };
  return (
    <>
      <h3>Colors and type</h3>
      <Head>Colors</Head>
      <div className="palette">
        {look.palette.map((c, i) => (
          <div key={i}>
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#000000'} aria-label="Pick the color" onChange={(e) => color(i, { hex: e.target.value })} />
            <input className="nin" value={c.name} maxLength={60} placeholder="Name, such as Forest" aria-label="Color name" onChange={(e) => color(i, { name: e.target.value })} />
            <input className="nin" value={c.hex} maxLength={9} placeholder="#2F4A3A" aria-label="Hex value" onChange={(e) => color(i, { hex: e.target.value })} />
            <button type="button" className="lk" onClick={() => setLook({ ...look, palette: look.palette.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        ))}
        {look.palette.length < 12 && <button type="button" className="lk" style={{ alignSelf: 'flex-start' }} onClick={() => setLook({ ...look, palette: [...look.palette, { name: '', hex: '#888888' }] })}>Add a color</button>}
      </div>
      <Head>Type</Head>
      <input className="nin" value={look.type} maxLength={300} placeholder="The typefaces, such as Söhne for headlines" aria-label="Type" onChange={(e) => setLook({ ...look, type: e.target.value })} />
      <Head>The look in words</Head>
      <textarea className="nin" value={look.notes} maxLength={1500} placeholder="One window, warm surfaces, no flourishes" aria-label="The look in words" onChange={(e) => setLook({ ...look, notes: e.target.value })} />
      <div className="addrow">
        <button type="button" className="btn sm" disabled={!dirty} onClick={() => op('workspace_update', { id: workspace.id, patch: { look: clean } }, workspace.id).then(() => toast(`Saved as v${workspace.rev + 1}. The one before stays in history.`)).catch(failed)}>Save as v{workspace.rev + 1}</button>
      </div>
    </>
  );
}

const TYPE_CHOICES = FORMATS.filter((f) => f !== 'tandem' && f !== 'campaign');

function TypesBody({ workspace }: { workspace: Doc<'workspace'> }) {
  const [types, setTypes] = useState(workspace.data.postTypes);
  const [asks, setAsks] = useState(workspace.data.typeAsks);
  useEffect(() => { setTypes(workspace.data.postTypes); setAsks(workspace.data.typeAsks); }, [workspace.rev]);
  const dirty = JSON.stringify([types, asks]) !== JSON.stringify([workspace.data.postTypes, workspace.data.typeAsks]);
  const ask = (t: string, patch: Partial<{ note: string; count: number }>) => setAsks({ ...asks, [t]: { ...(asks[t] ?? { note: '', count: 1 }), ...patch } });
  return (
    <>
      <h3>Content types wanted</h3>
      <p className="dr-say">The kinds of posts ideas are pitched for. Pick none and research pitches whatever fits the accounts and strategy.</p>
      <div className="afil" style={{ marginTop: 10 }}>
        {TYPE_CHOICES.map((t) => <button type="button" key={t} className={types.includes(t) ? 'on' : ''} aria-pressed={types.includes(t)} onClick={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t].slice(0, 12))}>{FORMAT_LABEL[t]}</button>)}
      </div>
      {types.map((t) => (
        <div key={t}>
          <Head>{FORMAT_LABEL[t]}</Head>
          <div className="rnrow">
            <select className="nin" style={{ width: 110 }} value={asks[t]?.count ?? 1} aria-label={`How many ${FORMAT_LABEL[t]} ideas a run`} onChange={(e) => ask(t, { count: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} a run</option>)}</select>
            <input className="nin" value={asks[t]?.note ?? ''} maxLength={300} placeholder="What you want from it (optional)" aria-label={`What you want from ${FORMAT_LABEL[t]}`} onChange={(e) => ask(t, { note: e.target.value })} />
          </div>
        </div>
      ))}
      <div className="addrow">
        <button type="button" className="btn sm" disabled={!dirty} onClick={() => op('workspace_update', { id: workspace.id, patch: { postTypes: types, typeAsks: Object.fromEntries(Object.entries(asks).filter(([t]) => types.includes(t as never))) } }, workspace.id).then(() => toast('Saved. The one before stays in history.')).catch(failed)}>Save as v{workspace.rev + 1}</button>
      </div>
    </>
  );
}

function PrefsBody({ workspace }: { workspace: Doc<'workspace'> }) {
  const [budget, setBudget] = useState(workspace.data.budget);
  const [scheduling, setScheduling] = useState(workspace.data.scheduling);
  useEffect(() => { setBudget(workspace.data.budget); setScheduling(workspace.data.scheduling); }, [workspace.rev]);
  const checkers = useCheckers();
  const dirty = JSON.stringify([budget, scheduling]) !== JSON.stringify([workspace.data.budget, workspace.data.scheduling]);
  return (
    <>
      <h3>Spending and scheduling</h3>
      <p className="dr-say">Every paid picture, clip or sound is priced first and waits for your yes. A monthly limit stops anything that would pass it.</p>
      <Head>Monthly limit, 0 is none</Head>
      <div className="rnrow">
        <input className="nin" type="number" min={0} value={budget.monthlyLimit} aria-label="Monthly limit" onChange={(e) => setBudget({ ...budget, monthlyLimit: Math.max(0, Number(e.target.value) || 0) })} />
        <input className="nin" value={budget.unit} maxLength={20} aria-label="Counted in" onChange={(e) => setBudget({ ...budget, unit: e.target.value })} />
      </div>
      <Head>Scheduling</Head>
      <select className="nin" value={scheduling} aria-label="Scheduling" onChange={(e) => setScheduling(e.target.value as typeof scheduling)}>
        <option value="agent">Agents propose a schedule, you approve it</option>
        <option value="ask">Agents ask before scheduling anything</option>
      </select>
      <div className="addrow">
        <button type="button" className="btn sm" disabled={!dirty || !budget.unit.trim()} onClick={() => op('workspace_update', { id: workspace.id, patch: { budget, scheduling } }, workspace.id).then(() => toast('Saved. The one before stays in history.')).catch(failed)}>Save as v{workspace.rev + 1}</button>
      </div>
      <Head>Who checks finished work</Head>
      <p className="dr-say">{checkers.length > 1 ? 'A check can be done by the agent that made the work, in a fresh thread that has seen none of the making, or by another agent you pick here. Nothing goes to a second agent unless you pick one. Saved as soon as you choose.' : 'The agent that made the work checks it, in a fresh thread that has seen none of the making. With a second agent connected you can choose here.'}</p>
      <CheckChoice workspace={workspace} />
    </>
  );
}

function NeverBody({ workspace }: { workspace: Doc<'workspace'> }) {
  const dropped = workspace.data.droppedPeers;
  const allow = (i: number) => op('workspace_update', { id: workspace.id, patch: { droppedPeers: dropped.filter((_, j) => j !== i) } }, workspace.id).then(() => toast('Allowed again. Research may find them.')).catch(failed);
  return (
    <>
      <h3>Never cite</h3>
      <p className="dr-say">Competitors and creators you removed. Research never reads, cites or adds them again.</p>
      <ul className="uses" style={{ marginTop: 10 }}>
        {dropped.map((p, i) => <li key={`${p.name}${i}`} style={{ cursor: 'default' }}><b>{p.name}</b><span>{p.platform ? PLATFORM_LABEL[p.platform] : ''}</span><button type="button" className="lk" style={{ marginLeft: 'auto' }} onClick={() => void allow(i)}>Allow again</button></li>)}
        {!dropped.length && <li style={{ cursor: 'default' }}>Nobody has been removed.</li>}
      </ul>
    </>
  );
}

const PART_BODY: Record<string, (p: { workspace: Doc<'workspace'> }) => ReactNode> = { look: LookBody, types: TypesBody, preferences: PrefsBody, 'never-cite': NeverBody };
const PART_TAG: Record<string, string> = { basics: 'Basics', look: 'Palette', types: 'Types wanted', preferences: 'Preferences', 'never-cite': 'Removed' };

export function Drawer({ workspace, target, onClose }: { workspace: Doc<'workspace'>; target: string; onClose: () => void }) {
  const found = useStudio((s) => s.docs.get(target));
  const flows = useDocs('workflow', workspace.id);
  const part = target.startsWith('part-') ? target.slice(5) : '';
  const doc: Doc | undefined = part ? workspace : found && found.workspaceId === workspace.id ? found : undefined;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement).closest?.('.fly')) onClose(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  if (!doc || (part && !WORKSPACE_FIELDS[part])) return null;
  const key = part || keyOf(doc);
  const kind = knowledge(key);
  const fields = part ? WORKSPACE_FIELDS[part] : undefined;
  const origin = part
    ? (fields!.map((f) => workspace.data.origins[f]).filter(Boolean).sort((a, b) => (b!.at ?? '').localeCompare(a!.at ?? ''))[0] ?? { by: 'you' as const, how: 'typed' as const, at: workspace.createdAt })
    : originOf(doc);
  const from = originWords(origin);
  const used = usedBy(key, workflowsFor(flows, workspace.id));
  const tag = part ? PART_TAG[part]!
    : doc.kind === 'note' ? ((doc as Doc<'note'>).data.topic === 'voice' ? VOICE_KIND_LABEL[(doc as Doc<'note'>).data.voiceKind] : TOPIC_HOME.find(([t]) => t === (doc as Doc<'note'>).data.topic)![1].replace(/^General notes: a?\s*/, '').replace(/^./, (c) => c.toUpperCase()))
    : doc.kind === 'peer' ? ((doc as Doc<'peer'>).data.kind === 'creator' ? 'Creator' : 'Competitor')
    : doc.kind === 'libraryItem' ? LIBRARY_LABEL[(doc as Doc<'libraryItem'>).data.kind]
    : ({ recipe: 'Format', capture: 'Source', account: 'Account', strategy: 'Strategy', concept: 'Turned down' } as Record<string, string>)[doc.kind] ?? 'Item';
  const Part = part ? PART_BODY[part] : undefined;
  return (
    <aside className="w-drawer" aria-label={`${tag}, opened`}>
      <div className="w-dr-h">
        <span className="tag">{tag}</span><span className="mono">v{doc.rev}</span>
        <button type="button" className="w-x" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button>
      </div>
      <div className="w-dr-b" key={target}>
        {part === 'basics' && <><h3>Basics</h3><p className="dr-say">The name, website, address, phone and what it sells. Change them on the page. Every change is kept here.</p></>}
        {Part && <Part workspace={workspace} />}
        {doc.kind === 'note' && <NoteBody note={doc as Doc<'note'>} workspace={workspace} />}
        {doc.kind === 'peer' && <PeerBody peer={doc as Doc<'peer'>} workspace={workspace} />}
        {doc.kind === 'recipe' && <RecipeBody recipe={doc as Doc<'recipe'>} workspace={workspace} />}
        {doc.kind === 'libraryItem' && <AssetBody item={doc as Doc<'libraryItem'>} workspace={workspace} />}
        {doc.kind === 'account' && (
          <>
            <AccountForm key={doc.rev} workspace={workspace} account={doc as Doc<'account'>} onDone={() => {}} />
            <OwnPosts workspace={workspace} account={doc as Doc<'account'>} />
            <div className="addrow"><button type="button" className="lk" onClick={() => op('account_remove', { id: doc.id }, workspace.id).then(() => { toast('Removed. Its history stays restorable.'); go('brand'); }).catch(failed)}>Remove this account</button></div>
          </>
        )}
        {doc.kind === 'capture' && (
          <>
            <h3>{(doc as Doc<'capture'>).data.title || (doc as Doc<'capture'>).data.url}</h3>
            <p className="dr-say">{[(doc as Doc<'capture'>).data.account, (doc as Doc<'capture'>).data.analysis?.whyItWorks ?? (doc as Doc<'capture'>).data.analysis?.hook ?? ''].filter(Boolean).join('. ') || 'Read, not broken down yet.'}</p>
            <div className="addrow"><button type="button" className="btn sm" onClick={() => go('research', doc.id)}>Open the breakdown</button></div>
          </>
        )}
        {doc.kind === 'strategy' && (
          <>
            <h3>{(doc as Doc<'strategy'>).data.goal}</h3>
            <p className="dr-say">{(doc as Doc<'strategy'>).data.pillars.map((p) => `${p.name} ${p.share}%`).join('. ')}</p>
            <p className="mono" style={{ marginTop: 8 }}>{(doc as Doc<'strategy'>).data.locked ? 'Locked. Only you change it, on the page.' : 'A draft. Lock it on the page.'}</p>
          </>
        )}
        {doc.kind === 'concept' && (
          <>
            <h3>{(doc as Doc<'concept'>).data.title}</h3>
            <p className="dr-say">Turned down: {(doc as Doc<'concept'>).data.rejectReason}</p>
            <div className="addrow"><button type="button" className="btn sm" onClick={() => go('backlog', doc.id)}>Open the idea</button></div>
          </>
        )}
        <Head>Where it came from</Head>
        <div className="w-from"><Icon svg={ORIGIN_ICON[from.icon]} /><div>{from.line}<small>{[origin.at ? dayOf(origin.at) : '', from.detail].filter(Boolean).join('. ')}</small></div></div>
        <Head>Used by<button type="button" className="lk" onClick={() => go('workflows')}>All workflows</button></Head>
        <ul className="uses">
          {used.map((u) => <li key={`${u.workflow}/${u.stepId}`} onClick={() => go('workflow', u.workflow)}><Icon svg={W.workflows} /><b>{u.workflowTitle}</b><span>{u.stepTitle}</span></li>)}
          {!used.length && <li style={{ cursor: 'default' }}>No step reads {kind ? kind.name.toLowerCase() : 'this'} yet.</li>}
        </ul>
        <Head>History</Head>
        <History doc={doc} fields={fields} locked={doc.kind === 'strategy' && (doc as Doc<'strategy'>).data.locked ? 'A locked strategy changes only when you apply a change.' : doc.kind === 'capture' || doc.kind === 'concept' ? 'A record of what was read or decided.' : undefined} />
      </div>
    </aside>
  );
}
