// First run: see that an agent can work, then name who the content is for.
import { useState } from 'react';

import { useDocs, useStudio } from '../lib/store.ts';
import { Toasts } from '../shell/Toasts.tsx';
import { AgentCards, CheckAgain } from './AgentCards.tsx';
import { WorkspaceForm } from './WorkspaceForm.tsx';

export function Welcome({ onDone }: { onDone: () => void }) {
  const providers = useStudio((s) => s.providers);
  const [step, setStep] = useState(0);
  const ready = providers.filter((p) => p.state === 'ready');
  const checking = providers.some((p) => p.state === 'checking');
  const any = useDocs('workspace').length > 0;
  return (
    <div className="app welcome">
      <div className="wel-in">
        <div className="stg" role="list">
          {['Your agents', 'Your first brand'].map((label, i) => (
            <button key={label} role="listitem" className={i === step ? 'on' : i < step ? 'done' : ''} disabled={i > step} onClick={() => setStep(i)}><span className="n">{i + 1}</span>{label}</button>
          ))}
        </div>
        {step === 0 ? (
          <div className="wel-c" key="agents">
            <h1>Content that reads like someone cared.</h1>
            <p className="doc-l">The agents you already pay for research, plan and make it with you. Here’s what’s on this computer.</p>
            <AgentCards />
            <div className="form-f">
              <CheckAgain />
              <span className="grow" />
              <button className={`btn${ready.length ? ' pri' : ''}`} onClick={() => setStep(1)}>{ready.length || checking ? 'Continue' : 'Continue without one'}</button>
            </div>
          </div>
        ) : (
          <div className="wel-c" key="brand">
            <h1>Who is it for?</h1>
            <p className="doc-l">Each brand or client keeps its own ideas, files and notes.</p>
            <WorkspaceForm submit="Open the studio" onDone={onDone}>
              <button type="button" className="lk" onClick={() => setStep(0)}>Back</button>
              <span className="grow" />
              {any && <button type="button" className="lk" onClick={onDone}>Skip</button>}
            </WorkspaceForm>
          </div>
        )}
      </div>
      <Toasts />
    </div>
  );
}
