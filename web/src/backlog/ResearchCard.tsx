// The top of the backlog: where research stands in a headline and a line, what came back per type, and the next step.
// Anything longer opens from Show more, laid out in sections.
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { TYPE_LABEL } from '@studio/shared/posts';
import { gist, progressInWords, progressOf, reportSections, unreadLinks, wasRead } from '@studio/shared/research';
import { Markdown } from '../agent/Markdown.tsx';
import { useThread } from '../lib/ask.ts';
import { ago } from '../lib/format.ts';
import { isToday, narrowDeck, useResearch } from '../lib/research.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { openGenerate } from './Generate.tsx';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = (all: string[]) => (all.length > 3 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.join(', '));
type Progress = ReturnType<typeof progressOf>;

/** What came back per type: a dot for each idea asked for, filled as they are saved. */
function Got({ progress }: { progress: Progress }) {
  if (!progress.length) return null;
  return (
    <ul className="rc-got" aria-label="Ideas per type">
      {progress.map((p) => {
        const wanted = Math.max(p.count, p.made);
        return (
          <li key={p.type} className={p.made >= wanted ? 'full' : p.made ? 'part' : 'none'} aria-label={`${TYPE_LABEL[p.type]}: ${p.made} of ${wanted}`}>
            <Icon svg={formatIcon(p.type)} /><span>{TYPE_LABEL[p.type]}</span>
            <i aria-hidden="true">{Array.from({ length: wanted }, (_, n) => <em key={n} className={n < p.made ? 'on' : ''} />)}</i>
          </li>
        );
      })}
    </ul>
  );
}

/** Who a run read and who it added, from what was saved while it ran. */
function sourcesOf(run: Doc<'run'>, captures: Doc<'capture'>[], peers: Doc<'peer'>[]) {
  const within = (at: string) => at >= run.data.startedAt && (!run.data.finishedAt || at <= run.data.finishedAt);
  const read = captures.filter((c) => wasRead(c.data) && within(c.createdAt));
  return { read, who: [...new Set(read.map((c) => c.data.account).filter(Boolean))], added: peers.filter((p) => within(p.createdAt)).map((p) => p.data.name) };
}

/** The whole story of a run, in sections: the agent's report as it wrote it, then what the studio itself saw. */
function Details({ run, progress, sources, unread, anchor, onClose }: {
  run: Doc<'run'>; progress: Progress; sources: ReturnType<typeof sourcesOf>; unread: string[]; anchor: HTMLElement; onClose: () => void;
}) {
  const failed = run.data.status === 'failed';
  const sections = failed ? [] : reportSections(run.data.summary);
  const has = (title: string) => sections.some((s) => s.title.toLowerCase() === title.toLowerCase());
  return (
    <Pop anchor={anchor} title={failed ? `${run.data.style ? 'Making' : 'Research'} didn’t finish` : run.data.style ? 'How it was made' : 'How research went'} sub={run.data.style ? `${ago(run.data.startedAt)} · in “${run.data.style.title}”` : `${ago(run.data.startedAt)} · ${progressInWords(progress)}`} onClose={onClose} width={460}>
      <div className="rc-more">
        {failed && <section><h4>What happened</h4><p>{run.data.summary.trim() || 'The agent stopped on an error.'}</p></section>}
        {failed && !run.data.style && <section><h4>What was saved</h4><p>{progress.some((p) => p.made) ? `${progressInWords(progress)}. They stay on your backlog.` : 'No ideas were saved before it stopped.'}</p></section>}
        {sections.map((s) => <section key={s.title}><h4>{s.title}</h4><Markdown text={s.body} /></section>)}
        {!has('Sources') && (sources.who.length > 0 || sources.added.length > 0) && (
          <section><h4>Sources</h4><ul>
            {sources.who.length > 0 && <li>Read posts by {names(sources.who)}</li>}
            {sources.added.length > 0 && <li>Added to your list: {sources.added.join(', ')}</li>}
          </ul></section>
        )}
        {unread.length > 0 && <section><h4>Couldn’t read</h4><ul>{unread.map((l) => <li key={l}><a className="lk" href={l} target="_blank" rel="noreferrer">{l}</a></li>)}</ul></section>}
      </div>
      <div className="fly-a">
        <button type="button" className="btn sm" onClick={() => { onClose(); go('brand'); }}>See or change sources</button>
        <button type="button" className="btn sm pri" data-first onClick={onClose}>Done</button>
      </div>
    </Pop>
  );
}

type Tone = 'live' | 'ready' | 'quiet' | 'warn';
const MARK: Record<Tone, string> = { live: '', ready: IC.spark, quiet: IC.research, warn: IC.wait };

