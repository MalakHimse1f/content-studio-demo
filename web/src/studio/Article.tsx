import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { articleImages, articleMarkdown, articleOf, articlePlacement, articleProblems, articleSections, canOmitArticleAlt, hasLegacyArticleFrames, type Article, type ArticleImage, type InlineImage } from '@studio/shared/article';
import type { Doc, MediaInfo } from '@studio/shared/domain';
import type { Components } from 'react-markdown';
import { Markdown } from '../agent/Markdown.tsx';
import { op, upload } from '../lib/api.ts';
import { useDoc, useDocs, useStudio } from '../lib/store.ts';
import { useFinal } from '../schedule/tasks.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { articleExport, downloadArticle, mediaUrl } from './articleExport.ts';
import { hasArticleEdits, mergeArticleEdit, setArticleEdit, updateArticleEdit, useArticleEdit, type ArticleFields, type ArticleSession } from './articleSession.ts';
import { commentMark } from './commentMode.tsx';
import { useChecks } from './Checks.tsx';
import { Approved, finalWs } from './Final.tsx';
import { goTo, type Piece } from './piece.ts';
import { track } from './send.ts';
import { copy } from './versions.ts';

type Draft = Doc<'draft'>;
type Project = Doc<'project'>;
type Version = Doc<'version'>;

export function ArticleDocument({ article, mode }: { article: Article; mode?: { active: boolean; annotate: boolean } }) {
  const active = mode?.active ?? false;
  const annotate = mode?.annotate ?? false;
  const text = useMemo(() => articleMarkdown(article, (id, figure) => mediaUrl(id) + (annotate ? '?figure=' + encodeURIComponent(figure) : '')), [article, annotate]);
  const blocks = useMemo<Components | undefined>(() => annotate ? {
    p: ({ node: _, ...props }) => <p {...props} {...commentMark(active, 'Article paragraph', 'article', 'quote')} />,
    h1: ({ node: _, ...props }) => <h1 {...props} {...commentMark(active, 'Article heading', 'article', 'quote')} />,
    h2: ({ node: _, ...props }) => <h2 {...props} {...commentMark(active, 'Article heading', 'article', 'quote')} />,
    h3: ({ node: _, ...props }) => <h3 {...props} {...commentMark(active, 'Article heading', 'article', 'quote')} />,
    h4: ({ node: _, ...props }) => <h4 {...props} {...commentMark(active, 'Article heading', 'article', 'quote')} />,
    h5: ({ node: _, ...props }) => <h5 {...props} {...commentMark(active, 'Article heading', 'article', 'quote')} />,
    h6: ({ node: _, ...props }) => <h6 {...props} {...commentMark(active, 'Article heading', 'article', 'quote')} />,
    li: ({ node: _, ...props }) => <li {...props} {...commentMark(active, 'Article list item', 'article', 'quote')} />,
    th: ({ node: _, ...props }) => <th {...props} {...commentMark(active, 'Article table heading', 'article', 'quote')} />,
    td: ({ node: _, ...props }) => <td {...props} {...commentMark(active, 'Article table cell', 'article', 'quote')} />,
    img: ({ src, alt }) => {
      if (typeof src !== 'string' || !src.startsWith('/media/')) return <a href={String(src)} target="_blank" rel="noreferrer noopener">{alt || 'picture'}</a>;
      const [url, key] = src.split('?figure=');
      return <img src={url} alt={alt ?? ''} draggable={false}
        {...(key ? commentMark(active, alt || 'Article image', 'figure:' + decodeURIComponent(key), 'spot') : {})} />;
    },
  } : undefined, [active, annotate]);
  return <article className="article-document">{text.trim() ? <Markdown text={text} blocks={blocks} /> : <p>Nothing is written yet.</p>}</article>;
}

