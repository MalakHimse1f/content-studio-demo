// Skills from outside the studio: the shelf beside Playbooks, and one skill's page. Everything about a skill is here:
// what it is, where it came from and at which commit, every file as kept, what is not used, which workflow steps
// follow it and which runs read it. Changing it is the person's: switch off, copy to change, check for a newer one,
// remove. A newer version waits in the Agent popover until they say which to keep.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { skillsOf } from '@studio/shared/workflows';
import { dayOf, History } from '../brand/History.tsx';
import { InChat } from '../agent/InChat.tsx';
import { fromLine, licenceLine, Noticed, readLine, SkillFiles } from '../agent/SkillCards.tsx';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { HeadSlot } from '../shell/HeadSlot.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';
import { W, Icon } from '../ui/icons.tsx';
import { HeadNext } from '../ui/NextStep.tsx';
import { Pop } from '../ui/Pop.tsx';

const short = (commit: string) => commit.slice(0, 7);
const STATE: Record<string, string> = { read: 'Read, not added', added: 'Added', off: 'Switched off' };
const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
const words = (text: string) => (text.match(/\S+/g)?.length ?? 0).toLocaleString();

/** Each workflow step of every brand that follows a skill. */
function useUsedIn(skillKey: string) {
  const flows = useDocs('workflow');
  const brands = useDocs('workspace');
  return flows.filter((f) => f.workspaceId && !f.data.draft && f.data.steps.some((s) => skillsOf(s).includes(skillKey)))
    .map((f) => ({ doc: f, brand: brands.find((b) => b.id === f.workspaceId)?.data.name ?? '', steps: f.data.steps.filter((s) => skillsOf(s).includes(skillKey)) }));
}

