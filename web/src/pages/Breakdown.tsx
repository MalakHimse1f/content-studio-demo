// One go at making a new workflow with a mode. The canvas shows what the mode's agent learned from what was given.
// The person comments on any item or on the whole; the agent's questions go through the conversation. Comments are saved and wait, and
// nothing runs until they press Act. They can go round as often as they like, then ask for the draft. Nothing is a
// workflow until they save that draft.
import { useEffect, useRef, useState, type FormEvent } from 'react';

import type { Breakdown as Data, Doc, MediaInfo, Step } from '@studio/shared/domain';
import { lookStep, partsNotice, reviseStep } from '@studio/shared/modes';
import { playbooksOf, workflowsFor } from '@studio/shared/workflows';
import { op, upload } from '../lib/api.ts';
import { dayOf } from '../brand/History.tsx';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs } from '../lib/store.ts';
import { openChat } from '../agent/Chat.tsx';
import { BASIS, BreakdownCanvas, nameOf, USE } from '../modes/BreakdownCanvas.tsx';
import { DraftView } from '../modes/DraftView.tsx';
import { HeadSlot } from '../shell/HeadSlot.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { useFormats } from '../formats/use.ts';
import { KindMark } from '../workflows/Flow.tsx';
import { Chips, Told } from '../workflows/Know.tsx';
import { KINDS } from '../workflows/layout.ts';
import { stateOf, STATUS_WORD } from '../workflows/live.ts';

type Comment = Data['comments'][number];
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** What was last said back when a comment was saved, so the acknowledgement shows on it. */
const justSaved = new Map<string, { id: string; said: string }>();

export function Breakdown({ workspace, breakdownId }: { workspace: Doc<'workspace'>; breakdownId: string }) {
  const doc = useDoc('breakdown', breakdownId);
  if (!doc || doc.workspaceId !== workspace.id) {
    return <div className="doc-in"><div className="kn-none"><h3>This breakdown is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows', 'new')}>Back to New workflow</button></div></div>;
  }
  return <Open key={doc.id} workspace={workspace} doc={doc} />;
}

