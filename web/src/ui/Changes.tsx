// What changed in a piece of writing: new lines filled, old ones struck through.
import { changes } from '@studio/shared/diff';

const plain = (line: string) => line.replace(/^\s*(#+|>|-|\d+\.)\s+/, '').replace(/\*\*|`/g, '');

export function Changes({ before, after }: { before: string; after: string }) {
  const lines = changes(before, after);
  if (!lines.length) return null;
  return (
    <div className="changes">
      {lines.map((l, i) => (l.type === 'gap'
        ? <p key={i} className="gap">⋯</p>
        : l.type === 'same' ? <p key={i} className="head">{plain(l.text)}</p>
        : <p key={i} className={`${l.type}${l.text.startsWith('#') ? ' head' : ''}`}>{l.type === 'del' ? <del>{plain(l.text)}</del> : <ins>{plain(l.text)}</ins>}</p>))}
    </div>
  );
}
