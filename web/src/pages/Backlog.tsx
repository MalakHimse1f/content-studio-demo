// Home. It always shows the one next thing to do, and the button for it does it.
import type { Doc } from '@studio/shared/domain';
import { useTask } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { firstIdea, readSite } from '../lib/tasks.ts';
import { IC, Icon } from '../ui/icons.tsx';

export function Backlog({ workspace, onLearning }: { workspace: Doc<'workspace'>; onLearning: () => void }) {
  const name = workspace.data.name;
  const ready = useStudio((s) => s.providers.some((p) => p.state === 'ready'));
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active);
  const task = useTask(workspace.id, 'backlog');
  const site = readSite(workspace);
  const idea = firstIdea(workspace);
  const steps = [
    { title: 'Connect an agent', text: 'Claude, ChatGPT or Gemini, on your own subscription.', done: ready, act: 'Connect', run: () => go('agents') },
    { title: `Describe ${name}`, text: 'What they sell, who buys it, and where to read more.', done: Boolean(workspace.data.about || workspace.data.website), act: 'Add details', run: () => go('brand') },
    { title: 'Say what good looks like', text: 'A taste, a dislike, a rule. Every agent remembers it.', done: notes.length > 0, act: 'Add one', run: onLearning },
  ];
  const next = steps.findIndex((s) => !s.done);
  const known = [workspace.data.about, ...notes.slice(-3).reverse().map((n) => n.data.text)].filter(Boolean);
  // With a website and nothing written yet, reading it is the thing most worth doing.
  const readFirst = site && !workspace.data.about && notes.length === 0 ? site : null;
  const primary = readFirst ?? idea;
  return (
    <div className="doc-in bl">
      <div className="pg-h"><div><h1>Backlog</h1><p className="doc-l">Ideas for {name}, from first spark to posted.</p></div></div>
      {next >= 0 && (
        <ol className="starts">
          {steps.map((s, i) => (
            <li key={s.title} className={s.done ? 'done' : i === next ? 'next' : ''} style={{ ['--d' as string]: i }}>
              <i>{s.done ? <Icon svg={IC.ok} /> : i + 1}</i>
              <div><b>{s.title}</b><span>{s.text}</span></div>
              {!s.done && <button className={`btn sm${i === next && !readFirst ? ' pri' : ''}`} onClick={s.run}>{s.act}</button>}
            </li>
          ))}
        </ol>
      )}
      {ready && (
        <div className={`nextup${next < 0 || readFirst ? ' lead' : ''}`}>
          <div>
            <b>{readFirst ? `Let an agent read up on ${name}` : next < 0 ? 'Start with one idea' : 'Or start with an idea now'}</b>
            <span>{readFirst ? 'The facts appear on Brand as they are found.' : `Drafted from what is saved about ${name}.`}</span>
          </div>
          <div className="nextup-a">
            {readFirst && <button className="btn" disabled={!task.ready || task.busy} onClick={() => task.run(idea.label, idea.text)}>{idea.label}</button>}
            <button className={`btn${next < 0 || readFirst ? ' pri' : ''}`} disabled={!task.ready || task.busy} onClick={() => task.run(primary.label, primary.text)}>{primary.label}</button>
          </div>
        </div>
      )}
      {known.length > 0 && (
        <section className="sec">
          <h2>What gets read first</h2>
          <ul className="known">{known.map((k, i) => <li key={i}>{k}</li>)}</ul>
          <div className="form-f">
            {site && !readFirst && <button className="btn sm" disabled={!task.ready || task.busy} onClick={() => task.run(site.label, site.text)}>{site.label}</button>}
            <button className="lk" onClick={onLearning}>See every note</button>
          </div>
        </section>
      )}
    </div>
  );
}
