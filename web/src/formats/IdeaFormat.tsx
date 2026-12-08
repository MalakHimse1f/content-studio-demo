// The format of one idea, wherever the idea is shown: the format it is made in and why, or that it needs study, or
// that nobody has settled it yet. Every state has the one or two things the person can do about it.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL } from '@studio/shared/labels';
import { op } from '../lib/api.ts';
import { useChoice } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { kindName, makers, openStudy, originTag, useFormats } from './use.ts';

const BY: Record<string, string> = { agent: 'Matched by the agent', you: 'Picked by you', study: 'From its study', pass: 'Set when formats arrived', '': '' };

/** What an idea's format says in a few words, for a line in a table or on a card. */
export function useFormatWord(idea: Doc<'concept'> | null | undefined): { word: string; ready: boolean; waits: '' | 'study' | 'format' } {
  const { find, studies } = useFormats(idea?.workspaceId ?? '');
  if (!idea) return { word: '', ready: false, waits: '' };
  const f = find(idea.data.formatKey);
  if (f) return { word: f.name, ready: true, waits: '' };
  const study = studies.find((s) => s.id === idea.data.studyId);
  if (study) return { word: `Needs study: ${study.data.name}`, ready: false, waits: 'study' };
  return { word: 'No format yet', ready: false, waits: 'format' };
}

export function IdeaFormat({ idea }: { idea: Doc<'concept'> }) {
  const ws = idea.workspaceId!;
  const c = idea.data;
  const { formats, studies, find } = useFormats(ws);
  const [choice] = useChoice(ws, 'backlog');
  const [pick, setPick] = useState<HTMLElement | null>(null);
  const [sending, setSending] = useState(false);
  const finding = useDocs('workflowRun', ws).some((r) => r.data.workflowKey === 'find-format' && r.data.target.conceptId === idea.id && r.data.status === 'running');
  const f = find(c.formatKey);
  const study = studies.find((s) => s.id === c.studyId);
  const fits = makers(formats, c);
  const cites = c.inspiredBy.length > 0;
  const settle = (input: Record<string, unknown>, said: string) => {
    setSending(true);
    setPick(null);
    op('idea_format', { id: idea.id, ...input }, ws).then(() => toast(said)).catch(failed).finally(() => setSending(false));
  };
  const lookFor = () => {
    setSending(true);
    op('format_find', { id: idea.id, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, ws).catch(failed).finally(() => setSending(false));
  };
  const picker = pick && (
    <Pop anchor={pick} title="Which format is it?" sub={`Formats that make a ${FORMAT_LABEL[c.format].toLowerCase()}.`} onClose={() => setPick(null)} width={380} align="start">
      <div className="bw kpop">
        <ul className="pick tall">
          {fits.map((x, i) => (
            <li key={x.key}><button type="button" data-first={i === 0 || undefined} className={x.key === c.formatKey ? 'on' : ''} onClick={() => settle({ formatKey: x.key }, `Made as “${x.name}”.`)}>{x.name}<small>{originTag(x)}. {x.works}</small></button></li>
          ))}
          {!fits.length && <li><p className="mono">No format that is on makes this kind of post. Switch one on under Workflows, Making.</p></li>}
          {cites && !study && <li><button type="button" onClick={() => settle({ studyName: c.seenFormat.trim().length >= 3 ? c.seenFormat.trim().slice(0, 160) : `The shape of “${c.title}”`.slice(0, 160) }, 'Marked as a new format to study.')}>It is a new format<small>None of these. It waits until you study the post it came from.</small></button></li>}
        </ul>
      </div>
    </Pop>
  );

  if (c.formatAsk && !f) {
    return (
      <section className="in-sec ifmt ask">
        <h4>Format<span>Your call</span></h4>
        <p>{c.formatAsk.says || 'The agent could not tell which of these it is.'}</p>
        <ul className="ifmt-c">
          {c.formatAsk.candidates.map((cand) => {
            const x = find(cand.key);
            return x ? <li key={cand.key}><button type="button" className="btn sm" disabled={sending} onClick={() => settle({ formatKey: x.key, why: cand.why }, `Made as “${x.name}”.`)}>{x.name}</button><small>{cand.why}</small></li> : null;
          })}
        </ul>
        <div className="ifmt-a">
          {c.formatAsk.study && cites && <button type="button" className="btn sm" disabled={sending} onClick={() => settle({ studyName: c.seenFormat.trim().length >= 3 ? c.seenFormat.trim().slice(0, 160) : `The shape of “${c.title}”`.slice(0, 160) }, 'Marked as a new format to study.')}>It is a new format</button>}
          <button type="button" className="lk" onClick={(e) => setPick(e.currentTarget)}>Another format</button>
        </div>
        {picker}
      </section>
    );
  }
  if (f) {
    return (
      <section className="in-sec ifmt">
        <h4>Format<span>{BY[c.formatBy] ?? ''}</span></h4>
        <button type="button" className="ifmt-n" onClick={() => go('format', f.key)} title="Open the format: what makes it work, and how it is made">
          <Icon svg={IC.flow} /><b>{f.name}</b><small>{kindName(f.kind)} · {originTag(f)}</small>
        </button>
        {c.formatWhy && <p className="ifmt-w">{c.formatWhy}</p>}
        <div className="ifmt-a"><button type="button" className="lk" disabled={sending} onClick={(e) => setPick(e.currentTarget)}>Not right</button></div>
        {picker}
      </section>
    );
  }
  if (study) {
    const others = study.data.captureIds.length;
    return (
      <section className="in-sec ifmt wait">
        <h4>Format<span>Needs study</span></h4>
        <p><b>{study.data.name}</b>{study.data.says ? `. ${study.data.says}` : ''}</p>
        {c.formatWhy && <p className="ifmt-w">{c.formatWhy}</p>}
        <p className="limit">No format here covers this shape. {c.status === 'accepted' ? 'It is kept and waits: the piece is made when the study is saved.' : 'You can keep it now: it waits, and becomes a piece when the study is saved.'}</p>
        <div className="ifmt-a">
          <button type="button" className="lk" disabled={sending} onClick={(e) => setPick(e.currentTarget)}>It is one I have</button>
          <button type="button" className="btn sm pri" disabled={sending} onClick={() => openStudy(ws, { studyId: study.id, conceptId: idea.id, post: c.format })}>Study it{others > 1 ? ` (${others} posts)` : ''}</button>
        </div>
        {picker}
      </section>
    );
  }
  return (
    <section className="in-sec ifmt none">
      <h4>Format<span>Not settled</span></h4>
      <p>{finding ? 'An agent is looking at the original to find its format.' : 'This idea has no format yet, so nothing can be made from it. An agent can look at the original and pick, or you can.'}</p>
      <div className="ifmt-a">
        <button type="button" className="lk" disabled={sending} onClick={(e) => setPick(e.currentTarget)}>Pick one</button>
        <button type="button" className="btn sm pri" disabled={sending || finding || !choice.provider} title={choice.provider ? 'Runs the short workflow “Find its format”' : 'Connect an agent first'} onClick={lookFor}>{finding ? 'Looking' : 'Find its format'}</button>
      </div>
      {picker}
    </section>
  );
}
