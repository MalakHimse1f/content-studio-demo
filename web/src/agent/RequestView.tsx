// One request about the thing on screen, with its progress and results under it.
import type { Doc } from '@studio/shared/domain';
import type { Activity } from '@studio/shared/protocol';
import type { ReactNode } from 'react';
import { ago } from '../lib/format.ts';
import { useStudio } from '../lib/store.ts';
import { LiveStatus } from './Activity.tsx';
import { Made, type Made_ } from './Made.tsx';
import { Reply } from './Reply.tsx';
import { words, type Request } from './requests.ts';
import { SavedNote } from './SavedNote.tsx';
import { Suggested } from './Suggested.tsx';

function Attached({ ids }: { ids: string[] }) {
  const media = useStudio((s) => s.media);
  if (!ids.length) return null;
  return (
    <div className="pics">
      {ids.map((id) => {
        const info = media.get(id);
        const picture = info?.mime.startsWith('image/');
        return (
          <a key={id} href={`/media/${id}`} target="_blank" rel="noreferrer" className={picture ? '' : 'doc-file'} title={info?.name}>
            {picture ? <img src={`/media/${id}`} alt={info!.name} /> : <span>{info?.name ?? 'File'}</span>}
          </a>
        );
      })}
    </div>
  );
}

type Props = { request: Request; workspace: Doc<'workspace'>; activity?: Activity; agent: string; retry?: () => void; extras?: ReactNode };

export function RequestView({ request, workspace, activity, agent, retry, extras }: Props) {
  const { asked, results, queued, at } = request;
  const lastReply = [...results].reverse().find((r) => r.kind === 'message' && (r as Doc<'message'>).data.role === 'agent')?.id;
  const decision = asked?.data.role === 'event';
  return (
    <section className={`rq${queued ? ' queued' : ''}`}>
      {asked && (
        <div className="rq-q">
          <small>{queued ? 'Next, when this finishes' : `You asked · ${ago(at)}`}</small>
          <p className={decision ? 'event' : ''}>{words(asked)}</p>
          <Attached ids={asked.data.parts.flatMap((p) => (p.type === 'image' ? [p.media] : []))} />
          {extras}
        </div>
      )}
      {results.map((r) => {
        if (r.kind === 'note') return <SavedNote key={r.id} note={r as Doc<'note'>} workspace={workspace} />;
        if (r.kind === 'suggestion') return <Suggested key={r.id} asked={r as Doc<'suggestion'>} />;
        if (r.kind !== 'message') return <Made key={r.id} doc={r as Made_} since={at} />;
        const message = r as Doc<'message'>;
        if (message.data.role === 'event') return <p key={r.id} className="event">{words(message)}</p>;
        return <Reply key={r.id} message={message} live={Boolean(activity) && r.id === lastReply} writing={activity?.state === 'writing' && r.id === lastReply} retry={!activity && r.id === lastReply ? retry : undefined} />;
      })}
      {activity && <LiveStatus activity={activity} agent={agent} />}
    </section>
  );
}