function Open({ workspace, doc }: { workspace: Doc<'workspace'>; doc: Doc<'breakdown'> }) {
  const b = doc.data;
  const run = useDoc('workflowRun', b.runId);
  const captures = useDocs('capture', workspace.id);
  const flowDocs = useDocs('workflow', workspace.id);
  const all = workflowsFor(flowDocs, workspace.id);
  const draft = b.draftKey ? flowDocs.find((d) => d.workspaceId === workspace.id && d.data.key === b.draftKey && d.data.draft) : undefined;
  // The workflow this became: named by its record, so it is still found after its key or its versions change.
  const savedDoc = b.outcome === 'saved' ? flowDocs.find((d) => (b.workflowId ? d.id === b.workflowId : d.workspaceId === workspace.id && d.data.key === b.draftKey && !d.data.draft)) : undefined;
  const saved = savedDoc ? { key: savedDoc.data.key, title: savedDoc.data.title } : undefined;
  // The canvas as it stood before a round, read only.
  const [asOf, setAsOf] = useState<number | null>(null);
  const earlier = b.rounds.filter((r) => r.before && r.status !== 'acting');
  const past = asOf === null ? null : earlier.find((r) => r.n === asOf)?.before ?? null;
  const shown: Doc<'breakdown'> = past ? { ...doc, data: { ...b, ...past, comments: [], parts: null } } : doc;
  // Giving the agent something it could not read: the form for it is open, for one item or for the whole.
  const [giving, setGiving] = useState(false);
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState<'feedback' | 'talk' | 'how'>('feedback');
  const [view, setView] = useState<'breakdown' | 'draft'>('breakdown');
  const [busy, setBusy] = useState(false);
  const [fold, setFold] = useState<HTMLElement | null>(null);
  const { formats } = useFormats(workspace.id);
  const [, bump] = useState(0);

  const steps = run?.data.steps ?? b.mode?.steps ?? [];
  const look = lookStep(steps);
  const revise = reviseStep(steps);
  const round = b.rounds.find((r) => r.status === 'acting');
  const running = steps.find((s) => run && stateOf(run.data, s.id).status === 'running');
  const failedStep = steps.find((s) => run && stateOf(run.data, s.id).status === 'failed' && !s.on);
  const looking = Boolean(run && look && run.data.status === 'waiting' && stateOf(run.data, look.id).status === 'waiting' && !round);
  const waiting = b.comments.filter((c) => c.state === 'pending');
  const unsent = 0;
  // The agent asks in the conversation: it opens once when there is something to answer, and the header says so.
  const asking = looking ? b.asking : 0;
  useEffect(() => {
    if (!asking) return;
    const key = `asked:${doc.id}:${b.laid}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* opens again next time */ }
    openChat();
  }, [asking, doc.id, b.laid]);
  const ended = run && (run.data.status === 'stopped' || run.data.status === 'failed');
  const target = b.items.find((i) => i.id === selected);
  useEffect(() => { if (selected && !target) setSelected(''); }, [selected, target]);
  // The draft opens when it arrives.
  useEffect(() => { if (draft) setView('draft'); }, [draft?.id]);

  const call = (name: string, input: object, said?: string) => {
    setBusy(true);
    return op<any>(name, { breakdownId: doc.id, ...input }, workspace.id).then((r) => { if (said) toast(said); return r; }).catch(failed).finally(() => setBusy(false));
  };
  const notice = partsNotice(b.parts);
  const onGive = !b.approvedAt && !b.outcome && !ended ? (itemId: string) => { setSelected(itemId); setTab('feedback'); setView('breakdown'); setGiving(true); } : undefined;
  const over = Boolean(draft) || earlier.length > 0;
  const working = round ? 'The agent is acting on what you sent'
    : running ? `${running.title}` : '';
  const toAct = waiting.length + unsent;
  const gave = waiting.filter((c) => c.gave).length;
  const actLabel = [waiting.length - gave ? counted(waiting.length - gave, 'comment') : '', gave ? `${counted(gave, 'thing')} you gave` : '', unsent ? counted(unsent, 'answer') : ''].filter(Boolean).join(' and ');

  return (
    <div className="wf-page bd-page">
      <HeadSlot>
        <span className="head-tag">{b.modeTitle} mode</span>
        {round ? <><span className="head-note">Acting on {[round.commentIds.length ? counted(round.commentIds.length, 'comment') : '', round.answers ? counted(round.answers, 'answer') : ''].filter(Boolean).join(' and ')}</span><button type="button" className="btn sm" disabled={busy} onClick={() => void call('breakdown_stop', {}, 'Stopped. Your comments are saved.')}>Stop</button></>
          : looking ? (
            <>
              <span className="head-note">{toAct ? 'Saved. Nothing runs until you press Act' : asking ? `The agent has ${counted(asking, 'question')} for you` : 'Comment on anything, or ask for the draft'}</span>
              {asking > 0 && !toAct && <button type="button" className="btn sm" onClick={openChat}>Answer in the conversation</button>}
              {revise && <button type="button" className={`btn sm${toAct ? ' pri' : ''}`} disabled={busy || !toAct} onClick={() => void call('breakdown_act', {})}><Icon svg={W.spark} />{toAct ? `Act on ${actLabel}` : 'Act on comments'}</button>}
              {b.sources.length > 0 && <button type="button" className="btn sm" disabled={busy} onClick={(e) => setFold(e.currentTarget)} title="This is a format you already have: add what was read to it as examples, and save no new one.">It is one I have</button>}
              <button type="button" className={`btn sm${toAct ? '' : ' pri'}`} disabled={busy} onClick={() => void call('breakdown_approve', {})}>Draft the format</button>
            </>
          )
          : saved ? <button type="button" className="btn sm pri" onClick={() => go(formats.some((f) => f.key === saved.key) ? 'format' : 'workflow', saved.key)}>{formats.some((f) => f.key === saved.key) ? 'Open the format' : 'Open the workflow'}</button>
          : working ? <span className="head-note">{working}</span>
          : failedStep && run ? <><span className="head-note">“{failedStep.title}” did not finish</span><button type="button" className="btn sm pri" disabled={busy} onClick={() => { setBusy(true); void op('step_run', { runId: run.id, stepId: failedStep.id }, workspace.id).catch(failed).finally(() => setBusy(false)); }}>Try again</button></>
          : null}
      </HeadSlot>
      {fold && (
        <Pop anchor={fold} title="Which format is it?" sub="The posts read here are added to it as examples. No new format is saved." onClose={() => setFold(null)} width={380}>
          <div className="bw kpop"><ul className="pick tall">{formats.filter((f) => f.active).map((f, i) => (
            <li key={f.key}><button type="button" data-first={i === 0 || undefined} onClick={() => { setFold(null); setBusy(true); op<{ formatKey: string; posts: number }>('study_fold', { breakdownId: doc.id, formatKey: f.key }, workspace.id).then((r) => { toast(`Added ${counted(r.posts, 'post')} to “${f.name}”${f.shipped ? ', in a copy of your own. The shipped one stays as it is' : ''}.`); go('format', r.formatKey); }).catch(failed).finally(() => setBusy(false)); }}>{f.name}<small>{f.shipped ? 'Shipped' : 'Yours'}. {f.works}</small></button></li>
          ))}</ul></div>
        </Pop>
      )}
      <div className="wf-stage">
        {view === 'draft' && draft ? (
          <div className="bw newp bd-draft"><div className="newv"><DraftView key={`${draft.id}:${draft.rev}`} workspace={workspace} draft={draft} all={all} others={[]} onShow={() => setView('breakdown')} /></div></div>
        ) : (
          <BreakdownCanvas key={asOf ?? 'now'} doc={shown} captures={captures} selected={past ? '' : selected} working={working} top={over ? 64 : undefined} onGive={past ? undefined : onGive}
            onSelect={(id) => { if (past) return; setSelected(id); if (id) setTab('feedback'); }} />
        )}
        {over && (
          <div className="bd-over">
            {draft && (
              <div className="seg bd-seg" role="tablist" aria-label="What to look at">
                <button type="button" role="tab" aria-selected={view === 'breakdown'} className={view === 'breakdown' ? 'on' : ''} onClick={() => setView('breakdown')}>Breakdown</button>
                <button type="button" role="tab" aria-selected={view === 'draft'} className={view === 'draft' ? 'on' : ''} onClick={() => setView('draft')}>Draft</button>
              </div>
            )}
            {earlier.length > 0 && !(draft && view === 'draft') && (
              <label className="bd-asof"><span>Showing</span>
                <select value={asOf ?? ''} onChange={(e) => { setAsOf(e.target.value ? Number(e.target.value) : null); setSelected(''); }} aria-label="Which state of the canvas to show">
                  <option value="">{b.outcome ? 'As it ended' : 'As it stands now'}</option>
                  {[...earlier].reverse().map((r) => <option key={r.n} value={r.n}>{r.n === earlier[0]!.n ? 'As first laid out' : `Before round ${r.n}`}{r.n === earlier[0]!.n ? ` (before round ${r.n})` : ''}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        {past && view === 'breakdown' ? <div className="wf-banner" role="status"><span>The canvas as it stood before round {asOf}. It is read only.</span><button type="button" className="lk" onClick={() => setAsOf(null)}>Back to how it {b.outcome ? 'ended' : 'stands'}</button></div>
          : b.outcome && view === 'breakdown' && <div className="wf-banner" role="status"><span>{b.outcome === 'saved' ? (saved ? `This is how “${saved.title}” was made. It is kept with the workflow and is read only.` : 'The draft was saved as a workflow, which has since been removed. This breakdown is kept.') : 'The draft was thrown away. This breakdown is kept.'}</span></div>}
      </div>
      <aside className="wf-side" aria-label="Feedback and how the mode works">
        <div className="bw side-in">
          <div className="side-h">
            <div className="mono">New workflow · started {ago(doc.createdAt)}<span className="grow" />{run && <button type="button" className="lk" onClick={() => go('run', run.id)}>Watch the run</button>}</div>
            <div className="seg bd-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'feedback'} className={tab === 'feedback' ? 'on' : ''} onClick={() => setTab('feedback')}>Feedback{waiting.length > 0 && <em>{waiting.length}</em>}</button>
              <button type="button" role="tab" aria-selected={tab === 'talk'} className={tab === 'talk' ? 'on' : ''} onClick={() => setTab('talk')}>Conversation{asking > 0 && <em>{asking}</em>}</button>
              <button type="button" role="tab" aria-selected={tab === 'how'} className={tab === 'how' ? 'on' : ''} onClick={() => setTab('how')}>How it works</button>
            </div>
          </div>
          <div className="side-b">
            {tab === 'feedback'
              ? <Feedback notice={notice} onGive={onGive} giving={giving} setGiving={setGiving} workspace={workspace} doc={doc} target={target} looking={looking} acting={Boolean(round)} hasRevise={Boolean(revise)} ended={Boolean(ended)} approved={Boolean(b.approvedAt)} actLabel={actLabel} unsent={unsent} onClear={() => setSelected('')} onShow={setSelected} onSaved={() => bump((n) => n + 1)} />
              : tab === 'talk' ? <Talk doc={doc} asking={asking} />
              : <How workspace={workspace} doc={doc} run={run} steps={steps} />}
          </div>
        </div>
      </aside>
    </div>
  );
}

/**
 * The conversation over this breakdown: what the person and the agent said to each other in the agent's panel. While
 * the study is open it is read from the chat; once the format is saved it is the copy kept with the record.
 */
function Talk({ doc, asking }: { doc: Doc<'breakdown'>; asking: number }) {
  const threads = useDocs('thread', doc.workspaceId ?? undefined).filter((t) => t.data.place === `breakdown:${doc.id}`).map((t) => t.id);
  const messages = useDocs('message', doc.workspaceId ?? undefined);
  const live = messages.filter((m) => threads.includes(m.data.threadId) && (m.data.role === 'agent' || (m.data.role === 'user' && !m.data.prompt)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => ({ who: m.data.role === 'user' ? 'you' as const : 'agent' as const, by: m.data.by, at: m.createdAt, text: m.data.parts.flatMap((p) => (p.type === 'text' ? p.text : [])).join('\n').trim() }))
    .filter((m) => m.text);
  const kept = doc.data.kept?.talk ?? [];
  const talk = doc.data.outcome && kept.length ? kept : live;
  const decided = doc.data.items.filter((i) => i.kind === 'question' && i.answer);
  return (
    <div className="bd-talk">
      {!doc.data.outcome && <div className="fbsum"><b>{asking ? `The agent has ${counted(asking, 'question')} for you.` : 'Questions go through the conversation.'}</b> Answer there, ask back, or go on to the draft without answering. What you decide is put on the canvas.<br /><button type="button" className="btn sm" onClick={openChat}>Open the conversation</button></div>}
      {doc.data.outcome && <p className="mono">Kept with the record of how this was made.</p>}
      {decided.length > 0 && <div className="bd-decided"><h4>What you decided</h4><ul className="plain">{decided.map((i) => <li key={i.id}><span>{i.title || i.text}</span><b>{i.answer}</b></li>)}</ul></div>}
      {talk.length ? <ol className="bd-said">{talk.map((m, i) => <li key={i} className={m.who}><small>{m.who === 'you' ? 'You' : m.by || 'Agent'} · {ago(m.at)}</small><p>{m.text}</p></li>)}</ol>
        : <p className="mono">Nothing has been said yet.</p>}
    </div>
  );
}

function Card({ workspace, doc, comment, fresh, onShow }: { workspace: Doc<'workspace'>; doc: Doc<'breakdown'>; comment: Comment; fresh?: string; onShow: (id: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const item = comment.itemId ? doc.data.items.find((i) => i.id === comment.itemId) : undefined;
  const on = item ? `On “${nameOf(item)}”` : comment.itemId ? 'On an item that was taken off' : 'On the whole breakdown';
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!editing?.trim()) return;
    void op('breakdown_comment', { breakdownId: doc.id, commentId: comment.id, text: editing.trim() }, workspace.id).then(() => setEditing(null)).catch(failed);
  };
  return (
    <div className={`cmt${fresh ? ' fresh' : ''}${comment.state === 'acting' ? ' acting' : ''}`}>
      <small>{comment.gave ? 'You gave this · ' : ''}{on} · {comment.state === 'pending' ? 'saved, waiting' : comment.state === 'acting' ? 'being acted on' : comment.outcome === 'done' ? 'done' : 'no change'}</small>
      {editing === null ? comment.text : (
        <form className="cmt-edit" onSubmit={save}>
          <textarea value={editing} maxLength={2000} autoFocus onChange={(e) => setEditing(e.target.value)} aria-label="Your comment" />
          <div className="w-row"><button className="btn sm pri" disabled={!editing.trim()}>Save</button><button type="button" className="lk" onClick={() => setEditing(null)}>Cancel</button></div>
        </form>
      )}
      {editing === null && (
        <div className="w-row">
          {item && <button type="button" className="lk" onClick={() => onShow(item.id)}>Show</button>}
          {comment.state === 'pending' && <>
            <button type="button" className="lk" onClick={() => setEditing(comment.text)}>Edit</button>
            <button type="button" className="lk" onClick={() => void op('breakdown_comment_remove', { breakdownId: doc.id, commentId: comment.id }, workspace.id).then(() => toast('Deleted.')).catch(failed)}>Delete</button>
          </>}
        </div>
      )}
      {comment.gave && editing === null && <Gave gave={comment.gave} />}
      {comment.outcomeNote && <em>{comment.outcome === 'done' ? 'Done: ' : 'No change: '}{comment.outcomeNote}</em>}
      {fresh && <div className="ack"><KindMark kind="agent" /><span>{fresh}</span></div>}
    </div>
  );
}

/** What a person gave for something that could not be read, as it is kept. */
function Gave({ gave }: { gave: NonNullable<Comment['gave']> }) {
  return (
    <div className="gave">
      {gave.media.length > 0 && <span className="bd-gave-m">{gave.media.map((m) => <a key={m} href={`/media/${m}`} target="_blank" rel="noreferrer"><img src={`/media/${m}`} alt="" onError={(e) => { (e.target as HTMLElement).replaceWith(document.createTextNode('file')); }} /></a>)}</span>}
      {gave.links.map((l) => <a key={l} className="lk" href={l} target="_blank" rel="noreferrer">{l}</a>)}
      {gave.text && <details><summary>{gave.text.length.toLocaleString()} characters you pasted</summary><pre>{gave.text}</pre></details>}
    </div>
  );
}

/** Giving the agent what it could not read: words to paste, files to attach, a link. It is saved and waits like a comment. */
function Give({ workspace, doc, target, onDone }: { workspace: Doc<'workspace'>; doc: Doc<'breakdown'>; target: Data['items'][number] | undefined; onDone: (saved?: { id: string; said: string }) => void }) {
  const [note, setNote] = useState('');
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<MediaInfo[]>([]);
  const [adding, setAdding] = useState(0);
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const unit = doc.data.parts?.unit;
  const links = link.split(/\s+/).filter((l) => /^https?:\/\//.test(l));
  // One after another, so pictures stay in the order they were picked.
  const add = (list: FileList | null) => {
    const picked = [...(list ?? [])].slice(0, 24 - files.length);
    setAdding((n) => n + picked.length);
    void picked.reduce<Promise<void>>((all, f) => all.then(() => upload(f).then((m) => (/^(image|video|text)\//.test(m.mime) ? setFiles((now) => (now.some((x) => x.id === m.id) ? now : [...now, m])) : Promise.reject(new Error(`${f.name} cannot be read here. Attach pictures, a video or a text file, or paste the words.`)))).catch(failed).finally(() => setAdding((n) => n - 1))), Promise.resolve());
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (saving || adding || (!text.trim() && !files.length && !links.length)) return;
    setSaving(true);
    op<{ id: string; said: string }>('breakdown_give', { breakdownId: doc.id, ...(target ? { itemId: target.id } : {}), note: note.trim(), text, media: files.map((f) => f.id), links }, workspace.id)
      .then((r) => onDone({ id: r.id, said: r.said })).catch(failed).finally(() => setSaving(false));
  };
  return (
    <form className="cmt-edit bd-say bd-givef" onSubmit={save} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <p className="say">Give the agent what it could not read. It studies it when you press Act, and marks what comes from it as yours.</p>
      <label>Paste the words<textarea value={text} maxLength={60000} rows={4} onChange={(e) => setText(e.target.value)} placeholder="A transcript, the text of the post, the caption, the comments" /></label>
      <div className="bd-givea">
        {files.map((m) => (
          <span key={m.id} className="bd-giveone" title={m.name}>{m.mime.startsWith('image/') ? <img src={`/media/${m.id}`} alt="" /> : <i><Icon svg={W.film} /></i>}<button type="button" aria-label={`Take ${m.name} off`} onClick={() => setFiles(files.filter((f) => f.id !== m.id))}><Icon svg={W.x} /></button></span>
        ))}
        {adding > 0 && <span className="bd-giveone"><i className="loading" aria-label="Adding a file" /></span>}
        <button type="button" className="btn sm" disabled={adding > 0 || files.length >= 24} onClick={() => file.current?.click()}><Icon svg={W.plus} />{files.length ? 'Attach more' : unit ? `Attach the ${unit}s or other files` : 'Attach screenshots or files'}</button>
        <input ref={file} type="file" accept="image/*,video/*,text/*,.txt,.srt,.vtt,.md,.csv" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </div>
      {files.length > 1 && <span className="mono">{counted(files.length, 'file')}, in this order.</span>}
      <label>Or a link where it can be read<input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></label>
      <label>A note about it<input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Optional. What this is, or what to do with it." /></label>
      <div className="w-row"><button className="btn sm pri" disabled={saving || adding > 0 || (!text.trim() && !files.length && !links.length)}>Save it</button><button type="button" className="lk" onClick={() => onDone()}>Just comment instead</button><span className="mono">Nothing runs until you press Act.</span></div>
    </form>
  );
}

type FeedbackProps = {
  workspace: Doc<'workspace'>; doc: Doc<'breakdown'>; target: Data['items'][number] | undefined; looking: boolean; acting: boolean; hasRevise: boolean; ended: boolean; approved: boolean;
  actLabel: string; unsent: number; onClear: () => void; onShow: (id: string) => void; onSaved: () => void;
  notice: ReturnType<typeof partsNotice>; onGive: ((itemId: string) => void) | undefined; giving: boolean; setGiving: (on: boolean) => void;
};

function Feedback({ workspace, doc, target, looking, acting, hasRevise, ended, approved, actLabel, unsent, onClear, onShow, onSaved, notice, onGive, giving, setGiving }: FeedbackProps) {
  const b = doc.data;
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const waiting = b.comments.filter((c) => c.state === 'pending');
  const now = b.comments.filter((c) => c.state === 'acting');
  const rounds = [...b.rounds].filter((r) => r.status !== 'acting').reverse();
  const said = justSaved.get(doc.id);
  const fresh = said && waiting.some((c) => c.id === said.id) ? said : undefined;
  const can = !approved && !ended;
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    op<{ id: string; said: string }>('breakdown_comment', { breakdownId: doc.id, text: text.trim(), ...(target ? { itemId: target.id } : {}) }, workspace.id)
      .then((r) => { justSaved.set(doc.id, { id: r.id, said: r.said }); setText(''); onSaved(); })
      .catch(failed).finally(() => setSaving(false));
  };
  const n = waiting.length;
  return (
    <>
      {notice && (
        <div className="fbsum warn" role="alert">
          <b>{notice.title}.</b> {notice.text}
          {onGive ? <div className="w-row"><button type="button" className="btn sm pri" onClick={() => onGive('')}>Attach the {b.parts!.unit}s</button><span className="mono">They wait until you press Act.</span></div>
            : !b.outcome && <div className="mono">You asked for the draft already. To study all of it, start again from New workflow.</div>}
        </div>
      )}
      {acting ? <div className="fbsum"><b>Working on {now.length ? `${counted(now.length, 'thing')} together` : 'your answers'}.</b> The agent corrects the canvas and says what happened to each one. A comment you save now waits for the next round.</div>
        : n || unsent ? <div className="fbsum"><b>{actLabel} saved.</b> Nothing has started. Add more, on any item. When all your feedback is in, press <b>Act on {actLabel}</b> at the top right{hasRevise ? '' : ' (this mode has no step for comments, so they go with the draft)'}.</div>
        : b.outcome ? <div className="fbsum"><b>{b.outcome === 'saved' ? 'Saved as a workflow.' : 'The draft was thrown away.'}</b> This breakdown is kept as the record of how it was made{b.kept?.at ? `, ${dayOf(b.kept.at)}` : ''}. {b.kept?.from ? `${b.kept.from}. ` : ''}Nothing here can be changed.</div>
        : approved ? <div className="fbsum"><b>You asked for the draft.</b> From here, change the draft’s steps, or start again from New workflow.</div>
        : ended ? <div className="fbsum"><b>This run has ended.</b> The breakdown is kept as it was.</div>
        : rounds[0] ? <div className="fbsum"><b>{rounds[0].status === 'stopped' ? 'Stopped' : 'Finished'}, {ago(rounds[0].endedAt || rounds[0].startedAt)}.</b> {rounds[0].summary} Look at the canvas again: comment more, or ask for the draft.</div>
        : looking ? <div className="fbsum">Read the canvas. Click anything to comment on it: “this is wrong”, “leave this out”, “this is not there”, “you missed something”. Or comment on the whole below.</div>
        : <div className="fbsum">The agent is still working. You can save comments now: they wait until you press Act.</div>}
      {can && (
        <>
          {target && <p className="bd-on"><span>{giving ? 'Giving it what is missing for' : 'Commenting on'} “{nameOf(target)}”</span><button type="button" className="lk" onClick={onClear}>On the whole instead</button></p>}
          {giving ? <Give key={target?.id ?? 'whole'} workspace={workspace} doc={doc} target={target} onDone={(r) => { if (r) { justSaved.set(doc.id, r); onSaved(); } setGiving(false); }} /> : (
            <form className="cmt-edit bd-say" onSubmit={add}>
              <textarea value={text} maxLength={2000} rows={3} onChange={(e) => setText(e.target.value)} placeholder={target ? 'What is wrong or missing here?' : 'Anything about the breakdown as a whole'} aria-label={target ? `Comment on ${nameOf(target)}` : 'Comment on the whole breakdown'}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) add(e); }} />
              <div className="w-row"><button className="btn sm" disabled={!text.trim() || saving}>Save comment</button><span className="mono">Nothing runs until you press Act.</span></div>
              <p className="bd-givel">Could it not read something? <button type="button" className="lk" onClick={() => setGiving(true)}>Paste it, attach it or link it</button></p>
            </form>
          )}
        </>
      )}
      <h5>Your comments</h5>
      {[...now, ...[...waiting].reverse()].map((c) => <Card key={c.id} workspace={workspace} doc={doc} comment={c} fresh={fresh?.id === c.id ? fresh.said : undefined} onShow={onShow} />)}
      {!now.length && !waiting.length && <p className="mono">None waiting.</p>}
      {rounds.map((r) => {
        const closed = b.comments.filter((c) => c.round === r.n && c.state === 'done');
        return (
          <div key={r.n} className="round">
            <h5>Round {r.n}<span className="mono">{ago(r.endedAt || r.startedAt)}{r.summary ? ` · ${r.summary}` : ''}</span></h5>
            {closed.map((c) => <Card key={c.id} workspace={workspace} doc={doc} comment={c} onShow={onShow} />)}
            {!closed.length && r.answers > 0 && <p className="mono">{counted(r.answers, 'answer')} taken in.</p>}
          </div>
        );
      })}
      {b.items.some((i) => i.use) && <>
        <h5>What the workflow takes from it</h5>
        <ul className="bd-legend wide">{(Object.keys(USE) as Array<keyof typeof USE>).map((k) => <li key={k}><span className={`bd-use u-${k}`}>{USE[k].name}</span><span>{USE[k].means}</span></li>)}</ul>
        <p className="mono">Want a particular kept, or think something marked as format is only this example? Comment on it.</p>
      </>}
      <h5>How the agent knows each thing</h5>
      <ul className="bd-legend">{(Object.keys(BASIS) as Array<keyof typeof BASIS>).map((k) => <li key={k}><span className={`bd-basis b-${k}`}>{BASIS[k].name}</span><span>{BASIS[k].means}</span></li>)}</ul>
    </>
  );
}

/** The mode this go follows, as it stood when it started: every step, what it is told, its playbooks and where it stands. */
function How({ workspace, doc, run, steps }: { workspace: Doc<'workspace'>; doc: Doc<'breakdown'>; run: Doc<'workflowRun'> | null | undefined; steps: Step[] }) {
  const given = doc.data.given;
  const modeThere = workflowsFor(useDocs('workflow', workspace.id), workspace.id).some((w) => w.key === doc.data.modeKey);
  return (
    <>
      <p className="say">This go follows the mode “{doc.data.modeTitle}”{doc.data.mode?.version ? ` (${doc.data.mode.version})` : ''} as it stood when you started. Nothing about it is hidden: each step, what the agent is told, and the playbooks it follows are below, kept here even if the mode is changed or removed later. {modeThere && <button type="button" className="lk" onClick={() => go('workflow', doc.data.modeKey)}>Open the mode as it is now</button>}</p>
      <h5>What you gave it</h5>
      <ul className="bd-gave">
        {Object.entries(given.text ?? {}).filter(([, v]) => v).map(([k, v]) => <li key={k}><small>{k}</small>{v}</li>)}
        {!Object.values(given.text ?? {}).some(Boolean) && given.wanted && <li><small>wanted</small>{given.wanted}</li>}
        {given.links.map((l) => <li key={l}><small>link</small><a className="lk" href={l} target="_blank" rel="noreferrer">{l}</a></li>)}
        {given.media.length > 0 && <li><small>{counted(given.media.length, 'file')}</small><span className="bd-gave-m">{given.media.map((m) => <a key={m} href={`/media/${m}`} target="_blank" rel="noreferrer"><img src={`/media/${m}`} alt="" onError={(e) => { (e.target as HTMLElement).replaceWith(document.createTextNode('video')); }} /></a>)}</span></li>}
      </ul>
      <h5>The steps</h5>
      {steps.map((s, i) => {
        const status = run ? stateOf(run.data, s.id).status : doc.data.outcome ? 'done' : 'todo';
        return (
          <details className="bd-step" key={s.id} open={status === 'running' || status === 'waiting'}>
            <summary><KindMark kind={s.kind} /><b>{s.on ? 'On Act' : i + 1 - steps.slice(0, i).filter((x) => x.on).length}. {s.title}</b>{(run || !s.on) && <span className={`tag${status === 'waiting' ? ' ink' : ''}`}>{s.on && status === 'todo' ? 'When you press Act' : STATUS_WORD[status]}</span>}</summary>
            <p className="say">{KINDS[s.kind].name}. {s.says}</p>
            {playbooksOf(s).length > 0 && <div className="kcs"><Chips workspace={workspace} books={playbooksOf(s)} /></div>}
            {s.instructions && <Told workspace={workspace} text={s.instructions} />}
            {s.ask && <p className="say">{s.ask.asks}</p>}
          </details>
        );
      })}
      {!steps.length && <p className="mono">The steps this followed were not kept.</p>}
    </>
  );
}
