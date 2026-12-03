// An idea shown as it would unfold: frames for slides and shots, lines for words.
import type { Data } from '@studio/shared/domain';

type Props = { sketch: Data<'concept'>['sketch']; video?: boolean; max?: number };

export function Strip({ sketch, max = 5 }: Props) {
  const framed = sketch.kind === 'slides' || sketch.kind === 'shots';
  const shown = sketch.lines.slice(0, framed ? max : 3);
  const more = sketch.lines.length - shown.length;
  return (
    <div className={`strip ${sketch.kind}`}>
      {shown.map((line, i) => (
        <span key={i}>
          <small>{line.label || i + 1}</small>
          <em>{line.text}</em>
        </span>
      ))}
      {more > 0 && <span className="more">+{more}</span>}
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
