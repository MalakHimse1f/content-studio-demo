// The top of the backlog: where research stands, and the one thing to do about it.
import { useEffect, useRef } from 'react';

import type { Doc } from '@studio/shared/domain';
import { progressInWords, progressOf, unreadLinks, wasRead } from '@studio/shared/research';
import { LiveStatus } from '../agent/Activity.tsx';
import { useThread } from '../lib/ask.ts';
import { isToday, narrowDeck, useResearch } from '../lib/research.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { openGenerate } from './Generate.tsx';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = (all: string[]) => (all.length > 4 ? `${all.slice(0, 4).join(', ')} and ${all.length - 4} more` : all.join(', '));

/** Whose posts a run read and which accounts it added to the brand's sources, with the list a click away. */
function Sources({ run, captures, peers }: { run: Doc<'run'>; captures: Doc<'capture'>[]; peers: Doc<'peer'>[] }) {
  const within = (at: string) => at >= run.data.startedAt && (!run.data.finishedAt || at <= run.data.finishedAt);
  const who = [...new Set(captures.filter((c) => wasRead(c.data) && within(c.createdAt)).map((c) => c.data.account).filter(Boolean))];
  const added = peers.filter((p) => within(p.createdAt)).map((p) => p.data.name);
  if (!who.length && !added.length) return null;
  return (
    <p>
      {who.length > 0 && `Read posts by ${names(who)}. `}
      {added.length > 0 && `Added to your sources: ${names(added)}. `}
      <button type="button" className="lk" onClick={() => go('brand')}>See or change sources</button>
    </p>
  );
}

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

/** Per type: saved against wanted. */
const progressLine = (run: Doc<'run'>, ideas: Doc<'concept'>[]) => progressInWords(progressOf(run.data, ideas.filter((c) => c.data.runId === run.id)));

export function ResearchCard({ workspace, ideas }: { workspace: Doc<'workspace'>; ideas: Doc<'concept'>[] }) {
  const research = useResearch(workspace.id);
  const captures = useDocs('capture', workspace.id);
  const peers = useDocs('peer', workspace.id).filter((p) => p.workspaceId === workspace.id);
  const trends = useDocs('trend', workspace.id).filter((t) => t.workspaceId === workspace.id);
  const thread = useThread(workspace.id, 'backlog');
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const agent = useStudio((s) => s.providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent');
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
  const review = () => { narrowDeck(''); go('deck'); };

  if (running) {
    const since = running.data.startedAt;
    const fresh = undecided.filter((c) => c.data.runId === running.id).length;
    const read = captures.filter((c) => wasRead(c.data) && c.createdAt >= since).length;
    const studied = captures.filter((c) => c.data.analysis && c.updatedAt >= since).length;
    const found = trends.filter((t) => t.data.runId === running.id);
    const pitched = ideas.filter((c) => c.data.runId === running.id);
    return (
      <section className="rcard live" aria-label="Research in progress">
        <div className="rc-h">
          <div className="rc-t" role="status"><h2>{running.data.firstIdea ? 'Finding your first idea' : 'Finding ideas'}</h2><p>{running.data.prompt || 'Reading what is working right now, then pitching from it.'}<span className="rc-as"> Saved so far: {progressLine(running, ideas)}.</span></p></div>
          <div className="rc-a">
            <button type="button" className="btn sm" onClick={research.stop}>Stop</button>
            {fresh > 0 && <button type="button" className="btn sm pri" onClick={review}>Review {fresh} so far</button>}
          </div>
        </div>
        <div className="rc-read">
          <div><b>{read}</b><span>{read === 1 ? 'post read' : 'posts read'}</span></div>
          <div><b>{studied}</b><span>broken down</span></div>
          <div><b>{found.length}</b><span>{found.length === 1 ? 'pattern' : 'patterns'}</span></div>
          <div><b>{pitched.length}</b><span>{pitched.length === 1 ? 'idea' : 'ideas'}</span></div>
        </div>
        <Patterns trends={found} ideas={pitched} />
        <div className="rc-why"><Sources run={running} captures={captures} peers={peers} /></div>
        {activity ? <LiveStatus activity={activity} agent={agent} /> : <i className="bar-load" />}
      </section>
    );
  }

  const last = today[0];
  if (!last && !undecided.length) return null;
  const todays = ideas.filter((c) => c.data.runId && ran.has(c.data.runId));
  const fromLast = last ? ideas.filter((c) => c.data.runId === last.id) : [];
  const kept = todays.filter((c) => c.data.status === 'accepted').length;
  const refused = todays.filter((c) => c.data.status === 'rejected').length;
  const read = last ? captures.filter((c) => wasRead(c.data) && c.createdAt >= last.data.startedAt && (!last.data.finishedAt || c.createdAt <= last.data.finishedAt)) : [];
  const short = last ? progressOf(last.data, fromLast).filter((p) => p.made < p.count) : [];
  const unread = last ? unreadLinks(last.data.links, captures.map((c) => c.data)) : [];
  const broke = last && last.data.status !== 'done';
  const nothing = last?.data.status === 'done' && !fromLast.length;
  const [title, line] = broke
    ? ['Research stopped', last.data.status === 'stopped' ? 'You stopped it. What it saved is kept.' : `${last.data.summary.trim() || 'The agent stopped on an error.'} What it saved is kept.`]
    : nothing ? ['Research finished without new ideas', read.length ? `It read ${count(read.length, 'post')} and saved no idea from ${read.length === 1 ? 'it' : 'them'}.` : 'It found no post it could read.']
    : undecided.length ? [`${count(undecided.length, 'idea')} to decide`, todays.length ? 'See what each idea learned from.' : 'These ideas are ready to review.']
    : [`Today: ${count(todays.length, 'idea')}, ${kept} kept, ${refused} turned down`, 'Your reasons are read before the next run.'];
  // What the agent said about it matters when something came back short.
  const report = last && !broke && (nothing || short.length > 0) ? last.data.summary.trim() : '';
  return (
    <section className="rcard">
      <div className="rc-h">
        <div className="rc-t"><h2>{title}</h2><p>{line}</p></div>
        <div className="rc-a">
          {last && (broke || nothing) && <button type="button" className="btn sm" onClick={() => research.again(last)} disabled={!research.ready}>Try again</button>}
          {nothing && <button type="button" className="btn sm" onClick={(e) => openGenerate(workspace.id, e.currentTarget)}>Change types</button>}
          {undecided.length > 0 && <button type="button" className="btn sm pri" onClick={review}>Review {undecided.length === 1 ? 'it' : `all ${undecided.length}`}</button>}
        </div>
      </div>
      {last && (
        <div className="rc-why">
          {last.data.asks.length > 0 && <p>Saved {progressLine(last, ideas)}.</p>}
          <Sources run={last} captures={captures} peers={peers} />
          {report && <p>The agent said: “{report}”</p>}
          {unread.map((l) => <p key={l}>Couldn’t read <a className="lk" href={l} target="_blank" rel="noreferrer">{l}</a>. Research carried on without it.</p>)}
        </div>
      )}
      <Patterns trends={trends.filter((t) => t.data.runId && ran.has(t.data.runId))} ideas={todays} />
    </section>
  );
}
