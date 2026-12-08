// One source, as it was read: the thing itself, its numbers, what was learned, and what could not be read.
import { useBook } from '../lib/books.ts';
import { useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { foldAt, rulesOf, textShape } from '@studio/shared/posts';
import { isTextPost, timesUsual } from '@studio/shared/research';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs } from '../lib/store.ts';
import { breakDown } from '../lib/tasks.ts';
import { count, stamp } from '../research/format.ts';
import { Senses } from '../research/Senses.tsx';
import { nameOf, pictureOf } from '../research/Thumb.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { formatIcon, Icon } from '../ui/icons.tsx';
import { where } from './Research.tsx';

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'the site';
  }
};

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function Numbers({ source }: { source: Doc<'capture'> }) {
  const c = source.data;
  const times = timesUsual(c);
  const cells: Array<[string, string]> = [];
  if (c.stats.views !== null) cells.push([count(c.stats.views), 'views']);
  const reactions = c.platform === 'linkedin' || c.baseline?.measure === 'reactions';
  if (times !== null) cells.push([`${times}×`, `their usual ${count(c.baseline!.medianViews)}${c.baseline!.measure === 'reactions' ? ' reactions' : ''}, from ${c.baseline!.sample} posts`]);
  if (c.stats.likes !== null) cells.push([count(c.stats.likes), reactions ? 'reactions' : 'likes']);
  if (c.stats.comments !== null) cells.push([count(c.stats.comments), 'comments']);
  if (c.stats.shares !== null) cells.push([count(c.stats.shares), 'shares']);
  if (c.durationSec !== null) cells.push([stamp(c.durationSec), c.cuts.length ? `${c.cuts.length + 1} shots` : 'long']);
  return cells.length ? <div className="nums">{cells.map(([n, what]) => <div key={what}><b>{n}</b><span>{what}</span></div>)}</div> : null;
}

/** A post that is words, shown as the feed shows it, with what the studio counted. */
function TextSource({ source }: { source: Doc<'capture'> }) {
  const c = source.data;
  const platform = c.platform === 'web' ? 'linkedin' : c.platform;
  const text = c.caption.trim();
  const fold = foldAt(text, platform, useBook(source.workspaceId, 'text-limits'));
  const shape = textShape(text, platform);
  return (
    <div className="src-post">
      <div className="tp-frame">
        <div className="tp-who"><i className="av f">{(c.account || '?').slice(0, 1).toUpperCase()}</i><div><b>{c.account || 'Unnamed'}</b>{c.audience !== null && <small>{count(c.audience)} followers</small>}</div></div>
        <div className="tp-text">{fold === null ? text : <>{text.slice(0, fold).trimEnd()}<span className="tp-fold" aria-label="The feed shows the post down to here"><i /><em>{rulesOf(platform).more}</em></span>{text.slice(fold).trimStart()}</>}</div>
      </div>
      <p className="src-shape">{[`${shape.words} words`, `${shape.chars.toLocaleString()} characters`, `${shape.paragraphs} ${shape.paragraphs === 1 ? 'paragraph' : 'paragraphs'}`, shape.oneLiners ? `${shape.oneLiners} one-line` : '', shape.hashtags ? `${shape.hashtags} hashtags` : '', shape.links ? `${shape.links} ${shape.links === 1 ? 'link' : 'links'}` : '', shape.endsWithQuestion ? 'ends on a question' : ''].filter(Boolean).join(' · ')}</p>
    </div>
  );
}

