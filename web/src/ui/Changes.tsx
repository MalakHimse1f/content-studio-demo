// What changed in a piece of writing: new lines filled, old ones struck through.
import { useState } from 'react';

import { changes } from '@studio/shared/diff';


const plain = (line: string) => line.replace(/^\s*(#+|>|-|\d+\.)\s+/, '').replace(/\*\*|`/g, '');

export function Changes({ before, after, first = 30 }: { before: string; after: string; first?: number }) {
  const [all, setAll] = useState(false);
  const lines = changes(before, after);
  if (!lines.length) return null;
  return (
    <div className="changes">
      {(all ? lines : lines.slice(0, first)).map((l, i) => (l.type === 'gap'
        ? <p key={i} className="gap">⋯</p>
        : l.type === 'same' ? <p key={i} className="head">{plain(l.text)}</p>
        : <p key={i} className={`${l.type}${l.text.startsWith('#') ? ' head' : ''}`}>{l.type === 'del' ? <del>{plain(l.text)}</del> : <ins>{plain(l.text)}</ins>}</p>))}
      {!all && lines.length > first && <button type="button" className="lk" onClick={() => setAll(true)}>Show all {lines.length} lines</button>}
    </div>
  );
}
