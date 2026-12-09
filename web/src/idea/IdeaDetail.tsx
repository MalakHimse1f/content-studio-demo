// The whole of one idea, beside the backlog: what opens it, how it unfolds, and what it learned from. The details of
// the idea only: the agent's questions about it are in the Agent popover.
import type { Doc } from '@studio/shared/domain';
import { timesUsual } from '@studio/shared/research';
import { op } from '../lib/api.ts';
import { compact } from '../lib/format.ts';
import { go, useRoute } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { watch } from '../research/watching.ts';
import { figures } from './figures.ts';
import { failed } from '../shell/Toasts.tsx';
import { IdeaFormat } from '../formats/IdeaFormat.tsx';
import { Decide } from './Decide.tsx';
import { Questions, QuestionsWait } from './Questions.tsx';
import { Unfolds } from './Sketch.tsx';
import { STRENGTH } from './strength.ts';

export function IdeaDetail({ idea }: { idea: Doc<'concept'> }) {
  const c = idea.data;
  const docs = useStudio((s) => s.docs);
  const format = c.recipeId ? (docs.get(c.recipeId) as Doc<'recipe'> | undefined) : undefined;
  const proof = c.inspiredBy.map((used) => docs.get(used.captureId) as Doc<'capture'> | undefined).filter((s): s is Doc<'capture'> => Boolean(s)).slice(0, 3);
  const near = c.nearIds.map((n) => docs.get(n)).find((d) => d?.kind === 'concept') as Doc<'concept'> | undefined;
  const use = (hook: string) => op('concept_save', { id: idea.id, idea: { hook, altHooks: [c.hook, ...c.altHooks.filter((h) => h !== hook)].slice(0, 4) } }, idea.workspaceId).catch(failed);
  // In the deck the card already says how it opens and the buttons are under it; what the pane adds is proof.
  const inDeck = useRoute().page === 'deck';
  const learned = (
    <section className="in-sec">
      <h4>Learned from<span>{STRENGTH[c.strength]}</span></h4>
      {c.inspiredBy.length ? (
        <ul className="borrowed">
          {c.inspiredBy.map((used) => {
            const source = docs.get(used.captureId) as Doc<'capture'> | undefined;
            if (!source) return <li key={used.captureId}><p>A source that has since been removed. {used.borrow}</p></li>;
            return (
              <li key={used.captureId}>
                <button type="button" onClick={(e) => watch(source.id, e.currentTarget, used.borrow, e.currentTarget.querySelector('.thumb'))} aria-haspopup="dialog">
                  <Thumb source={source} />
                  <span>
                    <b>{nameOf(source)}</b>
                    {figures(source.data, compact).map((line) => <small key={line}>{line}</small>)}
                    <em>{used.borrow}</em>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p>No sources yet, so treat it as a guess until one is read.</p>}
      {format ? <button type="button" className="lk" onClick={() => go('research', format.id)}>Made in the format “{format.data.name}”</button>
        : c.seenFormat && <p>Made in the format of these posts: {c.seenFormat}</p>}
    </section>
  );
  return (
    <div className="idea-d" key={idea.id}>
      {inDeck ? learned : (
        <section className="in-sec">
          <h4>Opens with</h4>
          <p className="hookline">{c.hook}</p>
          <p>{c.angle}</p>
          {c.status === 'new' && proof.length > 0 && (
            <div className="proof">
              {proof.map((s) => {
                const times = timesUsual(s.data);
                return (
                  <button type="button" key={s.id} onClick={(e) => watch(s.id, e.currentTarget, c.inspiredBy.find((i) => i.captureId === s.id)?.borrow, e.currentTarget.querySelector('.thumb'))} title={nameOf(s)} aria-haspopup="dialog">
                    <Thumb source={s} />
                    <small>{times ? `${times}× usual` : s.data.account || 'Source'}</small>
                  </button>
                );
              })}
            </div>
          )}
          <Decide idea={idea} />
        </section>
      )}
      {c.status !== 'rejected' && <IdeaFormat idea={idea} />}
      {c.questions.length > 0 && <>
        {/* The questions are the agent's words: asked and answered in the Agent popover. Here, only that they wait. */}
        <Questions key={c.questions.join('|')} idea={idea} />
        <section className="in-sec"><QuestionsWait count={c.questions.length} /></section>
      </>}
      {!inDeck && learned}
      <section className="in-sec">
        <h4>How it unfolds</h4>
        <Unfolds sketch={c.sketch} />
      </section>
      {c.altHooks.length > 0 && (
        <section className="in-sec">
          <h4>Other ways to open it</h4>
          <ul className="alts">
            {c.altHooks.map((hook) => <li key={hook}><p>{hook}</p><button type="button" className="lk" onClick={() => use(hook)}>Use this one</button></li>)}
          </ul>
        </section>
      )}
      {(c.originality || c.recordingReason || c.whyNow.length > 0 || c.risks.length > 0 || c.distinctFrom) && (
        <section className="in-sec">
          {c.recordingReason && <><h4>What you would record</h4><p>{c.recordingReason}</p></>}
          {c.originality && <><h4>What makes it yours</h4><p>{c.originality}</p></>}
          {c.whyNow.length > 0 && <><h4>Why now</h4><ul className="plain">{c.whyNow.map((w) => <li key={w}>{w}</li>)}</ul></>}
          {c.risks.length > 0 && <><h4>What could go wrong</h4><ul className="plain">{c.risks.map((w) => <li key={w}>{w}</li>)}</ul></>}
          {c.distinctFrom && <><h4>{near ? <>How it differs from “{near.data.title}”</> : 'How it differs from earlier ideas'}</h4><p>{c.distinctFrom}</p></>}
        </section>
      )}
    </div>
  );
}
