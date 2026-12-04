// The strategy as it stands. An agent drafts it and proposes changes; only the person locks or applies.
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { draftStrategy, lockedStrategy, openProposal, planText, type Plan } from '@studio/shared/strategy';
import { LiveStatus } from '../agent/Activity.tsx';
import { useTask, useThread } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { openGenerate } from '../backlog/Generate.tsx';
import { useResearch } from '../lib/research.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { changePlan, draftPlan, recheckIdeas } from '../lib/tasks.ts';
import { nameOf } from '../research/Thumb.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';
import { IC, Icon } from '../ui/icons.tsx';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
const KIND = { add: ['Add', IC.add, 'add'], rewrite: ['Change', IC.rewrite, 'rw'], remove: ['Remove', IC.rule, 'rm'] } as const;

function PlanBody({ plan, names }: { plan: Plan; names: (id: string) => string }) {
  const quiet = plan.roles.filter((r) => !plan.cadence.some((c) => c.accountId === r.accountId));
  // One account's platforms sit together, so its name and role are said once.
  const lines = [...plan.cadence].sort((a, b) => plan.cadence.findIndex((x) => x.accountId === a.accountId) - plan.cadence.findIndex((x) => x.accountId === b.accountId));
  const role = (accountId: string) => plan.roles.find((r) => r.accountId === accountId)?.text ?? '';
  const [open, setOpen] = useState(false);
  const reasons = [
    ...plan.pillars.filter((p) => p.why).map((p) => [`${p.name} ${p.share}%`, p.why] as const),
    ...lines.filter((c) => c.reason).map((c) => [`${names(c.accountId)} on ${PLATFORM_LABEL[c.platform]}, ${c.perWeek}×`, c.reason] as const),
  ];
  return (
    <>
      <p className="goal">{plan.goal}</p>
      <div className="pillars">
        <div className="pbar" aria-hidden="true">{plan.pillars.map((p) => <i key={p.name} style={{ flexGrow: p.share }} />)}</div>
        <div className="pleg">{plan.pillars.map((p) => <div key={p.name}><b><i />{p.name} {p.share}%</b>{p.note}</div>)}</div>
      </div>
      {(plan.cadence.length > 0 || quiet.length > 0) && (
        <div className="cad-wrap">
          <table className="cad-t">
            <thead><tr><th>Account</th><th>Platform</th><th>Formats</th><th>A week</th><th>Role</th></tr></thead>
            <tbody>
              {lines.map((c, i) => (
                <tr key={`${c.accountId}/${c.platform}`}>
                  <td>{lines[i - 1]?.accountId !== c.accountId && <b>{names(c.accountId)}</b>}</td>
                  <td>{PLATFORM_LABEL[c.platform]}</td>
                  <td>{c.formats.map((f) => FORMAT_LABEL[f]).join(', ')}</td>
                  <td className="n">{c.perWeek}×</td>
                  <td>{lines[i - 1]?.accountId !== c.accountId ? role(c.accountId) : ''}</td>
                </tr>
              ))}
              {quiet.map((r) => <tr key={r.accountId}><td><b>{names(r.accountId)}</b></td><td colSpan={3}>No set cadence</td><td>{r.text}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
      {reasons.length > 0 && (
        <div className="whyb">
          <button type="button" className="lk" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide why' : 'Why these'}</button>
          {open && <dl>{reasons.map(([what, why]) => <div key={what}><dt>{what}</dt><dd>{why}</dd></div>)}</dl>}
        </div>
      )}
    </>
  );
}

function Proposal({ proposal, current, names, onApply, onDiscard, sending }: { proposal: Doc<'proposal'>; current: Doc<'strategy'>; names: (id: string) => string; onApply: () => void; onDiscard: () => void; sending: boolean }) {
  const docs = useStudio((s) => s.docs);
  const { data } = proposal;
  const stale = data.base !== current.data.version;
  return (
    <div className="prop" id="b-proposal">
      <h4>{data.origin === 'research' ? 'Suggested from research' : 'Proposed'}: strategy v{data.base + 1}</h4>
      <p className="in-p">{data.summary}</p>
      <ul className="diff">
        {data.changes.map((c, i) => {
          const [word, icon, tone] = KIND[c.kind];
          const sources = c.captureIds.map((id) => docs.get(id)).filter((d): d is Doc<'capture'> => d?.kind === 'capture');
          return (
            <li key={i} className={tone} style={{ ['--d' as string]: i }}>
              <Icon svg={icon} />
              <div><b>{word}:</b> {c.what}</div>
              <span>{c.reason}{c.effect && ` Expected: ${c.effect}`}{sources.map((s) => <button type="button" key={s.id} className="lk src" onClick={() => go('research', s.id)}>{nameOf(s)}</button>)}</span>
            </li>
          );
        })}
      </ul>
      {!stale && (
        <div className="exact">
          <b>Exactly what would change</b>
          <Changes before={planText(current.data, names)} after={planText(data.next, names)} first={14} />
        </div>
      )}
      {stale && <p className="in-p">This was written against v{data.base}, and the strategy has moved on. Discard it and ask again.</p>}
      {data.fromWeb && <p className="in-p">Written after reading the web, so check it.</p>}
      <div className="row2">
        <button type="button" className="btn sm" disabled={sending} onClick={onDiscard}>Discard</button>
        <button type="button" className="btn sm pri" disabled={sending || stale} onClick={onApply}>Apply as v{data.base + 1}</button>
      </div>
    </div>
  );
}

export function Strategy({ workspace }: { workspace: Doc<'workspace'> }) {
  const mine = <T extends Doc>(docs: T[]) => docs.filter((d) => d.workspaceId === workspace.id);
  const strategies = mine(useDocs('strategy', workspace.id));
  const proposals = mine(useDocs('proposal', workspace.id));
  const accounts = mine(useDocs('account', workspace.id));
  const ideas = mine(useDocs('concept', workspace.id));
  const current = lockedStrategy(strategies);
  const draft = draftStrategy(strategies);
  const proposal = openProposal(proposals);
  const names = (id: string) => accounts.find((a) => a.id === id)?.data.name ?? 'A removed account';
  const task = useTask(workspace.id, 'brand');
  const ideasRun = useResearch(workspace.id);
  const thread = useThread(workspace.id, 'brand');
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const agent = useStudio((s) => s.providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent');
  const [asking, setAsking] = useState(false);
  const [wanted, setWanted] = useState('');
  const [history, setHistory] = useState(false);
  const [shown, setShown] = useState('');
  const [looking, setLooking] = useState(false);
  const [sending, setSending] = useState(false);
  const first = draftPlan(workspace);
  const drafting = task.doing(first.label);
  const changing = task.asked.startsWith('Change the strategy');

  const ask = (what: { label: string; text: string }) => {
    go('brand');
    void task.run(what.label, what.text);
  };
  const request = (e: FormEvent) => {
    e.preventDefault();
    if (wanted.trim().length < 3) return;
    ask(changePlan(workspace, wanted.trim()));
    setWanted('');
    setAsking(false);
  };
  const send = <T,>(work: Promise<T>, done: (result: T) => void) => {
    setSending(true);
    work.then(done).catch(failed).finally(() => setSending(false));
  };
  const decide = (apply: boolean) => send(op<{ version: number; ideasWaiting: number }>('proposal_decide', { id: proposal!.id, rev: proposal!.rev, apply }, workspace.id), (result) => {
    if (!apply) return;
    const check = result.ideasWaiting > 0 && task.ready ? recheckIdeas(result.version, result.ideasWaiting) : null;
    toast(`Strategy v${result.version} applied${check ? '. Checking the waiting ideas against it' : ''}`);
    if (check) ask(check);
  });

  if (!current && !draft) {
    return drafting ? (
      <div className="strat" role="status">
        <div className="strat-h"><div className="k"><span className="tag d">Drafting v1</span></div></div>
        <i className="bar-load" /><i className="bar-load" />
        {activity && <LiveStatus activity={activity} agent={agent} />}
      </div>
    ) : (
      <div className="nextup">
        <div><b>No strategy yet</b><span>An agent drafts v1 from your accounts, notes and what it reads. You check it and lock it.</span></div>
        <div className="nextup-a">
          {!task.ready && <button type="button" className="lk" onClick={() => go('agents')}>Connect an agent first</button>}
          <button type="button" className="btn pri" disabled={!task.ready || task.busy} onClick={() => ask(first)}>{first.label}</button>
        </div>
      </div>
    );
  }

  const book = current ?? draft!;
  const older = strategies.filter((s) => s.data.locked).sort((a, b) => b.data.version - a.data.version);
  const research = proposal?.data.origin === 'research';
  return (
    <>
      <div className="strat">
        <div className="strat-h">
          <div className="k">
            {current ? <span className="tag f"><Icon svg={IC.lock} /> Locked</span> : <span className="tag d">Draft</span>}
            <span>{current ? `v${current.data.version} · locked since ${day(current.data.lockedAt)}` : `v1 · by ${book.updatedBy}, ${ago(book.updatedAt)}`}</span>
          </div>
          {current && <button type="button" className="lk" aria-expanded={history} onClick={() => setHistory(!history)}>{history ? 'Hide history' : 'History'}</button>}
        </div>
        {history && (
          <ul className="hist">
            {older.map((s, i) => {
              const before = older[i + 1];
              return (
                <li key={s.id} className={i === 0 ? 'cur' : ''}>
                  <b>v{s.data.version}</b>{s.data.changeNote}
                  <span>{day(s.data.lockedAt)} · {s.data.askedBy === 'research' ? 'suggested from research' : 'asked by you'} · <button type="button" className="lk" aria-expanded={shown === s.id} onClick={() => setShown(shown === s.id ? '' : s.id)}>{shown === s.id ? 'Hide' : before ? 'See what changed' : 'See it'}</button></span>
                  {shown === s.id && <div className="hist-diff"><Changes before={before ? planText(before.data, names) : ''} after={planText(s.data, names)} /></div>}
                </li>
              );
            })}
          </ul>
        )}
        <PlanBody plan={book.data} names={names} />
        {!current && book.data.fromWeb && <p className="in-p">Drafted after reading the web. Read it through before you lock it.</p>}
        <div className="strat-f">
          {!current ? (
            <>
              <button type="button" className="lk" onClick={() => { go('brand'); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.right textarea')?.focus(), 50); }}>Ask for changes</button>
              <button type="button" className="btn sm pri" disabled={sending} onClick={() => send(op('strategy_lock', { id: book.id, rev: book.rev }, workspace.id), () => toast('Strategy v1 locked'))}>Lock as v1</button>
            </>
          ) : asking ? (
            <form className="reqline" onSubmit={request} onKeyDown={(e) => e.key === 'Escape' && setAsking(false)}>
              <input className="nin" value={wanted} onChange={(e) => setWanted(e.target.value)} placeholder="What should change? e.g. fewer Reels, more from the founder" maxLength={300} aria-label="What should change" autoFocus />
              <button type="button" className="lk" onClick={() => setAsking(false)}>Cancel</button>
              <button className="btn sm pri" disabled={!task.ready || task.busy || wanted.trim().length < 3}>Ask</button>
            </form>
          ) : (
            <>
              <button type="button" className="btn sm" disabled={!task.ready || task.busy} onClick={() => setAsking(true)}>Request a change</button>
              {!task.ready && <button type="button" className="lk" onClick={() => go('agents')}>Connect an agent first</button>}
              {proposal && research && !looking && <span className="sugg">1 suggestion from research · <button type="button" className="lk" onClick={() => setLooking(true)}>{proposal.data.summary}</button></span>}
            </>
          )}
        </div>
      </div>
      {changing && activity && (
        <div className="prop" role="status">
          <h4>Working on a proposal</h4>
          <LiveStatus activity={activity} agent={agent} />
        </div>
      )}
      {current && proposal && (!research || looking) && <Proposal key={proposal.id} proposal={proposal} current={current} names={names} sending={sending} onApply={() => decide(true)} onDiscard={() => decide(false)} />}
      {current?.data.version === 1 && ideas.length === 0 && !ideasRun.busy && (
        <div className="nextup">
          <div><b>Now find the first ideas</b><span>Pitched inside this strategy, from what is working right now.</span></div>
          <button type="button" className="btn pri" onClick={() => { go('backlog'); openGenerate(workspace.id); }}>Find ideas</button>
        </div>
      )}
    </>
  );
}
