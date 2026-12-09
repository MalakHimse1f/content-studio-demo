// A comment, made where the thing is. It is saved and waits with the others: nothing starts until Act is pressed.
import { Fragment, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { reviewRevisionReady } from '@studio/shared/finalReview';
import { Dots, LiveStatus } from '../agent/Activity.tsx';
import { op } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { CUT, isSoundPlace, replaceKind, slotOf } from '@studio/shared/media';
import { replaceWith } from './replace.tsx';
import { failed } from '../shell/Toasts.tsx';
import { ArrowPop } from '../ui/ArrowPop.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { saveComment } from './Side.tsx';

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
type Props = {
  workspace: Doc<'workspace'>; project: Doc<'project'>; target: Target; thread: Doc<'comment'> | null;
  /** The marker (or words) its arrow points at, and the area it stays inside. */
  at: () => Element | null; within?: () => Element | null; prefer?: 'below' | 'above'; leaving?: boolean;
  onMade: (id: string) => void; onClose: () => void; onReview?: (revision: Revision) => void; focusReply?: boolean; saved?: boolean; unavailable?: boolean;
};

/** The marker of a comment, or of the one being written, inside `root`. */
export const markerOf = (root: Element | null | undefined, commentId: string | null) =>
  root?.querySelector(`[data-pin="${CSS.escape(commentId ?? 'new')}"]`) ?? null;

export function CommentStatus({ message, messages, request, revision, inThread }: {
  message: Doc<'comment'>['data']['messages'][number]; messages: Doc<'comment'>['data']['messages'];
  request?: Doc<'message'>; revision?: boolean; inThread?: boolean;
}) {
  const id = message.requestId ?? request?.id;
  const asked = useStudio((s) => request ?? (id ? s.docs.get(id) as Doc<'message'> | undefined : undefined));
  const activity = useStudio((s) => asked ? s.activity.get(asked.data.threadId) : undefined);
  const label = useStudio((s) => s.providers.find((p) => p.id === asked?.data.use?.provider)?.label ?? 'The agent');
  if (message.by !== 'user' || !id) return null;
  const replies = messages.filter((reply) => reply.by === 'agent' && reply.requestId === id);
  const show = (body: ReactNode) => inThread
    ? <div className="msg" role="status"><i className="av ai"><Icon svg={IC.ai} /></i><b>Agent</b>{body}</div>
    : body;
  if (message.outcome === 'failed') return show(<p role="status">Couldn’t finish this request.</p>);
  if (message.outcome === 'stopped') return show(<p role="status">Request stopped.</p>);
  if (message.outcome === 'done') {
    if (!replies.length) return show(<p>The agent finished without replying here.</p>);
    if (revision && !replies.some((m) => m.revision)) return show(<p>Request finished. No revised cut was attached.</p>);
    return null;
  }
  if (activity && activity.requestId === id) {
    return show(activity.state === 'thinking' || activity.state === 'writing'
      ? <p role="status" aria-label={`${label} is ${activity.state}`}><Dots /></p>
      : <div className="cp-live"><LiveStatus activity={activity} agent={label} /></div>);
  }
  return asked?.data.queued ? show(<p role="status">Waiting for the agent.</p>) : null;
}

/** What has been said in a comment, with the agent shown at work on it only while it is. */
export function Said({ workspace, messages, onReview }: { workspace: Doc<'workspace'>; messages: Doc<'comment'>['data']['messages']; onReview?: Props['onReview'] }) {
  const docs = useStudio((s) => s.docs);
  const media = useStudio((s) => s.media);
  const review = (revision: Revision) => {
    const version = docs.get(revision.versionId) as Doc<'version'> | undefined;
    const draft = version?.data.draftId ? docs.get(version.data.draftId) as Doc<'draft'> | undefined : undefined;
    if (!version || version.workspaceId !== workspace.id || !draft || reviewRevisionReady(draft.data, version.data, (id) => media.get(id)) !== revision.cutId) {
      return <small>The revised cut is no longer available.</small>;
    }
    return <button type="button" className="btn sm" onClick={() => onReview?.(revision)}>Review {version.data.label}</button>;
  };
  // The person's words and where they stand stay here. What the agent says back is in the Agent popover.
  const answered = messages.some((m) => m.by === 'agent' && !m.revision);
  return (
    <>
      {messages.map((m, i) => (m.by === 'agent'
        ? (onReview && m.revision ? <div className="cp-revision" key={i}>{review(m.revision)}</div> : null)
        : (
          <Fragment key={i}>
            <div className="msg">
              <i className="av f">Y</i>
              <b>You</b>
              <p>{m.text}</p>
            </div>
            <CommentStatus message={m} messages={messages} revision={Boolean(onReview)} inThread />
          </Fragment>
        )))}
      {answered && <p className="cp-inchat">The agent answered in the chat. <button type="button" className="lk" onClick={() => dispatchEvent(new Event('studio:open-chat'))}>Open it</button></p>}
    </>
  );
}

/** The made asset a comment is on, when it is one that a real file can replace: a picture, a clip, the video, a sound. */
function useReplaceable(project: Doc<'project'>, anchor: Anchor) {
  const drafts = useDocs('draft', project.workspaceId!).filter((d) => d.data.projectId === project.id);
  const docs = useStudio((s) => s.docs);
  const cut = anchor.card?.startsWith('cut:') ? anchor.card.slice(4) : '';
  const sound = isSoundPlace(anchor.targetId) ? anchor.targetId : '';
  const fromVersion = anchor.versionId ? docs.get(anchor.versionId) as Doc<'version'> | undefined : undefined;
  const draft = cut ? drafts.find((d) => d.id === cut)
    : sound ? drafts.find((d) => d.id === fromVersion?.data.draftId)
    : drafts.find((d) => d.data.frames.some((f) => f.id === anchor.targetId) || d.data.video?.shots.some((s) => s.id === anchor.targetId));
  if (!draft) return null;
  const place = cut ? CUT : sound || anchor.targetId;
  const version = (anchor.versionId && fromVersion?.data.draftId === draft.id ? fromVersion : docs.get(draft.data.showing ?? '')) as Doc<'version'> | undefined;
  if (!version || version.kind !== 'version') return null;
  const made = isSoundPlace(place) ? Boolean(version.data.edit[place]) : Boolean(slotOf(version.data, place)?.media);
  return made ? { draft, version, place } : null;
}

export function CommentPop({ workspace, project, target, thread, at, within, prefer, leaving, onMade, onClose, onReview, focusReply = true, saved = false, unavailable = false }: Props) {
  const [textOf, setText] = useState('');
  const [sending, setSending] = useState(false);
  const reply = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (focusReply) reply.current?.focus({ preventScroll: true }); }, [focusReply]);
  const messages = thread?.data.messages ?? [];
  const state = thread?.data.state;
  const pending = state === 'pending';
  const [text, setTextTo] = [textOf, setText];
  const say = (words: string) => {
    if (unavailable || !words.trim() || sending || (target.commentId && !thread) || state === 'acting') return;
    setSending(true);
    saveComment(workspace.id, { projectId: project.id, commentId: thread?.id, anchor: thread ? undefined : target.anchor, about: target.about, text: words.trim() })
      .then((made) => { setTextTo(''); onMade(made.id); }).catch(failed).finally(() => setSending(false));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    say(text);
  };
  const swap = useReplaceable(project, target.anchor);
  const file = useRef<HTMLInputElement>(null);
  const [swapping, setSwapping] = useState(false);
  // A comment with a file attached: the file goes in now, in place of what was made, and the words wait for Act.
  const attach = (given: File | undefined) => {
    if (!given || !swap) return;
    setSwapping(true);
    void replaceWith(swap.draft, swap.version.id, swap.place, given).then((done) => {
      if (done && text.trim()) say(`I put my own file (${given.name}) in its place. ${text.trim()}`);
    }).finally(() => setSwapping(false));
  };
  const audio = ['music', 'voice', 'mixed'].includes(target.anchor.review?.lane ?? target.anchor.targetId);
  const chips = audio ? TRY.sound! : target.anchor.kind === 'item' ? TRY.item! : target.anchor.kind === 'text' || target.anchor.review?.lane === 'words' ? TRY.text! : target.about.includes('shot') ? TRY.shot! : TRY.picture!;
  return (
    <ArrowPop className="cpop" at={at} within={within} prefer={prefer} leaving={leaving} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} onKeyDown={(e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    }} aria-label={`Comment on ${target.about}`}>
      <div className="cp-h">
        <b>{target.about.replace(/^\w/, (c) => c.toUpperCase())}</b>
        {thread && !state && <button type="button" className="lk" onClick={() => op('comment_resolve', { commentId: thread.id, resolved: !thread.data.resolved }, workspace.id).then(() => !thread.data.resolved && onClose()).catch(failed)}>{thread.data.resolved ? 'Reopen' : 'Resolve'}</button>}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button>
      </div>
      {saved && <p className="cp-saved">Saved comment · original location unavailable</p>}
      {unavailable && <p className="cp-saved" role="status">Choose a current target or select words that appear once in the field.</p>}
      {messages.length > 0 && (
        <div className="cp-b"><Said workspace={workspace} messages={messages} onReview={onReview} /></div>
      )}
      {thread && state && (
        <p className="cp-state" role="status">
          {pending ? 'Saved, waiting. Nothing starts until you press Act.' : state === 'acting' ? 'Being acted on now.' : `${thread.data.outcome === 'done' ? 'Done' : 'No change'}. What the agent did is in the chat.`}
          {pending && <button type="button" className="lk" onClick={() => void op('comment_remove', { commentId: thread.id }, workspace.id).then(onClose).catch(failed)}>Delete</button>}
        </p>
      )}
      <div className="cp-f">
        {messages.length === 0 && <div className="chips">{chips.map((c) => <button type="button" className="chip" key={c} disabled={unavailable || sending} onClick={() => say(c)}>{c}</button>)}</div>}
        <form onSubmit={submit}>
          <input className="nin" ref={reply} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation(); }} placeholder={pending ? 'Change the words' : state === 'acting' ? 'Being acted on' : thread ? 'Add to it' : 'What should change?'} disabled={state === 'acting'} maxLength={2000} aria-label="Comment" />
          <button className="btn sm pri" disabled={unavailable || sending || !text.trim() || state === 'acting' || Boolean(target.commentId && !thread)}>Save</button>
        </form>
        {swap && (
          <div className="cp-swap">
            <button type="button" className="lk" disabled={swapping} onClick={() => file.current?.click()}>{swapping ? 'Adding your file' : `Replace with my ${replaceKind(swap.draft.data, swap.place).word}`}</button>
            <small>The old one is kept.</small>
            <input ref={file} type="file" hidden accept={replaceKind(swap.draft.data, swap.place).accept} onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        )}
      </div>
    </ArrowPop>
  );
}
