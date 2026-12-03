// A comment, answered where it was made.
import { useState, type CSSProperties, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { Dots, LiveStatus } from '../agent/Activity.tsx';
import { useChoice, useThread } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';

export type Anchor = Doc<'comment'>['data']['anchor'];
export type Target = { commentId: string | null; anchor: Anchor; bid: string; about: string };

const TRY: Record<string, string[]> = {
  picture: ['Make it look less staged', 'Warmer light', 'Shorter words on it'],
  item: ['Say it plainer', 'Is this true? Check it'],
  text: ['Shorter', 'Sound more like us', 'Stronger first line'],
  shot: ['Tighten this shot', 'Make it feel more unpolished'],
  sound: ['Quieter here', 'Bring this in later'],
};

type Props = { workspace: Doc<'workspace'>; project: Doc<'project'>; target: Target; thread: Doc<'comment'> | null; style: CSSProperties; onMade: (id: string) => void; onClose: () => void };

/** What has been said in a comment, with the agent shown at work on it only while it is. */
export function Said({ workspace, project, messages }: { workspace: Doc<'workspace'>; project: Doc<'project'>; messages: Doc<'comment'>['data']['messages'] }) {
  const place = `project:${project.id}`;
  const [choice] = useChoice(workspace.id, place);
  const agent = useThread(workspace.id, place);
  const activity = useStudio((s) => (agent ? s.activity.get(agent.id) : undefined));
  const label = useStudio((s) => s.providers.find((p) => p.id === (agent?.data.provider ?? choice.provider))?.label ?? 'The agent');
  const turns = useDocs('message', workspace.id);
  // Dots only when the model is thinking or writing about this comment; otherwise say what is really happening.
  const unanswered = messages.at(-1)?.by === 'user' ? messages.at(-1)!.text : '';
  const running = turns.filter((m) => m.data.threadId === agent?.id && m.data.role === 'user' && !m.data.queued).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
  const mine = Boolean(running?.data.parts.some((p) => p.type === 'text' && p.text.includes(unanswered.slice(0, 100))));
  return (
    <>
      {messages.map((m, i) => (
        <div className="msg" key={i}>
          <i className={`av${m.by === 'agent' ? ' ai' : ' f'}`}>{m.by === 'agent' ? <Icon svg={IC.ai} /> : 'Y'}</i>
          <b>{m.by === 'agent' ? 'Agent' : 'You'}</b>
          <p>{m.text}</p>
        </div>
      ))}
      {unanswered && activity && (
        <div className="msg"><i className="av ai"><Icon svg={IC.ai} /></i><b>Agent</b>
          {!mine ? <p className="soft">Next in line</p>
            : activity.state === 'thinking' || activity.state === 'writing' ? <p aria-label={`${label} is ${activity.state}`}><Dots /></p>
              : <div className="cp-live"><LiveStatus activity={activity} agent={label} /></div>}
        </div>
      )}
    </>
  );
}

export function CommentPop({ workspace, project, target, thread, style, onMade, onClose }: Props) {
  const place = `project:${project.id}`;
  const [choice] = useChoice(workspace.id, place);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const messages = thread?.data.messages ?? [];
  const say = (words: string) => {
    if (!words.trim() || sending) return;
    setSending(true);
    op<{ id: string }>('comment_ask', {
      projectId: project.id, commentId: thread?.id, anchor: thread ? undefined : target.anchor, about: target.about, text: words.trim(),
      provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined,
    }, workspace.id).then((made) => { setText(''); onMade(made.id); }).catch(failed).finally(() => setSending(false));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    say(text);
  };
  const chips = target.anchor.targetId === 'music' || target.anchor.targetId === 'voice' ? TRY.sound! : target.anchor.kind === 'item' ? TRY.item! : target.anchor.kind === 'text' ? TRY.text! : target.about.includes('shot') ? TRY.shot! : TRY.picture!;
  return (
    <div className="cpop on" style={style} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} role="dialog" aria-label={`Comment on ${target.about}`}>
      <div className="cp-h">
        <b>{target.about.replace(/^\w/, (c) => c.toUpperCase())}</b>
        {thread && <button type="button" className="lk" onClick={() => op('comment_resolve', { commentId: thread.id, resolved: !thread.data.resolved }, workspace.id).then(() => !thread.data.resolved && onClose()).catch(failed)}>{thread.data.resolved ? 'Reopen' : 'Resolve'}</button>}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button>
      </div>
      {messages.length > 0 && (
        <div className="cp-b"><Said workspace={workspace} project={project} messages={messages} /></div>
      )}
      <div className="cp-f">
        {messages.length === 0 && <div className="chips">{chips.map((c) => <button type="button" className="chip" key={c} disabled={sending || !choice.provider} onClick={() => say(c)}>{c}</button>)}</div>}
        <form onSubmit={submit}>
          <input className="nin" autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }} placeholder={thread ? 'Reply' : 'What should change?'} maxLength={2000} aria-label="Comment" />
          <button className="btn sm pri" disabled={sending || !text.trim() || !choice.provider}>Send</button>
        </form>
      </div>
    </div>
  );
}
