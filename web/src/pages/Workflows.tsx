// Workflows: how every piece and every piece of research gets made here, step by step, on two shelves. The studio
// ships its own; a person makes a version of one, or a new one, and changes it on its canvas.
import { useState, type FormEvent } from 'react';

import type { Doc, Shelf } from '@studio/shared/domain';
import { workflowsFor } from '@studio/shared/workflows';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { arrived, useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Menu, type Item } from '../ui/Menu.tsx';
import { keyFor, newStep, shelvesOf, type Card } from '../workflows/shelf.ts';
import { Runs, Starter } from './Research.tsx';
import { cloneWorkflow } from './Workflow.tsx';

/** A title, what it is for and its shelf: saved with one step to start from, then opened. */
function NewWorkflow({ workspace, taken, shelf: start, onDone }: { workspace: Doc<'workspace'>; taken: string[]; shelf: Shelf; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState('');
  const [shelf, setShelf] = useState<Shelf>(start);
  const [sending, setSending] = useState(false);
  const ready = title.trim().length >= 2 && !sending;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setSending(true);
    const key = keyFor(title, taken);
    op<{ id: string }>('workflow_save', { workspaceId: workspace.id, key, title: title.trim(), purpose: purpose.trim(), shelf, steps: [newStep([])], changeNote: 'Made by hand' }, workspace.id)
      .then((made) => arrived(made.id))
      .then(() => { go('workflow', key); toast('Made. Add its steps on the canvas.'); })
      .catch((error) => { setSending(false); failed(error); });
  };
  return (
    <form className="kform add" onSubmit={submit} aria-label="New workflow">
      <div className="hm-make-h"><b>New workflow</b><span>Give it a name and say what it is for. You add its steps on the canvas.</span></div>
      <div className="kf-2">
        <label><span>Title</span><input className="nin" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Launch week post" autoFocus /></label>
        <label><span>Shelf</span><Combobox label="Shelf" value={shelf} onChange={(v) => setShelf(v as Shelf)} choices={[{ value: 'making', label: 'Making' }, { value: 'research', label: 'Research' }]} /></label>
      </div>
      <label><span>What it is for <i>optional</i></span><textarea className="nin" rows={2} value={purpose} maxLength={400} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. A post for launch week, checked twice before it goes out" /></label>
      <div className="kf-a">
        <button type="button" className="btn sm" onClick={onDone}>Cancel</button>
        <button className="btn sm pri" disabled={!ready}>Make it</button>
      </div>
    </form>
  );
}

function WorkflowCard({ card, onClone }: { card: Card; onClone: () => void }) {
  const open = () => go('workflow', card.key);
  const items: Item[] = [
    { label: 'Open', icon: IC.chev, run: open },
    { label: 'Make a version', icon: IC.copy, run: onClone },
  ];
  return (
    <article className="ncard wf-card" data-workflow={card.key} aria-label={card.title}>
      <div className="ncard-h">
        <span className="ncard-t">{card.steps} {card.steps === 1 ? 'step' : 'steps'}</span>
        {card.proposal ? <span className="ncard-s"><Icon svg={IC.ai} />A change is proposed</span>
          : card.updatesAvailable ? <span className="ncard-s"><Icon svg={IC.spark} />Updates available</span> : null}
        <Menu about={card.title} items={items} />
      </div>
      <h3><button type="button" onClick={open}>{card.title}</button></h3>
      <p>{card.purpose}</p>
      <div className="ncard-f">
        <small><Icon svg={card.builtIn ? IC.lock : IC.copy} /><span>{card.builtIn ? 'Built in' : card.from ? `From: ${card.from.title}` : 'Made here'}</span></small>
        <button type="button" className="ncard-open" onClick={open}>Open<Icon svg={IC.chev} /></button>
      </div>
    </article>
  );
}

export function Workflows({ workspace }: { workspace: Doc<'workspace'> }) {
  const all = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const shelves = shelvesOf(all);
  const [making, setMaking] = useState<Shelf | null>(null);
  return (
    <div className="doc-in kn">
      <div className="kn-in">
        <div className="kn-h">
          <div><h1>Workflows</h1><p>How every piece and every piece of research gets made, step by step. The studio ships these. Make a version of one to change it for {workspace.data.name}, or start a new one.</p></div>
          <button type="button" className="btn pri" disabled={making !== null} onClick={() => setMaking('making')}><Icon svg={IC.plus} />New workflow</button>
        </div>
        {making && <NewWorkflow workspace={workspace} taken={all.map((w) => w.key)} shelf={making} onDone={() => setMaking(null)} />}
        {shelves.map((s) => (
          <section key={s.shelf} className="wf-shelf" aria-labelledby={`shelf-${s.shelf}`}>
            <div className="kn-tabs wf-shelf-h">
              <h2 id={`shelf-${s.shelf}`}>{s.name}</h2>
              <span>{s.cards.length} {s.cards.length === 1 ? 'workflow' : 'workflows'}</span>
            </div>
            <div className="kn-grid">
              {s.cards.map((c) => <WorkflowCard key={c.key} card={c} onClone={() => void cloneWorkflow(workspace, c.key)} />)}
            </div>
            {s.shelf === 'research' && <><Starter workspace={workspace} /><Runs workspace={workspace} /></>}
          </section>
        ))}
      </div>
    </div>
  );
}
