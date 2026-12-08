// What an agent's work is made of besides words: steps, questions, estimates, problems.
import { useState } from 'react';

import type { Data } from '@studio/shared/domain';
import { serviceName } from '@studio/shared/labels';
import { callsAllowed } from '@studio/shared/spending';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';

type Part = Data<'message'>['parts'][number];
export type Tool = Extract<Part, { type: 'tool' }>;

const base = (path: string) => path.split(/[\\/]/).pop() ?? path;

const PAST: Record<string, string> = {
  Add: 'Added', Ask: 'Asked', Break: 'Broke', Change: 'Changed', Check: 'Checked', Create: 'Created', Get: 'Got', Keep: 'Kept', List: 'Listed', Look: 'Looked',
  Open: 'Opened', Read: 'Read', Remove: 'Removed', Report: 'Reported', Restore: 'Restored', Save: 'Saved', Scan: 'Scanned', Search: 'Searched', See: 'Saw', Set: 'Set',
};
/** "Save a note" while it runs, "Saved a note" once it has. */
const past = (title: string) => title.replace(/^\w+/, (verb) => PAST[verb] ?? verb);

export function stepText(tool: Tool): { label: string; detail: string } {
  const running = tool.state === 'running';
  const t = tool.title;
  const phrase = (doing: string, did: string, detail = '') => ({ label: running ? doing : did, detail });
  if (tool.name.startsWith('mcp__studio__')) {
    const label = t || tool.name.slice(13).replace(/_/g, ' ');
    return { label: tool.state === 'done' ? past(label) : label, detail: '' };
  }
  if (tool.name === 'WebSearch') return phrase('Searching the web', 'Searched the web', t);
  if (tool.name === 'WebFetch') return phrase('Reading a page', 'Read a page', t);
  if (tool.name === 'Read' || tool.name === 'Glob' || tool.name === 'Grep') return phrase('Reading files', 'Read files', base(t));
  if (tool.name === 'Edit' || tool.name === 'Write') return phrase('Writing a file', 'Wrote a file', base(t));
  // The command itself is the computer's talk, not the person's.
  if (tool.name === 'Bash') return phrase('Running a command', 'Ran a command');
  if (/image/i.test(tool.name)) return phrase('Making an image', 'Made an image');
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool.name);
  if (mcp) return phrase(`Using ${serviceName(mcp[1]!)}`, `Used ${serviceName(mcp[1]!)}`, mcp[2]!.replace(/_/g, ' '));
  return { label: t || tool.name, detail: '' };
}

