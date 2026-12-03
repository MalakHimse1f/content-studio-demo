import { useEffect, useState } from 'react';

import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { AgentCards, CheckAgain, Command } from './AgentCards.tsx';

const OUTSIDE = [
  { id: 'claude', label: 'Claude Code', how: 'Run this once in a terminal.' },
  { id: 'codex', label: 'Codex', how: 'Run this once in a terminal.' },
  { id: 'antigravity', label: 'Antigravity', how: 'Add this to Antigravity’s MCP settings.' },
] as const;

export function Agents() {
  const outside = useStudio((s) => s.outside);
  const [info, setInfo] = useState<Record<(typeof OUTSIDE)[number]['id'], string> | null>(null);
  const [tab, setTab] = useState<(typeof OUTSIDE)[number]['id']>('claude');
  useEffect(() => {
    op<NonNullable<typeof info>>('agents_connect_info').then(setInfo).catch(failed);
  }, []);
  const current = OUTSIDE.find((o) => o.id === tab)!;
  return (
    <div className="doc-in">
      <div className="pg-h">
        <div><h1>Agents</h1><p className="doc-l">Your own subscriptions do the work. The studio never sees your passwords.</p></div>
        <CheckAgain />
      </div>
      <AgentCards full />
      <section className="sec">
        <h2>Work from your own terminal</h2>
        <p>An agent running outside the app gets the same tools. What it changes shows up here as it happens.</p>
        <div className="bl-tabs">
          {OUTSIDE.map((o) => <button key={o.id} className={tab === o.id ? 'on' : ''} onClick={() => setTab(o.id)}>{o.label}</button>)}
        </div>
        <p>{current.how}</p>
        {info ? <Command text={info[tab]} /> : <i className="bar-load" />}
        {outside && <p className="seen"><i className="st ready" />{outside.name} was here {ago(outside.at)}</p>}
      </section>
    </div>
  );
}
