// A campaign as the person sees it: where each piece stands, what waits on them, and how it did.
// The words agents are asked to plan with live here too, so the app and the tests read the same ones.
import type { Data, Doc } from './domain.ts';
import { PLATFORM_LABEL, STAGE_LABEL } from './labels.ts';
import { typesAsk, wantsText } from './posts.ts';
import { builtinWorkflow, workflowText } from './workflows.ts';

export type PieceStand = 'decide' | 'turned' | 'making' | 'approved' | 'yes' | 'scheduled' | 'late' | 'posted' | 'check' | 'gone';

export type Piece = {
  conceptId: string;
  day: string;
  role: string;
  why: string;
  replaces: string | null;
  paid: boolean;
  joined: boolean;
  concept: Doc<'concept'> | null;
  project: Doc<'project'> | null;
  slot: Doc<'slot'> | null;
  checkins: Doc<'checkin'>[];
  stand: PieceStand;
  /** Where it is, in a word or two. */
  label: string;
  /** Nothing moves until the person does something. */
  needs: boolean;
};

type Docs = { concepts: Doc<'concept'>[]; projects: Doc<'project'>[]; slots: Doc<'slot'>[]; checkins: Doc<'checkin'>[] };

const due = (c: Doc<'checkin'>, now: number) => c.data.status === 'review' || (c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= now);

export function piecesOf(campaign: Doc<'campaign'>, { concepts, projects, slots, checkins }: Docs, now = Date.now()): Piece[] {
  return campaign.data.pieces
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.day.localeCompare(b.p.day) || a.i - b.i)
    .map(({ p }) => {
      const concept = concepts.find((c) => c.id === p.conceptId) ?? null;
      const project = projects.find((x) => x.data.conceptId === p.conceptId) ?? null;
      const mine = project ? slots.filter((s) => s.data.projectId === project.id && s.data.status !== 'skipped').sort((a, b) => b.data.at.localeCompare(a.data.at)) : [];
      const slot = mine.find((s) => s.data.status !== 'posted') ?? mine[0] ?? null;
      const asks = slot ? checkins.filter((c) => c.data.slotId === slot.id) : [];
      const [stand, label]: [PieceStand, string] =
        !concept ? ['gone', 'Removed']
        : concept.data.status === 'rejected' ? ['turned', 'Turned down']
        : concept.data.status === 'new' ? ['decide', 'To decide']
        : slot?.data.status === 'proposed' ? ['yes', 'Time to say yes to']
        : slot?.data.status === 'scheduled' && Date.parse(slot.data.at) < now ? ['late', 'Did it go out?']
        : slot?.data.status === 'scheduled' ? ['scheduled', 'Scheduled']
        : slot?.data.status === 'posted' && asks.some((c) => due(c, now)) ? ['check', asks.some((c) => c.data.status === 'review') ? 'Numbers to check' : 'Check-in due']
        : slot?.data.status === 'posted' || project?.data.record === 'posted' ? ['posted', 'Posted']
        : project?.data.stage === 'done' ? ['approved', 'Needs a time']
        : ['making', project ? (project.data.stage === 'todo' ? 'Kept' : STAGE_LABEL[project.data.stage]) : 'Kept'];
      const needs = stand === 'decide' || stand === 'approved' || stand === 'yes' || stand === 'late' || stand === 'check';
      return { ...p, concept, project, slot, checkins: asks, stand, label, needs };
    });
}

/** Turned-down pieces that nothing has been planned in place of yet. */
export const unreplaced = (pieces: Piece[]) => pieces.filter((p) => p.stand === 'turned' && !pieces.some((q) => q.replaces === p.conceptId && q.stand !== 'turned'));

/** Counted in posts: one with a confirmed check-in is above, within or below what is usual for it. */
export type Results = { posted: number; planned: number; checked: number; above: number; within: number; below: number };

/** One post's verdict from its latest confirmed numbers: more of them above usual than below, the reverse, or neither. */
function verdictOf(checkins: Doc<'checkin'>[]): 'above' | 'within' | 'below' | null {
  const latest = checkins
    .filter((c) => c.data.status === 'done' && c.data.metrics.some((m) => m.verdict !== 'unknown'))
    .sort((a, b) => b.data.dueAt.localeCompare(a.data.dueAt))[0];
  if (!latest) return null;
  const count = (v: string) => latest.data.metrics.filter((m) => m.verdict === v).length;
  return count('above') > count('below') ? 'above' : count('below') > count('above') ? 'below' : 'within';
}

/** How it did, from the check-ins the person confirmed. */
export function resultsOf(pieces: Piece[]): Results {
  const live = pieces.filter((p) => p.stand !== 'turned' && p.stand !== 'gone');
  const verdicts = live.map((p) => verdictOf(p.checkins));
  const of = (v: string) => verdicts.filter((x) => x === v).length;
  return {
    posted: live.filter((p) => p.stand === 'posted' || p.stand === 'check').length,
    planned: live.length,
    checked: live.filter((p) => p.checkins.some((c) => c.data.status === 'done')).length,
    above: of('above'),
    within: of('within'),
    below: of('below'),
  };
}

/** The pieces whose day is already fixed by a time on the schedule or by having gone out. */
export const held = (p: Piece) => p.stand === 'scheduled' || p.stand === 'late' || p.stand === 'posted' || p.stand === 'check';

const DAY = 86_400_000;
export const daysIn = (c: Data<'campaign'>) => Math.round((Date.parse(`${c.to}T00:00:00Z`) - Date.parse(`${c.from}T00:00:00Z`)) / DAY) + 1;
const where = (c: Data<'campaign'>) => (c.platforms.length ? c.platforms.map((p) => PLATFORM_LABEL[p]).join(', ') : 'wherever the accounts post');

/** A campaign button: its words, and the research workflow it starts with them. */
const campaignTask = (label: string, key: string, inputs: Record<string, unknown>) => ({ label, text: workflowText(builtinWorkflow(key), inputs), workflow: { key, inputs } });

export const planTask = (campaign: Doc<'campaign'>, workspace: string) => {
  const c = campaign.data;
  return campaignTask('Plan the campaign', 'plan-campaign', {
    name: c.name, campaignId: campaign.id, brand: workspace, from: c.from, to: c.to, days: daysIn(c), where: where(c),
    types: c.postTypes.length ? typesAsk(c.postTypes) : '', wantsText: wantsText(c.postTypes),
  });
};

export const replaceTask = (campaign: Doc<'campaign'>, turned: Piece[]) => campaignTask(
  turned.length === 1 ? 'Plan one in place of the turned-down piece' : `Plan ${turned.length} in place of the turned-down pieces`,
  'replace-campaign-pieces',
  { campaignId: campaign.id, turned: turned.map((p) => `- “${p.concept?.data.title ?? 'a piece'}” (${p.conceptId}, ${p.day}${p.role ? `, ${p.role}` : ''}): ${p.concept?.data.rejectReason || 'no reason given'}`).join('\n') },
);

export const learnTask = (campaign: Doc<'campaign'>) => campaignTask('What did we learn?', 'campaign-lessons', { campaignId: campaign.id });
