// What an agent did and said for one request.
import { memo, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { IC, Icon } from '../ui/icons.tsx';
import { Dots } from './Activity.tsx';
import { Markdown } from './Markdown.tsx';
import { MediaPart } from './MediaPart.tsx';
import { Ask, Choice, Estimate, Problem, Steps, type Tool } from './Parts.tsx';
import { SkillCard, SkillGive, SkillWhich } from './SkillCards.tsx';

export const Reply = memo(function Reply({ message, live, writing, retry }: { message: Doc<'message'>; live: boolean; writing: boolean; retry?: () => void }) {
  const { parts, by } = message.data;
  const body: ReactNode[] = [];
  let tools: Tool[] = [];
  const flush = (key: number) => {
    if (tools.length) body.push(<Steps key={`s${key}`} tools={tools} done={!live} />);
    tools = [];
  };
  parts.forEach((part, i) => {
    if (part.type === 'tool') return void tools.push(part);
    flush(i);
    if (part.type === 'text') body.push(<Markdown key={i} text={part.text} />);
    else if (part.type === 'ask') body.push(<Ask key={i} part={part} />);
    else if (part.type === 'choice') body.push(<Choice key={i} part={part} messageId={message.id} />);
    else if (part.type === 'estimate') body.push(<Estimate key={i} id={part.estimateId} />);
    else if (part.type === 'error') body.push(<Problem key={i} part={part} agent={by} retry={retry} />);
    else if (part.type === 'image') body.push(<MediaPart key={i} id={part.media} />);
    else if (part.type === 'skill') body.push(<SkillCard key={i} part={part} message={message} />);
    else if (part.type === 'skillWhich') body.push(<SkillWhich key={i} part={part} message={message} />);
    else if (part.type === 'skillGive') body.push(<SkillGive key={i} part={part} message={message} />);
  });
  flush(parts.length);
  return (
    <article className="reply">
      <header><i className="av ai"><Icon svg={IC.ai} /></i><b>{by || 'Agent'}</b></header>
      <div className="reply-b">
        {body}
        {writing && <span className="pen"><Dots /></span>}
      </div>
    </article>
  );
});