function Breakdown({ source, seek }: { source: Doc<'capture'>; seek?: (t: number) => void }) {
  const task = useTask(source.workspaceId!, `research:${source.id}`);
  const a = source.data.analysis;
  if (!a) {
    if (source.data.status === 'reading' || source.data.status === 'blocked') return null;
    const ask = breakDown(source);
    return (
      <div className="nextup lead">
        <div><b>{task.doing(ask.label) ? 'Being broken down' : 'Not broken down yet'}</b><span>{task.doing(ask.label) ? 'It appears here as soon as it is saved.' : 'The hook, the beats and why it works.'}</span></div>
        {task.doing(ask.label) ? <i className="bar-load wide" role="status" aria-label="Working" /> : <button type="button" className="btn pri" disabled={!task.ready || task.busy} onClick={() => task.run(ask)}>{ask.label}</button>}
      </div>
    );
  }
  const t = a.text;
  const rows = (t
    ? ([['Before the fold', t.beforeFold], ['How it is built', t.structure], ['Rhythm', t.rhythm], ['What makes it believable', t.proof], ['The ending', t.ending], ['How it sounds', t.voice]] as const)
    : ([['Framing', a.framing], ['Light', a.light], ['Sound', a.audio], ['Pacing', a.pacing], ['On screen', a.onScreenText]] as const)).filter(([, v]) => v);
  return (
    <section className="sec">
      <h2>Breakdown</h2>
      <p className="hookline">{a.hook}</p>
      {a.beats.length > 0 && (
        <ol className="beats">
          {a.beats.map((b, i) => {
            const shot = source.data.frames.find((f) => f.t >= b.from && f.t < Math.max(b.to, b.from + 0.5));
            return (
              <li key={i} className={shot ? 'pic' : ''}>
                <button type="button" disabled={!seek} onClick={() => seek?.(b.from)}>
                  {shot && <img src={`/media/${shot.media}`} alt="" loading="lazy" />}
                  <span>{stamp(b.from)}–{stamp(b.to)}</span>
                </button>
                <p>{b.what}</p>
              </li>
            );
          })}
        </ol>
      )}
      {rows.length > 0 && <dl className="facts2">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {a.whyItWorks && <><h3>Why it works</h3><p className="body">{a.whyItWorks}</p></>}
      {a.commentThemes.length > 0 && <><h3>What viewers keep saying</h3><ul className="plain">{a.commentThemes.map((t) => <li key={t}>{t}</li>)}</ul></>}
      {source.data.video && <p className="limit">Read from sampled frames, the words and the measured movement and sound.</p>}
    </section>
  );
}

function Ideas({ source }: { source: Doc<'capture'> }) {
  const ideas = useDocs('concept', source.workspaceId!).filter((c) => c.data.inspiredBy.some((i) => i.captureId === source.id));
  return ideas.length > 0 && (
    <section className="sec">
      <h2>Ideas from this</h2>
      {ideas.map((c) => (
        <button type="button" key={c.id} className={`irow${c.data.status === 'rejected' ? ' quiet' : ''}`} onClick={() => go('backlog', c.id)}>
          <span className="fi"><Icon svg={formatIcon(c.data.format)} /></span>
          <span><b>{c.data.title}</b><small>{c.data.status === 'new' ? 'To decide' : c.data.status === 'accepted' ? 'Kept' : 'Turned down'}</small></span>
        </button>
      ))}
    </section>
  );
}

export function Source({ workspace, id }: { workspace: Doc<'workspace'>; id: string }) {
  const source = useDoc('capture', id);
  const video = useRef<HTMLVideoElement>(null);
  const [removing, setRemoving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  if (!source || source.workspaceId !== workspace.id) {
    return <div className="doc-in"><p className="empty">That source isn’t here any more.</p><button className="btn sm" onClick={() => go('brand', 'sources')}>Back to Research</button></div>;
  }
  const c = source.data;
  const reading = c.status === 'reading';
  const picture = pictureOf(source);
  const seek = c.video
    ? (t: number) => {
        const el = video.current;
        if (!el) return;
        el.currentTime = t;
        void el.play().catch(() => {});
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    : undefined;
  const again = () => {
    setRetrying(true);
    op('capture_retry', { id }, workspace.id).catch(failed).finally(() => setRetrying(false));
  };
  const signIn = () => op('browser_signin', { url: c.url }, workspace.id).then(() => toast('A window opened. Sign in there, close it, then read again.')).catch(failed);
  const remove = () => op('capture_remove', { id }, workspace.id).then(() => go('brand', 'sources')).catch(failed);
  const linked = /^https?:/.test(c.url);

  return (
    <div className="doc-in src">
      <div className="pg-h">
        <div>
          <h1>{nameOf(source)}</h1>
          <p className="doc-l">{[c.account, where(source), c.postedAt ? `posted ${day(c.postedAt)}` : '', `read ${day(c.capturedAt)}`].filter(Boolean).join(' · ')}</p>
        </div>
        {linked && <a className="btn sm" href={c.url} target="_blank" rel="noreferrer noopener">Open original</a>}
      </div>
      {reading && <div className="hint" role="status"><span>{c.step || 'Reading'}</span><i className="bar-load" /></div>}
      {!reading && (c.problem || c.missing.length > 0) && (
        <div className="agbox">
          <b>{c.status === 'blocked' ? 'This couldn’t be read' : c.problem ? 'Only part of this was read' : 'Not read'}</b>
          {c.problem && <span>{c.problem}</span>}
          {c.missing.length > 0 && <ul className="plain">{c.missing.map((m) => <li key={m}>{m}</li>)}</ul>}
          <div className="r2">
            {c.method !== 'user-upload' && <button type="button" className="btn sm" disabled={retrying} onClick={again}>Read again</button>}
            {c.needsSignIn && <button type="button" className="btn sm pri" onClick={signIn}>Sign in to {host(c.url)}</button>}
          </div>
        </div>
      )}
      <div className="src-top">
        {isTextPost(c) ? <TextSource source={source} /> : c.video ? (
          <video ref={video} src={`/media/${c.video}`} poster={picture ? `/media/${picture}` : undefined} controls playsInline preload="metadata" />
        ) : picture ? (
          <a href={`/media/${picture}`} target="_blank" rel="noreferrer"><img src={`/media/${picture}`} alt="What was on screen" /></a>
        ) : reading ? <span className="thumb loading" /> : null}
        <div>
          <Numbers source={source} />
          <Breakdown source={source} seek={seek} />
        </div>
      </div>
      <Ideas source={source} />
      {c.frames.length > 1 && (
        <section className="sec">
          <h2>Frames</h2>
          <div className="frames">
            {c.frames.map((f) => (
              <button type="button" key={f.media} onClick={() => seek?.(f.t)} disabled={!seek}><img src={`/media/${f.media}`} alt={`At ${stamp(f.t)}`} loading="lazy" /><small>{stamp(f.t)}</small></button>
            ))}
          </div>
        </section>
      )}
      <Senses source={source} seek={seek} />
      {c.transcript.length > 0 && (
        <section className="sec">
          <h2>What is said <i className="tag">{c.transcriptSource}</i></h2>
          <ol className="lines">
            {c.transcript.map((line, i) => <li key={i}><button type="button" onClick={() => seek?.(line.t)} disabled={!seek}>{stamp(line.t)}</button><p>{line.text}</p></li>)}
          </ol>
        </section>
      )}
      {c.comments.length > 0 && (
        <section className="sec">
          <h2>Comments <i className="tag">{c.comments.length} read</i></h2>
          <ul className="comments">
            {c.comments.map((m, i) => <li key={i}><small>{[m.author, m.likes ? `${count(m.likes)} likes` : ''].filter(Boolean).join(' · ')}</small><p>{m.text}</p></li>)}
          </ul>
        </section>
      )}
      {(c.caption || c.text) && !isTextPost(c) && (
        <section className="sec">
          <h2>{c.text ? 'The page' : 'Caption'}</h2>
          <div className="longtext">{c.text || c.caption}</div>
        </section>
      )}
      <div className="form-f">
        {removing ? (
          <><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep it</button><button type="button" className="btn sm pri" onClick={remove}>Remove this source</button></>
        ) : <button type="button" className="lk" onClick={() => setRemoving(true)}>Remove</button>}
      </div>
    </div>
  );
}
