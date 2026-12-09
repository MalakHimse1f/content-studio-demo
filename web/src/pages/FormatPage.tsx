// One format, both halves side by side: what makes it work, and how it is made. It says where it came from and what
// it rests on, and everything that can be done with it starts here: ideas in it, a piece in it, a study of a post in
// it, a copy to change.
import { RolesEditor } from '../workflows/Roles.tsx';
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_KIND_LABEL, originLine, restsOn, whyHeading, type FormatKind } from '@studio/shared/formats';
import { FORMAT_LABEL } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { op } from '../lib/api.ts';
import { useChoice } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { formatIcon, IC, Icon, W } from '../ui/icons.tsx';
import { HeadNext } from '../ui/NextStep.tsx';
import { NeedsYou } from '../ui/NeedsYou.tsx';
import { Pop } from '../ui/Pop.tsx';
import { KindMark } from '../workflows/Flow.tsx';
import { KINDS } from '../workflows/layout.ts';
import { KIND_ORDER, kindName, openStudy, useFormats } from '../formats/use.ts';

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function FormatPage({ workspace, formatKey }: { workspace: Doc<'workspace'>; formatKey: string }) {
  const ws = workspace.id;
  const { formats, find } = useFormats(ws);
  const docs = useStudio((s) => s.docs);
  const ideas = useDocs('concept', ws).filter((c) => c.workspaceId === ws && c.data.formatKey === formatKey && c.data.status !== 'rejected');
  const pieces = useDocs('project', ws).filter((p) => p.workspaceId === ws && p.data.workflowKey === formatKey);
  const research = useDocs('run', ws).some((r) => r.workspaceId === ws && r.data.status === 'running');
  const [choice, setChoice] = useChoice(ws, 'backlog');
  const [busy, setBusy] = useState(false);
  const [pop, setPop] = useState<{ what: 'ideas' | 'piece'; el: HTMLElement } | null>(null);
  const [editing, setEditing] = useState(false);
  const [line, setLine] = useState('');
  const f = find(formatKey);
  if (!f) {
    return <div className="doc-in"><div className="kn-none"><h3>This format is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows', 'making')}>Back to the formats</button></div></div>;
  }
  const source = f.from ? formats.find((x) => x.key === f.from) : undefined;
  const posts = (ids: string[]) => ids.map((c) => docs.get(c)).filter((d): d is Doc<'capture'> => d?.kind === 'capture');
  const examples = posts(f.captureIds);
  const rests = restsOn(f, (c) => (docs.get(c) as Doc<'capture'> | undefined)?.data.account);
  const run = <T,>(name: string, input: Record<string, unknown>, then: (r: T) => void) => {
    setBusy(true);
    setPop(null);
    op<T>(name, { key: f.key, ...input }, ws).then(then).catch(failed).finally(() => setBusy(false));
  };
  const using = { provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined };
  const copy = () => run<{ key: string }>('format_copy', {}, (r) => { toast('Made a copy. It is yours to change, and the one it came from stays as it is.'); go('format', r.key); });
  const addLine = (e: FormEvent) => {
    e.preventDefault();
    const said = line.trim();
    if (said.length < 2) return;
    run('format_counts', { counts: [...f.counts, said] }, () => setLine(''));
  };

  return (
    <div className="doc-in format-page fmtp">
      {/* The one way on from a format: ideas made in it. Disabled with the reason when it cannot. */}
      <HeadNext label="Generate ideas from it" working={busy ? 'Saving' : research ? 'Research is running' : undefined}
        missing={!f.kind ? 'the kind of post it makes' : !f.active ? 'switching on' : undefined}
        onClick={() => { const el = document.querySelector<HTMLElement>('#head-next .next-b'); if (el) setPop({ what: 'ideas', el }); }} />
      <div className="pg-h">
        <div>
          <p className="fmt-crumb"><button type="button" className="lk" onClick={() => go('workflows', 'making')}>Formats</button><i /> {kindName(f.kind)}</p>
          <h1>{f.name}</h1>
          <p className="doc-l">
            <span className={`tag${f.shipped ? '' : ' ink'}`}>{f.shipped ? 'Shipped' : `Yours v${f.workflow.rev}`}</span>
            {!f.active && <span className="tag warn">Off</span>}
            <span>{originLine(f)}</span>
            {source && <span>Came from <button type="button" className="lk" onClick={() => go('format', source.key)}>{source.name}{source.shipped ? ' (shipped)' : ''}</button>.</span>}
          </p>
        </div>
        <div className="fmt-acts">
          <button type="button" className="btn sm" disabled={busy} onClick={() => run('format_switch', { on: !f.active }, () => toast(f.active ? 'Switched off. It is kept, and no new idea is matched to it.' : 'Switched on.'))}>{f.active ? 'Switch off' : 'Switch on'}</button>
          {f.shipped ? <button type="button" className="btn sm" disabled={busy} onClick={copy}><Icon svg={IC.copy} />Make a copy to change</button>
            : <button type="button" className="btn sm" onClick={() => setEditing(!editing)}><Icon svg={W.pen} />{editing ? 'Done changing' : 'Change what it says'}</button>}
          <button type="button" className="btn sm" disabled={busy || !f.kind} onClick={() => openStudy(ws, { ground: f.key, post: f.posts[0] })} title="Study a real post in this format. It makes your own copy of the format, grounded in that post.">Study a post in this format</button>
          <button type="button" className="btn sm" disabled={busy || !f.active || !f.kind} onClick={(e) => setPop({ what: 'piece', el: e.currentTarget })}>Make a piece</button>
        </div>
      </div>

      {!f.kind && (
        <div className="limit fmt-kind" data-you>
          <NeedsYou>Say what kind</NeedsYou> <b>What kind of post does this make?</b> It never said, so no idea is matched to it yet. Asked once.
          <div>{KIND_ORDER.map((k: FormatKind) => <button type="button" key={k} className="btn sm" disabled={busy} onClick={() => run('format_kind', { kind: k }, () => toast(`It makes ${FORMAT_KIND_LABEL[k].toLowerCase()} pieces.`))}>{FORMAT_KIND_LABEL[k]}</button>)}</div>
        </div>
      )}
      {f.note && <p className="limit">{f.note}.</p>}

      <div className="fmt-two">
        <section className="fmt-half">
          <h2>What makes it work</h2>
          {editing && !f.shipped ? <Change format={f} onDone={() => setEditing(false)} workspaceId={ws} /> : (
            <>
              <p className="body">{f.works}</p>
              <h3>{whyHeading(f)}</h3>
              <p className="body">{f.why || 'Not said yet.'}</p>
              {f.shipped && <p className="limit">The studio’s general advice, not measured for you. Study a post in this format to ground it in posts of your own.</p>}
              {f.doc?.data.worked && <><h3>Why we think these performed</h3><p className="body">{f.doc.data.worked}</p></>}
            </>
          )}
          {f.shape.length > 0 && <><h3>How it unfolds</h3><ol className="skeleton">{f.shape.map((s, i) => <li key={i}><small>{s.when || i + 1}</small><p>{s.what}</p></li>)}</ol></>}
          <h3>What counts as it</h3>
          {f.counts.length ? (
            <ul className="plain fmt-counts">{f.counts.map((c) => <li key={c}>{c}<button type="button" className="lk" disabled={busy} onClick={() => run('format_counts', { counts: f.counts.filter((x) => x !== c) }, () => {})}>Remove</button></li>)}</ul>
          ) : <p className="limit">Nothing added yet. When a match is wrong and you correct it, what you say is kept here, and the next match reads it.</p>}
          <form className="fmt-add" onSubmit={addLine}><input className="nin" value={line} maxLength={300} onChange={(e) => setLine(e.target.value)} placeholder="Add a line, such as: a list of mistakes counts as this" aria-label="What counts as this format" /><button className="btn sm" disabled={busy || line.trim().length < 2}>Add</button></form>
          <h3>What it rests on</h3>
          {f.shipped ? <p className="limit">No real posts. It ships with the studio.</p>
            : examples.length ? (
              <>
                <p className="limit">{counted(rests.posts, 'post')} from {counted(rests.accounts, 'account')}{rests.compared ? `, compared with ${counted(rests.compared, 'ordinary post')}` : ''}. {rests.strong ? 'Enough to say why with some confidence.' : 'A reading, not a measurement: three posts from two accounts and an ordinary one to compare would make it stronger.'}</p>
                <div className="sgrid">{examples.map((s) => {
                  const times = timesUsual(s.data);
                  return <button type="button" key={s.id} className="scard" onClick={() => go('research', s.id)}><Thumb source={s} />{times !== null && <i className="times">{times}× usual</i>}<b>{nameOf(s)}</b><small>{s.data.account}</small></button>;
                })}</div>
              </>
            ) : <p className="limit">No post behind it. It was described, not studied.</p>}
          {f.breakdownId && docs.get(f.breakdownId) && <button type="button" className="lk" onClick={() => go('breakdown', f.breakdownId!)}>See the study it was made from</button>}
        </section>

        <section className="fmt-half">
          <h2>How it is made</h2>
          <p className="body">{f.workflow.purpose}</p>
          <ol className="fmt-steps">
            {f.workflow.steps.filter((s) => !s.on).map((s, i) => (
              <li key={s.id}><span className="n">{i + 1}</span><span className="k"><KindMark kind={s.kind} />{KINDS[s.kind].name}</span><b>{s.title}</b><p>{s.says}</p></li>
            ))}
          </ol>
          <RolesEditor roles={f.workflow.roles ?? []} editable={false} />
          <button type="button" className="btn sm" onClick={() => go('workflow', f.key)}><Icon svg={IC.flow} />{f.shipped ? 'Read every step in full' : 'Open the workflow to change its steps'}</button>
          <p className="limit">The two halves have one key, so a piece’s workflow is always its format’s workflow. They are never changed apart.</p>
        </section>
      </div>

      {(ideas.length > 0 || pieces.length > 0) && (
        <section className="sec">
          <h2>Made in this format</h2>
          {ideas.map((c) => {
            const piece = pieces.find((p) => p.data.conceptId === c.id);
            return (
              <button type="button" key={c.id} className="irow" onClick={() => (piece ? go('project', piece.id) : go('deck', c.id))}>
                <span className="fi"><Icon svg={formatIcon(c.data.format)} /></span>
                <span><b>{c.data.title}</b><small>{piece ? 'A piece' : c.data.status === 'new' ? 'An idea to decide' : 'Kept'} · {FORMAT_LABEL[c.data.format]}</small></span>
              </button>
            );
          })}
          {pieces.filter((p) => !ideas.some((c) => c.id === p.data.conceptId)).map((p) => (
            <button type="button" key={p.id} className="irow" onClick={() => go('project', p.id)}>
              <span className="fi"><Icon svg={formatIcon(p.data.format)} /></span>
              <span><b>{p.data.title}</b><small>A piece · {FORMAT_LABEL[p.data.format]}</small></span>
            </button>
          ))}
        </section>
      )}

      {pop?.what === 'ideas' && (
        <Pop anchor={pop.el} title={`Ideas in “${f.name}”`} sub="An agent reads what is working and pitches ideas in this format only." onClose={() => setPop(null)} width={360}>
          <IdeasForm busy={busy} choice={<AgentPicker choice={choice} onChange={setChoice} />} ready={Boolean(choice.provider)}
            onStart={(count) => run('research_start', { formatKey: f.key, count, ...using }, () => { toast(`Looking for ${counted(count, 'idea')} in “${f.name}”.`); go('backlog'); })} />
        </Pop>
      )}
      {pop?.what === 'piece' && (
        <Pop anchor={pop.el} title={`A piece in “${f.name}”`} sub="It starts on this format’s workflow, at its first step." onClose={() => setPop(null)} width={380}>
          <PieceForm busy={busy} onMake={(title, about) => run<{ id: string }>('piece_make', { title, about }, (r) => go('project', r.id))} />
        </Pop>
      )}
    </div>
  );
}

