// Each agent on this computer: whether it can work, what it brings, and what to do if it cannot.
import { useState } from 'react';

import type { ProviderInfo } from '@studio/shared/protocol';
import { STATE } from '../lib/agents.ts';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';

export const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast('Copied')).catch(() => toast('Select the text and copy it.'));

const FIX: Record<ProviderInfo['id'], Partial<Record<ProviderInfo['state'], string>>> = {
  claude: { missing: 'npm install -g @anthropic-ai/claude-code', sign_in: 'claude auth login' },
  codex: { sign_in: 'codex login' },
  antigravity: {},
};

export function Command({ text }: { text: string }) {
  return (
    <div className="cmd">
      <pre>{text}</pre>
      <button type="button" className="icon-btn" onClick={() => copy(text)} aria-label="Copy" title="Copy"><Icon svg={IC.copy} /></button>
    </div>
  );
}

function Card({ agent, full, isDefault }: { agent: ProviderInfo; full: boolean; isDefault: boolean }) {
  const ready = agent.state === 'ready';
  const command = FIX[agent.id][agent.state];
  const needsCodex = agent.id === 'codex' && agent.state === 'missing';
  const codexSetup = navigator.userAgent.includes('Windows')
    ? 'https://learn.chatgpt.com/docs/enterprise/windows-deployment#choose-an-installation-method'
    : 'https://learn.chatgpt.com/docs/codex/cli#install-codex';
  const on = agent.connectors.filter((c) => c.on).length;
  const [tools, setTools] = useState(false);
  return (
    <section className={`acard ag-${agent.state}`}>
      <div className="acard-h">
        <i className={`st ${agent.state}`} />
        <div>
          <b>{agent.label}</b>
          <small>{[ready ? agent.detail : STATE[agent.state], full && agent.version].filter(Boolean).join(' · ')}</small>
        </div>
        <span className="grow" />
        {ready && (isDefault
          ? <span className="tag f">Default</span>
          : full && <button type="button" className="btn sm" onClick={() => op('agents_prefs', { provider: agent.id }).catch(failed)}>Make default</button>)}
      </div>
      {agent.state === 'checking' && <i className="bar-load" />}
      {!ready && agent.state !== 'checking' && (
        <div className="fix">
          <p>{agent.detail}</p>
          {needsCodex && <>
            <a className="btn sm" href={codexSetup} target="_blank" rel="noreferrer">Install Codex CLI</a>
            <p>After installing, run <code>codex login</code> in a terminal, then choose <b>Check again</b>.</p>
          </>}
          {command && <Command text={command} />}
        </div>
      )}
      {full && ready && agent.abilities.length > 0 && <div className="abil">{agent.abilities.map((a) => <span key={a} className="tag">{a}</span>)}</div>}
      {full && ready && agent.connectors.length > 0 && (
        <div className="conns">
          <div className="conns-h">
            <span>Its own tools <em>{on ? `${on} on` : 'all off'}</em></span>
            <button type="button" className="btn sm" aria-expanded={tools} onClick={() => setTools(!tools)}>{tools ? 'Done' : 'Choose'}</button>
          </div>
          {tools && (
            <>
              <p>Switch on what it may use inside the studio. Anything that charges money still asks you first.</p>
              {agent.connectors.map((c) => (
                <label key={c.name}>
                  <input type="checkbox" checked={c.on} onChange={(e) => op('agents_prefs', { connector: { provider: agent.id, name: c.name, on: e.target.checked } }).catch(failed)} />
                  <span>{c.name.replace(/^claude\.ai /, '')}</span>
                </label>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function AgentCards({ full = false }: { full?: boolean }) {
  const providers = useStudio((s) => s.providers);
  const preferred = useStudio((s) => s.prefs.provider);
  return <div className="agents">{providers.map((p) => <Card key={p.id} agent={p} full={full} isDefault={p.id === preferred} />)}</div>;
}

export function CheckAgain() {
  const checking = useStudio((s) => s.providers.some((p) => p.state === 'checking'));
  return <button type="button" className={`btn sm${checking ? ' busy' : ''}`} onClick={() => op('agents_refresh').catch(failed)} disabled={checking}>{checking ? 'Checking…' : 'Check again'}</button>;
}
