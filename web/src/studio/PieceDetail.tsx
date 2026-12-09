// Details for a piece: its drafts, the facts still to fill in, what it opens
// with and what it learned from.
import { useCast } from './Cast.tsx';
import { ROLE_KIND_LABEL, slotState } from '@studio/shared/roles';
import { useState } from 'react';

import { articleGaps, articleOf } from '@studio/shared/article';
import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { compact } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { CUT, gapsIn, placesOf, slotOf, stillMissing } from '@studio/shared/media';
import { figures } from '../idea/figures.ts';
import { RecordSection } from '../records/Records.tsx';
import { PieceSlot } from '../schedule/PieceSlot.tsx';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { watch } from '../research/watching.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Checks } from './Checks.tsx';
import { EditDetail } from './EditDetail.tsx';
import { finalWs, isFinalStep } from './Final.tsx';
import { editedDraft, editOf } from './edit.ts';
import { goTo, usePiece, useView } from './piece.ts';
import { preview, showVersion, stateOf, stateWords, useDrawing, useVersions, useWaiting } from './versions.ts';

/** The [bracketed gaps] left in the drafts, with the drafts each one is in. */
function gaps(drafts: Doc<'draft'>[], article: boolean) {
  const found = new Map<string, Doc<'draft'>[]>();
  for (const draft of drafts) {
    const d = draft.data;
    const words = [d.caption, d.body, ...d.frames.flatMap((f) => [f.headline, f.sub, f.picture]), ...(d.video?.shots.flatMap((s) => [s.sees, s.voice, s.onScreen]) ?? []), ...Object.values(d.video?.continuity ?? {})];
    for (const gap of article ? articleGaps(articleOf(d)) : gapsIn(...words)) found.set(gap, [...(found.get(gap) ?? []), draft]);
  }
  return [...found];
}

