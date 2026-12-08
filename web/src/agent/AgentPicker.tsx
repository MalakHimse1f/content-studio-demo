// Which agent answers, with which model, and how hard it should think.
import { useEffect, useRef, useState } from 'react';

import { choiceFor, effortName, modelName, STATE, type Choice } from '../lib/agents.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';

const FIRST = 5;

export function AgentPicker({ choice, onChange }: { choice: Choice; onChange: (c: Choice) => void }) {
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const [open, setOpen] = useState(false);
  const [every, setEvery] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = providers.find((p) => p.id === choice.provider);
  const model = current?.models.find((m) => m.id === choice.model);
  // Agents list many older models; the first few are the current ones.
  const models = current ? current.models.filter((m, i) => every || i < FIRST || m.id === choice.model) : [];
  const more = (current?.models.length ?? 0) - models.length;
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('pointerdown', away);
    addEventListener('keydown', key);
    return () => {
      removeEventListener('pointerdown', away);
      removeEventListener('keydown', key);
    };
  }, [open]);
  const label = [current?.label, current && modelName(current, choice.model), choice.effort && effortName(choice.effort)].filter(Boolean).join(', ');
  return (
    <div className="picker" ref={ref}>
      <button type="button" className="pick-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Agent, model and effort: ${label || 'none chosen'}`} title={label || 'Choose the agent, model and effort'}>
        <i className={`st ${current?.state ?? 'missing'}`} />
        <b>{current?.label ?? 'Choose an agent'}</b>
        {current && <span className="pm">{modelName(current, choice.model)}</span>}
        {current && choice.effort && <span className="pe">{effortName(choice.effort)}</span>}
        <Icon svg={IC.chev} />
      </button>
      <div className={`pick-pop${open ? ' on' : ''}`} role="dialog" aria-label="Agent, model and effort" inert={!open}>
        <div className="pick-list">
          {providers.map((p) => (
            <button type="button" key={p.id} className={p.id === choice.provider ? 'on' : ''} disabled={p.state !== 'ready'} onClick={() => onChange(choiceFor(p, prefs.choice[p.id]))}>
              <i className={`st ${p.state}`} /><b>{p.label}</b><small>{p.state === 'ready' ? p.detail : STATE[p.state]}</small>
            </button>
          ))}
        </div>
        {current && current.models.length > 0 && (
          <div className="pick-row">
            <span>Model</span>
            <div className="efforts" role="radiogroup" aria-label="Model">
              {models.map((m) => <button type="button" role="radio" aria-checked={m.id === choice.model} key={m.id} className={`chip${m.id === choice.model ? ' on' : ''}`} onClick={() => onChange(choiceFor(current, { model: m.id, effort: choice.effort }))}>{m.label}</button>)}
              {more > 0 && <button type="button" className="lk" onClick={() => setEvery(true)}>{more} more</button>}
            </div>
          </div>
        )}
        {model && model.efforts.length > 0 && (
          <div className="pick-row">
            <span>Effort</span>
            <div className="efforts" role="radiogroup" aria-label="Effort">
              {model.efforts.map((e) => <button type="button" role="radio" aria-checked={e === choice.effort} key={e} className={`chip${e === choice.effort ? ' on' : ''}`} onClick={() => onChange({ ...choice, effort: e })}>{effortName(e)}</button>)}
            </div>
          </div>
        )}
        <p className="pick-f">Higher effort thinks longer and uses more of your plan. <button type="button" className="lk" onClick={() => { setOpen(false); go('settings', 'agents'); }}>Manage agents</button></p>
      </div>
    </div>
  );
}
