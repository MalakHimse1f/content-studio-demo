// One go at making a new workflow with a mode. The canvas shows what the mode's agent learned from what was given.
// The journey's steps and its one next step are in the top bar; the side panel is the details of what is selected on
// the canvas. Everything the agent says, and the person's comments with what it said back, are in the Agent popover.
// Comments are saved and wait, and nothing runs until the person presses Act. They can go round as often as they
// like, then ask for the draft. Nothing is a workflow until they save that draft.
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';

import type { Breakdown as Data, BreakdownItem, Doc, MediaInfo, Step } from '@studio/shared/domain';
import { lookStep, partsNotice, reviseStep } from '@studio/shared/modes';
import { playbooksOf, workflowsFor } from '@studio/shared/workflows';
import { op, upload } from '../lib/api.ts';
import { dayOf } from '../brand/History.tsx';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs } from '../lib/store.ts';
import { openChat } from '../agent/Chat.tsx';
import { InChat } from '../agent/InChat.tsx';
import { BASIS, BreakdownCanvas, nameOf, USE, whenOf } from '../modes/BreakdownCanvas.tsx';
import { DraftView, useDraft } from '../modes/DraftView.tsx';
import { shippedFit } from '../modes/fits.ts';
import { breakdownNext, CREATE_STEPS } from '../modes/journey.ts';
import { HeadSlot } from '../shell/HeadSlot.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { DetailSection, Details } from '../ui/Details.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { HeadNext, HeadSteps } from '../ui/NextStep.tsx';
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
const ITEM_KIND: Record<BreakdownItem['kind'], string> = { point: 'Point', frame: 'Frame', sticky: 'Note', question: 'Question', gap: 'Could not be read' };

// The breakdown and its draft are two steps, so each has its own address and the browser's Back walks between them.
const onHash = (l: () => void) => { addEventListener('hashchange', l); return () => removeEventListener('hashchange', l); };
const readView = () => (location.hash.split('/')[3] === 'draft' ? 'draft' : 'breakdown');
const showView = (id: string, view: 'breakdown' | 'draft') => { location.hash = `/breakdown/${id}${view === 'draft' ? '/draft' : ''}`; };

