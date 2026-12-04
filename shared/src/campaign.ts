// A campaign as the person sees it: where each piece stands, what waits on them, and how it did.
// The words agents are asked to plan with live here too, so the app and the tests read the same ones.
import type { Data, Doc } from './domain.ts';
import { PLATFORM_LABEL, STAGE_LABEL } from './labels.ts';

export type PieceStand = 'decide' | 'turned' | 'making' | 'approved' | 'yes' | 'scheduled' | 'late' | 'posted' | 'check' | 'gone';

export type Piece = {
  conceptId: string;
  day: string;
  role: string;
  why: string;
  replaces: string | null;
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

export type Results = { posted: number; planned: number; checked: number; above: number; within: number; below: number };

/** How it did, from the check-ins the person confirmed. */
export function resultsOf(pieces: Piece[]): Results {
  const live = pieces.filter((p) => p.stand !== 'turned' && p.stand !== 'gone');
  const done = live.flatMap((p) => p.checkins.filter((c) => c.data.status === 'done'));
  const verdicts = done.flatMap((c) => c.data.metrics.map((m) => m.verdict));
  return {
    posted: live.filter((p) => p.stand === 'posted' || p.stand === 'check').length,
    planned: live.length,
    checked: new Set(done.map((c) => c.data.slotId)).size,
    above: verdicts.filter((v) => v === 'above').length,
    within: verdicts.filter((v) => v === 'within').length,
    below: verdicts.filter((v) => v === 'below').length,
  };
}

const DAY = 86_400_000;
export const daysIn = (c: Data<'campaign'>) => Math.round((Date.parse(`${c.to}T00:00:00Z`) - Date.parse(`${c.from}T00:00:00Z`)) / DAY) + 1;
const where = (c: Data<'campaign'>) => (c.platforms.length ? c.platforms.map((p) => PLATFORM_LABEL[p]).join(', ') : 'wherever the accounts post');

export const planTask = (campaign: Doc<'campaign'>, workspace: string) => {
  const c = campaign.data;
  return {
    label: 'Plan the campaign',
    text: `Plan the campaign “${c.name}” (campaign ${campaign.id}) for ${workspace}. Read campaign_get first: what it is for, who it is for, ${c.from} to ${c.to} (${daysIn(c)} days), posting on ${where(c)}, and what I already know. Then read strategy_get, the team notes, concepts_list (everything pitched, made and turned down, and why: repeat none of it, and learn from the reasons), captures_list, peer_list and any formats learned (read kind recipe). Where that research doesn't show what works for this audience on these platforms, read real posts first (account_scan, capture_url, capture_analyze).
Then:
1. campaign_frame: the thread, one line a viewer would recognise in every piece; why the plan is shaped this way, in two or three sentences resting on what you read; and the captureIds it rests on.
2. campaign_piece_save, one piece at a time, in the order they go out, each as soon as it is ready: its day, its role in two or three words (Tease, Launch, Proof, Last call), why it is there in one sentence, and the idea itself as concept_save asks for it, citing what it borrows from. Plan only as many pieces as the accounts can make and the posting plan allows, and keep posts of one account at least a day apart.
Decide none of them: I keep or turn them down. Finish with two sentences: the shape of the plan, and anything only I can answer.`,
  };
};

export const replaceTask = (campaign: Doc<'campaign'>, turned: Piece[]) => ({
  label: turned.length === 1 ? 'Plan one in place of the turned-down piece' : `Plan ${turned.length} in place of the turned-down pieces`,
  text: `In campaign ${campaign.id} I turned down:\n${turned.map((p) => `- “${p.concept?.data.title ?? 'a piece'}” (${p.conceptId}, ${p.day}${p.role ? `, ${p.role}` : ''}): ${p.concept?.data.rejectReason || 'no reason given'}`).join('\n')}\nRead campaign_get. For each, plan one piece that does the same job in the campaign and answers my reason, with campaign_piece_save and \`replaces\` set to the one it replaces. Keep the thread and the timing unless the reason is about them. Decide none of them. Finish with one sentence per piece on what changed.`,
});

export const learnTask = (campaign: Doc<'campaign'>) => ({
  label: 'What did we learn?',
  text: `Read campaign_get for campaign ${campaign.id}: the plan, and the numbers I confirmed at each check-in. Say in three or four sentences how the campaign did against what it was for, which pieces carried it and which didn't, resting each point on a number shown there. Where a lesson should shape future campaigns, save it with note_save (topic process), in one sentence. Change nothing else.`,
});