function IdeasForm({ busy, ready, choice, onStart }: { busy: boolean; ready: boolean; choice: React.ReactNode; onStart: (count: number) => void }) {
  const [count, setCount] = useState(3);
  return (
    <form className="fmt-form" onSubmit={(e) => { e.preventDefault(); onStart(count); }}>
      <div className="w-field"><span>How many</span>
        <div className="seg" role="radiogroup" aria-label="How many ideas">{[1, 2, 3, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={count === n} className={count === n ? 'on' : ''} onClick={() => setCount(n)}>{n}</button>)}</div>
      </div>
      <div className="w-field"><span>Who looks</span>{choice}</div>
      <div className="kf-a"><button className="btn sm pri" disabled={busy || !ready}>{ready ? 'Generate ideas' : 'Connect an agent first'}</button></div>
    </form>
  );
}

function PieceForm({ busy, onMake }: { busy: boolean; onMake: (title: string, about: string) => void }) {
  const [title, setTitle] = useState('');
  const [about, setAbout] = useState('');
  return (
    <form className="fmt-form" onSubmit={(e) => { e.preventDefault(); if (title.trim().length >= 3) onMake(title.trim(), about.trim()); }}>
      <label className="w-field"><span>What is it called</span><input className="nin" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="A working title" data-first /></label>
      <label className="w-field"><span>What is it about<em>optional</em></span><textarea className="nin" rows={3} value={about} maxLength={2000} onChange={(e) => setAbout(e.target.value)} placeholder="The point, in your words. It goes on the board." /></label>
      <div className="kf-a"><button className="btn sm pri" disabled={busy || title.trim().length < 3}>Make the piece</button></div>
    </form>
  );
}