/** The Skills shelf of Workflows. */
export function SkillsShelf({ workspace }: { workspace: Doc<'workspace'> }) {
  const skills = useDocs('skill', workspace.id);
  const flows = useDocs('workflow', workspace.id).filter((f) => f.workspaceId === workspace.id && !f.data.draft);
  if (!skills.length) {
    return <p className="sk-empty">No skills yet. A skill is how-to someone outside the studio wrote, such as a folder with a SKILL.md on GitHub. Open a workflow and ask the agent: “Add this skill to this workflow” with the link. The studio reads it and shows you everything in it before you say yes.</p>;
  }
  return (
    <div className="sk-scroll">
      <table className="sk-table">
        <thead><tr><th>Skill</th><th>From</th><th>State</th><th>Used in {workspace.data.name}</th></tr></thead>
        <tbody>
          {skills.map((s) => {
            const using = flows.filter((f) => f.data.steps.some((st) => skillsOf(st).includes(s.data.key)));
            const steps = using.reduce((n, f) => n + f.data.steps.filter((st) => skillsOf(st).includes(s.data.key)).length, 0);
            return (
              <tr key={s.id} role="button" tabIndex={0} data-skill={s.data.key} onClick={() => go('skill', s.data.key)} onKeyDown={(e) => { if (e.key === 'Enter') go('skill', s.data.key); }}>
                <td><b>{s.data.title}</b><br /><span className="mono">{s.data.purpose.slice(0, 140)}{s.data.purpose.length > 140 ? '…' : ''}</span></td>
                <td>{fromLine(s.data)}<br /><span className="mono">{licenceLine(s.data)}</span></td>
                <td><span className={`sk-state${s.data.state === 'added' ? ' read' : ' unread'}`}>{STATE[s.data.state]}</span></td>
                <td>{using.length ? `${using.length === 1 ? '1 workflow' : `${using.length} workflows`}, ${steps === 1 ? '1 step' : `${steps} steps`}` : 'Nowhere'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Skill({ workspace, skillKey }: { workspace: Doc<'workspace'>; skillKey: string }) {
  const doc = useDocs('skill', workspace.id).find((d) => d.data.key === skillKey);
  if (!doc) return <div className="doc-in"><div className="kn-none"><h3>This skill is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows', 'skills')}>Back to Skills</button></div></div>;
  return <SkillPage key={doc.id} workspace={workspace} doc={doc} />;
}

function SkillPage({ workspace, doc }: { workspace: Doc<'workspace'>; doc: Doc<'skill'> }) {
  const s = doc.data;
  const used = useUsedIn(s.key);
  const runs = useDocs('workflowRun', workspace.id).flatMap((r) => r.data.steps.flatMap((st) => {
    const got = r.data.states[st.id]?.skills?.find((x) => x.key === s.key);
    return got ? [{ run: r, step: st, got }] : [];
  })).sort((a, b) => (b.got.readAt ?? 0) - (a.got.readAt ?? 0));
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pop, setPop] = useState<HTMLElement | null>(null);
  const act = (name: string, input: object, said: string, then?: (r: any) => void) => {
    setBusy(true);
    return op(name, { key: s.key, ...input }, workspace.id).then((r) => { if (said) toast(said); then?.(r); }).catch(failed).finally(() => setBusy(false));
  };
  const main = s.files.find((f) => f.path === s.main);
  const newerMain = s.newer?.files.find((f) => f.path === s.main);
  const changed = s.newer ? s.newer.files.filter((f) => f.text !== (s.files.find((o) => o.path === f.path)?.text ?? null)).length + s.files.filter((o) => !s.newer!.files.some((f) => f.path === o.path)).length : 0;
  const newNotices = s.newer ? s.newer.notices.filter((n) => !s.notices.some((o) => o.what === n.what && o.file === n.file)) : [];
  const check = () => act('skill_check', {}, '', (r) => toast(r.newer ? 'A newer one is there. It waits for you in the Agent popover.' : 'This is the newest one.'));
  return (
    <div className="sk-page">
      <HeadSlot>
        <span className="head-tag">{s.origin === 'link' ? 'From outside' : s.origin === 'given' ? 'Given by you' : 'Yours, a copy'}</span>
        <span className={`head-tag${s.state === 'added' ? ' ink' : ''}`}>{STATE[s.state]}</span>
        <button type="button" className="btn sm" onClick={(e) => setPop(e.currentTarget)}><Icon svg={W.hist} />History</button>
      </HeadSlot>
      {s.origin === 'link' && s.source && <HeadNext label="Check for a newer one" onClick={() => void check()} working={busy ? 'Asking the source' : undefined} />}
      {s.newer && (
        <InChat id={`skill-newer:${s.key}:${s.newer.commit}`} waiting={`A newer “${s.title}” to use, or not`} open title={`A newer “${s.title}” is there. Use it?`}>
          <p>Commit <span className="mono">{short(s.newer.commit)}</span>{s.newer.committedAt ? `, ${dayOf(s.newer.committedAt)}` : ''}. {changed === 1 ? '1 file changed' : `${changed} files changed`}. {newNotices.length ? `New notices: ${newNotices.map((n) => n.what).join(', ')}.` : 'No new notices.'}</p>
          <div className="sk-diff"><Changes before={main?.text ?? ''} after={newerMain?.text ?? ''} first={20} /></div>
          <div className="acts2">
            <button type="button" className="btn sm pri" disabled={busy} onClick={() => void act('skill_update', { take: true, licenceYes: true }, 'Using the newer one. Runs keep saying which version they read.')}>Use the newer one</button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void act('skill_update', { take: false }, 'Kept the one you have.')}>Keep the one I have</button>
          </div>
        </InChat>
      )}
      <div className="sk-page-main">
        <h1>{s.title}</h1>
        {s.purpose && <blockquote className="sk-quote">“{s.purpose}” <span className="mono">Its author’s words.</span></blockquote>}
        <h2>Files, as kept <button type="button" className="lk" onClick={() => setReading(true)}>Read all of it</button></h2>
        <div className="sk-scroll"><table className="sk-table">
          <thead><tr><th>File</th><th>What</th><th>Used</th></tr></thead>
          <tbody>{s.files.map((f) => (
            <tr key={f.path}><td className="mono">{f.path}</td>
              <td>{f.kind === 'script' ? `Script, ${kb(f.bytes)}` : f.kind === 'other' ? `Not text, ${kb(f.bytes)}` : f.read ? `${f.path === s.main ? 'Main text, ' : ''}${words(f.text)} words` : `${kb(f.bytes)}, not read`}</td>
              <td>{f.kind === 'script' ? <><b>Not used.</b> The studio does not run a skill’s scripts.</> : f.kind === 'other' ? <b>Not used.</b> : !f.read ? <b>Not read.</b> : f.path === s.main ? 'Read by the step first' : 'Read when the main text points to it'}</td></tr>
          ))}</tbody>
        </table></div>
        <h2>Used in</h2>
        {used.length === 0 ? <p className="say">No step follows it.{s.state === 'read' ? ' It was read and not added.' : ''}</p> : (
          <div className="sk-scroll"><table className="sk-table">
            <thead><tr><th>Brand</th><th>Workflow</th><th>Steps</th></tr></thead>
            <tbody>{used.map((u) => (
              <tr key={u.doc.id}><td>{u.brand}</td><td>{u.doc.workspaceId === workspace.id ? <button type="button" className="lk" onClick={() => go('workflow', u.doc.data.key)}>{u.doc.data.title}</button> : u.doc.data.title}</td><td>{u.steps.map((st) => st.title).join(' · ')}</td></tr>
            ))}</tbody>
          </table></div>
        )}
        <h2>Runs that followed it</h2>
        {runs.length === 0 ? <p className="say">None yet.</p> : (
          <div className="sk-scroll"><table className="sk-table">
            <thead><tr><th>When</th><th>Run</th><th>Step</th><th>Version</th><th>What happened</th></tr></thead>
            <tbody>{runs.slice(0, 40).map(({ run, step, got }) => (
              <tr key={`${run.id}:${step.id}`}><td>{got.readAt ? new Date(got.readAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : dayOf(run.createdAt)}</td>
                <td><button type="button" className="lk" onClick={() => go('run', run.id)}>{run.data.title}</button></td><td>{step.title}</td><td className="mono">{short(got.commit)}</td>
                <td><span className={`sk-state ${got.state}`}>{got.state === 'read' ? 'Read' : got.state === 'off' ? 'Off' : 'Not read'}</span>{got.files.length ? ` ${got.files.join(', ')}` : ''}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      <aside className="sk-page-side" aria-label="Details">
        <h5 className="mono">Details</h5>
        <dl className="sk-facts">
          <dt>From</dt><dd className="mono">{s.source ? <a href={s.source.url} target="_blank" rel="noreferrer">{fromLine(s)}</a> : fromLine(s)}</dd>
          {s.source && <><dt>Pinned at</dt><dd className="mono">{short(s.source.commit)}</dd></>}
          {s.source?.committedAt && <><dt>Changed there</dt><dd>{dayOf(s.source.committedAt)}</dd></>}
          {s.source?.author && <><dt>Author</dt><dd>{s.source.author}</dd></>}
          <dt>Read here</dt><dd>{dayOf(doc.createdAt)}</dd>
          <dt>Licence</dt><dd>{licenceLine(s)}</dd>
          <dt>Read</dt><dd>{readLine(s)}</dd>
          {s.decidedAt && <><dt>Added by</dt><dd>You, {dayOf(s.decidedAt)}</dd></>}
          {s.asksFor.length > 0 && <><dt>Asks for</dt><dd>{s.asksFor.join(', ')}. Not granted.</dd></>}
        </dl>
        <h5 className="mono">Noticed</h5>
        <Noticed skill={s} />
        <div className="acts">
          {s.state !== 'read' && <button type="button" className="btn sm" disabled={busy} onClick={() => void act('skill_switch', { on: s.state === 'off' }, s.state === 'off' ? 'Switched on. The steps follow it again.' : 'Switched off. The steps run without it and say so.')}>{s.state === 'off' ? 'Switch on' : 'Switch off'}</button>}
          <button type="button" className="btn sm" disabled={busy} onClick={() => void act('skill_copy', {}, 'Made your own copy to change.', (r) => go('skill', r.key))}>Make a copy to change</button>
          {removing
            ? <><button type="button" className="btn sm" disabled={busy} onClick={() => void act('skill_remove', {}, 'Skill removed. Runs that read it keep their record.', () => go('workflows', 'skills')).then(() => setRemoving(false))}>Yes, remove it</button><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep it</button></>
            : <button type="button" className="btn sm" disabled={busy || used.length > 0} title={used.length ? 'Steps still follow it. Take it off those steps first.' : undefined} onClick={() => setRemoving(true)}>Remove</button>}
        </div>
        {used.length > 0 && <p className="mono sk-hint">Remove is refused while a step follows it. Take it off the steps first, from each step’s Details.</p>}
      </aside>
      {reading && <SkillFiles skill={s} close={() => setReading(false)} />}
      {pop && (
        <Pop anchor={pop} title="History" sub="Every change is kept." onClose={() => setPop(null)} width={400}>
          <div className="bw kpop"><History doc={doc} /></div>
        </Pop>
      )}
    </div>
  );
}
