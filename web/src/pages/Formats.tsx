// The Making shelf: the formats a brand makes things in. A format is a pair, what makes it work and its workflow, so
// one card stands for both. They are grouped by the kind of post they make, with the formats still to study first,
// and the parts of the making (mending a clip, a screen shot) last.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import type { FormatInForce } from '@studio/shared/formats';
import { FORMAT_LABEL } from '@studio/shared/labels';
import { onShelves, type WorkflowInForce } from '@studio/shared/workflows';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { KIND_ORDER, kindName, openStudy, originTag, useFormats } from '../formats/use.ts';

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function FormatCard({ format: f, ideas }: { format: FormatInForce; ideas: number }) {
  const open = () => go('format', f.key);
  return (
    <article className={`w-ncard fcard${f.active ? '' : ' off'}`} data-format={f.key} onClick={open}>
      <div className="w-ncard-t">
        {f.shipped ? <span className="tag">Shipped</span> : <span className="tag ink">Yours</span>}
        {!f.active && <span className="tag warn">Off</span>}
        {!f.kind && <span className="tag warn">Kind not said</span>}
        <span className="grow" /><span className="mono">{counted(f.workflow.steps.length, 'step')}</span>
      </div>
      <h3><button type="button" onClick={(e) => { e.stopPropagation(); open(); }}>{f.name}</button></h3>
      <p>{f.works}</p>
      <span className="grow" />
      <div className="w-ncard-f">{f.shipped ? 'Not studied from real posts' : originTag(f)}{ideas > 0 && ` · ${counted(ideas, 'idea')}`}<b>Open</b></div>
    </article>
  );
}

function PartCard({ flow }: { flow: WorkflowInForce }) {
  const open = () => go('workflow', flow.key);
  return (
    <article className="w-ncard" data-workflow={flow.key} onClick={open}>
      <div className="w-ncard-t">{flow.yours ? <span className="tag ink">Yours</span> : <span className="tag">Default</span>}<span className="grow" /><span className="mono">{counted(flow.steps.length, 'step')}</span></div>
      <h3><button type="button" onClick={(e) => { e.stopPropagation(); open(); }}>{flow.title}</button></h3>
      <p>{flow.purpose}</p>
      <span className="grow" />
      <div className="w-ncard-f">A part of the making, not how a whole piece is made<b>Open</b></div>
    </article>
  );
}

/** One format to study: what was seen, how many posts show it, the ideas waiting on it, and what to do about it. */
function StudyRow({ study, formats, others, ideas }: { study: Doc<'formatStudy'>; formats: FormatInForce[]; others: Doc<'formatStudy'>[]; ideas: Doc<'concept'>[] }) {
  const ws = study.workspaceId!;
  const [pop, setPop] = useState<{ what: 'is' | 'same'; el: HTMLElement } | null>(null);
  const [busy, setBusy] = useState(false);
  const going = useDocs('breakdown', ws).find((b) => b.id === study.data.breakdownId && !b.data.outcome);
  const run = (name: string, input: Record<string, unknown>, said: string) => {
    setBusy(true);
    setPop(null);
    op(name, input, ws).then(() => toast(said)).catch(failed).finally(() => setBusy(false));
  };
  const kept = ideas.filter((i) => i.data.status === 'accepted').length;
  const fits = formats.filter((f) => f.active && f.posts.includes(study.data.format));
  return (
    <div className="krow study-row">
      <div>
        <b>{study.data.name}</b>
        <small>{study.data.says || 'A shape seen in real posts that no format here covers yet.'}</small>
        <small className="mono">{FORMAT_LABEL[study.data.format]} · {counted(study.data.captureIds.length, 'post')} · {ideas.length ? `${counted(ideas.length, 'idea')} waiting${kept ? `, ${kept} kept` : ''}` : 'no ideas waiting'} · noted {ago(study.createdAt)}</small>
      </div>
      <div className="study-a">
        <button type="button" className="lk" disabled={busy} onClick={(e) => setPop({ what: 'is', el: e.currentTarget })}>It is one I have</button>
        {others.length > 0 && <button type="button" className="lk" disabled={busy} onClick={(e) => setPop({ what: 'same', el: e.currentTarget })}>Same as</button>}
        {!ideas.length && <button type="button" className="lk" disabled={busy} onClick={() => run('study_remove', { id: study.id }, 'Removed. Nothing was made from it.')}>Remove</button>}
        {going ? <button type="button" className="btn sm pri" onClick={() => go('breakdown', going.id)}>Open the study</button>
          : <button type="button" className="btn sm pri" disabled={busy} onClick={() => openStudy(ws, { studyId: study.id, post: study.data.format })}>Study it</button>}
      </div>
      {pop && (
        <Pop anchor={pop.el} title={pop.what === 'is' ? 'Which format is it?' : 'The same as which?'} sub={pop.what === 'is' ? 'The ideas waiting on it are made in that format.' : 'The two are folded together, with their posts and ideas.'} onClose={() => setPop(null)} width={360}>
          <div className="bw kpop"><ul className="pick tall">
            {pop.what === 'is'
              ? fits.map((f, i) => <li key={f.key}><button type="button" data-first={i === 0 || undefined} onClick={() => run('study_is', { id: study.id, formatKey: f.key }, `It is “${f.name}”. The ideas waiting on it are made in that format.`)}>{f.name}<small>{f.works}</small></button></li>)
              : others.map((o, i) => <li key={o.id}><button type="button" data-first={i === 0 || undefined} onClick={() => run('study_same', { id: study.id, sameAs: o.id }, `Folded into “${o.data.name}”.`)}>{o.data.name}<small>{o.data.says}</small></button></li>)}
          </ul></div>
        </Pop>
      )}
    </div>
  );
}