/** Changing what a format of the brand's own says. The steps are changed on its workflow. */
function Change({ format: f, workspaceId, onDone }: { format: { key: string; name: string; works: string; why: string }; workspaceId: string; onDone: () => void }) {
  const [name, setName] = useState(f.name);
  const [works, setWorks] = useState(f.works);
  const [why, setWhy] = useState(f.why);
  const [busy, setBusy] = useState(false);
  const save = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    op('format_change', { key: f.key, name: name.trim(), works: works.trim(), why: why.trim() }, workspaceId).then(() => { toast('Saved. The earlier version is kept.'); onDone(); }).catch(failed).finally(() => setBusy(false));
  };
  return (
    <form className="fmt-form" onSubmit={save}>
      <label className="w-field"><span>Name</span><input className="nin" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} /></label>
      <label className="w-field"><span>What makes it work</span><textarea className="nin" rows={3} value={works} maxLength={800} onChange={(e) => setWorks(e.target.value)} /></label>
      <label className="w-field"><span>Why</span><textarea className="nin" rows={4} value={why} maxLength={1500} onChange={(e) => setWhy(e.target.value)} /></label>
      <div className="kf-a"><button type="button" className="btn sm" onClick={onDone}>Cancel</button><button className="btn sm pri" disabled={busy || name.trim().length < 2}>Save</button></div>
    </form>
  );
}