export function ArticleHandoff({ article, title }: { article: Article; title: string }) {
  const media = useStudio((s) => s.media);
  const handoff = useMemo(() => articleExport(article, (id) => media.get(id)?.mime), [article, media]);
  const [busy, setBusy] = useState(false);
  const take = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await downloadArticle(handoff, article.headline || title);
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="article-actions">
      <button type="button" className="btn sm" title={handoff.paths.size ? 'Copy Markdown with relative image paths. The ZIP includes the images.' : undefined} onClick={() => void copy(handoff.markdown, 'Copied the article Markdown.')}><Icon svg={IC.copy} />Copy Markdown</button>
      <button type="button" className="btn sm pri article-download" aria-disabled={busy || undefined} onClick={() => void take()}><Icon svg={IC.dl} />{busy ? 'Preparing download…' : handoff.paths.size ? 'Download Markdown and images (.zip)' : 'Download Markdown'}</button>
    </div>
  );
}

const newFigure = (): ArticleImage => ({ id: crypto.randomUUID(), media: null, alt: '', caption: '' });

function ImageFields({ image, files, onChange, onSelect, onUpload }: {
  image: ArticleImage; files: MediaInfo[]; onChange: (patch: Partial<ArticleImage>) => void; onSelect: (media: string | null) => void; onUpload: (file: File) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      {image.media && <img className="article-thumb" src={mediaUrl(image.media)} alt={image.alt} />}
      <div className="article-actions">
        <button type="button" className="btn sm" onClick={() => picker.current?.click()}>{image.media ? 'Upload replacement' : 'Upload image'}</button>
        <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) onUpload(file);
        }} />
        {files.length > 0 && (
          <label>Reuse an image
            <select className="nin" value={image.media ?? ''} onChange={(e) => onSelect(e.target.value || null)}>
              <option value="">Choose an existing image</option>
              {files.map((file) => <option value={file.id} key={file.id}>{file.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <label>Alt text<input className="nin" value={image.alt} maxLength={300} onChange={(e) => onChange({ alt: e.target.value })} /></label>
      <label>Caption or credit<input className="nin" value={image.caption} maxLength={801} onChange={(e) => onChange({ caption: e.target.value })} /></label>
    </>
  );
}

function ArticleEditor({ project, draft, board, latest, session, onClose }: {
  project: Project; draft: Draft; board: Piece['board']; latest: ArticleFields; session: ArticleSession; onClose: () => void;
}) {
  const { value, conflicts } = mergeArticleEdit(session, latest);
  const { body, ...layout } = value;
  const busy = session.savedRev ? 'Saved. Waiting for the latest draft…' : session.busy;
  const { uploaded } = session;
  const media = useStudio((s) => s.media);
  const library = useDocs('libraryItem', project.workspaceId);
  const versions = useDocs('version', project.workspaceId);
  const drafts = useDocs('draft', project.workspaceId);
  const sections = useMemo(() => articleSections(body), [body]);
  const files = useMemo(() => {
    const ids = new Set([
      ...board.map(({ data }) => data.media),
      ...library.flatMap(({ data }) => data.media.map((item) => item.media)),
      ...drafts.flatMap(({ data }) => data.article ? articleImages(articleOf(data)).map(({ media }) => media) : []),
      ...versions.flatMap(({ data }) => [...data.items.map((item) => item.media), ...(data.article ? articleImages(data.article).map(({ media }) => media) : [])]),
    ]);
    const found = [...ids].flatMap((id) => id ? media.get(id) ?? [] : []).filter((file) => file.mime.startsWith('image/'));
    return [...new Map([...found, ...uploaded].map((file) => [file.id, file])).values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [board, library, drafts, versions, media, uploaded]);
  const update = (change: (edit: ArticleSession) => ArticleSession) => updateArticleEdit(draft.id, (edit) => {
    const merged = mergeArticleEdit(edit, latest);
    return change(merged.conflicts.length ? edit : { ...edit, base: latest, value: merged.value });
  }, session);
  const patch = (change: Partial<ArticleFields>) => update((edit) => ({ ...edit, value: { ...edit.value, ...change } }));
  const figure = (id: string, change: (image: ArticleImage) => Partial<InlineImage>) => {
    if (layout.hero?.id === id) patch({ hero: { ...layout.hero, ...change(layout.hero) } });
    else patch({ inline: layout.inline.map((image) => image.id === id ? { ...image, ...change(image) } : image) });
  };
  const replace = (image: ArticleImage, media: string | null) => media === image.media ? {} : { media, alt: '', caption: '' };
  const attach = async (id: string, file: File) => {
    update((edit) => ({ ...edit, busy: 'Uploading image…' }));
    try {
      const added = await upload(file);
      if (!added.mime.startsWith('image/')) throw new Error('Choose an image file.');
      updateArticleEdit(draft.id, (edit) => ({
        ...edit, uploaded: [...edit.uploaded, added], value: layout.hero?.id === id
          ? { ...edit.value, hero: { ...layout.hero, ...replace(layout.hero, added.id) } }
          : { ...edit.value, inline: layout.inline.map((image) => image.id === id ? { ...image, ...replace(image, added.id) } : image) },
      }));
    } catch (error) {
      failed(error);
    } finally {
      updateArticleEdit(draft.id, (edit) => ({ ...edit, busy: null }));
    }
  };
  const move = (index: number, to: number) => {
    const next = [...layout.inline];
    [next[index], next[to]] = [next[to]!, next[index]!];
    patch({ inline: next });
  };
  const fields = (image: ArticleImage) => <ImageFields image={image} files={files} onChange={(change) => figure(image.id, () => change)}
    onSelect={(file) => figure(image.id, (current) => replace(current, file))} onUpload={(file) => void attach(image.id, file)} />;
  const resolve = (preferSaved: boolean) => update((edit) => ({
    ...edit, base: latest, value: mergeArticleEdit(edit, latest, preferSaved).value,
  }));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || conflicts.length) return;
    update((edit) => ({ ...edit, busy: 'Saving draft…' }));
    try {
      const inline = layout.inline.map((image) => ({ ...image, after: articlePlacement(image.after, sections) }));
      const keepFrames = hasLegacyArticleFrames(draft.data) && body === latest.body && JSON.stringify(inline) === JSON.stringify(latest.inline);
      const { headline, imageBrief, hero } = layout;
      const draftPatch = keepFrames ? { article: { headline, imageBrief, hero } } : { body, article: { headline, imageBrief, hero, inline } };
      const saved = await track(op<{ rev: number }>('draft_save', { id: draft.id, rev: draft.rev, draft: draftPatch }, project.workspaceId));
      updateArticleEdit(draft.id, (edit) => ({ ...edit, savedRev: saved.rev }));
    } catch (error) {
      failed(error);
    } finally {
      updateArticleEdit(draft.id, (edit) => ({ ...edit, busy: null }));
    }
  };
  return (
    <form className="article-editor" onSubmit={(e) => void save(e)}>
      <fieldset disabled={Boolean(busy) || conflicts.length > 0}>
        <label>Headline<input className="nin" value={layout.headline} maxLength={300} onChange={(e) => patch({ headline: e.target.value })} /></label>
        <label>Body<textarea className="nin article-body" rows={16} maxLength={40000} value={body} onChange={(e) => patch({ body: e.target.value })} aria-describedby="article-body-help" /></label>
        <p id="article-body-help">Use Markdown. Start a line with ## to add a section heading.</p>
        <label>Image brief (optional)<textarea className="nin" rows={2} maxLength={1000} value={layout.imageBrief} onChange={(e) => patch({ imageBrief: e.target.value })} /></label>
        <div className="article-actions">
          {!layout.hero && <button type="button" className="btn sm" onClick={() => patch({ hero: newFigure() })}>Add hero image</button>}
          <button type="button" className="btn sm" disabled={layout.inline.length >= 30} onClick={() => patch({ inline: [...layout.inline, { ...newFigure(), after: null }] })}>Add inline image</button>
        </div>
        {layout.hero && (
          <fieldset className="article-figure">
            <legend>Hero image</legend>
            {fields(layout.hero)}
            <button type="button" className="lk" onClick={() => patch({ hero: null })}>Remove hero image</button>
          </fieldset>
        )}
        {layout.inline.map((image, index) => {
          const placement = articlePlacement(image.after, sections);
          const previous = layout.inline.findLastIndex((other, i) => i < index && articlePlacement(other.after, sections) === placement);
          const following = layout.inline.findIndex((other, i) => i > index && articlePlacement(other.after, sections) === placement);
          return (
            <fieldset className="article-figure" key={image.id}>
              <legend>Inline image {index + 1}</legend>
              {fields(image)}
              <label>Placement
                <select className="nin" value={placement ?? ''} onChange={(e) => figure(image.id, () => ({ after: e.target.value || null }))}>
                  <option value="">End of article</option>
                  {image.after !== null && !sections.some(({ key }) => key === image.after) && <option value={image.after} disabled>Choose a new section</option>}
                  {sections.slice(0, -1).map(({ key, label }, i) => <option key={key} value={key}>After section {i + 1} · {label}</option>)}
                </select>
              </label>
              <div className="article-actions">
                <button type="button" className="btn sm" disabled={previous < 0} onClick={() => move(index, previous)}>Move up in section</button>
                <button type="button" className="btn sm" disabled={following < 0} onClick={() => move(index, following)}>Move down in section</button>
                <button type="button" className="lk" onClick={() => patch({ inline: layout.inline.filter((item) => item.id !== image.id) })}>Remove image</button>
              </div>
            </fieldset>
          );
        })}
      </fieldset>
      {conflicts.length > 0 && !session.savedRev && (
        <div className="article-conflict">
          <p role="alert">The saved draft also changed the {conflicts.join(', ')}. Choose which edits to keep before saving.</p>
          <div className="article-actions">
            <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={() => resolve(true)}>Use saved changes</button>
            <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={() => resolve(false)}>Keep my edits</button>
          </div>
        </div>
      )}
      <div className="article-actions">
        {busy && <span role="status">{busy}</span>}
        <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={onClose}>Cancel</button>
        <button className="btn sm pri" disabled={Boolean(busy) || conflicts.length > 0}>Save draft</button>
      </div>
    </form>
  );
}

export function ArticleDraft({ project, draft, piece, mode }: { project: Project; draft: Draft; piece: Piece; mode: { active: boolean; annotate: boolean } }) {
  const [dismissed, setDismissed] = useState(false);
  const final = useDoc('version', project.data.finalVersionId);
  const shown = useDoc('version', draft.data.showing);
  const locked = final?.data.draftId === draft.id;
  const article = useMemo(() => articleOf(draft.data, shown?.data), [draft.data, shown]);
  const latest = { ...article, imageBrief: draft.data.article?.imageBrief ?? '' };
  const session = useArticleEdit(draft.id);
  const saved = session?.savedRev !== undefined && draft.rev >= session.savedRev;
  const initial: ArticleSession = { base: latest, value: latest, busy: null, uploaded: [] };
  const close = () => {
    setDismissed(true);
    setArticleEdit(draft.id, undefined);
  };
  useEffect(() => {
    if (saved) close();
  }, [saved, draft.id]);
  const editing = !saved && (session || (!draft.data.body && !dismissed));
  return (
    <div className="tp-page article-page">
      {piece.drafts.length > 1 && (
        <nav className="article-actions" aria-label="Article drafts">
          {piece.drafts.map((take) => <button type="button" className={'btn sm' + (take.id === draft.id ? ' pri' : '')} key={take.id} aria-current={take.id === draft.id ? 'true' : undefined} onClick={() => goTo(project.id, take.id)}>Draft {take.data.label}</button>)}
        </nav>
      )}
      <div className="tp-main">
        <header className="tp-main-h"><h2>Draft {draft.data.label}</h2>{draft.data.note && <p>{draft.data.note}</p>}</header>
        {editing && !locked && !mode.annotate ? <ArticleEditor project={project} draft={draft} board={piece.board} latest={latest} session={session ?? initial} onClose={close} /> : (
          <>
            <ArticleDocument article={article} mode={mode} />
            {draft.data.article?.imageBrief && <p className="article-brief"><b>Image brief</b> <span {...commentMark(mode.active, 'Article image brief', 'article-brief')}>{draft.data.article.imageBrief}</span></p>}
            <div className="article-actions">
              {!locked && !mode.active && <button type="button" className="btn sm" onClick={() => setArticleEdit(draft.id, initial)}><Icon svg={IC.pencil} />Edit article</button>}
              <button type="button" className="btn sm pri" onClick={() => goTo(project.id, finalWs(final?.id ?? draft.id))}>{final ? 'See approved article' : 'Review article'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function ArticleFinal({ workspace, project, draft, snapshot, active, posted }: {
  workspace: Doc<'workspace'>; project: Project; draft?: Draft; snapshot?: Version; active: boolean; posted?: boolean;
}) {
  const finish = useFinal(workspace.id, project.id);
  const { open } = useChecks(project, draft, null);
  const media = useStudio((s) => s.media);
  const legacy = draft && hasLegacyArticleFrames(draft.data);
  const shown = useDoc('version', legacy ? draft.data.showing : null);
  const session = useArticleEdit(draft?.id);
  const syncing = Boolean(session?.savedRev && draft && draft.rev < session.savedRev);
  const unsaved = syncing || Boolean(session && session.savedRev === undefined && (session.busy || hasArticleEdits(session)));
  const article = useMemo(() => snapshot?.data.article ?? (draft && articleOf(draft.data, (snapshot ?? shown)?.data)), [snapshot, draft, shown]);
  const problems = useMemo(() => snapshot || !article || !draft ? [] : articleProblems(article, (id) => Boolean(media.get(id)?.mime.startsWith('image/')), (image) => canOmitArticleAlt(draft.data, image)), [article, snapshot, media, draft]);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const approve = () => {
    if (!draft || unsaved) return;
    if (open && !confirm) return setConfirm(true);
    setSaving(true);
    void finish({ draftId: draft.id, draftRev: draft.rev, ...(shown ? { versionRev: shown.rev } : {}) }).finally(() => setSaving(false));
  };
  const reopen = async () => {
    try {
      await op('version_final', { projectId: project.id, versionId: null }, workspace.id);
      goTo(project.id, draft?.id ?? 'board');
    } catch (error) {
      failed(error);
    }
  };
  if (!article) return null;
  return (
    <div className="final-words article-page">
      {snapshot && !active && <p className="fw-act">Previous approval · {snapshot.data.label} · {new Date(snapshot.createdAt).toLocaleDateString()}</p>}
      {snapshot && <div className="fw-act"><ArticleHandoff article={article} title={project.data.title} /></div>}
      <ArticleDocument article={article} />
      {(active || !snapshot) && <div className="fw-act">
        {snapshot ? (
          <Approved project={project} workspace={workspace} onReopen={posted ? undefined : () => void reopen()} />
        ) : (
          <>
            {problems.length > 0 && <ul className="article-problems" role="alert">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
            {unsaved && <p role="alert">{syncing ? 'Waiting for the saved draft to sync.' : 'Save your edits in Drafts before approving this article.'}</p>}
            {confirm && open > 0 && <p role="alert">This draft has {open} open {open === 1 ? 'flag' : 'flags'}. Press again to approve it anyway.</p>}
            <div className="article-actions">
              {draft && <button type="button" className="btn sm" onClick={() => goTo(project.id, draft.id)}>Back to draft</button>}
              <button type="button" className="btn sm pri" disabled={saving || unsaved || problems.length > 0} onClick={approve}><Icon svg={IC.ok} />{confirm && open ? 'Approve anyway' : 'Approve article'}</button>
            </div>
          </>
        )}
      </div>}
    </div>
  );
}