/** What the one-time pass set when formats arrived, in plain words, with its undo. */
function PassNote({ workspace }: { workspace: Doc<'workspace'> }) {
  const pass = workspace.data.formatsPass;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!pass || !pass.changes.length) return null;
  const undone = Boolean(pass.undoneAt);
  const undo = () => {
    setBusy(true);
    op<{ undone: number; left: number; note: string }>('formats_pass_undo', {}, workspace.id)
      .then((r) => toast(`Put back ${counted(r.undone, 'thing')}.${r.note ? ` ${r.note}` : ''}`)).catch(failed).finally(() => setBusy(false));
  };
  return (
    <div className="pass-note">
      <div className="pass-t">
        <span><b>{undone ? 'Undone: what was set when formats arrived.' : `${counted(pass.changes.length, 'thing')} set when formats arrived.`}</b> {undone ? 'Older pieces and ideas are as they were. Pick a format on each when you open it.' : 'Every older piece and idea was given the format with the steps it was already on. Nothing in progress changed, and nothing was removed.'}</span>
        <button type="button" className="lk" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the list' : 'See each change'}</button>
        {!undone && <button type="button" className="btn sm" disabled={busy} onClick={undo}>Undo it</button>}
      </div>
      {open && <ul className="plain pass-l">{pass.changes.map((c, i) => <li key={i}>{c.what}</li>)}</ul>}
    </div>
  );
}

export function FormatsShelf({ workspace, flows }: { workspace: Doc<'workspace'>; flows: WorkflowInForce[] }) {
  const { formats, studies } = useFormats(workspace.id);
  const ideas = useDocs('concept', workspace.id).filter((c) => c.workspaceId === workspace.id && c.data.status !== 'rejected');
  const parts = flows.filter((w) => w.shelf === 'making' && onShelves(w) && !formats.some((f) => f.key === w.key));
  const inFormat = (key: string) => ideas.filter((c) => c.data.formatKey === key).length;
  const unsaid = formats.filter((f) => !f.kind);
  return (
    <>
      <PassNote workspace={workspace} />
      {studies.length > 0 && (
        <>
          <div className="shelf-h"><h2>To study</h2><span>Not formats yet. Each is a shape seen in real posts that no format here covers, noted so it can be studied. Ideas in one wait until you press Study it and save the format.</span></div>
          <div className="krows">{studies.map((s) => <StudyRow key={s.id} study={s} formats={formats} others={studies.filter((o) => o.id !== s.id)} ideas={ideas.filter((c) => c.data.studyId === s.id)} />)}</div>
        </>
      )}
      {unsaid.length > 0 && (
        <>
          <div className="shelf-h"><h2>Needs one answer</h2><span>These never said what kind of post they make, so no idea is matched to them until they do.</span></div>
          <div className="cards">{unsaid.map((f) => <FormatCard key={f.key} format={f} ideas={inFormat(f.key)} />)}</div>
        </>
      )}
      {KIND_ORDER.map((kind) => {
        const list = formats.filter((f) => f.kind === kind).sort((a, b) => Number(a.shipped) - Number(b.shipped));
        if (!list.length) return null;
        return (
          <div key={kind}>
            <div className="shelf-h"><h2>{kindName(kind)}</h2><span>{counted(list.length, 'format')}{list.some((f) => !f.shipped) ? `, ${list.filter((f) => !f.shipped).length} of your own` : ''}</span></div>
            <div className="cards">{list.map((f) => <FormatCard key={f.key} format={f} ideas={inFormat(f.key)} />)}</div>
          </div>
        );
      })}
      {parts.length > 0 && (
        <>
          <div className="shelf-h"><h2>Parts of the making</h2><span>Workflows a making step runs for one shot or one clip. They are not formats.</span></div>
          <div className="cards">{parts.map((w) => <PartCard key={w.key} flow={w} />)}</div>
        </>
      )}
      <p className="mono fmt-rule"><Icon svg={W.lock} />Nothing is made without a format, and no format exists without its workflow.</p>
    </>
  );
}
