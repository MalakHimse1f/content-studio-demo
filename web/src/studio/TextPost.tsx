// A post that is only words, made the way words are made: a few real takes side by side, each shown as
// the feed shows it, changed where it stands, asked about a line at a time, then chosen.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { gapsIn } from '@studio/shared/media';
import { foldAt, rulesOf } from '@studio/shared/posts';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { CommentPop, type Target } from './CommentPop.tsx';
import { finalWs } from './Final.tsx';
import { closeComment, goTo, useView, type Piece } from './piece.ts';
import { track } from './send.ts';
import { captionText, copy } from './versions.ts';

type Project = Doc<'project'>;
type Draft = Doc<'draft'>;

/** The whole post as it would be pasted. */
export const postText = (draft: Draft) => captionText(draft.data.caption, draft.data.hashtags);

/** Who the post goes out as, the way the platform names them. */
function useAuthor(project: Project) {
  const docs = useStudio((s) => s.docs);
  const account = project.data.accountId ? (docs.get(project.data.accountId) as Doc<'account'> | undefined) : undefined;
  const workspace = docs.get(project.workspaceId!) as Doc<'workspace'> | undefined;
  const name = account?.data.name ?? workspace?.data.name ?? 'Your account';
  const handle = account?.data.platforms.find((p) => p.platform === project.data.platform)?.handle.replace(/^@/, '') ?? '';
  const under = project.data.platform === 'linkedin' ? account?.data.role ?? '' : handle ? `@${handle}` : '';
  return { name, under };
}

/** How long it runs against what the platform takes. */
export function Count({ text, project }: { text: string; project: Project }) {
  const { limit } = rulesOf(project.data.platform);
  const over = text.length > limit;
  return <span className={`tp-count${over ? ' over' : ''}`} title={`${PLATFORM_LABEL[project.data.platform]} takes ${limit.toLocaleString()} characters`}>{text.length.toLocaleString()} / {limit.toLocaleString()}</span>;
}

/** The post in the platform's frame. `clip` shows only what the feed shows before "…more". */
export function PostFrame({ project, text, clip = false, children }: { project: Project; text: string; clip?: boolean; children?: React.ReactNode }) {
  const { name, under } = useAuthor(project);
  const rules = rulesOf(project.data.platform);
  const fold = foldAt(text, project.data.platform);
  return (
    <div className={`tp-frame ${project.data.platform}`}>
      <div className="tp-who"><i className="av f">{name.slice(0, 1).toUpperCase()}</i><div><b>{name}</b>{under && <small>{under}</small>}</div></div>
      {children ?? (
        <div className="tp-text">
          {fold === null ? text : clip
            ? <>{text.slice(0, fold).trimEnd()}<span className="tp-more">{rules.more}</span></>
            : <>{text.slice(0, fold).trimEnd()}<span className="tp-fold" aria-label="The feed shows the post down to here"><i /><em>{rules.more}</em></span>{text.slice(fold).trimStart()}</>}
        </div>
      )}
    </div>
  );
}

