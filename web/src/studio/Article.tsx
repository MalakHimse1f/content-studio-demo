import { useMemo, useRef, useState, type FormEvent } from 'react';

import { articleImages, articleMarkdown, articleOf, articleProblems, articleSections, emptyArticle, type Article, type ArticleImage, type ArticleLayout, type InlineImage } from '@studio/shared/article';
import type { Doc, MediaInfo } from '@studio/shared/domain';
import { Markdown } from '../agent/Markdown.tsx';
import { op, upload } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { useFinal } from '../schedule/tasks.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { articleExport, downloadArticle, mediaUrl } from './articleExport.ts';
import { useChecks } from './Checks.tsx';
import { Approved, finalWs } from './Final.tsx';
import { goTo, type Piece } from './piece.ts';
import { track } from './send.ts';
import { copy } from './versions.ts';

type Draft = Doc<'draft'>;
type Project = Doc<'project'>;

export function ArticleDocument({ article }: { article: Article }) {
  const text = useMemo(() => articleMarkdown(article, mediaUrl), [article]);
  return <article className="article-document">{text.trim() ? <Markdown text={text} /> : <p>Nothing is written yet.</p>}</article>;
}

export function ArticleHandoff({ article, title }: { article: Article; title: string }) {
  const media = useStudio((s) => s.media);
  const handoff = useMemo(() => articleExport(article, (id) => media.get(id)?.mime), [article, media]);
  const [busy, setBusy] = useState(false);
  const take = async () => {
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
      <button type="button" className="btn sm" onClick={() => void copy(handoff.markdown, 'Copied the article Markdown.')}><Icon svg={IC.copy} />Copy Markdown</button>
      <button type="button" className="btn sm" disabled={busy} onClick={() => void take()}><Icon svg={IC.dl} />{busy ? 'Preparing download…' : handoff.paths.size ? 'Download Markdown and images (.zip)' : 'Download Markdown'}</button>
    </div>
  );
}

const newFigure = (): ArticleImage => ({ id: crypto.randomUUID(), media: null, alt: '', caption: '' });

