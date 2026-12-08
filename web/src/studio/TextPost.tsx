// A post that is only words, made the way words are made: a few real takes side by side, each shown as
// the feed shows it, changed where it stands, asked about a line at a time, then chosen.
import { useBook } from '../lib/books.ts';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { gapsIn } from '@studio/shared/media';
import { foldAt, rulesOf } from '@studio/shared/posts';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { CommentText, commentMark } from './commentMode.tsx';
import { finalWs } from './Final.tsx';
import { goTo, type Piece } from './piece.ts';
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
  const { limit } = rulesOf(project.data.platform, useBook(project.workspaceId, 'text-limits'));
  const over = text.length > limit;
  return <span className={`tp-count${over ? ' over' : ''}`} title={`${PLATFORM_LABEL[project.data.platform]} takes ${limit.toLocaleString()} characters`}>{text.length.toLocaleString()} / {limit.toLocaleString()}</span>;
}

/** The post in the platform's frame. `clip` shows only what the feed shows before "…more". */
export function PostFrame({ project, text, clip = false, children }: { project: Project; text: string; clip?: boolean; children?: React.ReactNode }) {
  const { name, under } = useAuthor(project);
  const limits = useBook(project.workspaceId, 'text-limits');
  const rules = rulesOf(project.data.platform, limits);
  const fold = foldAt(text, project.data.platform, limits);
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
function Words({ project, draft, active, annotate }: { project: Project; draft: Draft; active: boolean; annotate: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(draft.data.caption);
  const area = useRef<HTMLTextAreaElement>(null);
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
  const all = captionText(value, draft.data.hashtags);
  return (
    <div className="tp-words">
      {editing && !annotate ? (
        <PostFrame project={project} text={value}>
          <textarea ref={area} className="tp-edit" value={value} autoFocus aria-label="The post"
            onChange={(e) => setValue(e.target.value)} onBlur={save}
            onKeyDown={(e) => { if (e.key === 'Escape') { setValue(draft.data.caption); setEditing(false); } }} />
        </PostFrame>
      ) : (
        <div className="tp-shown" onDoubleClick={active ? undefined : () => setEditing(true)}>
          {annotate ? <PostFrame project={project} text={all}>
            <div className="tp-text" {...commentMark(active, 'Post caption', 'caption')}>
              <CommentText active={active} value={draft.data.caption} field="caption" label="Post caption" />
              {all.slice(draft.data.caption.length)}
            </div>
          </PostFrame> : <PostFrame project={project} text={all} />}
        </div>
      )}
      <div className="tp-bar">
        <Count text={all} project={project} />
        <span className="grow" />
        {!editing && !active && <button type="button" className="btn sm" onClick={() => setEditing(true)}><Icon svg={IC.pencil} />Change the words</button>}
        {editing && !annotate && <button type="button" className="btn sm pri" onMouseDown={(e) => e.preventDefault()} onClick={save}>Done</button>}
      </div>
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
export function Writing({ project, piece, draft, mode }: { project: Project; piece: Piece; draft: Draft; mode: { active: boolean; annotate: boolean } }) {
  const { drafts } = piece;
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
      <article className="tp-main" aria-label={`Draft ${draft.data.label}`}>
        <header className="tp-main-h">
          <div><h2>Draft {draft.data.label}</h2>{draft.data.note && <p>{draft.data.note}</p>}</div>
        </header>
        <Words key={draft.id} project={project} draft={draft} {...mode} />
        <Gaps key={`g${draft.id}`} project={project} draft={draft} />
        <div className="tp-go">
          <CopyPost text={postText(draft)} />
          <button type="button" className="btn sm pri" onClick={() => goTo(project.id, finalWs(draft.id))}>Choose this one<Icon svg={IC.ar} /></button>
        </div>
      </article>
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

