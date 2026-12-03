// The right pane: what the thing on screen is, what is happening to it, and a box to ask about it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { monthCommitted } from '@studio/shared/spending';
import { send, useChoice, useThread } from '../lib/ask.ts';
import { ago } from '../lib/format.ts';
import { plant } from '../lib/seed.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { AskBox } from './AskBox.tsx';
import { contextFor, type Try } from './context.ts';
import { RequestView } from './RequestView.tsx';
import { requests, words, type Request } from './requests.ts';

export function ContextPane({ workspace, place }: { workspace: Doc<'workspace'>; place: string }) {
  const thread = useThread(workspace.id, place);
  const allMessages = useDocs('message', workspace.id);
  const notes = useDocs('note', workspace.id);
  const estimates = useDocs('estimate', workspace.id);
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const providers = useStudio((s) => s.providers);
  const [choice, setChoice] = useChoice(workspace.id, place);
  const [dropped, setDropped] = useState<File[] | null>(null);
  const [over, setOver] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const context = contextFor(place, workspace);

  const all = useMemo(() => {
    if (!thread) return [];
    return requests(allMessages.filter((m) => m.data.threadId === thread.id), notes.filter((n) => n.data.threadId === thread.id && n.data.active));
  }, [allMessages, notes, thread?.id]);

  // What is shown open: the latest request, anything still waiting on the person, and what is next in line.
  const read = all.filter((r) => !r.queued);
  const current = read.at(-1);
  const unanswered = (r: Request) => r.results.some((m) => m.kind === 'message' && (m as Doc<'message'>).data.parts.some((p) => p.type === 'estimate' && estimates.some((e) => e.id === p.estimateId && e.data.status === 'waiting')));
  const held = read.slice(0, -1).filter(unanswered);
  const earlier = read.slice(0, -1).filter((r) => !unanswered(r));
  const queued = all.filter((r) => r.queued);
  const agent = providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent';

  useEffect(() => {
    following.current = true;
    scroller.current?.scrollTo({ top: 0 });
  }, [current?.id]);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || !activity || !following.current || !end.current) return;
    const hidden = end.current.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (hidden > 0) box.scrollTop += hidden;
  });

  const attempt = (t: Try) => {
    if (!t.run) return plant(t.text);
    send(workspace.id, place, choice, { label: t.label, text: t.text }).catch(failed);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) setDropped([...e.dataTransfer.files]);
  };

  const { budget } = workspace.data;
  const spent = budget.monthlyLimit > 0 ? monthCommitted(estimates, workspace.id, budget.unit) : 0;

  return (
    <div
      className={`ctx${over ? ' over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={drop}
    >
      <header className="in-sec ctx-h">
        <div className="in-k"><span>{context.eyebrow}</span></div>
        <h3>{context.title}</h3>
        {!current && <p>{context.blurb}</p>}
        {budget.monthlyLimit > 0 && (
          <div className="ctx-spend">
            <span>Set aside this month</span><em>{spent.toLocaleString()} of {budget.monthlyLimit.toLocaleString()} {budget.unit}</em>
            <div className="meter"><i style={{ transform: `scaleX(${Math.min(spent / budget.monthlyLimit, 1)})` }} /></div>
          </div>
        )}
      </header>
      <div className="ctx-b" ref={scroller} onWheel={(e) => { if (e.deltaY < 0) following.current = false; }}>
        {!current && queued.length === 0 && (
          <div className="tries">{context.tries.map((t) => <button key={t.label} className="try" disabled={t.run && !choice.provider} onClick={() => attempt(t)}>{t.label}</button>)}</div>
        )}
        {held.map((r) => <RequestView key={r.id} request={r} workspace={workspace} agent={agent} />)}
        {current && <RequestView key={current.id} request={current} workspace={workspace} activity={activity} agent={agent} />}
        <div ref={end} />
        {queued.map((r) => <RequestView key={r.id} request={r} workspace={workspace} agent={agent} />)}
        {earlier.length > 0 && <Earlier key={place} list={earlier} workspace={workspace} agent={agent} />}
      </div>
      <AskBox
        draftKey={`${workspace.id}/${place}`}
        placeholder={context.placeholder}
        choice={choice}
        onChoice={setChoice}
        working={Boolean(activity)}
        threadId={thread?.id ?? null}
        files={dropped}
        onFiles={() => setDropped(null)}
        onSend={async (text, attachments) => {
          following.current = true;
          await send(workspace.id, place, choice, { text, attachments });
        }}
      />
    </div>
  );
}

/** What was asked here before, folded to a line each. */
function Earlier({ list, workspace, agent }: { list: Request[]; workspace: Doc<'workspace'>; agent: string }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState('');
  return (
    <div className="earlier">
      <button className="lk" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide earlier requests' : `Earlier here · ${list.length}`}</button>
      {open && [...list].reverse().map((r) => (
        <div key={r.id} className="earlier-i">
          <button onClick={() => setShown(shown === r.id ? '' : r.id)} aria-expanded={shown === r.id}>
            <span>{words(r.asked) || 'Earlier work'}</span><small>{ago(r.at)}</small>
          </button>
          {shown === r.id && <RequestView request={r} workspace={workspace} agent={agent} />}
        </div>
      ))}
    </div>
  );
}
