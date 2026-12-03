// Home. Until there are ideas, it shows the next thing to do and ticks off what is already done.
import type { Doc } from '@studio/shared/domain';
import { go } from '../lib/route.ts';
import { plant } from '../lib/seed.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';

export function Backlog({ workspace }: { workspace: Doc<'workspace'> }) {
  const name = workspace.data.name;
  const ready = useStudio((s) => s.providers.some((p) => p.state === 'ready'));
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active);
  const steps = [
    { title: 'Connect an agent', text: 'Claude, ChatGPT or Gemini, on your own subscription.', done: ready, act: 'Connect', run: () => go('agents') },
    { title: `Describe ${name}`, text: 'What they sell, who buys it, and where to read more.', done: Boolean(workspace.data.about || workspace.data.website), act: 'Add details', run: () => go('brand') },
    { title: 'Say what good looks like', text: 'A taste, a dislike, a rule. Every agent remembers it.', done: notes.length > 0, act: 'Tell it', run: () => plant('Remember this for everything we make: ') },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <div className="doc-in bl">
      <div className="pg-h"><div><h1>Backlog</h1><p className="doc-l">Ideas for {name}, from first spark to posted.</p></div></div>
      <ol className="starts">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? 'done' : i === next ? 'next' : ''} style={{ ['--d' as string]: i }}>
            <i>{s.done ? <Icon svg={IC.ok} /> : i + 1}</i>
            <div><b>{s.title}</b><span>{s.text}</span></div>
            {!s.done && <button className={`btn sm${i === next ? ' pri' : ''}`} onClick={s.run}>{s.act}</button>}
          </li>
        ))}
      </ol>
      {next < 0 && <p className="bl-e">{name} is briefed. Ask your agent for anything in the conversation.</p>}
    </div>
  );
}
