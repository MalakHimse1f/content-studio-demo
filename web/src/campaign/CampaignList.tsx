// Campaigns on the backlog: one quiet line each, with where its pieces stand and what waits on the person.
import { useState } from 'react';

import { piecesOf } from '@studio/shared/campaign';
import type { Doc } from '@studio/shared/domain';
import { useTick } from '../lib/now.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { useBusyPlaces } from '../lib/ask.ts';
import { dateIn } from '../schedule/when.ts';
import { formatIcon, Icon } from '../ui/icons.tsx';

const noon = (day: string) => `${day}T12:00:00Z`;

export function CampaignList({ workspace }: { workspace: Doc<'workspace'> }) {
  const ws = workspace.id;
  const all = useDocs('campaign', ws).filter((c) => c.workspaceId === ws).sort((a, b) => a.data.from.localeCompare(b.data.from));
  const [showAway, setShowAway] = useState(false);
  const away = all.filter((c) => c.data.status === 'archived');
  const campaigns = showAway ? [...all.filter((c) => c.data.status === 'active'), ...away] : all.filter((c) => c.data.status === 'active');
  const concepts = useDocs('concept', ws);
  const projects = useDocs('project', ws);
  const slots = useDocs('slot', ws);
  const checkins = useDocs('checkin', ws);
  const busy = useBusyPlaces(ws);
  useStudio((s) => s.activity);
  useTick();
  if (!all.length) return null;
  return (
    <section className="cp-list" aria-label="Campaigns">
      <h2>Campaigns</h2>
      {campaigns.length > 0 && <ul>
        {campaigns.map((c) => {
          const pieces = piecesOf(c, { concepts, projects, slots, checkins }).filter((p) => p.stand !== 'turned' && p.stand !== 'gone');
          const waiting = pieces.filter((p) => p.needs).length;
          const out = pieces.filter((p) => p.stand === 'posted' || p.stand === 'check').length;
          const planning = busy.has(`campaign:${c.id}`);
          return (
            <li key={c.id}>
              <button type="button" onClick={() => go('campaign', c.id)}>
                <span className="fi"><Icon svg={formatIcon('campaign')} /></span>
                <span className="cp-list-t"><b>{c.data.name}</b><small>{dateIn(noon(c.data.from), 'UTC')} – {dateIn(noon(c.data.to), 'UTC')} · {pieces.length ? `${out} of ${pieces.length} out` : planning ? 'Planning' : 'Not planned yet'}</small></span>
                <span className="cp-mini" aria-hidden="true">{pieces.map((p) => <i key={p.conceptId} className={p.needs ? 'you' : p.stand === 'posted' || p.stand === 'check' ? 'out' : p.stand === 'making' ? 'going' : 'set'} />)}</span>
                {c.data.status === 'archived' ? <span className="mk away"><i aria-hidden="true" />Put away</span> : planning ? <span className="mk going"><i aria-hidden="true" />Planning</span> : waiting > 0 ? <span className="mk you"><i aria-hidden="true" />{waiting} for you</span> : null}
              </button>
            </li>
          );
        })}
      </ul>}
      {away.length > 0 && <button type="button" className="lk cp-away" aria-expanded={showAway} onClick={() => setShowAway(!showAway)}>{showAway ? 'Hide the ones put away' : `${away.length} put away`}</button>}
    </section>
  );
}