export function Breakdown({ workspace, breakdownId }: { workspace: Doc<'workspace'>; breakdownId: string }) {
  const doc = useDoc('breakdown', breakdownId);
  if (!doc || doc.workspaceId !== workspace.id) {
    return <div className="doc-in"><div className="kn-none"><h3>This breakdown is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows', 'making')}>Back to Workflows</button></div></div>;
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
  const { formats } = useFormats(workspace.id);
  const savedIsFormat = savedDoc ? formats.some((f) => f.key === savedDoc.data.key) : false;
  // The canvas as it stood before a round, read only.
  const [asOf, setAsOf] = useState<number | null>(null);
  const earlier = b.rounds.filter((r) => r.before && r.status !== 'acting');
  const past = asOf === null ? null : earlier.find((r) => r.n === asOf)?.before ?? null;
  const shown: Doc<'breakdown'> = past ? { ...doc, data: { ...b, ...past, comments: [], parts: null } } : doc;
  // Giving the agent something it could not read: the form for it is open in the popover, for one item or the whole.
  const [giving, setGiving] = useState(false);
  const [selected, setSelected] = useState('');
  const wanted = useSyncExternalStore(onHash, readView);
  const view = wanted === 'draft' && draft ? 'draft' : 'breakdown';
  const [busy, setBusy] = useState('');
  const [more, setMore] = useState<HTMLElement | null>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const [fold, setFold] = useState<HTMLElement | null>(null);
  const [, bump] = useState(0);
  const drafted = useDraft(workspace, draft, () => showView(doc.id, 'breakdown'));
  // The breakdown says a shipped format fits: before a near-copy is drafted, the person may take that one instead.
  const [ownWay, setOwnWay] = useState(false);

  const steps = run?.data.steps ?? b.mode?.steps ?? [];
  const look = lookStep(steps);
  const revise = reviseStep(steps);
  const round = b.rounds.find((r) => r.status === 'acting');
  const running = steps.find((s) => run && stateOf(run.data, s.id).status === 'running');
  const failedStep = steps.find((s) => run && stateOf(run.data, s.id).status === 'failed' && !s.on);
  const looking = Boolean(run && look && run.data.status === 'waiting' && stateOf(run.data, look.id).status === 'waiting' && !round);
  const waiting = b.comments.filter((c) => c.state === 'pending');
  // The agent asks in the conversation, in the popover. It opens once when there is something to answer.
  // A question on the canvas not yet decided is answered there too, so it counts with them.
  const asking = looking && !b.approvedAt ? Math.max(b.asking ?? 0, b.items.filter((i) => i.kind === 'question' && !i.answer).length) : 0;
  const ended = Boolean(run && (run.data.status === 'stopped' || run.data.status === 'failed'));
  const target = b.items.find((i) => i.id === selected);
  useEffect(() => { if (selected && !target) setSelected(''); }, [selected, target]);
  // The draft opens when it arrives while the page is open. Coming back to the page leaves the person where they were.
  const firstDraft = useRef(draft?.id);
  useEffect(() => { if (draft && draft.id !== firstDraft.current) { firstDraft.current = draft.id; showView(doc.id, 'draft'); } }, [draft?.id]);

  const call = (name: string, input: object, word: string, said?: string) => {
    setBusy(word);
    return op<any>(name, { breakdownId: doc.id, ...input }, workspace.id).then((r) => { if (said) toast(said); return r; }).catch(failed).finally(() => setBusy(''));
  };
  const notice = partsNotice(b.parts);
  const can = !b.approvedAt && !b.outcome && !ended;
  const onGive = can ? (itemId: string) => { setSelected(itemId); setGiving(true); openChat(); } : undefined;
  const gaps = b.items.filter((i) => i.kind === 'gap').length;
  const given = b.comments.some((c) => c.gave && c.state !== 'done');
  const toGive = Boolean(onGive && (notice || gaps) && !given);
  const gave = waiting.filter((c) => c.gave).length;
  const actLabel = [waiting.length - gave ? counted(waiting.length - gave, 'comment') : '', gave ? `${counted(gave, 'thing')} you gave` : ''].filter(Boolean).join(' and ');
  const working = round ? `Acting on ${[round.commentIds.length ? counted(round.commentIds.length, 'comment') : '', round.answers ? counted(round.answers, 'answer') : ''].filter(Boolean).join(' and ') || 'your comments'}`
    : running ? running.title : '';
  const next = breakdownNext({
    working: busy || working, acting: Boolean(round), looking, toAct: waiting.length, actLabel, hasRevise: Boolean(revise), approved: Boolean(b.approvedAt), draft: Boolean(draft), view,
    outcome: b.outcome === 'saved' || b.outcome === 'dropped' ? b.outcome : '', savedThere: Boolean(savedDoc), isFormat: savedDoc ? savedIsFormat : drafted.isFormat, failed: failedStep?.title ?? '', ended,
  });
  const press = () => {
    if (next.key === 'act') void call('breakdown_act', {}, 'Starting');
    else if (next.key === 'approve') void call('breakdown_approve', {}, 'Asking for the draft');
    else if (next.key === 'showDraft') showView(doc.id, 'draft');
    else if (next.key === 'save') drafted.save();
    else if (next.key === 'open' && savedDoc) go(savedIsFormat ? 'format' : 'workflow', savedDoc.data.key);
    else if (next.key === 'retry' && run && failedStep) { setBusy('Trying again'); void op('step_run', { runId: run.id, stepId: failedStep.id }, workspace.id).catch(failed).finally(() => setBusy('')); }
    else if (next.key === 'again') go('workflows', 'new');
  };
  const also = next.also === 'approve' ? <button type="button" className="btn sm" onClick={() => void call('breakdown_approve', {}, 'Asking for the draft')}>Draft the format</button>
    : next.also === 'stop' ? <button type="button" className="btn sm" onClick={() => void call('breakdown_stop', {}, 'Stopping', 'Stopped. Your comments are saved.')}>Stop</button>
    : next.also === 'edit' ? <button type="button" className="btn sm" onClick={drafted.edit}>Edit steps first</button>
    : undefined;
  const back = next.at === 'study' ? { label: 'Back', onClick: () => go('workflows', 'new') } : next.at === 'draft' && view === 'draft' ? { label: 'Back', onClick: () => showView(doc.id, 'breakdown') } : undefined;
  const status = failedStep && !working ? `“${failedStep.title}” did not finish` : looking && waiting.length ? 'Saved. Nothing runs until you press Act' : '';
  const menu = [
    looking && b.sources.length > 0 ? 'fold' : '',
    draft && !b.outcome ? 'drop' : '',
    run ? 'run' : '',
  ].filter(Boolean);
  const fit = looking && !b.approvedAt && !b.outcome && !b.formatFrom && !ownWay ? shippedFit(b, formats) : undefined;
  const takeFit = (copy: boolean) => {
    if (!fit) return;
    const posts = b.sources.some((s) => captures.some((c) => c.id === s));
    setBusy(copy ? 'Making your copy' : 'Opening the format');
    // A copy with the posts read here as its examples ends this study; a plain copy, or using it as it is, leaves it.
    const done = copy
      ? (posts ? op<{ formatKey: string }>('study_fold', { breakdownId: doc.id, formatKey: fit.key }, workspace.id).then((r) => r.formatKey)
        : op<{ key: string }>('format_copy', { workspaceId: workspace.id, key: fit.key }, workspace.id).then((r) => r.key))
      : (b.studyId ? op('study_is', { id: b.studyId, formatKey: fit.key }, workspace.id) : Promise.resolve()).then(() => fit.key);
    void done.then((key) => go('format', key)).catch(failed).finally(() => setBusy(''));
  };
  const selectItem = (id: string) => { if (past) return; setSelected(id); if (!id) setGiving(false); };

  return (
    <div className="wf-page bd-page">
      <HeadSteps steps={CREATE_STEPS} at={next.at} back={back} waiting={asking ? `${counted(asking, 'question')} to answer` : toGive ? 'Give what could not be read' : undefined} />
      <HeadSlot>
        <span className="head-tag">{b.modeTitle} mode</span>
        {status && <span className="head-note">{status}</span>}
        {menu.length > 0 && <button ref={moreBtn} type="button" className="btn sm" aria-haspopup="menu" aria-expanded={Boolean(more)} onClick={(e) => setMore(more ? null : e.currentTarget)}>More</button>}
      </HeadSlot>
      <HeadNext label={next.label} onClick={press} working={next.working} also={also} />
      {more && (
        <Pop anchor={more} title="More" onClose={() => setMore(null)} width={300}>
          <div className="bw kpop"><ul className="pick">
            {menu.includes('fold') && <li><button type="button" data-first onClick={() => { setMore(null); setFold(moreBtn.current); }}>It is one I have<small>Add what was read to a format you have, as examples. No new one is saved.</small></button></li>}
            {menu.includes('drop') && <li><DropDraft busy={drafted.busy} onDrop={() => { setMore(null); drafted.drop(); }} /></li>}
            {menu.includes('run') && run && <li><button type="button" onClick={() => go('run', run.id)}>Watch the run<small>Every step of the mode as it runs.</small></button></li>}
          </ul></div>
        </Pop>
      )}
      {fold && (
        <Pop anchor={fold} title="Which format is it?" sub="The posts read here are added to it as examples. No new format is saved." onClose={() => setFold(null)} width={380}>
          <div className="bw kpop"><ul className="pick tall">{formats.filter((f) => f.active).map((f, i) => (
            <li key={f.key}><button type="button" data-first={i === 0 || undefined} onClick={() => { setFold(null); setBusy('Adding the posts'); op<{ formatKey: string; posts: number }>('study_fold', { breakdownId: doc.id, formatKey: f.key }, workspace.id).then((r) => { toast(`Added ${counted(r.posts, 'post')} to “${f.name}”${f.shipped ? ', in a copy of your own. The shipped one stays as it is' : ''}.`); go('format', r.formatKey); }).catch(failed).finally(() => setBusy('')); }}>{f.name}<small>{f.shipped ? 'Shipped' : 'Yours'}. {f.works}</small></button></li>
          ))}</ul></div>
        </Pop>
      )}
      {asking > 0 && (
        <InChat id={`bd-asks:${doc.id}:${b.laid}`} waiting={`${counted(asking, 'question')} to answer`} open title="The agent asks">
          <p>{asking === 1 ? 'A question about the breakdown is' : `${counted(asking, 'question')} about the breakdown are`} in the conversation below. Answer, ask back, or go on to the draft without answering. What you decide is put on the canvas.</p>
        </InChat>
      )}
      {fit && (
        <InChat id={`bd-fit:${doc.id}:${fit.key}`} open title="A shipped format may fit">
          <p>The breakdown names <b>“{fit.name}”</b>, a format the studio ships, as the closest fit. {fit.works}</p>
          <p>Drafting a new format may give you a near-copy of it. Which do you want?</p>
          <div className="bd-giverow bd-fitrow">
            <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={() => takeFit(false)}>Use “{fit.name}” as it is</button>
            <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={() => takeFit(true)}>{b.sources.length ? 'Copy it, with these posts as examples' : 'Make a copy to change'}</button>
            <button type="button" className="btn sm" onClick={() => setOwnWay(true)}>Draft a new one</button>
          </div>
          <p className="mono">{b.sources.length ? 'Copying ends this study and keeps the shipped one as it is. ' : ''}Choosing nothing goes on as before: Draft the format is at the top right.</p>
        </InChat>
      )}
      {toGive && !giving && (
        <InChat id={`bd-give:${doc.id}`} waiting="Give what could not be read" title="Only you can give this">
          <p>{notice ? <><b>{notice.title}.</b> {notice.offer}</> : <>{gaps === 1 ? 'One thing' : `${gaps} things`} on the canvas could not be read. Paste it, attach it or link it, and the agent studies it when you press Act.</>}</p>
          <div className="bd-giverow"><button type="button" className="btn sm" onClick={() => onGive!('')}>{notice ? `Attach the ${b.parts!.unit}s` : 'Give it what is missing'}</button></div>
        </InChat>
      )}
      <InChat id={`bd-comments:${doc.id}`} title={b.outcome ? 'Your comments, as kept' : 'Your comments on the breakdown'}>
        <div className="bw bd-chat">
          <Comments onGive={onGive} giving={giving} setGiving={setGiving} workspace={workspace} doc={doc} target={can && !past ? target : undefined} acting={Boolean(round)} hasRevise={Boolean(revise)}
            ended={ended} looking={looking} actLabel={actLabel} onClear={() => selectItem('')} onShow={(id) => { showView(doc.id, 'breakdown'); selectItem(id); }} onSaved={() => bump((n) => n + 1)} />
        </div>
      </InChat>
      <div className="wf-stage">
        {view === 'draft' && draft ? (
          <div className="bw newp bd-draft"><div className="newv"><DraftView key={`${draft.id}:${draft.rev}`} workspace={workspace} draft={draft} all={all} keep={drafted.keep} onKeep={drafted.setKeep} /></div></div>
        ) : (
          <BreakdownCanvas key={asOf ?? 'now'} doc={shown} captures={captures} selected={past ? '' : selected} working={working} top={earlier.length ? 64 : undefined} onGive={past ? undefined : onGive}
            looking={looking && !past} onComment={can && !past ? () => openChat() : undefined} onSelect={selectItem} />
        )}
        {earlier.length > 0 && view === 'breakdown' && (
          <div className="bd-over">
            <label className="bd-asof"><span>Showing</span>
              <select value={asOf ?? ''} onChange={(e) => { setAsOf(e.target.value ? Number(e.target.value) : null); setSelected(''); }} aria-label="Which state of the canvas to show">
                <option value="">{b.outcome ? 'As it ended' : 'As it stands now'}</option>
                {[...earlier].reverse().map((r) => <option key={r.n} value={r.n}>{r.n === earlier[0]!.n ? 'As first laid out' : `Before round ${r.n}`}{r.n === earlier[0]!.n ? ` (before round ${r.n})` : ''}</option>)}
              </select>
            </label>
          </div>
        )}
        {past && view === 'breakdown' ? <div className="wf-banner" role="status"><span>The canvas as it stood before round {asOf}. It is read only.</span><button type="button" className="lk" onClick={() => setAsOf(null)}>Back to how it {b.outcome ? 'ended' : 'stands'}</button></div>
          : b.outcome && view === 'breakdown' && <div className="wf-banner" role="status"><span>{b.outcome === 'saved' ? (savedDoc ? `This is how “${savedDoc.data.title}” was made. It is kept with the workflow and is read only.` : 'The draft was saved as a workflow, which has since been removed. This breakdown is kept.') : 'The draft was thrown away. This breakdown is kept.'}</span></div>}
      </div>
      <aside className="wf-side bd-side" aria-label="Details">
        <div className="bw side-in">
          {target && view === 'breakdown' && !past
            ? <ItemDetails doc={doc} item={target} can={can} onSelect={selectItem} onGive={onGive} />
            : <How workspace={workspace} doc={doc} run={run} steps={steps} />}
        </div>
      </aside>
    </div>
  );
}

/** Throwing the draft away, asked twice so it is not done by a slip. */
function DropDraft({ busy, onDrop }: { busy: boolean; onDrop: () => void }) {
  const [sure, setSure] = useState(false);
  return sure
    ? <button type="button" disabled={busy} onClick={onDrop}>Yes, throw the draft away<small>The breakdown is kept as a record.</small></button>
    : <button type="button" onClick={() => setSure(true)}>Throw the draft away<small>Nothing is saved as a workflow.</small></button>;
}

/** The details of one item on the canvas: what it is, how the agent knows it, and what the workflow takes from it. */
function ItemDetails({ doc, item, can, onSelect, onGive }: { doc: Doc<'breakdown'>; item: BreakdownItem; can: boolean; onSelect: (id: string) => void; onGive?: (itemId: string) => void }) {
  const about = item.about ? doc.data.items.find((i) => i.id === item.about) : undefined;
  const notes = doc.data.items.filter((i) => i.about === item.id);
  const open = doc.data.comments.filter((c) => c.itemId === item.id && c.state !== 'done').length;
  const group = doc.data.groups.find((g) => g.id === item.group);
  const when = whenOf(item);
  return (
    <Details kind={ITEM_KIND[item.kind]} title={nameOf(item)} about={item.title && item.text ? item.text : undefined}>
      {item.media && <DetailSection label="The frame"><img className="bd-dt-pic" src={`/media/${item.media}`} alt={item.title} /></DetailSection>}
      {item.kind === 'question' && <DetailSection label="Decided"><p className="dt-p">{item.answer || 'Not yet. It is answered in the Agent chat, or the draft goes on without it.'}</p></DetailSection>}
      {item.kind === 'gap' ? <DetailSection label="Why it is here"><p className="dt-p">The agent could not read this. {onGive ? 'Only you can give it: paste it, attach it or link it in the Agent chat.' : 'It can no longer be given here.'}</p>{onGive && <button type="button" className="lk" onClick={() => onGive(item.id)}>Give it what is missing</button>}</DetailSection>
        : <DetailSection label="How the agent knows it"><p className="dt-p"><span className={`bd-basis b-${item.basis}`}>{BASIS[item.basis].name}</span> {BASIS[item.basis].means}</p></DetailSection>}
      {item.use && <DetailSection label="What the workflow takes"><p className="dt-p"><span className={`bd-use u-${item.use}`}>{USE[item.use].name}</span> {USE[item.use].means}</p></DetailSection>}
      {(when || group) && <DetailSection label="Where"><p className="dt-p">{[group?.title, when].filter(Boolean).join(' · ')}</p></DetailSection>}
      {about && <DetailSection label="About"><button type="button" className="lk" onClick={() => onSelect(about.id)}>{nameOf(about)}</button></DetailSection>}
      {notes.length > 0 && <DetailSection label="Notes on it">{notes.map((n) => <p key={n.id}><button type="button" className="lk" onClick={() => onSelect(n.id)}>{nameOf(n)}</button></p>)}</DetailSection>}
      <DetailSection label="Comments" aside={open ? `${open} waiting` : undefined}>
        <p className="dt-p">{open ? `${counted(open, 'comment')} on it, listed in the Agent chat.` : 'None on it.'}{can && <> <button type="button" className="lk" onClick={() => openChat()}>Comment on it</button></>}</p>
      </DetailSection>
      <p className="dt-foot"><button type="button" className="lk" onClick={() => onSelect('')}>Show how the mode works</button></p>
    </Details>
  );
}

type CommentsProps = {
  workspace: Doc<'workspace'>; doc: Doc<'breakdown'>; target: Data['items'][number] | undefined; looking: boolean; acting: boolean; hasRevise: boolean; ended: boolean;
  actLabel: string; onClear: () => void; onShow: (id: string) => void; onSaved: () => void;
  onGive: ((itemId: string) => void) | undefined; giving: boolean; setGiving: (on: boolean) => void;
};

/**
 * The person's comments on the breakdown and what the agent said back, in the Agent popover: the form to add one (on
 * the item selected on the canvas, or on the whole), the ones waiting for Act, and each round with its outcome.
 */
function Comments({ workspace, doc, target, looking, acting, hasRevise, ended, actLabel, onClear, onShow, onSaved, onGive, giving, setGiving }: CommentsProps) {
  const b = doc.data;
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const waiting = b.comments.filter((c) => c.state === 'pending');
  const now = b.comments.filter((c) => c.state === 'acting');
  const rounds = [...b.rounds].filter((r) => r.status !== 'acting').reverse();
  const said = justSaved.get(doc.id);
  const fresh = said && waiting.some((c) => c.id === said.id) ? said : undefined;
  const can = !b.approvedAt && !ended && !b.outcome;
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
      {acting ? <div className="fbsum"><b>Working on {now.length ? `${counted(now.length, 'thing')} together` : 'your answers'}.</b> The agent corrects the canvas and says here what happened to each one. A comment you save now waits for the next round.</div>
        : n ? <div className="fbsum"><b>{actLabel} saved.</b> Nothing has started. Add more, on any item. When all of it is in, press <b>{hasRevise ? `Act on ${actLabel}` : 'Draft the format'}</b> at the top right{hasRevise ? '' : ' (this mode has no step for comments, so they go with the draft)'}.</div>
        : b.outcome ? <div className="fbsum"><b>{b.outcome === 'saved' ? 'Saved as a workflow.' : 'The draft was thrown away.'}</b> The breakdown is kept as the record of how it was made{b.kept?.at ? `, ${dayOf(b.kept.at)}` : ''}. {b.kept?.from ? `${b.kept.from}. ` : ''}Nothing in it can be changed.</div>
        : b.approvedAt ? <div className="fbsum"><b>You asked for the draft.</b> From here, change the draft’s steps, or start a new one from Workflows.</div>
        : ended ? <div className="fbsum"><b>This run has ended.</b> The breakdown is kept as it was.</div>
        : rounds[0] ? <div className="fbsum"><b>{rounds[0].status === 'stopped' ? 'Stopped' : 'Finished'}, {ago(rounds[0].endedAt || rounds[0].startedAt)}.</b> {rounds[0].summary} Look at the canvas again: comment more, or ask for the draft.</div>
        : looking ? <div className="fbsum">Click anything on the canvas to comment on it: “this is wrong”, “leave this out”, “this is not there”, “you missed something”. Or comment on the whole here.</div>
        : <div className="fbsum">The agent is still working. You can save comments now: they wait until you press Act.</div>}
      {can && (
        <>
          {target && <p className="bd-on"><span>{giving ? 'Giving it what is missing for' : 'On'} “{nameOf(target)}”</span><button type="button" className="lk" onClick={onClear}>On the whole instead</button></p>}
          {giving ? <Give key={target?.id ?? 'whole'} workspace={workspace} doc={doc} target={target} onDone={(r) => { if (r) { justSaved.set(doc.id, r); onSaved(); } setGiving(false); }} /> : (
            <form className="cmt-edit bd-say" onSubmit={add}>
              <textarea value={text} maxLength={2000} rows={3} onChange={(e) => setText(e.target.value)} placeholder={target ? 'What is wrong or missing here?' : 'A comment on the breakdown as a whole'} aria-label={target ? `Comment on ${nameOf(target)}` : 'Comment on the whole breakdown'}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) add(e); }} />
              <div className="w-row"><button className="btn sm" disabled={!text.trim() || saving}>Save comment</button><span className="mono">Nothing runs until you press Act.</span></div>
              {onGive && <p className="bd-givel">Could it not read something? <button type="button" className="lk" onClick={() => setGiving(true)}>Paste it, attach it or link it</button></p>}
            </form>
          )}
        </>
      )}
      {(now.length > 0 || waiting.length > 0) && <h5>Waiting for Act</h5>}
      {[...now, ...[...waiting].reverse()].map((c) => <Card key={c.id} workspace={workspace} doc={doc} comment={c} fresh={fresh?.id === c.id ? fresh.said : undefined} onShow={onShow} />)}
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
    </>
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

