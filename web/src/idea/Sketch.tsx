// An idea shown as it would unfold: frames for slides and shots, lines for words.
import type { Data } from '@studio/shared/domain';

type Props = { sketch: Data<'concept'>['sketch']; video?: boolean; max?: number };

export function Strip({ sketch, max = 5 }: Props) {
  const framed = sketch.kind === 'slides' || sketch.kind === 'shots';
  const limit = framed ? max : 3;
  const long = sketch.lines.length > limit;
  // A long one keeps its ending in view: the payoff is what an idea is judged on.
  const shown = long ? sketch.lines.slice(0, limit - 1) : sketch.lines;
  const more = long ? sketch.lines.length - limit : 0;
  const last = long ? sketch.lines.at(-1)! : null;
  return (
    <div className={`strip ${sketch.kind}`}>
      {shown.map((line, i) => (
        <span key={i}>
          <small>{line.label || i + 1}</small>
          <em>{line.text}</em>
        </span>
      ))}
      {more > 0 && <span className="more">+{more}</span>}
      {last && <span><small>{last.label || sketch.lines.length}</small><em>{last.text}</em></span>}
    </div>
  );
}

export function Unfolds({ sketch }: Props) {
  return (
    <ol className="unfolds">
      {sketch.lines.map((line, i) => (
        <li key={i}><small>{line.label || i + 1}</small><p>{line.text}</p></li>
      ))}
    </ol>
  );
}