/** The words, shown as posted; a click puts them in place to change. Picking out words offers to ask about them. */
function Words({ project, draft, onAsk }: { project: Project; draft: Draft; onAsk: (quote: string, at: DOMRect) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(draft.data.caption);
  const [picked, setPicked] = useState<{ quote: string; at: DOMRect } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const shown = useRef<HTMLDivElement>(null);
  // What arrives from elsewhere is shown, but never over words being typed.
  useEffect(() => {
    if (!editing) setValue(draft.data.caption);
  }, [draft.data.caption, editing]);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, editing]);
  const save = () => {
    setEditing(false);
    const next = value.replace(/\s+$/, '');
    if (next && next !== draft.data.caption) void track(op('draft_save', { id: draft.id, rev: draft.rev, draft: { caption: next } }, draft.workspaceId!)).catch(failed);
    else setValue(draft.data.caption);
  };
  const pick = () => {
    const sel = getSelection();
    const quote = sel?.toString().trim() ?? '';
    if (!sel || quote.length < 3 || !shown.current?.contains(sel.anchorNode)) return setPicked(null);
    setPicked({ quote: quote.slice(0, 1000), at: sel.getRangeAt(0).getBoundingClientRect() });
  };
  const all = captionText(value, draft.data.hashtags);
  return (
    <div className="tp-words">
      {editing ? (
        <PostFrame project={project} text={value}>
          <textarea ref={area} className="tp-edit" value={value} autoFocus aria-label="The post"
            onChange={(e) => setValue(e.target.value)} onBlur={save}
            onKeyDown={(e) => { if (e.key === 'Escape') { setValue(draft.data.caption); setEditing(false); } }} />
        </PostFrame>
      ) : (
        <div ref={shown} className="tp-shown" onMouseUp={pick} onKeyUp={pick} onDoubleClick={() => setEditing(true)}>
          <PostFrame project={project} text={all} />
        </div>
      )}
      <div className="tp-bar">
        <Count text={all} project={project} />
        <span className="grow" />
        {!editing && <button type="button" className="btn sm" onClick={() => setEditing(true)}><Icon svg={IC.pencil} />Change the words</button>}
        {editing && <button type="button" className="btn sm pri" onMouseDown={(e) => e.preventDefault()} onClick={save}>Done</button>}
      </div>
      {picked && !editing && (
        <button type="button" className="btn sm pri tp-ask" style={{ left: picked.at.left + picked.at.width / 2, top: picked.at.top - 40 } as CSSProperties}
          onMouseDown={(e) => e.preventDefault()} onClick={() => { onAsk(picked.quote, picked.at); setPicked(null); getSelection()?.removeAllRanges(); }}>
          Ask about this
        </button>
      )}
    </div>
  );
}

/** What only the person knows, asked where the post needs it. The answer goes straight into the words. */
function Gaps({ project, draft }: { project: Project; draft: Draft }) {
  const gaps = gapsIn(draft.data.caption);
  const [said, setSaid] = useState<Record<string, string>>({});
  if (!gaps.length) return null;
  const put = (e: FormEvent, gap: string) => {
    e.preventDefault();
    const answer = said[gap]?.trim();
    if (!answer) return;
    const caption = draft.data.caption.split(gap).join(answer);
    void track(op('draft_save', { id: draft.id, rev: draft.rev, draft: { caption } }, draft.workspaceId!))
      // Kept on the board in their words, so it counts as something they said and the next draft knows it.
      .then(() => op('board_add', { projectId: project.id, items: [{ kind: 'sticky', title: gap.slice(1, -1).slice(0, 80), text: answer.slice(0, 200) }] }, draft.workspaceId!))
      .then(() => setSaid((s) => ({ ...s, [gap]: '' })))
      .catch(failed);
  };
  return (
    <section className="tp-gaps" aria-label="Only you know">
      <h3>Only you know</h3>
      {gaps.map((gap) => (
        <form key={gap} className="tp-gap" onSubmit={(e) => put(e, gap)}>
          <span>{gap.slice(1, -1)}</span>
          <input className="nin" value={said[gap] ?? ''} onChange={(e) => setSaid({ ...said, [gap]: e.target.value })} placeholder="What really happened, in your words" aria-label={gap.slice(1, -1)} maxLength={400} />
          <button className="btn sm" disabled={!said[gap]?.trim()}>Put it in</button>
        </form>
      ))}
    </section>
  );
}

/** Questions asked about parts of this draft, each with the words it was about. */
function Asked({ comments, onOpen }: { comments: Doc<'comment'>[]; onOpen: (c: Doc<'comment'>, at: DOMRect) => void }) {
  if (!comments.length) return null;
  return (
    <section className="tp-asked" aria-label="Asked about">
      {comments.map((c) => {
        const last = c.data.messages.at(-1);
        return (
          <button type="button" key={c.id} className="tp-q" onClick={(e) => onOpen(c, e.currentTarget.getBoundingClientRect())}>
            {c.data.anchor.quote && <q>{c.data.anchor.quote}</q>}
            <span>{last ? `${last.by === 'agent' ? 'Agent' : 'You'}: ${last.text}` : ''}</span>
          </button>
        );
      })}
    </section>
  );
}