function ImageFields({ image, files, onChange, onUpload }: {
  image: ArticleImage; files: MediaInfo[]; onChange: (patch: Partial<ArticleImage>) => void; onUpload: (file: File) => void;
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
            <select className="nin" value={image.media ?? ''} onChange={(e) => onChange({ media: e.target.value || null })}>
              <option value="">Choose an existing image</option>
              {files.map((file) => <option value={file.id} key={file.id}>{file.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <label>Alt text<input className="nin" value={image.alt} maxLength={300} onChange={(e) => onChange({ alt: e.target.value })} /></label>
      <label>Caption or credit<input className="nin" value={image.caption} maxLength={500} onChange={(e) => onChange({ caption: e.target.value })} /></label>
    </>
  );
}

function ArticleEditor({ project, draft, board, onClose }: { project: Project; draft: Draft; board: Piece['board']; onClose: () => void }) {
  const [rev] = useState(draft.rev);
  const [body, setBody] = useState(draft.data.body);
  const [layout, setLayout] = useState<ArticleLayout>(draft.data.article ?? emptyArticle);
  const [busy, setBusy] = useState('');
  const [uploaded, setUploaded] = useState<MediaInfo[]>([]);
  const media = useStudio((s) => s.media);
  const library = useDocs('libraryItem', project.workspaceId);
  const versions = useDocs('version', project.workspaceId);
  const drafts = useDocs('draft', project.workspaceId);
  const sections = useMemo(() => articleSections(body), [body]);
  const files = useMemo(() => {
    const ids = new Set([
      ...board.map(({ data }) => data.media),
      ...library.flatMap(({ data }) => data.media.map((item) => item.media)),
      ...drafts.flatMap(({ data }) => articleImages(articleOf(data)).map(({ media }) => media)),
      ...versions.flatMap(({ data }) => [...data.items.map((item) => item.media), ...(data.article ? articleImages(data.article).map(({ media }) => media) : [])]),
    ]);
    const found = [...ids].flatMap((id) => id ? media.get(id) ?? [] : []).filter((file) => file.mime.startsWith('image/'));
    return [...new Map([...found, ...uploaded].map((file) => [file.id, file])).values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [board, library, drafts, versions, media, uploaded]);
  const patch = (change: Partial<ArticleLayout>) => setLayout((old) => ({ ...old, ...change }));
  const figure = (id: string, change: Partial<InlineImage>) => setLayout((old) => old.hero?.id === id
    ? { ...old, hero: { ...old.hero, ...change } }
    : { ...old, inline: old.inline.map((image) => image.id === id ? { ...image, ...change } : image) });
  const attach = async (id: string, file: File) => {
    setBusy('Uploading image…');
    try {
      const added = await upload(file);
      if (!added.mime.startsWith('image/')) throw new Error('Choose an image file.');
      setUploaded((old) => [...old, added]);
      figure(id, { media: added.id });
    } catch (error) {
      failed(error);
    } finally {
      setBusy('');
    }
  };
  const move = (index: number, to: number) => {
    const next = [...layout.inline];
    [next[index], next[to]] = [next[to]!, next[index]!];
    patch({ inline: next });
  };
  const fields = (image: ArticleImage) => <ImageFields image={image} files={files} onChange={(change) => figure(image.id, change)} onUpload={(file) => void attach(image.id, file)} />;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('Saving draft…');
    try {
      await track(op('draft_save', { id: draft.id, rev, draft: { body, article: layout } }, project.workspaceId));
      onClose();
    } catch (error) {
      failed(error);
    } finally {
      setBusy('');
    }
  };
  return (
    <form className="article-editor" onSubmit={(e) => void save(e)}>
      <fieldset disabled={Boolean(busy)}>
        <label>Headline<input className="nin" value={layout.headline} maxLength={300} onChange={(e) => patch({ headline: e.target.value })} /></label>
        <label>Body<textarea className="nin article-body" rows={16} maxLength={40000} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby="article-body-help" /></label>
        <p id="article-body-help">Use Markdown. Start a line with ## to add a section heading.</p>
        <label>Image brief (optional)<textarea className="nin" rows={2} maxLength={1000} value={layout.imageBrief} onChange={(e) => patch({ imageBrief: e.target.value })} /></label>
        <div className="article-actions">
          {!layout.hero && <button type="button" className="btn sm" onClick={() => patch({ hero: newFigure() })}>Add hero image</button>}
          <button type="button" className="btn sm" disabled={layout.inline.length >= 20} onClick={() => patch({ inline: [...layout.inline, { ...newFigure(), after: null }] })}>Add inline image</button>
        </div>
        {layout.hero && (
          <fieldset className="article-figure">
            <legend>Hero image</legend>
            {fields(layout.hero)}
            <button type="button" className="lk" onClick={() => patch({ hero: null })}>Remove hero image</button>
          </fieldset>
        )}
        {layout.inline.map((image, index) => {
          const previous = layout.inline.findLastIndex((other, i) => i < index && other.after === image.after);
          const following = layout.inline.findIndex((other, i) => i > index && other.after === image.after);
          return (
            <fieldset className="article-figure" key={image.id}>
              <legend>Inline image {index + 1}</legend>
              {fields(image)}
              <label>Placement
                <select className="nin" value={image.after ?? ''} onChange={(e) => figure(image.id, { after: e.target.value || null })}>
                  <option value="">End of article</option>
                  {image.after !== null && !sections.some(({ key }) => key === image.after) && <option value={image.after} disabled>Choose a new section</option>}
                  {sections.map(({ key, label }, i) => <option key={key} value={key}>After section {i + 1} · {label}</option>)}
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
      <div className="article-actions">
        {busy && <span role="status">{busy}</span>}
        <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={onClose}>Cancel</button>
        <button className="btn sm pri" disabled={Boolean(busy)}>Save draft</button>
      </div>
    </form>
  );
}

export function ArticleDraft({ project, draft, piece }: { project: Project; draft: Draft; piece: Piece }) {
  const [editing, setEditing] = useState(!draft.data.body);
  const final = useStudio((s) => s.docs.get(project.data.finalVersionId ?? '') as Doc<'version'> | undefined);
  const locked = final?.data.draftId === draft.id;
  const article = useMemo(() => articleOf(draft.data), [draft.data]);
  return (
    <div className="tp-page article-page">
      {piece.drafts.length > 1 && (
        <nav className="article-actions" aria-label="Article drafts">
          {piece.drafts.map((take) => <button type="button" className={'btn sm' + (take.id === draft.id ? ' pri' : '')} key={take.id} aria-current={take.id === draft.id ? 'true' : undefined} onClick={() => goTo(project.id, take.id)}>Draft {take.data.label}</button>)}
        </nav>
      )}
      <div className="tp-main">
        <header className="tp-main-h"><h2>Draft {draft.data.label}</h2>{draft.data.note && <p>{draft.data.note}</p>}</header>
        {editing && !locked ? <ArticleEditor project={project} draft={draft} board={piece.board} onClose={() => setEditing(false)} /> : (
          <>
            <ArticleDocument article={article} />
            {draft.data.article?.imageBrief && <p className="article-brief"><b>Image brief</b> {draft.data.article.imageBrief}</p>}
            <div className="article-actions">
              {!locked && <button type="button" className="btn sm" onClick={() => setEditing(true)}><Icon svg={IC.pencil} />Edit article</button>}
              <button type="button" className="btn sm pri" onClick={() => goTo(project.id, finalWs(final?.id ?? draft.id))}>{final ? 'See approved article' : 'Review article'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function ArticleFinal({ workspace, project, draft, final, posted }: {
  workspace: Doc<'workspace'>; project: Project; draft: Draft; final?: Doc<'version'>; posted?: boolean;
}) {
  const finish = useFinal(workspace.id, project.id);
  const { open } = useChecks(project, draft, null);
  const media = useStudio((s) => s.media);
  const article = useMemo(() => final?.data.article ?? articleOf(draft.data), [final, draft.data]);
  const problems = useMemo(() => final ? [] : articleProblems(article, (id) => Boolean(media.get(id)?.mime.startsWith('image/'))), [article, final, media]);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const approve = () => {
    if (open && !confirm) return setConfirm(true);
    setSaving(true);
    void finish({ draftId: draft.id, draftRev: draft.rev }).finally(() => setSaving(false));
  };
  const reopen = async () => {
    try {
      await op('version_final', { projectId: project.id, versionId: null }, workspace.id);
      goTo(project.id, draft.id);
    } catch (error) {
      failed(error);
    }
  };
  return (
    <div className="final-words article-page">
      <ArticleDocument article={article} />
      <div className="fw-act">
        {final ? (
          <>
            <ArticleHandoff article={article} title={project.data.title} />
            <Approved project={project} workspace={workspace} onReopen={posted ? undefined : () => void reopen()} />
          </>
        ) : (
          <>
            {problems.length > 0 && <ul className="article-problems" role="alert">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
            {confirm && open > 0 && <p role="alert">This draft has {open} open {open === 1 ? 'flag' : 'flags'}. Press again to approve it anyway.</p>}
            <div className="article-actions">
              <button type="button" className="btn sm" onClick={() => goTo(project.id, draft.id)}>Back to draft</button>
              <button type="button" className="btn sm pri" disabled={saving || problems.length > 0} onClick={approve}><Icon svg={IC.ok} />{confirm && open ? 'Approve anyway' : 'Approve article'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