/** A status row, not a box: a mark for the state, the headline and a line, and the next step on the right. */
function Card({ tone = 'quiet', mark, title, line, more, children, actions, onDismiss }: { tone?: Tone; mark?: string; title: string; line: ReactNode; more?: ReactNode; children?: ReactNode; actions: ReactNode; onDismiss?: () => void }) {
  const live = tone === 'live';
  return (
    <section className={`rstat ${tone}`} aria-label={live ? 'Research in progress' : 'Research'}>
      <span className="rst-mark" aria-hidden="true">{live ? <i className="rst-spin" /> : <Icon svg={mark ?? MARK[tone]} />}</span>
      <div className="rst-body" role={live ? 'status' : undefined}>
        <div className="rst-h"><h2>{title}</h2>{children}</div>
        <div className="rst-l"><p>{line}</p>{more}</div>
      </div>
      <div className="rst-act">{actions}{onDismiss && <button type="button" className="fly-x rst-x" onClick={onDismiss} aria-label="Dismiss" title="Dismiss"><Icon svg={IC.x} /></button>}</div>
    </section>
  );
}

export function ResearchCard({ workspace, ideas, connected }: { workspace: Doc<'workspace'>; ideas: Doc<'concept'>[]; connected: boolean }) {
  const research = useResearch(workspace.id);
  const captures = useDocs('capture', workspace.id);
  const peers = useDocs('peer', workspace.id).filter((p) => p.workspaceId === workspace.id);
  const projects = useDocs('project', workspace.id);
  const thread = useThread(workspace.id, 'backlog');
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const [more, setMore] = useState<HTMLElement | null>(null);
  // ponytail: dismissed per browser; the next run, or new ideas to decide, bring it back.
  const hideKey = `studio.researchHidden.${workspace.id}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(hideKey) ?? ''; } catch { return ''; } });
  const dismiss = (what: string) => () => { setMore(null); setHidden(what); try { localStorage.setItem(hideKey, what); } catch { /* still hidden for now */ } };
  const { running, runs } = research;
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
  const generate = (e: { currentTarget: HTMLElement }) => openGenerate(workspace.id, e.currentTarget);

  if (!running && !connected) {
    return (
      <Card mark={IC.agents} title="Connect an agent to find ideas" line="Claude, ChatGPT or Gemini, on your own subscription. It does the research and the writing."
        actions={<button type="button" className="btn sm pri" onClick={() => go('agents')}>Connect an agent</button>} />
    );
  }

  // A piece made in a style: one piece, not a count of ideas, so the row names it and opens it.
  const pieceOf = (run: Doc<'run'>) => {
    const idea = ideas.find((c) => c.data.runId === run.id);
    return { idea, project: idea && projects.find((p) => p.data.conceptId === idea.id) };
  };
  if (running?.data.style) {
    const { idea, project } = pieceOf(running);
    const { who } = sourcesOf(running, captures, peers);
    return (
      <Card tone="live" title={idea ? `Writing “${idea.data.title}”` : `Making a piece in “${running.data.style.title}”`}
        line={activity && (activity.state === 'tool' || activity.state === 'working') && activity.label ? activity.label : who.length ? `Reading ${names(who)}.` : running.data.prompt ? 'Reading your brief and the style.' : `Working out what ${workspace.data.name} should say now.`}
        actions={<>
          <button type="button" className="btn sm" onClick={research.stop}>Stop</button>
          {project && <button type="button" className="btn sm pri" onClick={() => go('project', project.id)}>Open it</button>}
        </>} />
    );
  }

  if (running) {
    const mine = ideas.filter((c) => c.data.runId === running.id);
    const fresh = mine.filter((c) => c.data.status === 'new').length;
    const { who } = sourcesOf(running, captures, peers);
    return (
      <Card tone="live" title={running.data.prompt ? 'Finding ideas you asked for' : 'Finding ideas'}
        line={activity && (activity.state === 'tool' || activity.state === 'working') && activity.label ? activity.label : who.length ? `Reading ${names(who)}.` : 'Looking for what works in your niche.'}
        actions={<>
          <button type="button" className="btn sm" onClick={research.stop}>Stop</button>
          {fresh > 0 && <button type="button" className="btn sm pri" onClick={review}>Review {fresh} so far</button>}
        </>}>
        <Got progress={progressOf(running.data, mine)} />
      </Card>
    );
  }

  const last = runs.find((r) => isToday(r.data.startedAt));
  if (!last) {
    const what = `earlier:${undecided.map((c) => c.id).sort().join(',')}`;
    if (!undecided.length || hidden === what) return null;
    return <Card onDismiss={dismiss(what)} tone="ready" title={`${count(undecided.length, 'idea')} to decide`} line="From earlier research." actions={<button type="button" className="btn sm pri" onClick={review}>Review</button>} />;
  }

  const what = `${last.id}:${undecided.length}`;
  if (hidden === what) return null;
  if (last.data.style) {
    const { idea, project } = pieceOf(last);
    const report = last.data.summary.trim();
    const sections = reportSections(report);
    const said = gist(sections[0]?.body ?? report);
    const sources = sourcesOf(last, captures, peers);
    const unread = unreadLinks(last.data.links, captures.map((c) => c.data));
    const showMore = report && <button type="button" className="lk rc-sm" onClick={(e) => setMore(more ? null : e.currentTarget)} aria-expanded={Boolean(more)}>Show more</button>;
    const style = last.data.style.title;
    const again = <button type="button" className={`btn sm${project ? '' : ' pri'}`} disabled={!research.ready} onClick={() => research.again(last)}>Make again</button>;
    const open = project && <button type="button" className="btn sm pri" onClick={() => go('project', project.id)}>Open it</button>;
    const card = last.data.status === 'stopped'
      ? <Card onDismiss={dismiss(what)} mark={IC.stop} title="Making stopped" line={`You stopped it.${idea ? ` “${idea.data.title}” is on your backlog.` : ' Nothing was saved.'}`} actions={<>{again}{open}</>} />
      : last.data.status !== 'done'
        ? <Card onDismiss={dismiss(what)} tone="warn" title="Making didn’t finish" line={`${gist(report || 'The agent stopped on an error.', 110)}${idea ? ` “${idea.data.title}” is on your backlog.` : ''}`} more={showMore} actions={<>{again}{open}</>} />
        : idea
          ? <Card onDismiss={dismiss(what)} tone="ready" mark={formatIcon(idea.data.format)} title={`Made “${idea.data.title}”`} line={said || `In the style “${style}”. Ready to open.`} more={showMore} actions={open || again} />
          : <Card onDismiss={dismiss(what)} title="Nothing was made" line={said || `The agent saved no piece in “${style}”.`} more={showMore} actions={again} />;
    return <>{card}{more && <Details run={last} progress={[]} sources={sources} unread={unread} anchor={more} onClose={() => setMore(null)} />}</>;
  }
  const mine = ideas.filter((c) => c.data.runId === last.id);
  const progress = progressOf(last.data, mine);
  const asked = progress.reduce((n, p) => n + p.count, 0);
  const short = progress.filter((p) => p.made < p.count);
  const sources = sourcesOf(last, captures, peers);
  const unread = unreadLinks(last.data.links, captures.map((c) => c.data));
  const fresh = mine.filter((c) => c.data.status === 'new').length;
  const earlier = undecided.length - fresh;
  const report = last.data.summary.trim();
  // One line: what happened, or for a short run the agent's reasons, since the counts are already in the dots.
  const parts = reportSections(report);
  const said = gist(parts[0]?.body ?? report);
  const why = gist((parts.find((s) => /why/i.test(s.title)) ?? parts[0])?.body ?? report);
  const showMore = (report || unread.length > 0 || sources.who.length > 0) && <button type="button" className="lk rc-sm" onClick={(e) => setMore(more ? null : e.currentTarget)} aria-expanded={Boolean(more)}>Show more</button>;
  const details = more && <Details run={last} progress={progress} sources={sources} unread={unread} anchor={more} onClose={() => setMore(null)} />;
  const reviewButton = undecided.length > 0 && <button type="button" className="btn sm pri" onClick={review}>Review{undecided.length > 1 ? ` ${undecided.length}` : ''}</button>;
  const kept = mine.length ? `${count(mine.length, 'idea')} kept.` : 'Nothing was saved.';

  let card: ReactNode;
  if (last.data.status === 'stopped') {
    card = (
      <Card onDismiss={dismiss(what)} mark={IC.stop} title="Research stopped" line={`You stopped it. ${kept}`}
        actions={<><button type="button" className={`btn sm${reviewButton ? '' : ' pri'}`} onClick={generate}>Generate again</button>{reviewButton}</>}>
        <Got progress={progress} />
      </Card>
    );
  } else if (last.data.status !== 'done') {
    card = (
      <Card onDismiss={dismiss(what)} tone="warn" title="Research didn’t finish" line={`${gist(report || 'The agent stopped on an error.', 110)} ${kept}`}
        more={showMore} actions={<button type="button" className="btn sm pri" disabled={!research.ready} onClick={() => research.again(last)}>Try again</button>}>
        <Got progress={progress} />
      </Card>
    );
  } else if (!mine.length) {
    card = (
      <Card onDismiss={dismiss(what)} title="No new ideas this time" line={said || (sources.read.length ? `It read ${count(sources.read.length, 'post')}; none did better than usual.` : 'It found no post it could read.')}
        more={showMore} actions={<><button type="button" className="btn sm" onClick={generate}>Change types</button><button type="button" className="btn sm pri" disabled={!research.ready} onClick={() => research.again(last)}>Try again</button></>}>
        <Got progress={progress} />
      </Card>
    );
  } else if (short.length) {
    card = (
      <Card onDismiss={dismiss(what)} tone={fresh ? 'ready' : 'quiet'} title={`${mine.length} of ${asked} ideas found`} line={`${short.map((p) => TYPE_LABEL[p.type]).join(', ')} came back short.${why ? ` ${why}` : ''}`}
        more={showMore} actions={reviewButton}>
        <Got progress={progress} />
      </Card>
    );
  } else {
    card = (
      <Card onDismiss={dismiss(what)} tone={fresh ? 'ready' : 'quiet'} mark={fresh ? undefined : IC.ok} title={`${count(mine.length, 'new idea')}`} line={fresh ? `Ready to decide${earlier > 0 ? `, with ${count(earlier, 'earlier idea')}` : ''}.` : 'All decided. Your reasons are read before the next run.'}
        more={showMore} actions={reviewButton}>
        <Got progress={progress} />
      </Card>
    );
  }
  return <>{card}{details}</>;
}
