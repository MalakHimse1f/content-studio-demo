// Talking to the agent about what is on screen: a button that is always there, with how many replies are unread,
// whether the agent is working and whether it waits on the person, and a popover that grows out of it with the
// messages about this thing, oldest first, and a field to write in. Everything an agent says or asks, from any screen,
// is here: replies, questions with choices, permissions, prices to approve, results of Act, errors and what to do,
// and files both ways. Screens add their own cards with <InChat>. See docs/superpowers/specs/2026-12-08-ux-rules.md.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { send, useChoice } from '../lib/ask.ts';
import { useResearch } from '../lib/research.ts';
import type { Route } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { go } from '../lib/route.ts';
import { monthCommitted } from '@studio/shared/spending';
import { openGenerate } from '../backlog/Generate.tsx';
import { NeedsYou } from '../ui/NeedsYou.tsx';
import type { Action } from './context.ts';
import { takeOpenAsk, useHeldInChat } from './InChat.tsx';
import { TroubleCards } from './trouble.tsx';
import { waitingAt } from './needsYou.ts';
import { Estimate } from './Parts.tsx';
import { usePlaceContext } from './placeContext.ts';
import type { Waiting } from '../lib/waiting.ts';
import { failed } from '../shell/Toasts.tsx';
import { editedDraft, headOf } from '../studio/edit.ts';
import { useView } from '../studio/piece.ts';
import { holdFocus } from '../ui/focus.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { Dots } from './Activity.tsx';
import { AskBox, fillAsk } from './AskBox.tsx';
import { FeedbackRail } from './FeedbackRail.tsx';
import { RequestView } from './RequestView.tsx';
import { requests, words, type Saved } from './requests.ts';
import { useSeeing } from './seeing.ts';

const NARROW = '(max-width: 760px)';

type Props = {
  workspace: Doc<'workspace'>; route: Route; place: string;
  decision: Waiting | null; onDecision: () => void;
};

// ponytail: kept per browser. History from before this browser first showed the chat counts as seen, so old replies never read as new.
function chatSince(workspaceId: string) {
  const key = `studio.chatSince.${workspaceId}`;
  try {
    let at = localStorage.getItem(key);
    if (!at) localStorage.setItem(key, (at = new Date().toISOString()));
    return at;
  } catch { return ''; }
}

/** Replies the person hasn't seen: finished agent replies in this thing's chat, newer than when it was last open.
 * Comment threads are left out: their replies show on the comment itself. */
export function unreadOf(threads: Doc<'thread'>[], messages: Doc<'message'>[], working: (threadId: string) => boolean, since = '') {
  const seen = new Map(threads.filter((t) => !t.data.aside).map((t) => [t.id, [t.data.clearedAt ?? '', since].sort().at(-1)!]));
  const mine = messages.filter((m) => m.data.role === 'agent' && seen.has(m.data.threadId) && !working(m.data.threadId)
    && m.data.parts.some((p) => p.type === 'text' && p.text.trim()) && m.updatedAt > seen.get(m.data.threadId)!);
  return { count: mine.length, threads: [...new Set(mine.map((m) => m.data.threadId))] };
}

/** Opens the agent's conversation for whatever is on screen. */
const OPEN_CHAT = 'studio:open-chat';
export const openChat = () => dispatchEvent(new Event(OPEN_CHAT));