export function Writing({ workspace, project, piece, draft }: { workspace: Doc<'workspace'>; project: Project; piece: Piece; draft: Draft }) {
  const { drafts, comments } = piece;
  const [local, setAsking] = useState<{ target: Target; thread: Doc<'comment'> | null; at: DOMRect } | null>(null);
  const main = useRef<HTMLElement>(null);
  const view = useView(project.id);
  const goal = view.goal?.comment?.stage === 'canvas' ? view.goal : null;
  const reached = comments.find((c) => c.id === goal?.comment?.id);
  useLayoutEffect(() => {
    if (!reached || !goal?.comment || !main.current) { setAsking(null); return; }
    const at = main.current.getBoundingClientRect();
    setAsking({ at, thread: reached, target: { commentId: reached.id, bid: draft.id, about: goal.comment.about, anchor: reached.data.anchor } });
  }, [goal?.n, reached?.id, draft.id]);
  const asking = local;
  const open = comments.filter((c) => !c.data.resolved && c.data.anchor.targetId === draft.id && c.data.anchor.kind === 'text');
  const thread = asking?.thread ? comments.find((c) => c.id === asking.thread!.id) ?? null : null;
  const ask = (quote: string, at: DOMRect) => setAsking({ at, thread: null, target: { commentId: null, bid: draft.id, about: `“${quote.length > 48 ? `${quote.slice(0, 46)}…` : quote}”`, anchor: { kind: 'text', targetId: draft.id, x: null, y: null, t: null, versionId: null, quote, stage: 'drafts' } } });
  const reopen = (c: Doc<'comment'>, at: DOMRect) => setAsking({ at, thread: c, target: { commentId: c.id, bid: draft.id, about: c.data.anchor.quote ? `“${c.data.anchor.quote.slice(0, 46)}”` : `draft ${draft.data.label}`, anchor: c.data.anchor } });
  const left = asking ? Math.max(8, Math.min(asking.at.left, innerWidth - 352)) : 0;
  const top = asking ? Math.max(8, Math.min(asking.at.bottom + 10, innerHeight - 320)) : 0;
  return (
    <div className="tp-page">
      {drafts.length > 1 && (
        <div className="tp-takes" role="tablist" aria-label="Drafts">
          {drafts.map((d) => (
            <button type="button" role="tab" key={d.id} aria-selected={d.id === draft.id} className={`tp-take${d.id === draft.id ? ' on' : ''}`} onClick={() => goTo(project.id, d.id)}>
              <span className="tp-take-h"><b>Draft {d.data.label}</b>{d.data.note && <small>{d.data.note}</small>}</span>
              <PostFrame project={project} text={postText(d)} clip />
              <Count text={postText(d)} project={project} />
            </button>
          ))}
        </div>
      )}
      <article className="tp-main" ref={main} aria-label={`Draft ${draft.data.label}`}>
        <header className="tp-main-h">
          <div><h2>Draft {draft.data.label}</h2>{draft.data.note && <p>{draft.data.note}</p>}</div>
        </header>
        <Words key={draft.id} project={project} draft={draft} onAsk={ask} />
        <Gaps key={`g${draft.id}`} project={project} draft={draft} />
        <Asked comments={open} onOpen={reopen} />
        <div className="tp-go">
          <CopyPost text={postText(draft)} />
          <button type="button" className="btn sm pri" onClick={() => goTo(project.id, finalWs(draft.id))}>Choose this one<Icon svg={IC.ar} /></button>
        </div>
      </article>
      {asking && (
        <CommentPop key={goal?.n ?? asking.target.commentId ?? draft.id} workspace={workspace} project={project} target={asking.target} thread={thread} style={{ position: 'fixed', left, top, width: 'min(340px, calc(100vw - 16px))' }}
          onMade={(id) => setAsking((a) => (a ? { ...a, thread: comments.find((c) => c.id === id) ?? ({ id } as Doc<'comment'>) } : a))}
          onClose={() => { setAsking(null); if (goal) closeComment(project.id, goal.n); }} />
      )}
    </div>
  );
}

/** Taking the words, said to be a draft while something in them is still blank. */
function CopyPost({ text }: { text: string }) {
  const blank = gapsIn(text).length > 0;
  return <button type="button" className="btn sm" onClick={() => void copy(text, blank ? 'Copied the draft. It still has blanks to fill in.' : 'Copied. Paste it into the post.')}><Icon svg={IC.copy} />{blank ? 'Copy the draft' : 'Copy the text'}</button>;
}

/** For the Final step and the schedule: the post as it goes out, with a way to take the words. */
export function FinalPost({ project, text }: { project: Project; text: string }) {
  return (
    <div className="tp-final">
      <PostFrame project={project} text={text} />
      <div className="tp-bar"><Count text={text} project={project} /><span className="grow" /><CopyPost text={text} /></div>
    </div>
  );
}

