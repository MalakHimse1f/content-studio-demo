// One post on the schedule: when and why, the thing to post, saying it went out, what to do after,
// and what its numbers taught.
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';

import { articleOf } from '@studio/shared/article';
import type { Data, Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { send, useChoice, useThread } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { ArticleDocument, ArticleHandoff } from '../studio/Article.tsx';
import { finalWs } from '../studio/Final.tsx';
import { goTo } from '../studio/piece.ts';
import { copy, download, preview, shownFiles, textToPost } from '../studio/versions.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { usePastedPicture, useScreenshot } from './screenshot.ts';
import { SetTime } from './SetTime.tsx';
import { findTime } from './tasks.ts';
import { MovedNote, useMoved } from './moved.tsx';
import { fromWall, fullIn, offsetWords, wallIn, zoneOf } from './when.ts';

type Slot = Doc<'slot'>;
type Metric = Data<'checkin'>['metrics'][number];

const run = (workspaceId: string, name: string, input: unknown) => op(name, input, workspaceId).catch(failed);

export function SlotDetail({ slot }: { slot: Slot }) {
  const ws = slot.workspaceId!;
  const workspace = useStudio((s) => s.docs.get(ws) as Doc<'workspace'> | undefined);
  const project = useStudio((s) => s.docs.get(slot.data.projectId) as Doc<'project'> | undefined);
  const version = useStudio((s) => (slot.data.versionId ? (s.docs.get(slot.data.versionId) as Doc<'version'> | undefined) : undefined));
  const draft = useStudio((s) => (version?.data.draftId ? (s.docs.get(version.data.draftId) as Doc<'draft'> | undefined) : undefined));
  const checkins = useDocs('checkin', ws).filter((c) => c.data.slotId === slot.id).sort((a, b) => a.data.dueAt.localeCompare(b.data.dueAt));
  const media = useStudio((s) => s.media);
  const [choice] = useChoice(ws, `schedule:${slot.id}`);
  const [moving, setMoving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const zone = zoneOf(workspace);
  const moved = useMoved(slot);
  if (!project) return null;
  const d = slot.data;
  const posted = d.status === 'posted';
  const passed = !posted && Date.parse(d.at) < Date.now();
  const isArticle = project.data.format === 'blog_post';
  const article = isArticle && version ? version.data.article ?? (draft && articleOf(draft.data, version.data)) : undefined;
  const files = !isArticle && version && draft ? shownFiles(version, draft) : [];
  const text = !isArticle && version && draft ? textToPost(version, draft) : '';
  const name = `${project.data.title.slice(0, 60).replace(/[^\w -]+/g, '')} ${version?.data.label ?? ''}`.trim();
  const see = () => {
    if (version && isArticle) goTo(project.id, finalWs(version.id));
    go('project', project.id);
    if (version && !isArticle) preview(project.id, version.id);
  };
  // A check-in that asks for something comes first; the rest wait their turn further down.
  const asking = checkins.filter((c) => c.data.status === 'reading' || c.data.status === 'review' || (c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= Date.now()));
  const pasteTo = asking.find((c) => c.data.status === 'waiting')?.id;
  const checkIn = (c: Doc<'checkin'>) => <CheckIn key={c.id} checkin={c} slot={slot} project={project} zone={zone} listens={c.id === pasteTo} />;
  const confirmed = checkins.some((c) => c.data.status === 'done');
  const was = !posted ? d.previous : null;

  return (
    <div className="idea-d slotd">
      {article && <section className="in-sec"><ArticleHandoff article={article} title={project.data.title} /></section>}
      <section className="in-sec">
        <h4>{posted ? 'Went out' : 'Goes out'}<span>{posted ? 'marked by you' : d.by === 'agent' ? 'time picked by the agent' : 'time set by you'}</span></h4>
        <p className="slot-when">{fullIn(posted ? d.postedAt! : d.at, zone)}</p>
        {was ? <p className="slot-was">Moved by the agent from <s>{fullIn(was.at, zone)}</s></p> : <MovedNote moved={moved} zone={zone} />}
        {!posted && d.reason && <p>{d.reason}</p>}
        {d.status === 'proposed' && <p className="lb-warn" role="note"><b>Waiting for your yes</b>{was?.by === 'user' ? 'You set a time. The agent suggests this one instead.' : 'You asked to approve times before they count.'}</p>}
        {moving ? (
          <SetTime at={d.at} zone={zone} label="Move" onCancel={() => setMoving(false)} onSave={(at) => run(ws, 'slot_save', { id: slot.id, at }).then(() => setMoving(false))} />
        ) : !posted && (
          <div className="tries">
            {leaving
              ? <><button type="button" className="lk" onClick={() => setLeaving(false)}>Keep it</button><button type="button" className="btn sm" onClick={() => void op('slot_remove', { id: slot.id }, ws).then(() => { go('schedule'); toast('Unscheduled. It stays finished.'); }).catch(failed)}>Take it off</button></>
              : <button type="button" className="lk" onClick={() => setLeaving(true)}>Unschedule</button>}
            <button type="button" className="btn sm" onClick={() => setMoving(true)}>Change</button>
            {was && <button type="button" className="btn sm" onClick={() => void run(ws, 'slot_save', { id: slot.id, revert: true })}>{d.status === 'proposed' ? (was.by === 'user' ? 'Keep yours' : 'Keep the old one') : 'Put it back'}</button>}
            {d.status === 'proposed' && <button type="button" className="btn sm pri" onClick={() => void run(ws, 'slot_save', { id: slot.id, approve: true })}>Approve</button>}
          </div>
        )}
      </section>

      {asking.map(checkIn)}
      {passed && <Posted slot={slot} zone={zone} passed={passed} locked={confirmed} />}

      <section className="in-sec">
        <h4>{isArticle ? 'The article' : 'The post'}<span>{FORMAT_LABEL[project.data.format]}{version ? ` · ${version.data.label}` : ''}</span></h4>
        {article && <ArticleDocument article={article} />}
        {version?.data.disclosure && <p className="lb-warn" role="note"><b>Before you post</b>{version.data.disclosure}</p>}
        {files.length > 0 && (
          <button type="button" className="slot-files" onClick={see} aria-label="See it as a post">
            {files.slice(0, 4).map((f) => (media.get(f)?.mime.startsWith('video/') ? <video key={f} src={`/media/${f}`} muted preload="metadata" /> : <img key={f} src={`/media/${f}`} alt="" />))}
            {files.length > 4 && <i>+{files.length - 4}</i>}
          </button>
        )}
        {text && <pre className="slot-text">{text}</pre>}
        <div className="tries">
          {text && <button type="button" className={`btn sm${!posted ? ' pri' : ''}`} onClick={() => void copy(text, 'Copied the text')}><Icon svg={IC.copy} />Copy text</button>}
          {files.length > 0 && <button type="button" className="btn sm" onClick={() => download(files, name, (f) => media.get(f)?.mime ?? '')}><Icon svg={IC.dl} />{files.length > 1 ? `Download ${files.length}` : 'Download'}</button>}
          <button type="button" className="btn sm" onClick={see}>{isArticle ? 'Open in Final' : 'See it as a post'}</button>
        </div>
      </section>

      {!passed && <Posted slot={slot} zone={zone} passed={passed} locked={confirmed} />}

      {checkins.filter((c) => !asking.includes(c)).map(checkIn)}

      <AfterPlan slot={slot} />

      {!posted && (
        <section className="in-sec">
          <button type="button" className="lk" disabled={!choice.provider} onClick={() => { const t = findTime(project); void send(ws, `schedule:${slot.id}`, choice, { label: 'Look for a better time', text: `${t.text} It is on the schedule already (slot ${slot.id}); only move it if there is a better reason than the one it has.` }).catch(failed); }}>Have the agent look for a better time</button>
          <p>{PLATFORM_LABEL[d.platform]} is not connected: nothing is posted from here. You post it, then mark it.</p>
        </section>
      )}
    </div>
  );
}

function Posted({ slot, zone, passed, locked }: { slot: Slot; zone: string; passed: boolean; /** Its numbers are confirmed, so it did go out. */ locked: boolean }) {
  const ws = slot.workspaceId!;
  const d = slot.data;
  const [url, setUrl] = useState(d.postUrl);
  const [at, setAt] = useState('');
  const [fixing, setFixing] = useState(false);
  useEffect(() => setUrl(d.postUrl), [d.postUrl]);
  const posted = d.status === 'posted';
  if (d.status === 'proposed') return null;
  const mark = (e: FormEvent) => {
    e.preventDefault();
    const link = url.trim() && !/^https?:\/\//i.test(url.trim()) ? `https://${url.trim()}` : url.trim();
    void op('slot_posted', { id: slot.id, url: link, at: at ? fromWall(at, zone) : undefined }, ws)
      .then(() => { setFixing(false); toast(posted ? 'Saved' : 'Marked as posted'); }).catch(failed);
  };
  if (posted && !fixing) {
    return (
      <section className="in-sec">
        <h4>Posted</h4>
        {d.postUrl ? <p><a href={d.postUrl} target="_blank" rel="noreferrer noopener">{d.postUrl}</a></p> : <p>No link saved.</p>}
        <div className="tries">
          <button type="button" className="lk" onClick={() => setFixing(true)}>{d.postUrl ? 'Change the link or time' : 'Add the link'}</button>
          {!locked && <button type="button" className="lk" onClick={() => void run(ws, 'slot_posted', { id: slot.id, undo: true })}>It didn’t go out</button>}
        </div>
      </section>
    );
  }
  return (
    <section className="in-sec">
      <h4>{posted ? 'Posted' : passed ? 'Did it go out?' : 'Once you’ve posted it'}</h4>
      <form className="posted-f" onSubmit={mark}>
        <label>Link to the post, if you have it<input className="nin" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" maxLength={1000} inputMode="url" /></label>
        <label>Went out at<input className="nin" type="datetime-local" value={at} max={wallIn(Date.now(), zone)} onChange={(e) => setAt(e.target.value)} /><small>{at ? '' : posted ? `Leave empty to keep ${fullIn(d.postedAt!, zone)}` : 'Leave empty for right now'}</small></label>
        <div className="tries">
          {posted && <button type="button" className="lk" onClick={() => setFixing(false)}>Cancel</button>}
          <button className={`btn sm${passed || posted ? ' pri' : ''}`}>{posted ? 'Save' : 'Mark as posted'}</button>
        </div>
      </form>
    </section>
  );
}

const OFFSETS = [0.25, 0.5, 1, 3, 6, 24, 48, 72, 168, 336];

function AfterPlan({ slot }: { slot: Slot }) {
  const ws = slot.workspaceId!;
  const steps = [...slot.data.after].sort((a, b) => a.offsetHours - b.offsetHours);
  const posted = slot.data.status === 'posted';
  const [adding, setAdding] = useState(false);
  const [action, setAction] = useState('');
  const [offset, setOffset] = useState(24);
  const [checking, setChecking] = useState(false);
  const save = (after: Slot['data']['after']) => op('slot_save', { id: slot.id, after }, ws);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!action.trim()) return;
    void save([...slot.data.after, { id: '', offsetHours: offset, action: action.trim(), reason: 'Added by you.', done: false, checkin: checking }])
      .then(() => { setAdding(false); setAction(''); setChecking(false); }).catch(failed);
  };
  const next = posted ? steps.find((s) => !s.done) : undefined;
  return (
    <section className="in-sec">
      <h4>After it goes live<span>{posted ? `${steps.filter((s) => s.done).length} of ${steps.length} done` : 'timed from when you mark it'}</span></h4>
      {steps.length === 0 && <p>No steps.</p>}
      <ul className="aft">
        {steps.map((s) => (
          <li key={s.id} className={`${s.done ? 'done' : ''}${next?.id === s.id ? ' now' : ''}`}>
            <input type="checkbox" checked={s.done} disabled={!posted} onChange={(e) => void run(ws, 'slot_step', { slotId: slot.id, stepId: s.id, done: e.target.checked })} aria-label={`Done: ${s.action}`} />
            <div>
              <b>
                <select value={s.offsetHours} onChange={(e) => void save(slot.data.after.map((x) => (x.id === s.id ? { ...x, offsetHours: Number(e.target.value) } : x))).catch(failed)} aria-label={`When: ${s.action}`}>
                  {[...new Set([...OFFSETS, s.offsetHours])].sort((a, b) => a - b).map((o) => <option key={o} value={o}>{offsetWords(o)}</option>)}
                </select>
                {s.action}
              </b>
              {s.reason && <small>{s.reason}</small>}
            </div>
            <button type="button" className="ck-x" onClick={() => void save(slot.data.after.filter((x) => x.id !== s.id)).catch(failed)} aria-label={`Remove: ${s.action}`} title="Remove"><Icon svg={IC.x} /></button>
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="aft-f" onSubmit={add}>
          <input className="nin" value={action} onChange={(e) => setAction(e.target.value)} placeholder="What to do" maxLength={400} autoFocus aria-label="What to do" />
          <div className="tries">
            <select className="nin" value={offset} onChange={(e) => setOffset(Number(e.target.value))} aria-label="How long after">{OFFSETS.map((o) => <option key={o} value={o}>{offsetWords(o)}</option>)}</select>
            <label className="aft-c"><input type="checkbox" checked={checking} onChange={(e) => setChecking(e.target.checked)} />Check the numbers then</label>
          </div>
          <div className="tries"><button type="button" className="lk" onClick={() => setAdding(false)}>Cancel</button><button className="btn sm pri" disabled={!action.trim()}>Add</button></div>
        </form>
      ) : <button type="button" className="lk" onClick={() => setAdding(true)}>Add a step</button>}
    </section>
  );
}

function CheckIn({ checkin, slot, project, zone, listens }: { checkin: Doc<'checkin'>; slot: Slot; project: Doc<'project'>; zone: string; /** A picture pasted on the page is this one’s. */ listens: boolean }) {
  const ws = slot.workspaceId!;
  const c = checkin.data;
  const thread = useThread(ws, `schedule:${slot.id}`);
  const busy = useStudio((s) => Boolean(thread && s.activity.get(thread.id)));
  const { take, ask, sending, choice } = useScreenshot(checkin, project);
  const [metrics, setMetrics] = useState<Metric[]>(c.metrics);
  const [lessons, setLessons] = useState<string[]>(c.lessons);
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { setMetrics(c.metrics); setLessons(c.lessons); }, [checkin.rev]);
  const due = Date.parse(c.dueAt) <= Date.now();
  usePastedPicture(listens && c.status === 'waiting' && due, (image) => void take(image));
  const drop = {
    onDragOver: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); void take(e.dataTransfer.files[0]); },
  };
  const picker = <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />;
  const set = (i: number, patch: Partial<Metric>) => setMetrics(metrics.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const confirm = (e: FormEvent) => {
    e.preventDefault();
    const kept = metrics.filter((m) => m.name.trim() && m.value.trim());
    void op('checkin_confirm', { id: checkin.id, metrics: kept, lessons: lessons.map((l) => l.trim()).filter(Boolean) }, ws).then(() => toast('Confirmed. Agents follow the lessons from now on.')).catch(failed);
  };
  const shot = c.screenshot && <a className={`ck-shot${busy && c.status === 'reading' ? ' reading' : ''}`} href={`/media/${c.screenshot}`} target="_blank" rel="noreferrer" title="Open it full size"><img src={`/media/${c.screenshot}`} alt="The screenshot you added" /></a>;

  return (
    <section className="in-sec">
      <h4>Check-in<span>{c.status === 'done' ? 'confirmed' : c.status === 'review' ? (c.metrics.length ? 'for you to check' : 'nothing read') : c.status === 'reading' ? (busy ? 'being read' : 'screenshot added') : due ? 'due now' : `due ${fullIn(c.dueAt, zone)}`}</span></h4>
      {c.status === 'waiting' && (
        <div className={`ck-drop${over ? ' over' : ''}`} {...drop}>
          <p>{sending ? 'Adding it…' : due ? 'Paste or drop a screenshot of this post’s insights.' : 'When it is due, paste a screenshot of the post’s insights here.'}</p>
          <button type="button" className={`btn sm${due ? ' pri' : ''}`} disabled={sending} onClick={() => file.current?.click()}>Choose a screenshot</button>
          {picker}
        </div>
      )}
      {c.status === 'reading' && metrics.length === 0 && (
        <>
          {shot}
          {busy ? <p className="ck-reading" role="status">Reading the numbers<i className="bar-load" /></p> : (
            <div className="tries">
              <button type="button" className="lk" onClick={() => setMetrics([{ name: '', value: '', expected: '', verdict: 'unknown' }])}>Type the numbers myself</button>
              <button type="button" className="btn sm pri" disabled={!choice.provider} onClick={() => void ask(c.screenshot!).catch(failed)}>Read it</button>
            </div>
          )}
        </>
      )}
      {c.status === 'review' && metrics.length === 0 && (
        <>
          {shot}
          <p className="ck-none">No numbers could be read from this one.</p>
          <div className="tries">
            <button type="button" className="lk" onClick={() => setMetrics([{ name: '', value: '', expected: '', verdict: 'unknown' }])}>Type the numbers myself</button>
            <button type="button" className="btn sm pri" disabled={sending} onClick={() => file.current?.click()}>{sending ? 'Adding it…' : 'Use another screenshot'}</button>
            {picker}
          </div>
        </>
      )}
      {metrics.length > 0 && (c.status === 'review' || (c.status === 'reading' && !busy)) && (
        <form className="ck-f" onSubmit={confirm}>
          {c.status === 'review' && <>{shot}<p>Read from your screenshot. Correct anything that’s off.</p></>}
          <ul className="ck-m">
            {metrics.map((m, i) => (
              <li key={i}>
                <input className="nin" value={m.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="What it counts" placeholder="Saves" maxLength={80} />
                <input className="nin n" value={m.value} onChange={(e) => set(i, { value: e.target.value })} aria-label={m.name || 'Number'} placeholder="0" maxLength={80} />
                <button type="button" className="ck-x" onClick={() => setMetrics(metrics.filter((_, j) => j !== i))} aria-label={`Remove ${m.name}`} title="Remove"><Icon svg={IC.x} /></button>
                {m.verdict !== 'unknown' && <small>{m.verdict === 'within' ? 'about as expected' : `${m.verdict} expected`}{m.expected ? ` (${m.expected})` : ''}</small>}
              </li>
            ))}
          </ul>
          <button type="button" className="lk" onClick={() => setMetrics([...metrics, { name: '', value: '', expected: '', verdict: 'unknown' }])}>Add a number</button>
          <h5>What to take from it</h5>
          {lessons.map((l, i) => (
            <div className="ck-l" key={i}>
              <textarea className="nin" rows={2} value={l} onChange={(e) => setLessons(lessons.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Lesson ${i + 1}`} maxLength={600} />
              <button type="button" className="lk" onClick={() => setLessons(lessons.filter((_, j) => j !== i))}>Drop</button>
            </div>
          ))}
          {lessons.length < 3 && <button type="button" className="lk" onClick={() => setLessons([...lessons, ''])}>Add a lesson</button>}
          <div className="tries">
            <button type="button" className="lk" onClick={() => file.current?.click()}>Use another screenshot</button>
            <button className="btn sm pri" disabled={!metrics.some((m) => m.name.trim() && m.value.trim())}>Confirm</button>
            {picker}
          </div>
        </form>
      )}
      {c.status === 'done' && (
        <>
          <dl className="ck-done">{c.metrics.map((m, i) => <div key={i}><dt>{m.name}</dt><dd>{m.value}</dd></div>)}</dl>
          {c.lessons.map((l) => <p key={l}>{l}</p>)}
          {shot}
        </>
      )}
    </section>
  );
}