export function Steps({ tools, done }: { tools: Tool[]; done: boolean }) {
  const [open, setOpen] = useState(false);
  // While it works, the last two steps show. Once finished, a long list folds to one line.
  const long = tools.length > (done ? 2 : 3);
  const shown = !long || open ? tools : done ? [] : tools.slice(-2);
  const failed = tools.filter((t) => t.state === 'failed').length;
  const summary = done ? `${tools.length} steps${failed ? `, ${failed} didn’t work` : ''}` : `${tools.length - 2} earlier steps`;
  return (
    <div className="steps2">
      {long && <button type="button" className="lk more" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Show fewer steps' : summary}</button>}
      {shown.map((tool) => {
        const { label, detail } = stepText(tool);
        return (
          <span key={tool.callId} className={`step2 ${tool.state}`} title={detail || label}>
            <i aria-hidden="true" />
            <b>{label}</b>
            {detail && <em>{detail}</em>}
            {tool.state === 'failed' && <u>didn’t work</u>}
          </span>
        );
      })}
    </div>
  );
}

export function Ask({ part }: { part: Extract<Part, { type: 'ask' }> }) {
  const [sending, setSending] = useState(false);
  const answer = (allow: boolean) => {
    setSending(true);
    op('agent_answer', { askId: part.askId, allow }).catch((e) => { failed(e); setSending(false); });
  };
  if (part.state !== 'waiting') {
    return <p className="answered">{part.title}: {part.state === 'allowed' ? 'you allowed it' : part.state === 'denied' ? 'you said no' : 'not answered'}</p>;
  }
  return (
    <div className="agbox ask" data-pending-decision={part.askId}>
      <b>{part.title}</b>
      {part.detail && (part.plain ? <span>{part.detail}</span> : <pre>{part.detail}</pre>)}
      <div className="r2">
        <button type="button" className="btn sm" disabled={sending} onClick={() => answer(false)}>Don’t allow</button>
        <button type="button" className="btn sm pri" disabled={sending} onClick={() => answer(true)}>Allow once</button>
      </div>
    </div>
  );
}

/** The agent asks which style to make something in. The pick goes back to it as the next message. */
export function Choice({ part, messageId }: { part: Extract<Part, { type: 'choice' }>; messageId: string }) {
  const [sending, setSending] = useState('');
  const pick = (key: string) => {
    setSending(key);
    op('playbook_pick', { messageId, askId: part.askId, key }).catch((e) => { failed(e); setSending(''); });
  };
  const picked = part.options.find((o) => o.key === part.picked);
  if (picked) return <p className="answered">{part.title} You chose “{picked.title}”.</p>;
  return (
    <div className="agbox ask choice" data-pending-decision={part.askId} role="group" aria-label={part.title}>
      <b>{part.title}</b>
      {part.options.map((o) => (
        <button key={o.key} type="button" className="choice-o" disabled={Boolean(sending)} onClick={() => pick(o.key)}>
          <b>{o.title}</b>{o.why && <span>{o.why}</span>}
        </button>
      ))}
      <button type="button" className="lk said" onClick={() => go('how', part.options[0]!.key)}>Compare them in How things get made</button>
    </div>
  );
}

export function Estimate({ id }: { id: string }) {
  const estimate = useDoc('estimate', id);
  const [sending, setSending] = useState(false);
  const unanswered = useDocs('charge').filter((c) => c.data.estimateId === id && c.data.status === 'unknown').length;
  if (!estimate) return null;
  const e = estimate.data;
  const amount = (n: number | null) => (n === null ? 'not priced' : `${n.toLocaleString()} ${e.unit}`);
  const decide = (approve: boolean) => {
    setSending(true);
    op('estimate_decide', { estimateId: id, approve }, estimate.workspaceId).catch(failed).finally(() => setSending(false));
  };
  return (
    <div className="spend" data-pending-decision={e.status === 'waiting' ? id : undefined}>
      <div className="spend-h"><b>{e.title}</b>{e.tool && <span>{serviceName(e.tool)}</span>}</div>
      <ul>
        {e.items.map((item, i) => <li key={i}><span>{item.count} × {item.label}</span><em>{amount(item.unitCost === null ? null : item.unitCost * item.count)}</em></li>)}
        {e.retries > 0 && <li className="sub"><span>Up to {e.retries} {e.retries === 1 ? 'retry' : 'retries'}</span><em>in the total</em></li>}
      </ul>
      <div className="spend-t"><span>Most it can spend</span><b>{amount(e.ceiling)}</b></div>
      {e.status === 'waiting' && <p className="spend-s">Stops after {callsAllowed(e)} paid {callsAllowed(e) === 1 ? 'call' : 'calls'}. The total holds if none costs more than {e.quoted === false ? 'the agent’s estimate; the service sets the real charge' : 'quoted'}.</p>}
      {e.status === 'waiting' ? (
        <div className="r2">
          <button type="button" className="btn sm" disabled={sending} onClick={() => decide(false)}>Decline</button>
          {e.ceiling !== null && <button type="button" className="btn sm pri" disabled={sending} onClick={() => decide(true)}>Approve up to {amount(e.ceiling)}</button>}
        </div>
      ) : (
        <p className="spend-s">{e.status === 'approved' ? 'Approved' : e.status === 'declined' ? 'Declined' : 'Finished'}{e.calls > 0 ? ` · ${e.calls} of ${callsAllowed(e)} paid calls` : ''}{e.status !== 'declined' && e.spent > 0 ? ` · ${amount(e.spent)} spent` : ''}</p>
      )}
      {e.over && <p className="spend-w">{e.over} Nothing more is spent under this approval.</p>}
      {unanswered > 0 && <p className="spend-w">{unanswered === 1 ? '1 paid request got no answer. It may still have been charged.' : `${unanswered} paid requests got no answer. They may still have been charged.`}</p>}
    </div>
  );
}

/** The agent's own words about what went wrong, shown when asked for. */
function SaidInFull({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="lk said" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide what it said' : 'What it said'}</button>
      {open && <pre>{text}</pre>}
    </>
  );
}

export function Problem({ part, agent, retry }: { part: Extract<Part, { type: 'error' }>; agent: string; retry?: () => void }) {
  const title = part.kind === 'sign_in' ? `${agent} needs you to sign in again` : part.kind === 'limit' ? `${agent} has hit its usage limit` : 'That didn’t finish';
  return (
    <div className="agbox problem">
      <b>{title}</b>
      <span>{part.kind === 'limit' ? 'Pick another agent below, then try again. It carries on from here.' : part.text.split('\n')[0]!.slice(0, 300)}</span>
      {part.text.length > 0 && <SaidInFull text={part.text} />}
      {(retry || part.kind === 'sign_in') && (
        <div className="r2">
          {part.kind === 'sign_in' && <button type="button" className="btn sm" onClick={() => go('settings', 'agents')}>Open Agents</button>}
          {retry && <button type="button" className="btn sm pri" onClick={retry}>Try again</button>}
        </div>
      )}
    </div>
  );
}
