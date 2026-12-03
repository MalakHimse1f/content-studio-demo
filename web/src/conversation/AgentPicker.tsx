// Which agent answers, with which model, and how hard it should think.
import { useEffect, useRef, useState } from 'react';

import { choiceFor, effortName, modelName, STATE, type Choice } from '../lib/agents.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';

export function AgentPicker({ choice, onChange }: { choice: Choice; onChange: (c: Choice) => void }) {
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = providers.find((p) => p.id === choice.provider);
  const model = current?.models.find((m) => m.id === choice.model);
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
  return (
    <div className="picker" ref={ref}>
      <button type="button" className="pick-btn" onClick={() => setOpen(!open)} aria-expanded={open} title="Choose the agent, model and effort">
        <i className={`st ${current?.state ?? 'missing'}`} />
        <b>{current?.label ?? 'Choose an agent'}</b>
        {current && <span>{[modelName(current, choice.model), choice.effort && effortName(choice.effort)].filter(Boolean).join(' · ')}</span>}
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
          <label className="pick-row">
            <span>Model</span>
            <select value={choice.model} onChange={(e) => onChange(choiceFor(current, { model: e.target.value, effort: choice.effort }))}>
              {current.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
        )}
        {model && model.efforts.length > 0 && (
          <div className="pick-row">
            <span>Effort</span>
            <div className="efforts" role="radiogroup" aria-label="Effort">
              {model.efforts.map((e) => <button type="button" role="radio" aria-checked={e === choice.effort} key={e} className={`chip${e === choice.effort ? ' on' : ''}`} onClick={() => onChange({ ...choice, effort: e })}>{effortName(e)}</button>)}
            </div>
          </div>
        )}
        <p className="pick-f">Higher effort thinks longer and uses more of your plan. <button type="button" className="lk" onClick={() => { setOpen(false); go('agents'); }}>Manage agents</button></p>
      </div>
    </div>
  );
}
