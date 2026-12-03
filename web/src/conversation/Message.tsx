import { memo, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { clock } from '../lib/format.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { Dots } from './Activity.tsx';
import { Markdown } from './Markdown.tsx';
import { Ask, Estimate, Problem, Steps, type Tool } from './Parts.tsx';

export const Message = memo(function Message({ message, writing }: { message: Doc<'message'>; writing: boolean }) {
  const { role, parts, by, queued } = message.data;
  if (role === 'event') return <p className="event">{parts.map((p) => (p.type === 'text' ? p.text : '')).join(' ')}</p>;
  if (role === 'user') {
    const pictures = parts.flatMap((p) => (p.type === 'image' ? [p.media] : []));
    return (
      <div className={`mine${queued ? ' queued' : ''}`}>
        {pictures.length > 0 && <div className="pics">{pictures.map((m) => <a key={m} href={`/media/${m}`} target="_blank" rel="noreferrer"><img src={`/media/${m}`} alt="Attached file" /></a>)}</div>}
        {parts.map((p, i) => p.type === 'text' && <p key={i}>{p.text}</p>)}
        {queued && <small>Queued. Read when the current turn ends.</small>}
      </div>
    );
  }
  const body: ReactNode[] = [];
  let tools: Tool[] = [];
  const flush = (key: number) => {
    if (tools.length) body.push(<Steps key={`s${key}`} tools={tools} />);
    tools = [];
  };
  parts.forEach((part, i) => {
    if (part.type === 'tool') return void tools.push(part);
    flush(i);
    if (part.type === 'text') body.push(<Markdown key={i} text={part.text} />);
    else if (part.type === 'ask') body.push(<Ask key={i} part={part} />);
    else if (part.type === 'estimate') body.push(<Estimate key={i} id={part.estimateId} />);
    else if (part.type === 'error') body.push(<Problem key={i} part={part} agent={by} />);
    else if (part.type === 'image') body.push(<img key={i} className="reply-pic" src={`/media/${part.media}`} alt="" />);
  });
  flush(parts.length);
  return (
    <article className="reply">
      <header><i className="av ai"><Icon svg={IC.ai} /></i><b>{by || 'Agent'}</b><time>{clock(message.createdAt)}</time></header>
      <div className="reply-b">
        {body}
        {writing && <span className="pen"><Dots /></span>}
      </div>
    </article>
  );
});