export function PieceDetail({ project }: { project: Doc<'project'> }) {
  const piece = usePiece(project.workspaceId!, project.id);
  const docs = useStudio((s) => s.docs);
  const { idea, drafts } = piece;
  const [leaving, setLeaving] = useState('');
  const article = project.data.format === 'blog_post';
  const missing = gaps(drafts, article);
  const versions = useVersions(project.workspaceId!, project.id);
  const waiting = useWaiting(project.workspaceId!);
  const drawing = useDrawing(project.workspaceId!);
  const latest = versions.find((v) => v.id === project.data.finalVersionId) ?? versions.at(-1);
  const { ws: view, goal } = useView(project.id);
  const edited = editedDraft(view, drafts);
  // On the Final step the versions and the check are already beside the preview.
  const beside = isFinalStep(view);
  // The check is about the draft on screen. With none picked: one being looked at, else the final's.
  const looks = useDocs('review', project.workspaceId!).filter((r) => r.data.projectId === project.id && r.data.status === 'looking');
  const onScreen = drafts.find((d) => d.id === view);
  const held = onScreen ?? drafts.find((d) => d.id === looks[0]?.data.draftId) ?? drafts.find((d) => d.id === latest?.data.draftId) ?? drafts[0];
  const running = onScreen ? undefined : looks.find((r) => r.data.draftId === held?.id)?.data.versionId;
  const checked = versions.find((v) => v.id === (running ?? (latest?.data.draftId === held?.id && project.data.finalVersionId ? latest?.id : held?.data.showing)));
  const whole = held && checked && checked.data.draftId === held.id && !checked.data.making && !stillMissing(held.data, checked.data).length ? checked : null;
  const wordsOnly = held ? !placesOf(held.data).length : false;
  const away = looks.find((r) => !(r.data.draftId === held?.id && r.data.versionId === (wordsOnly ? null : whole?.id ?? null)));
  const awayVersion = versions.find((v) => v.id === away?.data.versionId);
  const awayDraft = drafts.find((d) => d.id === away?.data.draftId);
  /** Opens a version as a post, at a slide or shot when one is meant. */
  const openPost = (v: Doc<'version'>, place = '') => { void showVersion(v); if (v.data.draftId) goTo(project.id, v.data.draftId); preview(project.id, v.id, place); };
  const cutting = versions.find((v) => v.id === (goal?.versionId ?? edited?.data.showing));
  const remove = (draft: Doc<'draft'>) => op('draft_remove', { id: draft.id }, draft.workspaceId)
    .then(() => { setLeaving(''); goTo(project.id, 'board'); toast(`Removed draft ${draft.data.label}`); }).catch(failed);
  if (edited && cutting) {
    const mine = versions.filter((v) => v.data.draftId === edited.id);
    return (
      <div className="idea-d">
        <EditDetail project={project} draft={edited} version={cutting} />
        {mine.length > 1 && (
          <section className="in-sec">
            <h4>Versions<span>{mine.length}</span></h4>
            <ul className="parts">
              {[...mine].reverse().map((v) => (
                <li key={v.id}><button type="button" aria-current={v.id === cutting.id} onClick={() => { void showVersion(v); goTo(project.id, editOf(edited.id)); }}><b>{v.data.label}{v.id === cutting.id ? ' · on screen' : ''}</b><small>{stateWords(stateOf(v, edited, project, waiting.has(v.id), drawing.has(v.id)), v, edited)}</small></button></li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }
  return (
    <div className="idea-d">
      <PieceSlot project={project} />
      <MadeFrom project={project} />
      {project.data.stage === 'done' && <RecordSection project={project} />}
      {article && versions.some((version) => version.data.article || version.id === project.data.finalVersionId) && (
        <section className="in-sec">
          <h4>Article approvals</h4>
          <ul className="parts">
            {[...versions].reverse().filter((version) => version.data.article || version.id === project.data.finalVersionId).map((version) => (
              <li key={version.id}>
                <button type="button" aria-current={view === finalWs(version.id) ? 'true' : undefined} onClick={() => goTo(project.id, finalWs(version.id))}>
                  <b>{version.data.label} · {version.id === project.data.finalVersionId ? 'Current approval' : 'Previous approval'}</b>
                  <small>{version.data.article?.headline || project.data.title}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!beside && !article && versions.length > 0 && (
        <section className="in-sec">
          <h4>Versions<span>{versions.length}</span></h4>
          {latest?.data.disclosure && <p className="lb-warn" role="note"><b>Before you post {latest.data.label}</b>{latest.data.disclosure}</p>}
          <ul className="parts">
            {[...versions].reverse().map((v) => {
              const draft = drafts.find((d) => d.id === v.data.draftId);
              return (
                <li key={v.id}>
                  <button type="button" onClick={() => { if (draft) { void showVersion(v); goTo(project.id, draft.id); } preview(project.id, v.id); }}>
                    <b>{v.data.label}</b><small>{stateWords(stateOf(v, draft, project, waiting.has(v.id), drawing.has(v.id)), v, draft)}{v.data.note ? ` · ${v.data.note}` : ''}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {!beside && held && (
        <Checks key={held.id} project={project} draft={held} version={wordsOnly ? null : whole}
          lookable={wordsOnly || (Boolean(whole) && (!held.data.video || Boolean(slotOf(whole!.data, CUT)?.media)))}
          notYet={held.data.video ? 'A fresh agent can look once the video is joined.' : 'A fresh agent can look once a version has every picture.'} settled={project.data.stage === 'done'}
          onShow={whole && !wordsOnly ? (place) => openPost(whole, place) : undefined}
          elsewhere={awayDraft ? { label: awayVersion?.data.label ?? `Draft ${awayDraft.data.label}`, show: () => (awayVersion ? openPost(awayVersion) : goTo(project.id, awayDraft.id)) } : null} />
      )}
      {drafts.length > 0 && (
        <section className="in-sec">
          <h4>Drafts<span>{drafts.length}</span></h4>
          <ul className="parts">
            {drafts.map((d) => (
              <li key={d.id} className="part-w">
                <button type="button" onClick={() => goTo(project.id, d.id)}><b>Draft {d.data.label}</b><small>{d.data.note || d.data.article?.headline || d.data.frames[0]?.headline || d.data.video?.shots[0]?.sees}</small></button>
                {leaving === d.id
                  ? <span className="part-ask"><button type="button" className="btn sm" onClick={() => void remove(d)}>Remove draft {d.data.label}</button><button type="button" className="lk" onClick={() => setLeaving('')}>Keep it</button></span>
                  : <button type="button" className="lk part-x" onClick={() => setLeaving(d.id)}>Remove</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {missing.length > 0 && (
        <section className="in-sec">
          <h4>To fill in<span>{missing.length}</span></h4>
          <p>{project.data.format === 'text_post' ? 'Left blank rather than made up. Each is asked under its draft.' : 'The agent left these blank rather than make them up. Give the answers in the Agent chat.'}</p>
          <ul className="parts gaps">
            {missing.map(([gap, inside]) => (
              <li key={gap}><button type="button" onClick={() => goTo(project.id, inside[0]!.id)}><b>{gap.slice(article ? 2 : 1, -1).trim()}</b><small>Draft {inside.map((d) => d.data.label).join(', ')}</small></button></li>
            ))}
          </ul>
        </section>
      )}
      {idea && (
        <section className="in-sec">
          <h4>Opens with</h4>
          <p className="hookline">{idea.data.hook}</p>
          <p>{idea.data.angle}</p>
        </section>
      )}
      {project.data.stage !== 'done' && <RecordSection project={project} />}
      {idea && idea.data.inspiredBy.length > 0 && (
        <section className="in-sec">
          <h4>Learned from</h4>
          <ul className="borrowed">
            {idea.data.inspiredBy.map((used) => {
              const source = docs.get(used.captureId) as Doc<'capture'> | undefined;
              if (!source) return null;
              return (
                <li key={used.captureId}>
                  <button type="button" onClick={(e) => watch(source.id, e.currentTarget, used.borrow, e.currentTarget.querySelector('.thumb'))} aria-haspopup="dialog">
                    <Thumb source={source} />
                    <span><b>{nameOf(source)}</b>{figures(source.data, compact).map((line) => <small key={line}>{line}</small>)}<em>{used.borrow}</em></span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** What fills each role of the piece, as facts. They are picked and changed on the Board, never here. */
function MadeFrom({ project }: { project: Doc<'project'> }) {
  const { roles, cast, assets } = useCast(project);
  if (!roles.length) return null;
  const words = (key: string) => {
    const pick = cast.picks[key];
    const names = (pick?.assetIds ?? []).map((a) => assets.find((x) => x.id === a)?.data.name ?? 'Removed from Brand');
    if (pick?.make) names.push(pick.make.startsWith('Their own file:') ? 'Your file' : `A new one: ${pick.make}`);
    return names.join(', ');
  };
  const STATE = { open: 'Not picked yet', empty: 'Not picked', suggested: 'Suggested, not confirmed', filled: cast.confirmedAt ? 'Confirmed' : 'Picked', skipped: 'Left out' } as const;
  return (
    <section className="in-sec">
      <h4>Made from<span>{roles.length}</span></h4>
      <ul className="parts">
        {roles.map((r) => {
          const state = slotState(r, cast);
          return (
            <li key={r.key}>
              <button type="button" onClick={() => goTo(project.id, 'board')}>
                <b>{r.name} · {ROLE_KIND_LABEL[r.kind]}</b>
                <small>{words(r.key) || STATE[state]}{words(r.key) ? ` · ${STATE[state]}` : ''}</small>
              </button>
            </li>
          );
        })}
      </ul>
      <p>Picked and changed on the Board.</p>
    </section>
  );
}