export function Chat({ workspace, route, place, decision, onDecision }: Props) {
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const { line } = useSeeing(route, workspace.id);
  const allThreads = useDocs('thread', workspace.id);
  const threads = useMemo(() => allThreads.filter((t) => t.workspaceId === workspace.id && t.data.place === place), [allThreads, workspace.id, place]);
  const messages = useDocs('message', workspace.id);
  const activity = useStudio((s) => s.activity);
  const providers = useStudio((s) => s.providers);
  const [choice] = useChoice(workspace.id, place);
  const live = threads.map((t) => activity.get(t.id)).find(Boolean);
  const since = useMemo(() => chatSince(workspace.id), [workspace.id]);
  const unread = useMemo(() => unreadOf(threads, messages, (id) => activity.has(id), since), [threads, messages, activity, since]);
  const agent = providers.find((p) => p.id === choice.provider)?.label ?? 'Agent';
  const { context, busy } = usePlaceContext(workspace, place);
  const placeholder = context.placeholder || 'Ask about what’s on screen';
  const estimates = useDocs('estimate', workspace.id);
  const suggestions = useDocs('suggestion', workspace.id);
  const held = useHeldInChat();
  const asked = useMemo(() => waitingAt(place, workspace.id, { threads, messages, estimates, suggestions, extra: held }), [place, workspace.id, threads, messages, estimates, suggestions, held]);
  // A price an agent outside the app asked for has no conversation of its own: it is approved here, from the Backlog.
  const outside = place === 'backlog' ? estimates.filter((e) => !e.data.threadId && e.data.status === 'waiting' && e.workspaceId === workspace.id) : [];
  const { budget } = workspace.data;
  const spent = budget.monthlyLimit > 0 ? monthCommitted(estimates, workspace.id, budget.unit) : 0;

  useEffect(() => {
    const query = matchMedia(NARROW);
    const changed = () => setNarrow(query.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);

  const show = (next: boolean) => {
    if (next === open) return;
    if (next) back.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : button.current;
    setOpen(next);
    if (!next) {
      const to = back.current?.isConnected && !box.current?.contains(back.current) ? back.current : button.current;
      to?.focus({ preventScroll: true });
    }
  };
  const showRef = useRef(show);
  showRef.current = show;

  // A page opens it when the agent has something to ask there.
  useEffect(() => {
    const on = () => { takeOpenAsk(); showRef.current(true); };
    addEventListener(OPEN_CHAT, on);
    // A card that asked before this listened (on a fresh page load) still opens it.
    if (takeOpenAsk()) showRef.current(true);
    return () => removeEventListener(OPEN_CHAT, on);
  }, []);

  // ⌘K or Ctrl+K opens and closes it from anywhere.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.repeat) return;
      e.preventDefault();
      showRef.current(!box.current?.classList.contains('on'));
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  // The field takes the keyboard once the popover is on its way in.
  useEffect(() => {
    if (!open) return;
    // Unless something in it already has it, such as a decision brought up from Waiting for you.
    const frame = requestAnimationFrame(() => {
      if (box.current?.contains(document.activeElement)) return;
      box.current?.querySelector<HTMLElement>('.composer textarea')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  // Something waiting for the person, picked from Waiting for you, is answered here.
  useEffect(() => {
    if (decision) show(true);
  }, [decision]);
  // Open means read: what arrives while it is open is seen as it arrives.
  const clearing = useRef(new Set<string>());
  useEffect(() => {
    if (!open || document.hidden) return;
    for (const id of unread.threads) {
      if (clearing.current.has(id)) continue;
      clearing.current.add(id);
      op('agent_clear', { threadId: id }, workspace.id).catch(failed).finally(() => clearing.current.delete(id));
    }
  }, [open, unread]);
  // From the bottom of a phone screen it opens over everything, so nothing behind it moves.
  const modal = open && narrow;

  // The popover grows out of the button, wherever the button is.
  useLayoutEffect(() => {
    const b = button.current?.getBoundingClientRect();
    const p = box.current?.getBoundingClientRect();
    if (!b || !p || !box.current || !p.width) return;
    box.current.style.setProperty('--ox', `${Math.round(b.left + b.width / 2 - p.left)}px`);
    box.current.style.setProperty('--oy', `${Math.round(b.top + b.height / 2 - p.top)}px`);
  });

  // Escape closes it from inside it, and from anywhere while it covers the page or nothing else has the focus.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || box.current?.querySelector('.pick-pop.on')) return;
      const at = document.activeElement;
      if (!modal && !box.current?.contains(at) && at !== button.current && at !== document.body) return;
      e.preventDefault();
      showRef.current(false);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open, modal]);
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (modal) holdFocus(e);
  };
  const status = live ? live.label || 'Working' : '';
  const name = `${agent} chat`;
  return (
    <>
      {modal && <div className="chat-veil" aria-hidden="true" onClick={() => show(false)} />}
      <button ref={button} type="button" className={`chat-b${open ? ' on' : ''}${live ? ' busy' : ''}${asked.length ? ' you' : ''}`} aria-expanded={open} aria-controls="agent-chat"
        aria-keyshortcuts="Meta+K Control+K" title={`${open ? 'Close' : 'Open'} the chat (⌘K)`}
        aria-label={`Agent chat${live ? `, working: ${status}` : ''}${asked.length ? `, needs you: ${asked.length === 1 ? asked[0]!.what : `${asked.length} things`}` : ''}${unread.count ? `, ${unread.count} unread` : ''}`}
        onClick={() => show(!open)}>
        {live ? <Dots /> : <Icon svg={open ? IC.chev : asked.length ? IC.you : IC.ai} />}
        <span className="chat-bl">{live ? status : asked.length ? 'Needs you' : 'Agent'}</span>
        {asked.length > 0 && !open ? <b key={`y${asked.length}`} className="chat-n chat-you" aria-hidden="true">{asked.length > 9 ? '9+' : asked.length}</b>
          : unread.count > 0 && !open && <b key={unread.count} className="chat-n" aria-hidden="true">{unread.count > 9 ? '9+' : unread.count}</b>}
      </button>
      <div ref={box} id="agent-chat" className={`chat${open ? ' on' : ''}`} role="dialog" aria-modal={modal || undefined} aria-label={name}
        inert={!open} onKeyDown={onKey}>
        <header className="chat-h">
          <div>
            <h3><Icon svg={IC.ai} />{agent}</h3>
            <p className="chat-sees" title={line}><span>Sees</span>{line}</p>
          </div>
          <button type="button" className="fly-x" onClick={() => show(false)} aria-label="Close the chat"><Icon svg={IC.x} /></button>
        </header>
        <div className="chat-extra">
          {asked.length > 0 && <p className="chat-wait"><NeedsYou>{asked.length === 1 ? asked[0]!.what : `${asked.length} things wait on you`}</NeedsYou></p>}
          {outside.map((e) => <section className="in-chat you" key={e.id} data-you><h4 className="in-chat-h">{e.createdBy || 'An agent outside the app'} asks</h4><Estimate id={e.id} /></section>)}
          <TroubleCards />
          <div id="chat-extra" />
          {budget.monthlyLimit > 0 && (
            <div className="ctx-spend chat-spend">
              <span>Set aside this month</span><em>{spent.toLocaleString()} of {budget.monthlyLimit.toLocaleString()} {budget.unit}</em>
              <div className="meter"><i style={{ transform: `scaleX(${Math.min(spent / budget.monthlyLimit, 1)})` }} /></div>
            </div>
          )}
        </div>
        <Thread key={`${workspace.id}/${place}`} workspace={workspace} place={place} threads={threads} messages={messages} placeholder={placeholder}
          actions={context.actions} busy={busy} open={open} decision={decision} onDecision={onDecision}
          navigate={(source, dialog) => {
            // On a phone the chat covers the page, so it steps aside and comes back after.
            if (!matchMedia(NARROW).matches) return () => source.isConnected && source.focus({ preventScroll: true });
            setOpen(false);
            if (!dialog) requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
            return () => {
              if (!source.isConnected) return;
              setOpen(true);
              requestAnimationFrame(() => { source.scrollIntoView({ block: 'nearest' }); source.focus({ preventScroll: true }); });
            };
          }} />
      </div>
    </>
  );
}

type ThreadProps = {
  workspace: Doc<'workspace'>; place: string; threads: Doc<'thread'>[]; messages: Doc<'message'>[]; placeholder: string; open: boolean;
  actions: Action[]; busy: boolean;
  decision: Waiting | null; onDecision: () => void; navigate: (source: HTMLButtonElement, dialog: boolean) => () => void;
};

/** The messages about one thing, and the field to add one. */
function Thread({ workspace, place, threads, messages, placeholder, open, actions, busy, decision, onDecision, navigate }: ThreadProps) {
  const thing = useStudio((s) => s.docs.get(place.split(':')[1] ?? '') ?? null);
  const project = thing?.kind === 'project' ? thing as Doc<'project'> : undefined;
  const activity = useStudio((s) => s.activity);
  const providers = useStudio((s) => s.providers);
  const [choice, setChoice] = useChoice(workspace.id, place);
  const notes = useDocs('note', workspace.id);
  const concepts = useDocs('concept', workspace.id);
  const recipes = useDocs('recipe', workspace.id);
  const suggestions = useDocs('suggestion', workspace.id);
  const sheets = useDocs('libraryItem', workspace.id);
  const playbooks = useDocs('playbook', workspace.id);
  const strategies = useDocs('strategy', workspace.id);
  const proposals = useDocs('proposal', workspace.id);
  const peers = useDocs('peer', workspace.id);
  const drafts = useDocs('draft', workspace.id);
  const view = useView(project?.id ?? '');
  const [dropped, setDropped] = useState<File[] | null>(null);
  const [over, setOver] = useState(false);
  const research = useResearch(workspace.id);
  const mainThreads = useMemo(() => threads.filter((t) => !t.data.aside), [threads]);
  const ids = useMemo(() => new Set(mainThreads.map((t) => t.id)), [mainThreads]);
  const live = mainThreads.map((t) => activity.get(t.id)).find(Boolean);
  const latest = [...mainThreads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;

  const saved = useMemo<Saved[]>(() => {
    // No receipt for the very thing on screen: the page shows it.
    const here = (d: { id: string; data: { threadId: string | null } }) => Boolean(d.data.threadId) && (project ? threads.some((t) => t.id === d.data.threadId) : ids.has(d.data.threadId!)) && d.id !== thing?.id;
    return [
      ...notes.filter((n) => here(n) && (n.data.active || n.data.proposed)),
      ...concepts.filter((c) => here(c) && !(thing?.kind === 'campaign' && c.data.campaignId === thing.id)), ...recipes.filter(here),
      ...suggestions.filter(here), ...sheets.filter(here), ...playbooks.filter(here),
      ...strategies.filter(here), ...proposals.filter(here), ...peers.filter(here),
    ];
  }, [notes, concepts, recipes, suggestions, sheets, playbooks, strategies, proposals, peers, threads, ids, thing?.id, project]);
  const list = useMemo(() => (project ? [] : requests(messages.filter((m) => ids.has(m.data.threadId)), saved)), [project, messages, ids, saved]);
  const lastRead = list.filter((r) => !r.queued).at(-1);

  // Research is retried as research, so what it finds is counted with the run.
  const retry = (asked: Doc<'message'>) => {
    const asRun = research.runs.find((r) => r.data.messageId === asked.id);
    if (asRun) return void research.again(asRun);
    void send(workspace.id, place, choice, { text: asked.data.prompt || words(asked), label: asked.data.prompt ? words(asked) : undefined }).catch(failed);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) setDropped([...e.dataTransfer.files]);
  };

  // Latest at the bottom, and kept in view while it grows, until the person scrolls up to read.
  const scroller = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const toEnd = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(() => {
    if (project) return;
    toEnd();
    const observer = new ResizeObserver(() => following.current && toEnd());
    if (scroller.current) observer.observe(scroller.current);
    if (contents.current) observer.observe(contents.current);
    return () => observer.disconnect();
  }, [project]);
  useLayoutEffect(() => {
    if (open) { following.current = true; toEnd(); }
  }, [open]);

  const agentOf = (provider?: string) => providers.find((p) => p.id === provider)?.label ?? 'The agent';
  const edited = project ? editedDraft(view.ws, drafts.filter((d) => d.data.projectId === project.id)) : undefined;
  const cutting = edited ? view.goal?.versionId ?? edited.data.showing : null;
  return (
    <div className={`chat-in${over ? ' over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={drop}>
      {project
        ? <FeedbackRail project={project} workspace={workspace} saved={saved} messages={messages} navigate={navigate} retry={retry} decision={decision} onDecision={onDecision} />
        : (
          <div className="ctx-b chat-log" ref={scroller} tabIndex={-1} aria-label="Messages, oldest first"
            onScroll={(e) => { const el = e.currentTarget; following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 28; }}>
            <div ref={contents}>
              {list.length === 0 && <p className="chat-empty">Ask about what’s on screen. Replies and progress show here.</p>}
              {list.map((r) => (
                <RequestView key={r.id} request={r} workspace={workspace} agent={agentOf(latest?.data.provider)}
                  activity={r === lastRead ? live : undefined}
                  retry={r === lastRead && r.asked && !live ? () => retry(r.asked!) : undefined} />
              ))}
            </div>
          </div>
        )}
      {actions.length > 0 && !live && (
        <div className="chat-tries" aria-label="Ask the agent to">
          {actions.map((a) => (
            <button key={a.label} type="button" className="try" disabled={a.kind === 'run' && (!choice.provider || busy)}
              onClick={() => (a.kind === 'learning' ? go('brand', 'notes')
                : a.kind === 'fill' ? fillAsk(a.text)
                : a.kind === 'research' ? openGenerate(workspace.id, document.activeElement instanceof HTMLElement ? document.activeElement : null)
                : void send(workspace.id, place, choice, { label: a.label, text: a.text, workflow: a.workflow }).catch(failed))}>{a.label}</button>
          ))}
        </div>
      )}
      <AskBox
        draftKey={`${workspace.id}/${place}`}
        placeholder={placeholder}
        choice={choice}
        onChoice={setChoice}
        working={Boolean(live)}
        threadId={latest?.id ?? null}
        files={dropped}
        onFiles={() => setDropped(null)}
        onSend={async (text, attachments) => {
          following.current = true;
          await send(workspace.id, place, choice, { text, attachments, looking: cutting ? { versionId: cutting, shotId: headOf(cutting).shot, t: Math.round(headOf(cutting).t * 10) / 10 } : undefined });
        }}
      />
    </div>
  );
}
