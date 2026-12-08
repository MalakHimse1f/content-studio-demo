// New workflow from a prompt. The person says what they want made and shows it: files, links, the brand knowledge
// to use and a workflow to start from. The default workflow "Draft a workflow from a prompt" studies what was
// shown and drafts the steps. The draft shows on the right, each step marked same, changed or new, and nothing
// is in force until the person saves it.
import { useMemo, useRef, useState, type FormEvent } from 'react';

import type { Doc, Step } from '@studio/shared/domain';
import { knowledge, KNOWLEDGE, readsOf } from '@studio/shared/knowledge';
import { workflowReads, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { op, upload } from '../lib/api.ts';
import { send, useChoice } from '../lib/ask.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { HeadSlot } from '../shell/HeadSlot.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { KindMark } from '../workflows/Flow.tsx';
import { Chips } from '../workflows/Know.tsx';
import { KINDS } from '../workflows/layout.ts';
import { changedFields, joined, proposalView } from '../workflows/proposal.ts';
import { keyFor, SHELF_NAME } from '../workflows/shelf.ts';

const LINKS = /https?:\/\/[^\s<>"]+/g;
const SHELVES = ['making', 'research', 'upkeep'] as const;
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The kinds of brand knowledge the person's words point at: a kind is suggested when they name it or what it holds. */
export function suggestedKnowledge(words: string, start: string[]): string[] {
  const said = words.toLowerCase();
  const hints: Record<string, RegExp> = {
    voice: /\bvoice|sound like|tone|our words|wording\b/, look: /\blook|colou?rs?|logo|fonts?|visual|brand kit\b/, assets: /\bproducts?|sheets?|photos? of|our (beans|gear|shop|people)|characters?\b/,
    creators: /\bcreators?|influencers?|like @|posts? like|videos? like\b/, competitors: /\bcompetitors?|rivals?\b/, formats: /\bformats?|hook|structure|series|template\b/,
    strategy: /\bstrategy|pillars?|goal|cadence\b/, accounts: /\baccounts?|tiktok|instagram|linkedin|youtube|x\.com\b/, sources: /\bsources?|examples?|posts? we read\b/,
    notes: /\bnotes?|preferences?|always|never\b/, lessons: /\blessons?|learned|what worked\b/,
  };
  const hit = KNOWLEDGE.filter((k) => hints[k.key]?.test(said)).map((k) => k.key);
  return [...new Set([...start, ...hit])].filter((k) => knowledge(k));
}

export function NewWorkflow({ workspace }: { workspace: Doc<'workspace'> }) {
  const docs = useDocs('workflow', workspace.id);
  const all = workflowsFor(docs, workspace.id);
  const drafts = docs.filter((d) => d.workspaceId === workspace.id && d.data.draft).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const runs = useDocs('workflowRun', workspace.id).filter((r) => r.workspaceId === workspace.id && r.data.workflowKey === 'draft-workflow').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [choice, setChoice] = useChoice(workspace.id, 'workflows');
  const [wanted, setWanted] = useState('');
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<Array<{ id: string; name: string; mime: string }>>([]);
  const [adding, setAdding] = useState(0);
  const [from, setFrom] = useState(all.some((w) => w.key === 'short-video') ? 'short-video' : '');
  const [shelf, setShelf] = useState<(typeof SHELVES)[number]>('making');
  const [picked, setPicked] = useState<string[] | null>(null);
  const [addK, setAddK] = useState<HTMLElement | null>(null);
  const [sending, setSending] = useState(false);
  const [shown, setShown] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const start = all.find((w) => w.key === from);
  const links = [...new Set(link.match(LINKS) ?? [])].slice(0, 5);
  // Suggested from their words and from what the starting workflow reads, until they change the list themselves.
  const suggested = useMemo(() => suggestedKnowledge(wanted, start ? workflowReads(start).slice(0, 4) : []), [wanted, from]);
  const reads = picked ?? suggested;
  const draft = drafts.find((d) => d.data.key === shown) ?? drafts[0];
  const run = runs[0];
  const working = run && (run.data.status === 'running' || run.data.status === 'waiting') ? run : null;
  const ready = wanted.trim().length >= 10 && adding === 0 && Boolean(choice.provider) && !working;

  const add = (list: FileList | null) => {
    for (const f of [...(list ?? [])].slice(0, 6 - files.length)) {
      setAdding((n) => n + 1);
      upload(f)
        .then((m) => (m.mime.startsWith('image/') || m.mime.startsWith('video/') ? setFiles((now) => [...now, m]) : Promise.reject(new Error(`${f.name} is not a picture or a video.`))))
        .catch(failed)
        .finally(() => setAdding((n) => n - 1));
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    const taken = [...all.map((w) => w.key), ...docs.map((d) => d.data.key)];
    const draftKey = keyFor(wanted.trim().split(/\s+/).slice(0, 6).join(' '), taken);
    const inputs = {
      brand: workspace.data.name, wanted: wanted.trim(), links: joined(links), files: files.length, oneFile: files.length === 1,
      knowledge: joined(reads.map((k) => knowledge(k)!.call)), kinds: KNOWLEDGE.map((k) => `${k.key} (${k.name})`).join(', '),
      from: start?.key ?? '', making: (start?.shelf ?? shelf) === 'making', draftKey, shelf: start?.shelf ?? shelf,
    };
    send(workspace.id, 'workflows', choice, { label: 'Draft a workflow', text: wanted.trim(), workflow: { key: 'draft-workflow', inputs }, attachments: files.map((f) => f.id) })
      .then(() => setShown(draftKey))
      .catch(failed)
      .finally(() => setSending(false));
  };

  return (
    <div className="bw fill newp">
      <HeadSlot><button type="button" className="btn sm" onClick={() => go('workflow', 'draft-workflow')}><Icon svg={W.workflows} />See how drafting works</button></HeadSlot>
      <form className="newf" onSubmit={submit}>
        <h1>New workflow from a prompt</h1>
        <p className="w-sub">Say what you want made and show it. An agent studies what you attach and drafts the steps. Nothing is saved until you say so.</p>
        <label className="w-field"><span>What should this workflow make?</span>
          <textarea className="nin" rows={4} value={wanted} maxLength={1200} onChange={(e) => setWanted(e.target.value)} placeholder="e.g. Short videos that count two mistakes, each with its cause and fix, top-down close-ups, under 40 seconds" autoFocus /></label>
        <div className="w-field"><span>Show it<em>videos, pictures, links</em></span>
          <div className="w-files">
            {files.map((m) => (
              <div key={m.id} className={`w-file${m.mime.startsWith('image/') ? ' img' : ''}`}>
                <i>{m.mime.startsWith('image/') ? <img src={`/media/${m.id}`} alt="" /> : <Icon svg={W.film} />}</i><small title={m.name}>{m.name}</small>
                <button type="button" className="w-file-x" aria-label={`Remove ${m.name}`} onClick={() => setFiles(files.filter((f) => f.id !== m.id))}><Icon svg={W.x} /></button>
              </div>
            ))}
            {adding > 0 && <div className="w-file"><i className="loading" aria-label="Adding a file" /></div>}
            {files.length < 6 && <button type="button" className="w-file add" disabled={adding > 0} onClick={() => file.current?.click()}><i><Icon svg={W.plus} /></i><small>Add a file</small></button>}
            <input ref={file} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          </div>
          <textarea className="nin" rows={2} aria-label="Links" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste links to posts or videos, one per line" />
          {links.length > 0 && <span className="mono">{counted(links.length, 'link')} to read</span>}
        </div>
        <div className="w-field"><span>Brand knowledge to use<em>{picked ? 'your pick' : 'suggested from your words'}</em></span>
          <div className="kcs">
            <Chips workspace={workspace} brand={reads} onRemove={(_kind, key) => setPicked(reads.filter((k) => k !== key))} empty="None picked. The agent still reads the brand basics." />
            <button type="button" className="w-kc add" onClick={(e) => setAddK(e.currentTarget)}><Icon svg={W.plus} />Add</button>
          </div>
        </div>
        <div className="w-field"><span>Start from</span>
          <Combobox label="Start from" value={from} onChange={setFrom} choices={[{ value: '', label: 'A blank workflow' }, ...all.filter((w) => w.key !== 'draft-workflow').map((w) => ({ value: w.key, label: `${w.title} (${SHELF_NAME[w.shelf]}, ${counted(w.steps.length, 'step')}${w.yours ? ', yours' : ''})` }))]} />
        </div>
        {!start && <div className="w-field"><span>Shelf</span><Combobox label="Shelf" value={shelf} onChange={(v) => setShelf((v || 'making') as typeof shelf)} choices={SHELVES.map((k) => ({ value: k, label: SHELF_NAME[k] }))} /></div>}
        <div className="w-field"><span>Who drafts it</span><AgentPicker choice={choice} onChange={setChoice} /></div>
        {!choice.provider && <p className="mono">Connect an agent under Settings first.</p>}
        <div className="addrow">
          <span className="mono">{wanted.trim().length < 10 ? 'Say what it should make first.' : 'It runs as a workflow you can read and change.'}</span>
          <button className="btn pri" disabled={!ready || sending}><Icon svg={W.spark} />{working ? 'Drafting' : draft ? 'Draft it again' : 'Draft the workflow'}</button>
        </div>
      </form>
      <div className="newv">
        {working ? (
          <div className="w-empty"><div><i className="bar-load" role="status" aria-label="Drafting" /><b>The agent is drafting</b>It studies what you showed, then drafts the steps.<br /><button type="button" className="lk" onClick={() => go('run', working.id)}>Watch the run</button></div></div>
        ) : draft ? (
          <DraftView key={`${draft.id}:${draft.rev}`} workspace={workspace} draft={draft} all={all} others={drafts.filter((d) => d.id !== draft.id)} onShow={setShown} />
        ) : (
          <div className="w-empty"><div><b>The draft shows here</b>The steps, what each one reads from Brand,<br />and what the agent learned from your examples.
            {run && run.data.status !== 'done' && <><br /><button type="button" className="lk" onClick={() => go('run', run.id)}>The last run ended without a draft. See what happened</button></>}</div></div>
        )}
      </div>
      {addK && (
        <Pop anchor={addK} title="Brand knowledge" sub="What the drafting agent reads before it drafts." onClose={() => setAddK(null)} width={340}>
          <div className="bw kpop"><ul className="pick tall">{KNOWLEDGE.filter((k) => !reads.includes(k.key)).map((k, i) => (
            <li key={k.key}><button type="button" data-first={i === 0 || undefined} onClick={() => { setPicked([...reads, k.key]); setAddK(null); }}>{k.name}<small>{k.says}</small></button></li>
          ))}</ul></div>
        </Pop>
      )}
    </div>
  );
}

const MARK: Record<string, string> = { added: 'New', changed: 'Changed', moved: 'Moved' };

/** A draft: what the agent took from what was shown, and its steps against the workflow it started from. */
function DraftView({ workspace, draft, all, others, onShow }: { workspace: Doc<'workspace'>; draft: Doc<'workflow'>; all: WorkflowInForce[]; others: Doc<'workflow'>[]; onShow: (key: string) => void }) {
  const source = draft.data.from ? all.find((w) => w.key === draft.data.from!.key) : undefined;
  const marked = (source ? proposalView(source.steps, draft.data.steps) : draft.data.steps.map((step: Step) => ({ step, mark: 'added' as const, was: undefined as Step | undefined }))).filter((m) => m.mark !== 'removed');
  const removed = source ? source.steps.filter((s) => !draft.data.steps.some((d) => d.id === s.id)) : [];
  const [keep, setKeep] = useState(draft.data.learned.length > 0);
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const count = (mark: string) => marked.filter((m) => m.mark === mark).length;
  const summary = source
    ? [count('changed') && `${counted(count('changed'), 'step')} changed`, count('added') && `${count('added')} new`, removed.length && `${removed.length} taken out`].filter(Boolean).join(', ') || 'The same steps'
    : counted(marked.length, 'step');
  const save = () => {
    setBusy(true);
    op<{ rev: number }>('workflow_save', { workspaceId: workspace.id, key: draft.data.key, rev: draft.rev, changeNote: 'Made from a prompt' }, workspace.id)
      .then(async (saved) => {
        if (keep) await op('note_save', { workspaceId: workspace.id, topic: 'process', title: `Learned for “${draft.data.title}”`.slice(0, 80), text: draft.data.learned.join(' ').slice(0, 1500) }, workspace.id).catch(failed);
        toast(`Saved as yours, v${saved.rev}, for ${workspace.data.name} only. It shows in ${SHELF_NAME[draft.data.shelf]}.`);
        go('workflow', draft.data.key);
      })
      .catch((error) => { setBusy(false); failed(error); });
  };
  const drop = () => {
    setBusy(true);
    op('workflow_remove', { workspaceId: workspace.id, key: draft.data.key }, workspace.id).then(() => toast('Draft thrown away.')).catch(failed).finally(() => setBusy(false));
  };
  return (
    <>
      <div className="under">
        <div className="under-t"><span className="tag">Draft, not saved</span><span className="mono">{SHELF_NAME[draft.data.shelf]} · drafted {ago(draft.updatedAt)} by {draft.updatedBy}</span></div>
        <h3>{draft.data.title}</h3>
        <p className="under-p">{draft.data.purpose}{source ? ` Started from “${source.title}”.` : ''}</p>
        <h4>What the agent took from what you showed</h4>
        {draft.data.learned.length ? <ul>{draft.data.learned.map((l) => <li key={l}>{l}</li>)}</ul> : <p className="under-p">It did not say.</p>}
        {draft.data.learned.length > 0 && <label><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Also save what it learned to Brand, General notes</label>}
        <div className="w-acts">
          <button type="button" className="btn sm pri" disabled={busy} onClick={save}>Save workflow</button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => go('workflow', draft.data.key)}>Edit steps first</button>
          {dropping ? <><button type="button" className="lk" disabled={busy} onClick={drop}>Yes, throw it away</button><button type="button" className="lk" onClick={() => setDropping(false)}>Keep it</button></>
            : <button type="button" className="lk" onClick={() => setDropping(true)}>Throw away</button>}
          <span className="grow" /><span className="mono">{summary}</span>
        </div>
        {others.length > 0 && <p className="under-o">Other drafts: {others.map((d) => <button type="button" key={d.id} className="lk" onClick={() => onShow(d.data.key)}>{d.data.title}</button>)}</p>}
      </div>
      <div className="mini">
        {marked.map((m, i) => {
          const fields = m.mark === 'changed' && m.was ? changedFields(m.was, m.step) : [];
          const says = m.mark === 'same' && source ? `Same as ${source.title}.` : m.step.says;
          return (
            <div className="mini-i" key={m.step.id}>
              {i > 0 && <span className="mini-a" aria-hidden="true" />}
              <article className={`w-bcard${m.mark === 'same' ? '' : ' fresh'}`} data-drafted={m.step.id}>
                <div className="w-bk"><KindMark kind={m.step.kind} />{KINDS[m.step.kind].name}<span className="grow" />{MARK[m.mark] && <span className={`tag${m.mark === 'added' ? ' ink' : ''}`}>{source ? MARK[m.mark] : `Step ${i + 1}`}</span>}</div>
                <div className="w-bb">
                  <h3>{m.step.title}</h3>
                  <p>{says}</p>
                  {fields.length > 0 && <p className="mono">Changed: {joined(fields)}</p>}
                  {m.mark !== 'same' && m.step.instructions && <details><summary>Instructions</summary><p className="instr">{m.step.instructions}</p></details>}
                  {readsOf(m.step).length > 0 && <div className="rd"><span>Reads</span><Chips workspace={workspace} brand={readsOf(m.step)} max={4} /></div>}
                </div>
              </article>
            </div>
          );
        })}
        {removed.length > 0 && <p className="mono mini-gone">Taken out: {joined(removed.map((s) => s.title))}</p>}
      </div>
    </>
  );
}