/**
 * The details when nothing on the canvas is selected: this go itself. The mode it follows as it stood when it started
 * (every step, what it is told, its playbooks and where it stands), what was given, and how to read the canvas.
 */
function How({ workspace, doc, run, steps }: { workspace: Doc<'workspace'>; doc: Doc<'breakdown'>; run: Doc<'workflowRun'> | null | undefined; steps: Step[] }) {
  const given = doc.data.given;
  const modeThere = workflowsFor(useDocs('workflow', workspace.id), workspace.id).some((w) => w.key === doc.data.modeKey);
  const uses = doc.data.items.some((i) => i.use);
  return (
    <Details kind={`Breakdown · started ${ago(doc.createdAt)}`} title={`How “${doc.data.modeTitle}” works`}
      about={<>It follows the mode{doc.data.mode?.version ? ` (${doc.data.mode.version})` : ''} as it stood when you started, kept here even if the mode changes later. Select anything on the canvas to see its details.</>}>
      <p className="dt-links">{modeThere && <button type="button" className="lk" onClick={() => go('workflow', doc.data.modeKey)}>Open the mode as it is now</button>}{run && <button type="button" className="lk" onClick={() => go('run', run.id)}>Watch the run</button>}</p>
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
      {uses && <>
        <h5>What the workflow takes from it</h5>
        <ul className="bd-legend wide">{(Object.keys(USE) as Array<keyof typeof USE>).map((k) => <li key={k}><span className={`bd-use u-${k}`}>{USE[k].name}</span><span>{USE[k].means}</span></li>)}</ul>
      </>}
      <h5>How the agent knows each thing</h5>
      <ul className="bd-legend">{(Object.keys(BASIS) as Array<keyof typeof BASIS>).map((k) => <li key={k}><span className={`bd-basis b-${k}`}>{BASIS[k].name}</span><span>{BASIS[k].means}</span></li>)}</ul>
    </Details>
  );
}
