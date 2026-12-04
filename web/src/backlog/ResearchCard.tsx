// The top of the backlog: where today's research stands, and the one thing to do about it.
import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { needsFirstIdea, wasRead } from '@studio/shared/research';
import { LiveStatus } from '../agent/Activity.tsx';
import { useThread } from '../lib/ask.ts';
import { isToday, narrowDeck, useResearch } from '../lib/research.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { AskIdeas } from './AskIdeas.tsx';
import { typesInWords } from '@studio/shared/posts';
import { WorkspaceTypes } from './TypePick.tsx';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Patterns({ trends, ideas }: { trends: Doc<'trend'>[]; ideas: Doc<'concept'>[] }) {
  if (!trends.length) return null;
  return (
    <div className="rc-tr">
      {trends.map((t) => {
        const from = ideas.filter((c) => c.data.trendId === t.id);
        const open = from.filter((c) => c.data.status === 'new').length;
        const standing = open ? `${open} to decide` : from.length ? 'all decided' : `${t.data.captureIds.length} posts`;
        const body = <>{t.data.name}<small>{[t.data.direction === 'steady' ? '' : t.data.direction, standing].filter(Boolean).join(' · ')}</small></>;
        return open
          ? <button type="button" key={t.id} title={t.data.note} onClick={() => { narrowDeck(t.id); go('deck'); }}>{body}</button>
          : <span key={t.id} title={t.data.note}>{body}</span>;
      })}
    </div>
  );
}

export function ResearchCard({ workspace, ideas }: { workspace: Doc<'workspace'>; ideas: Doc<'concept'>[] }) {
  const research = useResearch(workspace.id);
  const captures = useDocs('capture', workspace.id);
  const trends = useDocs('trend', workspace.id).filter((t) => t.workspaceId === workspace.id);
  const thread = useThread(workspace.id, 'backlog');
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const agent = useStudio((s) => s.providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent');
  const [asking, setAsking] = useState(false);
  const { running, runs } = research;
  const today = runs.filter((r) => isToday(r.data.startedAt));
  const ran = new Set(today.map((r) => r.id));
  const undecided = ideas.filter((c) => c.data.status === 'new');

  // Research watched to the end opens its ideas by itself, unless the person is in the middle of writing.
  const watched = useRef('');
  useEffect(() => {
    if (running) return void (watched.current = running.id);
    const ended = runs.find((r) => r.id === watched.current);
    watched.current = '';
    const writing = document.activeElement instanceof HTMLTextAreaElement && document.activeElement.value !== '';
    if (ended?.data.status === 'done' && !writing && ideas.some((c) => c.data.runId === ended.id && c.data.status === 'new')) {
      narrowDeck('');
      go('deck');
    }
  }, [running?.id]);

  if (running) {
    const since = running.data.startedAt;
    const read = captures.filter((c) => wasRead(c.data) && c.createdAt >= since).length;
    const studied = captures.filter((c) => c.data.analysis && c.updatedAt >= since).length;
    const found = trends.filter((t) => t.data.runId === running.id);
    const pitched = ideas.filter((c) => c.data.runId === running.id);
    return (
      <section className="rcard live" aria-label="Research in progress">
        <div className="rc-h">
          <div className="rc-t" role="status"><h2>{running.data.firstIdea ? 'Finding your first idea' : running.data.prompt ? 'Finding ideas' : 'Researching'}</h2><p>{running.data.prompt || 'Reading what is working right now, then pitching from it.'}{running.data.formats.length > 0 && <span className="rc-as"> As {typesInWords(running.data.formats)}.</span>}</p></div>
          <div className="rc-a">
            <button type="button" className="btn sm" onClick={research.stop}>Stop</button>
            {undecided.length > 0 && <button type="button" className="btn sm pri" onClick={() => { narrowDeck(''); go('deck'); }}>Review {undecided.length} so far</button>}
          </div>
        </div>
        <div className="rc-read">
          <div><b>{read}</b><span>{read === 1 ? 'post read' : 'posts read'}</span></div>
          <div><b>{studied}</b><span>broken down</span></div>
          <div><b>{found.length}</b><span>{found.length === 1 ? 'pattern' : 'patterns'}</span></div>
          <div><b>{pitched.length}</b><span>{pitched.length === 1 ? 'idea' : 'ideas'}</span></div>
        </div>
        <Patterns trends={found} ideas={pitched} />
        {activity ? <LiveStatus activity={activity} agent={agent} /> : <i className="bar-load" />}
      </section>
    );
  }

  const todays = ideas.filter((c) => c.data.runId && ran.has(c.data.runId));
  const finished = today.some((r) => r.data.status === 'done');
  const broke = !finished && today.length > 0;
  const daily = today.some((r) => !r.data.prompt && !r.data.firstIdea && r.data.status === 'done');
  const firstIdea = needsFirstIdea(runs, ideas);
  const needsSource = firstIdea && runs.some((run) => run.data.firstIdea && run.data.status === 'done');
  const hasSource = captures.some(({ data }) => wasRead(data));
  const kept = todays.filter((c) => c.data.status === 'accepted').length;
  const refused = todays.filter((c) => c.data.status === 'rejected').length;
  const [title, line] = undecided.length
    ? [`${count(undecided.length, 'idea')} to decide`, todays.length ? 'See what each idea learned from.' : 'These ideas are ready to review.']
    : finished && todays.length ? [`Today: ${count(todays.length, 'idea')}, ${kept} kept, ${refused} turned down`, 'Your reasons are read before the next run.']
    : needsSource ? ['No sourced idea yet', hasSource ? 'Try again with your saved sources.' : 'Add a post, video or page worth reading, then try again.']
    : finished ? ['Research finished without new ideas', 'What it found is beside this page.']
    : broke ? ['Research stopped early', 'What it saved is kept.']
    : ['Today’s research hasn’t run', 'Reads competitors and creators, what is working now and why you turned ideas down. Takes a few minutes.'];
  const addSource = needsSource && !undecided.length;
  const start = () => void research.start();
  const startLabel = firstIdea ? 'Find one idea' : broke ? 'Try again' : 'Start today’s research';
  return (
    <section className="rcard">
      <div className="rc-h">
        <div className="rc-t"><h2>{title}</h2><p>{line}</p></div>
        {!asking && (
          <div className="rc-a">
            {research.ready
              ? <button type="button" className="btn sm" disabled={research.busy} onClick={() => setAsking(true)}>Ask for ideas</button>
              : <button type="button" className="btn sm" onClick={() => go('agents')}>Connect an agent</button>}
            {addSource && <button type="button" className={`btn sm${hasSource ? '' : ' pri'}`} onClick={() => go('research')}>Add a source</button>}
            {!daily && <button type="button" className={`btn sm${undecided.length || (addSource && !hasSource) ? '' : ' pri'}`} disabled={!research.ready || research.busy} onClick={start}>{startLabel}</button>}
            {undecided.length > 0 && <button type="button" className="btn sm pri" onClick={() => { narrowDeck(''); go('deck'); }}>Review {undecided.length === 1 ? 'it' : `all ${undecided.length}`}</button>}
          </div>
        )}
      </div>
      {research.ready && <div className="rc-kinds"><small>Ideas as</small><WorkspaceTypes workspaceId={workspace.id} compact /></div>}
      {asking && <AskIdeas workspaceId={workspace.id} onDone={() => setAsking(false)} />}
      <Patterns trends={trends.filter((t) => t.data.runId && ran.has(t.data.runId))} ideas={todays} />
    </section>
  );
}
