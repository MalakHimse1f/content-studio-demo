// The whole of one idea, beside the backlog: what opens it, how it unfolds, and what it learned from.
import type { Doc } from '@studio/shared/domain';
import { timesUsual } from '@studio/shared/research';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { Decide } from './Decide.tsx';
import { Unfolds } from './Sketch.tsx';
import { STRENGTH } from './strength.ts';

export function IdeaDetail({ idea }: { idea: Doc<'concept'> }) {
  const c = idea.data;
  const docs = useStudio((s) => s.docs);
  return (
    <div className="idea-d" key={idea.id}>
      <section className="in-sec">
        <h4>Opens with</h4>
        <p className="hookline">{c.hook}</p>
        <p>{c.angle}</p>
        <Decide idea={idea} />
      </section>
      <section className="in-sec">
        <h4>How it unfolds</h4>
        <Unfolds sketch={c.sketch} />
      </section>
      <section className="in-sec">
        <h4>Learned from<span>{STRENGTH[c.strength]}</span></h4>
        {c.inspiredBy.length ? (
          <ul className="borrowed">
            {c.inspiredBy.map((used) => {
              const source = docs.get(used.captureId) as Doc<'capture'> | undefined;
              if (!source) return <li key={used.captureId}><p>A source that has since been removed. {used.borrow}</p></li>;
              const times = timesUsual(source.data);
              return (
                <li key={used.captureId}>
                  <button type="button" onClick={() => go('research', source.id)}>
                    <Thumb source={source} />
                    <span>
                      <b>{nameOf(source)}</b>
                      {(source.data.account || times) && <small>{[source.data.account, times ? `${times}× usual` : ''].filter(Boolean).join(' · ')}</small>}
                      <em>{used.borrow}</em>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p>No sources yet, so treat it as a guess until one is read.</p>}
      </section>
      {(c.originality || c.whyNow.length > 0 || c.risks.length > 0) && (
        <section className="in-sec">
          {c.originality && <><h4>What makes it yours</h4><p>{c.originality}</p></>}
          {c.whyNow.length > 0 && <><h4>Why now</h4><ul className="plain">{c.whyNow.map((w) => <li key={w}>{w}</li>)}</ul></>}
          {c.risks.length > 0 && <><h4>What could go wrong</h4><ul className="plain">{c.risks.map((w) => <li key={w}>{w}</li>)}</ul></>}
        </section>
      )}
    </div>
  );
}
