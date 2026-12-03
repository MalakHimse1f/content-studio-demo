// A format: how it runs, what stays the same, and the real posts it was learned from.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { failed } from '../shell/Toasts.tsx';
import { formatIcon, Icon } from '../ui/icons.tsx';

const list = (title: string, lines: string[]) => lines.length > 0 && <div><h3>{title}</h3><ul className="plain">{lines.map((l) => <li key={l}>{l}</li>)}</ul></div>;

export function Format({ workspace, format }: { workspace: Doc<'workspace'>; format: Doc<'recipe'> }) {
  const f = format.data;
  const docs = useStudio((s) => s.docs);
  const ideas = useDocs('concept', workspace.id).filter((c) => c.data.recipeId === format.id);
  const [removing, setRemoving] = useState(false);
  const examples = f.captureIds.map((c) => docs.get(c)).filter((d): d is Doc<'capture'> => d?.kind === 'capture');
  const rules = ([['Shooting', f.rules.shots], ['Captions', f.rules.captions], ['Sound', f.rules.sound]] as const).filter(([, v]) => v);
  const gone = f.captureIds.length - examples.length;
  return (
    <div className="doc-in format-page">
      <div className="pg-h">
        <div><h1>{f.name}</h1><p className="doc-l">{PLATFORM_LABEL[f.platform]} · {FORMAT_LABEL[f.format]} · from {examples.length} {examples.length === 1 ? 'example' : 'examples'}</p></div>
      </div>
      <p className="body">{f.summary}</p>
      <section className="sec">
        <h2>How it runs</h2>
        <ol className="skeleton">{f.skeleton.map((s, i) => <li key={i}><small>{s.when || i + 1}</small><p>{s.what}</p></li>)}</ol>
      </section>
      <section className="sec two">
        {list('Always', f.fixed)}
        {list('Changes each time', f.variable)}
        {list('Avoid', f.avoid)}
        {list('Needs', f.needs)}
      </section>
      {rules.length > 0 && <section className="sec"><dl className="facts2">{rules.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>}
      <section className="sec">
        {f.whyItWorks && <><h2>Why it works</h2><p className="body">{f.whyItWorks}</p></>}
        <h3>What ordinary posts do instead</h3>
        <p className="body">{f.contrast}</p>
      </section>
      <section className="sec">
        <h2>Learned from</h2>
        <div className="sgrid">
          {examples.map((s) => {
            const times = timesUsual(s.data);
            return (
              <button type="button" key={s.id} className="scard" onClick={() => go('research', s.id)}>
                <Thumb source={s} />
                {times !== null && times >= 1.5 && <i className="times">{times}× usual</i>}
                <b>{nameOf(s)}</b>
                <small>{s.data.account}</small>
              </button>
            );
          })}
        </div>
        {gone > 0 && <p className="limit">{gone} {gone === 1 ? 'example has' : 'examples have'} since been removed.</p>}
      </section>
      {ideas.length > 0 && (
        <section className="sec">
          <h2>Ideas in this format</h2>
          {ideas.map((c) => (
            <button type="button" key={c.id} className="irow" onClick={() => go('backlog', c.id)}>
              <span className="fi"><Icon svg={formatIcon(c.data.format)} /></span>
              <span><b>{c.data.title}</b><small>{c.data.status === 'new' ? 'To decide' : c.data.status === 'accepted' ? 'Kept' : 'Turned down'}</small></span>
            </button>
          ))}
        </section>
      )}
      <div className="form-f">
        {removing ? (
          <><button type="button" className="btn sm pri" onClick={() => op('recipe_remove', { id: format.id }, workspace.id).then(() => go('research')).catch(failed)}>Remove this format</button><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep it</button></>
        ) : <button type="button" className="lk" onClick={() => setRemoving(true)}>Remove</button>}
      </div>
    </div>
  );
}
