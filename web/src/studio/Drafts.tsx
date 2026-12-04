// Drafts as the piece will be seen: words first, then the pictures of the version on show. Each stands in its own space.
import type { CSSProperties, ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { draftWidth, LAYOUT, SLIDE } from '@studio/shared/draftLayout';
import { FORMAT_LABEL, isVideoFormat, PLATFORM_LABEL } from '@studio/shared/labels';
import { aspectOf, CUT, PIXELS, slotOf } from '@studio/shared/media';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { editOf, hasEdit } from './edit.ts';
import { commentMark } from './commentMode.tsx';
import { Editable } from './Editable.tsx';
import { jitter } from './hand.ts';
import { goTo } from './piece.ts';
import { PlaceArt } from './Place.tsx';
import { preview, stateOf, useDrawing, useWaiting } from './versions.ts';
import { track } from './send.ts';

type Draft = Doc<'draft'>;
type Frame = Draft['data']['frames'][number];
type Shot = NonNullable<Draft['data']['video']>['shots'][number];

export const SPACE = 260;
/** Room ahead of a video draft for its finished video, once it has a version. */
const CUT_W = 240;
export const leadOf = (draft: Draft) => (draft.data.video && draft.data.showing ? CUT_W + 30 : 0);

/** Left edge of each draft: to the right of the board, one after another. */
export function draftOrigins(drafts: Draft[], boardRight: number): number[] {
  let x = Math.max(boardRight, 800) + SPACE;
  return drafts.map((d) => {
    const at = x + leadOf(d);
    x = at + draftWidth(d.data) + SPACE;
    return at;
  });
}

const at = (left: number, top: number, width?: number, seed?: string) => ({ left, top, width, '--r': seed ? `${jitter(seed, 0.6)}deg` : '0deg' }) as CSSProperties;

export function DraftView({ draft, project, x, selected, commenting }: { draft: Draft; project: Doc<'project'>; x: number; selected: string; commenting: boolean }) {
  const d = draft.data;
  const docs = useStudio((s) => s.docs);
  const account = project.data.accountId ? (docs.get(project.data.accountId) as Doc<'account'> | undefined) : undefined;
  const workspace = docs.get(project.workspaceId!) as Doc<'workspace'> | undefined;
  const name = account?.data.name ?? workspace?.data.name ?? 'Your account';
  const handle = account?.data.platforms.find((p) => p.platform === project.data.platform)?.handle.replace(/^@/, '') || name;
  const face = <i className="av f">{name.slice(0, 1).toUpperCase()}</i>;
  const save = (patch: Record<string, unknown>) => track(op('draft_save', { id: draft.id, rev: draft.rev, draft: patch }, draft.workspaceId)).catch(failed);
  const frame = (id: string, change: Partial<Frame>) => save({ frames: d.frames.map((f) => (f.id === id ? { ...f, ...change } : f)) });
  const shot = (id: string, change: Partial<Shot>) => d.video && save({ video: { ...d.video, shots: d.video.shots.map((s) => (s.id === id ? { ...s, ...change } : s)) } });
  const text = (value: string, onSave: (v: string) => void, className: string, field: string, label: string, placeholder = '', paragraphs = false, owner?: string) =>
    <Editable value={value} onSave={onSave} className={className} placeholder={placeholder} comment={{ active: commenting, field, label, paragraphs, owner }} />;
  const mark = (bid: string, label: string, field?: string) => ({ 'data-bid': bid, 'data-ws': draft.id, ...commentMark(commenting, label, field) });
  const waiting = useWaiting(draft.workspaceId!);
  const version = d.showing ? (docs.get(d.showing) as Doc<'version'> | undefined) : undefined;
  const settled = Boolean(version && project.data.finalVersionId === version.id);
  const drawing = useDrawing(draft.workspaceId!);
  const state = version ? stateOf(version, draft, project, waiting.has(version.id), drawing.has(version.id)) : null;
  const art_ = (place: string, turn: number) => <PlaceArt draft={draft} version={version} state={state} place={place} turn={turn} settled={settled} />;
  const sel = (bid: string) => (selected === bid ? ' sel' : '');
  const hashtags = d.hashtags.length > 0 && <div className="hs">{d.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')}</div>;
  const caption = (value: string) => text(value, (v) => void save({ caption: v }), 'captext', 'caption', 'Caption', 'Caption', true, draft.id);

  /** The sheets a frame or shot must be made from, pinned under it. */
  const refs = (owner: string, ids: string[], left: number, top: number, down = false) => ids.map((id, i) => {
    const sheet = docs.get(id) as Doc<'libraryItem'> | undefined;
    if (!sheet) return null;
    return (
      <div className="lsh" key={`${owner}${id}`} {...mark(`ref:${owner}:${id}`, sheet.data.name)} style={at(down ? left : left + i * 108, down ? top + i * 130 : top, 104, `${owner}${id}`)}>
        {sheet.data.media[0] ? <div className="med ready"><img src={`/media/${sheet.data.media[0].media}`} alt="" draggable={false} /></div> : null}
        <div className="t2">{sheet.data.name}</div>
      </div>
    );
  });

  const picture = (f: Frame, i: number, left: number, top: number) => (
    <div className={`inote${d.frames.length > 1 ? ' over' : ''}`} key={`pic${f.id}`} {...mark(`pic:${f.id}`, 'Picture brief ' + (i + 1), 'picture')} style={at(left, top, undefined, `pic${f.id}`)}>
      <div className="k2">{d.frames.length > 1 ? `Picture ${i + 1}` : 'The picture'}</div>
      {text(f.picture, (v) => void frame(f.id, { picture: v }), 'tx', 'picture', 'Picture brief ' + (i + 1), 'Say what it shows')}
    </div>
  );

  const art = (f: Frame, i: number, size: { w: number; h: number }) => {
    const item = version && slotOf(version.data, f.id);
    // The final pick shows the words it was picked with; a picture that carries its own gets none.
    const words = settled && item ? item : f;
    const bare = Boolean(item?.media && !item.typeset);
    return (
      <div className={`slide${item?.media ? ' has' : ''}`} style={{ width: size.w, height: size.h }} {...commentMark(commenting, 'Slide ' + (i + 1) + ' artwork', undefined, 'spot')}>
        {art_(f.id, i)}
        {!bare && (
          <div className="ov bot dr">
            {(words.headline || words.sub) && (settled
              ? <><div className={`ov-t${i ? ' sm' : ''}`}>{words.headline}</div>{words.sub && <div className="ov-s">{words.sub}</div>}</>
              : <>
                {text(f.headline, (v) => void frame(f.id, { headline: v }), `ov-t${i ? ' sm' : ''}`, 'headline', 'Slide headline')}
                {f.sub && text(f.sub, (v) => void frame(f.id, { sub: v }), 'ov-s', 'sub', 'Slide subtitle')}
              </>)}
          </div>
        )}
      </div>
    );
  };

  let body: ReactNode;
  if (project.data.format === 'blog_post') {
    body = (
      <div className={`dfr${sel(draft.id)}`} {...mark(draft.id, 'Article draft ' + d.label)} style={at(x, LAYOUT.written.y, d.body ? LAYOUT.written.longW : LAYOUT.written.shortW)}>
        <div className="fl2"><span>Article</span><span>Draft {d.label}</span></div>
        <div className="article-board">
          {d.article?.headline && <b>{d.article.headline}</b>}
          {d.body && <p>{d.body.slice(0, 240)}{d.body.length > 240 && '…'}</p>}
          <button type="button" className="btn sm" onClick={() => goTo(project.id, draft.id)}>Open article draft</button>
        </div>
      </div>
    );
  } else if (isVideoFormat(project.data.format) && d.video) {
    const video = d.video;
    const same = Object.entries(video.continuity).filter(([, v]) => v);
    const V = LAYOUT.video;
    const cut = version && slotOf(version.data, CUT)?.media;
    body = (<>
      {version && (
        <div className={`vcut dfr${sel(`cut:${draft.id}`)}`} {...mark(`cut:${draft.id}`, 'Finished video')} style={at(x - leadOf(draft), 0, CUT_W)}>
          <div className="vh"><span>Finished video</span>{hasEdit(draft) ? <button type="button" className="lk" onClick={() => goTo(project.id, editOf(draft.id))}>Edit {version.data.label}</button> : <em>{version.data.label}</em>}</div>
          <div className="vw tall" {...commentMark(commenting, 'Finished video image', undefined, 'spot')} style={{ aspectRatio: `${PIXELS[video.aspect].w} / ${PIXELS[video.aspect].h}` }}>{art_(CUT, 0)}</div>
          <button type="button" className="btn sm wide" onClick={() => preview(project.id, version.id)}>{cut ? 'Watch it as a post' : 'See it as a post'}</button>
        </div>
      )}
      <div className={`bcard bsame dfr${sel(draft.id)}`} {...mark(`same:${draft.id}`, 'Continuity')} style={at(x, 0, V.sameW)}>
        <div className="bk"><b>Stays the same</b><span>{video.durationSec}s · {video.aspect}</span></div>
        <div className="bb">
          {same.map(([k, v]) => <p key={k}><b>{k[0]!.toUpperCase() + k.slice(1)}</b> <span {...commentMark(commenting, 'Continuity ' + k, k)}>{v}</span></p>)}
          {video.music && <p><b>Music</b> <span {...commentMark(commenting, 'Continuity music', 'music')}>{video.music}</span></p>}
          {same.length === 0 && !video.music && <p>Nothing fixed yet.</p>}
        </div>
      </div>
      <div className="vline" data-ws={draft.id} data-bid={`line:${draft.id}`} style={at(x + V.shotsX, V.lineY, video.shots.length * V.step - 30)}>
        {video.shots.map((s, i) => <span key={s.id} style={{ left: i * V.step }}>{s.from}s</span>)}
        <span style={{ right: 0 }}>{video.durationSec}s</span>
      </div>
      {video.shots.map((s, i) => {
        const left = x + V.shotsX + i * V.step;
        return [
          <div className={`vshot dfr${sel(s.id)}`} key={s.id} {...mark(s.id, s.part + ' shot')} style={at(left, 0, V.shotW, s.id)}>
            <div className="vh"><span>{s.part}</span><em>{s.from}–{s.to}s</em></div>
            <div className="vw" {...commentMark(commenting, s.part + ' shot artwork', undefined, 'spot')}>{version ? art_(s.id, i) : <div className="hatch"><small>{s.chain ? 'continues the last shot' : 'new shot'}</small></div>}{s.onScreen && text(s.onScreen, (v) => void shot(s.id, { onScreen: v }), 'vos', 'onScreen', s.part + ' on-screen words')}</div>
            <div className="vb">
              {text(s.sees, (v) => void shot(s.id, { sees: v }), 'sees', 'sees', s.part + ' picture brief')}
              {s.camera && <small {...commentMark(commenting, s.part + ' camera', 'camera')}>{s.camera}</small>}
            </div>
          </div>,
          s.voice ? <div className="vsay" key={`say${s.id}`} {...mark(`say:${s.id}`, s.part + ' voice line', 'voice')} style={at(left, V.sayY, V.shotW)}><small>Voice</small>{text(s.voice, (v) => void shot(s.id, { voice: v }), '', 'voice', s.part + ' voice line')}</div> : null,
          ...refs(s.id, s.refIds, left, V.refsY),
        ];
      })}
      <div className={`dcap${sel(draft.id)}`} {...mark(draft.id, 'Caption')} style={at(x + V.shotsX + video.shots.length * V.step, 0, V.captionW, draft.id)}>
        <div className="cc-p"><span>Caption</span></div>{caption(d.caption)}{hashtags}
      </div>
    </>);
  } else if (d.frames.length > 1) {
    body = (<>
      {d.frames.map((f, i) => {
        const left = x + i * LAYOUT.carousel.step;
        return [
          picture(f, i, left + 15, 0),
          <div className={`dfr${sel(f.id)}`} key={f.id} {...mark(f.id, 'Slide ' + (i + 1))} style={at(left, LAYOUT.carousel.frameY, SLIDE.w, f.id)}>
            <div className="fl2"><span><b>{i + 1}</b> of {d.frames.length}</span><span>{aspectOf(project.data, d)}</span></div>
            {art(f, i, SLIDE)}
          </div>,
          ...refs(f.id, f.refIds, left, LAYOUT.carousel.refsY),
        ];
      })}
      <div className={`dcap${sel(draft.id)}`} {...mark(draft.id, 'Caption')} style={at(x + d.frames.length * LAYOUT.carousel.step, LAYOUT.carousel.frameY, LAYOUT.carousel.captionW, draft.id)}>
        <div className="cc-p"><span>Caption · {PLATFORM_LABEL[project.data.platform]}</span></div>{caption(d.caption)}{hashtags}
      </div>
    </>);
  } else if (d.frames.length === 1) {
    const f = d.frames[0]!;
    const professional = project.data.platform === 'linkedin';
    const shape = PIXELS[aspectOf(project.data, d)];
    const tall = Math.round((LAYOUT.single.frameW * shape.h) / shape.w);
    body = (<>
      {picture(f, 0, x, 120)}
      <div className={`dfr${sel(f.id)}`} key={f.id} {...mark(f.id, 'Draft ' + d.label + ' artwork card')} style={at(x + LAYOUT.single.frameX, LAYOUT.single.frameY, LAYOUT.single.frameW, f.id)}>
        <div className="fl2"><span><b>{PLATFORM_LABEL[project.data.platform]}</b></span><span>{FORMAT_LABEL[project.data.format]}</span></div>
        <div className={professional ? 'lip' : 'igp'}>
          <div className="ih2">{face}<div><b>{professional ? name : handle}</b><small>{professional ? account?.data.role ?? '' : name}</small></div></div>
          {professional && <div className="lt">{caption(d.caption)}{hashtags}</div>}
          <div className="slot2" style={{ height: tall }}>{art(f, 0, { w: LAYOUT.single.frameW, h: tall })}</div>
          {!professional && <><div className="ia"><i /><i /><i /><i /></div><div className="cp"><b>{handle}</b> {caption(d.caption)}{hashtags}</div></>}
        </div>
      </div>
      {refs(f.id, f.refIds, x + LAYOUT.single.refsX, LAYOUT.single.frameY, true)}
    </>);
  } else {
    const long = Boolean(d.body);
    body = (
      <div className={`dfr${sel(draft.id)}`} {...mark(draft.id, 'Draft ' + d.label)} style={at(x, LAYOUT.written.y, long ? LAYOUT.written.longW : LAYOUT.written.shortW)}>
        <div className="fl2"><span><b>{PLATFORM_LABEL[project.data.platform]}</b></span><span>{FORMAT_LABEL[project.data.format]}</span></div>
        <div className={long ? 'bpage' : 'lip'}>
          {!long && <div className="ih2">{face}<div><b>{name}</b><small>{account?.data.role ?? ''}</small></div></div>}
          <div className={long ? 'bbody' : 'lt'}>{long ? text(d.body, (v) => void save({ body: v }), '', 'body', 'Draft body', '', true) : <>{caption(d.caption)}{hashtags}</>}</div>
        </div>
      </div>
    );
  }
  return <>{body}</>;
}
