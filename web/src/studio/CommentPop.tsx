// A comment, answered where it was made.
import { Fragment, useState, type CSSProperties, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { reviewRevisionReady } from '@studio/shared/finalReview';
import { Dots, LiveStatus } from '../agent/Activity.tsx';
import { useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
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

type Revision = NonNullable<Doc<'comment'>['data']['messages'][number]['revision']>;
type Props = { workspace: Doc<'workspace'>; project: Doc<'project'>; target: Target; thread: Doc<'comment'> | null; style?: CSSProperties; onMade: (id: string) => void; onClose: () => void; onReview?: (revision: Revision) => void; docked?: boolean };

/** What has been said in a comment, with the agent shown at work on it only while it is. */
export function Said({ workspace, messages, onReview }: { workspace: Doc<'workspace'>; messages: Doc<'comment'>['data']['messages']; onReview?: Props['onReview'] }) {
  const docs = useStudio((s) => s.docs);
  const activities = useStudio((s) => s.activity);
  const media = useStudio((s) => s.media);
  const providers = useStudio((s) => s.providers);
  const review = (revision: Revision) => {
    const version = docs.get(revision.versionId) as Doc<'version'> | undefined;
    const draft = version?.data.draftId ? docs.get(version.data.draftId) as Doc<'draft'> | undefined : undefined;
    if (!version || version.workspaceId !== workspace.id || !draft || reviewRevisionReady(draft.data, version.data, (id) => media.get(id)) !== revision.cutId) {
      return <small>The revised cut is no longer available.</small>;
    }
    return <button type="button" className="btn sm" onClick={() => onReview?.(revision)}>Review {version.data.label}</button>;
  };
  const status = (m: typeof messages[number]) => {
    if (m.by !== 'user' || !m.requestId) return null;
    const request = docs.get(m.requestId) as Doc<'message'> | undefined;
    const activity = request && activities.get(request.data.threadId);
    const answered = messages.some((reply) => reply.by === 'agent' && reply.requestId === m.requestId);
    const label = providers.find((p) => p.id === request?.data.use?.provider)?.label ?? 'The agent';
    if (m.outcome === 'failed') return <p>Couldn’t finish this request.</p>;
    if (m.outcome === 'stopped') return <p>Request stopped.</p>;
    if (m.outcome === 'done') {
      if (!answered) return <p>The agent finished without replying here.</p>;
      if (onReview && !messages.some((reply) => reply.by === 'agent' && reply.requestId === m.requestId && reply.revision)) {
        return <p>Request finished. No revised cut was attached.</p>;
      }
      return null;
    }
    if (activity && activity.requestId === m.requestId) {
      return activity.state === 'thinking' || activity.state === 'writing'
        ? <p aria-label={`${label} is ${activity.state}`}><Dots /></p>
        : <div className="cp-live"><LiveStatus activity={activity} agent={label} /></div>;
    }
    return request?.data.queued ? <p>Waiting for the agent.</p> : null;
  };
  return (
    <>
      {messages.map((m, i) => {
        const progress = status(m);
        return <Fragment key={i}>
          <div className="msg">
            <i className={`av${m.by === 'agent' ? ' ai' : ' f'}`}>{m.by === 'agent' ? <Icon svg={IC.ai} /> : 'Y'}</i>
            <b>{m.by === 'agent' ? 'Agent' : 'You'}</b>
            <p>{m.text}</p>
            {onReview && m.revision && <div className="cp-revision">{review(m.revision)}</div>}
          </div>
          {progress && <div className="msg" role="status"><i className="av ai"><Icon svg={IC.ai} /></i><b>Agent</b>{progress}</div>}
        </Fragment>;
      })}
    </>
  );
}

export function CommentPop({ workspace, project, target, thread, style, onMade, onClose, onReview, docked = false }: Props) {
  const place = `project:${project.id}`;
  const [choice] = useChoice(workspace.id, place);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const messages = thread?.data.messages ?? [];
  const say = (words: string) => {
    if (!words.trim() || sending || (target.commentId && !thread)) return;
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
  const audio = ['music', 'voice', 'mixed'].includes(target.anchor.review?.lane ?? target.anchor.targetId);
  const chips = audio ? TRY.sound! : target.anchor.kind === 'item' ? TRY.item! : target.anchor.kind === 'text' || target.anchor.review?.lane === 'words' ? TRY.text! : target.about.includes('shot') ? TRY.shot! : TRY.picture!;
  return (
    <div className="cpop on" style={style} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
      if (!docked || e.key !== 'Tab') return;
      const focusable = [...e.currentTarget.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled),a[href]')];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (e.shiftKey ? e.target === first : e.target === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }} role="dialog" aria-label={`Comment on ${target.about}`}>
      <div className="cp-h">
        <b>{target.about.replace(/^\w/, (c) => c.toUpperCase())}</b>
        {thread && <button type="button" className="lk" onClick={() => op('comment_resolve', { commentId: thread.id, resolved: !thread.data.resolved }, workspace.id).then(() => !thread.data.resolved && onClose()).catch(failed)}>{thread.data.resolved ? 'Reopen' : 'Resolve'}</button>}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button>
      </div>
      {messages.length > 0 && (
        <div className="cp-b"><Said workspace={workspace} messages={messages} onReview={onReview} /></div>
      )}
      <div className="cp-f">
        {messages.length === 0 && <div className="chips">{chips.map((c) => <button type="button" className="chip" key={c} disabled={sending || !choice.provider} onClick={() => say(c)}>{c}</button>)}</div>}
        <form onSubmit={submit}>
          <input className="nin" autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation(); }} placeholder={thread ? 'Reply' : 'What should change?'} maxLength={2000} aria-label="Comment" />
          <button className="btn sm pri" disabled={sending || !text.trim() || !choice.provider || Boolean(target.commentId && !thread)}>Send</button>
        </form>
      </div>
    </div>
  );
}
