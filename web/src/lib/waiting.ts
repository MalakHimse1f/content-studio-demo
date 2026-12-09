import { useMemo } from 'react';

import type { Doc } from '@studio/shared/domain';
import { castNext, castOf, suggested } from '@studio/shared/roles';
import { workflowsFor } from '@studio/shared/workflows';
import { useDocs, useStudio } from './store.ts';

/** One thing waiting on the person, said as they would say it, with where it is answered. */
export type Waiting = { key: string; decisionId?: string; place: string; workspaceId: string | null; what: string; about: string };

const PAGE: Record<string, string> = { campaign: 'New campaign', backlog: 'Backlog', brand: 'Brand', schedule: 'Schedule', research: 'Research', library: 'Library', knowledge: 'Knowledge', how: 'Playbooks', style: 'Playbook', workflows: 'Workflows', workflow: 'Workflow', records: 'Records', deck: 'Ideas to decide' };
const cut = (text: string, n = 70) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);

/** Things waiting on the person: a permission question, a spend to approve, or something to OK. */
export function useWaiting(): Waiting[] {
  const docs = useStudio((s) => s.docs);
  const threads = useDocs('thread');
  const estimates = useDocs('estimate');
  const notes = useDocs('note');
  const suggestions = useDocs('suggestion');
  const proposals = useDocs('proposal');
  const strategies = useDocs('strategy');
  const checkins = useDocs('checkin');
  const slots = useDocs('slot');
  const campaigns = useDocs('campaign');
  const concepts = useDocs('concept');
  const runs = useDocs('workflowRun');
  const projects = useDocs('project');
  const workflows = useDocs('workflow');
  return useMemo(() => {
    const titleOf = (id: string | null | undefined): string => {
      const doc = id ? docs.get(id) : undefined;
      if (!doc) return '';
      if (doc.kind === 'slot') return titleOf((doc as Doc<'slot'>).data.projectId);
      const data = doc.data as Record<string, unknown>;
      return String(data.title || data.name || data.text || '');
    };
    /** Where something is answered, by the name of what is there. */
    const placeName = (place: string) => {
      const [page = 'backlog', id = ''] = place.split(':');
      if (page === 'brand' && id === 'strategy') return 'Brand · strategy';
      return cut(titleOf(id) || PAGE[page] || 'The studio', 60);
    };
    const open = estimates.filter((e) => e.data.status === 'waiting');
    const offered = suggestions.filter((s) => s.data.status === 'open');
    const out: Waiting[] = [];
    for (const t of threads) {
      const cost = open.find((e) => e.data.threadId === t.id);
      const asked = offered.find((o) => o.data.threadId === t.id);
      if (t.data.status !== 'waiting' && !cost && !asked) continue;
      const what = cost ? `A cost to approve: ${cut(cost.data.title, 60)}` : asked ? `${cut(asked.data.summary, 70)}?` : 'An agent is asking before it goes on';
      out.push({ key: t.id, decisionId: cost?.id ?? asked?.id, place: t.data.place, workspaceId: t.workspaceId, what, about: placeName(t.data.place) });
    }
    // An agent connected from outside asks from nowhere in the studio, so it waits on the Backlog.
    for (const e of open.filter((e) => !e.data.threadId)) out.push({ key: e.id, place: 'backlog', workspaceId: e.workspaceId, what: `A cost to approve: ${cut(e.data.title, 60)}`, about: titleOf(e.data.projectId) || 'From an agent outside the app' });
    // Without a client it applies to all of them, and shows on whichever Brand page is open.
    for (const o of offered.filter((o) => !o.data.threadId)) out.push({ key: o.id, place: 'brand', workspaceId: o.workspaceId, what: `${cut(o.data.summary, 70)}?`, about: 'Brand' });
    // A note to keep or discard is answered on its own page.
    for (const n of notes.filter((n) => n.data.proposed)) out.push({ key: n.id, place: `knowledge:${n.id}`, workspaceId: n.workspaceId, what: 'A note to keep or discard', about: cut(n.data.title || n.data.text) });
    // A drafted strategy to lock, or a change to answer.
    for (const d of strategies.filter((d) => !d.data.locked)) out.push({ key: d.id, place: 'brand:strategy', workspaceId: d.workspaceId, what: `Strategy v${d.data.version} to read and lock`, about: 'Brand' });
    // A time to approve, numbers read from a screenshot to check, or a check-in that has come due.
    for (const s of slots.filter((s) => s.data.status === 'proposed')) out.push({ key: s.id, place: `schedule:${s.id}`, workspaceId: s.workspaceId, what: 'A time to say yes to', about: cut(titleOf(s.data.projectId)) });
    for (const c of checkins.filter((c) => c.data.status === 'review' || (c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= Date.now()))) {
      out.push({ key: c.id, place: `schedule:${c.data.slotId}`, workspaceId: c.workspaceId, what: c.data.status === 'review' ? 'Numbers to check' : 'A check-in is due: add a screenshot', about: cut(titleOf(c.data.slotId)) });
    }
    // A campaign's planned pieces wait to be kept or turned down there.
    for (const c of campaigns.filter((c) => c.data.status === 'active')) {
      const open = concepts.filter((x) => x.data.campaignId === c.id && x.data.status === 'new').length;
      if (open) out.push({ key: `${c.id}:decide`, place: `campaign:${c.id}`, workspaceId: c.workspaceId, what: open === 1 ? 'A campaign piece to keep or turn down' : `${open} campaign pieces to keep or turn down`, about: cut(c.data.name) });
    }
    for (const p of proposals.filter((p) => p.data.status === 'open')) out.push({ key: p.id, place: p.data.origin === 'research' ? 'brand:strategy' : 'brand:proposal', workspaceId: p.workspaceId, what: 'A change to the strategy to answer', about: cut(p.data.summary) });
    // A workflow's step that waits on the person is answered from its run.
    for (const r of runs.filter((r) => r.data.status === 'waiting')) {
      const step = r.data.steps.find((s) => s.id === r.data.at);
      if (!step) continue;
      const piece = titleOf(r.data.target.projectId);
      out.push({ key: `${r.id}:${step.id}`, place: `run:${r.id}`, workspaceId: r.workspaceId, what: cut(step.title), about: cut(piece ? `${r.data.title} · ${piece}` : r.data.title) });
    }
    // A piece whose format needs Brand assets picked on its Board slots, or whose agent-suggested picks wait for a look.
    for (const p of projects.filter((p) => p.data.stage !== 'done' && p.data.workflowKey)) {
      const roles = workflowsFor(workflows, p.workspaceId).find((w) => w.key === p.data.workflowKey)?.roles ?? [];
      if (!roles.length) continue;
      const cast = castOf(p.data);
      const { open } = castNext(roles, cast);
      const looks = cast.confirmedAt ? 0 : suggested(roles, cast).length;
      const what = open.length ? `${open.length === 1 ? 'An asset' : `${open.length} assets`} to pick on the Board`
        : looks ? `${looks === 1 ? 'An asset' : `${looks} assets`} an agent suggested, to look at on the Board` : '';
      if (what) out.push({ key: `${p.id}:cast`, place: `project:${p.id}`, workspaceId: p.workspaceId, what, about: cut(p.data.title) });
    }
    return out;
  }, [docs, threads, estimates, notes, suggestions, proposals, strategies, slots, checkins, campaigns, concepts, runs, projects, workflows]);
}

/** What is waiting, by client: the one open first, then the rest; what applies to every client last. */
export function byClient(waiting: Waiting[], workspaces: Doc<'workspace'>[], current: string) {
  const groups = new Map<string, Waiting[]>();
  for (const w of waiting) groups.set(w.workspaceId ?? '', [...(groups.get(w.workspaceId ?? '') ?? []), w]);
  const name = (id: string) => (id ? workspaces.find((w) => w.id === id)?.data.name ?? 'A removed client' : 'Every client');
  return [...groups].map(([id, items]) => ({ id, name: name(id), items }))
    .sort((a, b) => Number(b.id === current) - Number(a.id === current) || Number(a.id === '') - Number(b.id === '') || a.name.localeCompare(b.name));
}
