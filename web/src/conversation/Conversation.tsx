// The conversation about whatever is on screen: one thread per place, with any of the user's agents.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { choiceFor, type Choice } from '../lib/agents.ts';
import { ago } from '../lib/format.ts';
import { plant } from '../lib/seed.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { LiveStatus } from './Activity.tsx';
import { Composer } from './Composer.tsx';
import { Message } from './Message.tsx';
import { SavedNote } from './SavedNote.tsx';
import { suggestions } from './suggest.ts';

export function Conversation({ workspace, place }: { workspace: Doc<'workspace'>; place: string }) {
  const allThreads = useDocs('thread', workspace.id);
  const threads = useMemo(() => allThreads.filter((t) => t.data.place === place && t.workspaceId === workspace.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [allThreads, place, workspace.id]);
  const [selected, setSelected] = useState<string | null>(null);
  const thread = selected === 'new' ? null : threads.find((t) => t.id === selected) ?? threads[0] ?? null;
  const allMessages = useDocs('message', workspace.id);
  const notes = useDocs('note', workspace.id);
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const [picked, setPicked] = useState<Choice | null>(null);
  const [history, setHistory] = useState(false);
  const [dropped, setDropped] = useState<File[] | null>(null);
  const [over, setOver] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  const choice: Choice = useMemo(() => {
    if (picked) return picked;
    const wanted = thread?.data.provider ?? prefs.provider;
    const provider = providers.find((p) => p.id === wanted && p.state === 'ready') ?? providers.find((p) => p.state === 'ready');
    return choiceFor(provider, thread && provider?.id === thread.data.provider ? thread.data : provider ? prefs.choice[provider.id] : undefined);
  }, [picked, thread, prefs, providers]);
  useEffect(() => setPicked(null), [thread?.id]);

  const items = useMemo(() => {
    if (!thread) return [];
    const mine: Doc[] = allMessages.filter((m) => m.data.threadId === thread.id);
    mine.push(...notes.filter((n) => n.data.threadId === thread.id && n.data.active));
    // A queued message belongs after the reply it is waiting for.
    const order = (d: Doc) => (d.kind === 'message' && (d as Doc<'message'>).data.queued ? `~${d.createdAt}` : d.createdAt);
    return mine.sort((a, b) => order(a).localeCompare(order(b)));
  }, [allMessages, notes, thread?.id]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  });

  const agent = providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent';
  const lastReply = [...items].reverse().find((d) => d.kind === 'message' && (d as Doc<'message'>).data.role === 'agent')?.id;

  const send = async (text: string, attachments: string[]) => {
    pinned.current = true;
    const sent = await op<{ threadId: string }>('conversation_send', { threadId: thread?.id, workspaceId: workspace.id, place, text, attachments, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, workspace.id);
    setSelected(sent.threadId);
    setPicked(null);
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) setDropped([...e.dataTransfer.files]);
  };

  return (
    <div
      className={`chat${over ? ' over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={drop}
    >
      <header className="chat-h">
        <b>{thread ? thread.data.title || 'Conversation' : 'New conversation'}</b>
        {threads.length > (thread ? 1 : 0) && <button className="lk" onClick={() => setHistory(!history)} aria-expanded={history}>Earlier</button>}
        {thread && <button className="icon-btn" onClick={() => { setSelected('new'); setHistory(false); }} aria-label="New conversation" title="New conversation"><Icon svg={IC.plus} /></button>}
      </header>
      {history && (
        <div className="chat-hist">
          {threads.map((t) => (
            <button key={t.id} className={t.id === thread?.id ? 'on' : ''} onClick={() => { setSelected(t.id); setHistory(false); pinned.current = true; }}>
              <span>{t.data.title || 'Conversation'}</span>
              <small>{providers.find((p) => p.id === t.data.provider)?.label} · {ago(t.updatedAt)}</small>
            </button>
          ))}
        </div>
      )}
      <div className="chat-b" ref={scroller} onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
        {!thread && (
          <div className="chat-e">
            <p>Your agent sees what you see and can do what you can. Start with:</p>
            <div className="tries">{suggestions(place, workspace).map((s) => <button key={s.label} className="try" onClick={() => plant(s.text)}><b>{s.label}</b><span>{s.text}</span></button>)}</div>
          </div>
        )}
        {items.map((d) => (d.kind === 'note'
          ? <SavedNote key={d.id} note={d as Doc<'note'>} workspace={workspace} />
          : <Message key={d.id} message={d as Doc<'message'>} writing={activity?.state === 'writing' && d.id === lastReply} />))}
        {activity && <LiveStatus activity={activity} agent={agent} />}
      </div>
      <Composer draftKey={`${workspace.id}/${place}`} choice={choice} onChoice={setPicked} working={Boolean(activity)} threadId={thread?.id ?? null} files={dropped} onFiles={() => setDropped(null)} onSend={send} />
    </div>
  );
}
