// Bringing an idea the person already has into a campaign's plan.
import { useState } from 'react';

import type { Piece } from '@studio/shared/campaign';
import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL, STAGE_LABEL } from '@studio/shared/labels';
import { op } from '../lib/api.ts';
import { useDocs } from '../lib/store.ts';
import { dayIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { formatIcon, Icon } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { days, short } from './dates.ts';

export function AddIdea({ anchor, workspace, campaign, pieces, onClose }: {
  anchor: HTMLElement; workspace: Doc<'workspace'>; campaign: Doc<'campaign'>; pieces: Piece[]; onClose: () => void;
}) {
  const ws = workspace.id;
  const zone = zoneOf(workspace);
  const c = campaign.data;
  const ideas = useDocs('concept', ws);
  const projects = useDocs('project', ws);
  const slots = useDocs('slot', ws);
  const [find, setFind] = useState('');
  const [sending, setSending] = useState(false);
  const pieceOf = (idea: Doc<'concept'>) => projects.find((p) => p.data.conceptId === idea.id);
  const fits = ideas
    .filter((i) => i.workspaceId === ws && !i.data.campaignId && i.data.status !== 'rejected' && pieceOf(i)?.data.record !== 'archived')
    .filter((i) => (!c.platforms.length || c.platforms.includes(i.data.platform)) && (!c.accountIds.length || !i.data.accountId || c.accountIds.includes(i.data.accountId)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = fits.filter((i) => i.data.title.toLowerCase().includes(find.trim().toLowerCase()));

  /** Its time on the schedule if that falls inside the campaign, otherwise the first day nothing else is on. */
  const dayFor = (idea: Doc<'concept'>) => {
    const project = pieceOf(idea);
    const slot = project && slots.find((s) => s.data.projectId === project.id && s.data.status !== 'skipped');
    const timed = slot && dayIn(slot.data.postedAt ?? slot.data.at, zone);
    if (timed && timed >= c.from && timed <= c.to) return timed;
    const tomorrow = dayIn(Date.now() + 86_400_000, zone);
    const open = days(tomorrow > c.from ? tomorrow : c.from, c.to);
    return open.find((d) => !pieces.some((p) => p.day === d)) ?? c.to;
  };
  const add = (idea: Doc<'concept'>) => {
    const day = dayFor(idea);
    setSending(true);
    op('campaign_piece_save', { campaignId: campaign.id, conceptId: idea.id, day }, ws).then(() => { toast(`Added for ${short(day)}`); onClose(); }).catch(failed).finally(() => setSending(false));
  };

  return (
    <Pop anchor={anchor} title="Add an idea you have" sub="It joins the plan as it is" onClose={onClose} width={420}>
      {fits.length > 6 && <input className="nin" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find by title" aria-label="Find by title" />}
      {shown.length ? (
        <ul className="cp-pick">
          {shown.slice(0, 40).map((i) => {
            const project = pieceOf(i);
            return (
              <li key={i.id}>
                <button type="button" disabled={sending} onClick={() => add(i)}>
                  <span className="fi"><Icon svg={formatIcon(i.data.format)} /></span>
                  <span><b>{i.data.title}</b><small>{PLATFORM_LABEL[i.data.platform]} {FORMAT_LABEL[i.data.format].toLowerCase()} · {project ? (project.data.stage === 'done' ? 'final' : project.data.stage === 'todo' ? 'kept' : STAGE_LABEL[project.data.stage].toLowerCase()) : 'not decided'}</small></span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="sc-calm">{fits.length ? 'No title matches that.' : 'No other idea fits where this campaign posts.'}</p>}
    </Pop>
  );
}
