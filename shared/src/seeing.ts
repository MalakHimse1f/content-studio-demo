// What the person has on screen when they write to the agent: the page, the step, and what is open or
// selected. Sent with each message as ids; the server reads the names from its own store.
import { z } from 'zod';

import { id } from './domain.ts';

export const seeingSchema = z.object({
  page: z.string().min(1).max(40),
  step: z.string().max(40).default(''),
  open: z.array(id).max(4).default([]),
  selected: z.array(id).max(8).default([]),
});
export type Seeing = z.input<typeof seeingSchema>;

export const PAGES: Record<string, string> = {
  campaign: 'Campaign', backlog: 'Backlog', deck: 'Ideas to decide', research: 'Research', library: 'Library', brand: 'Brand',
  agents: 'Agents', schedule: 'Schedule', records: 'Records', knowledge: 'Knowledge', how: 'Playbooks', style: 'Playbook', playbook: 'Playbook', workflows: 'Workflows', workflow: 'Workflow', backup: 'Backup', project: 'Studio',
};
export const STEPS: Record<string, string> = { board: 'Board', draft: 'Drafts', edit: 'Edit', final: 'Final' };
const KINDS: Record<string, string> = {
  project: 'piece', concept: 'idea', draft: 'draft', version: 'version', boardItem: 'card', comment: 'comment', slot: 'scheduled post',
  campaign: 'campaign', recipe: 'format', libraryItem: 'sheet', capture: 'source', account: 'account', peer: 'peer', note: 'note', playbook: 'playbook',
};

type Found = { id: string; kind: string; workspaceId: string | null; data: object } | null | undefined;
export type Seen = { role: 'open' | 'selected'; id: string; kind: string; title: string };

const clip = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n - 1).trimEnd()}…` : flat;
};

/** A thing's name, whatever kind it is. */
export function titleOf(doc: { data: object }): string {
  const d = doc.data as Record<string, unknown>;
  const said = Array.isArray(d.messages) ? (d.messages[0] as { text?: unknown } | undefined)?.text : undefined;
  const name = [d.title, d.name, d.label, d.text, said].find((v) => typeof v === 'string' && v.trim());
  return clip((name as string | undefined) ?? '', 60);
}

/** The things on screen, named, and only those of this brand. */
export function seenThings(seeing: Seeing, find: (id: string) => Found, workspaceId: string | null): Seen[] {
  const out: Seen[] = [];
  const add = (role: Seen['role'], ids: string[] = []) => {
    for (const i of ids) {
      const doc = find(i);
      if (!doc || (doc.workspaceId && doc.workspaceId !== workspaceId) || out.some((s) => s.id === i)) continue;
      out.push({ role, id: i, kind: KINDS[doc.kind] ?? doc.kind, title: titleOf(doc) });
    }
  };
  add('open', seeing.open);
  add('selected', seeing.selected);
  return out;
}

/** The short line the person reads in the chat: what the agent can see. */
export function seeingLine(seeing: Seeing, things: Seen[]): string {
  const where = [PAGES[seeing.page] ?? seeing.page, seeing.step ? STEPS[seeing.step] ?? seeing.step : ''].filter(Boolean);
  // On a piece the page name says less than the piece itself.
  if (seeing.page === 'project' && things[0]?.kind === 'piece') where.shift();
  return [...where, ...things.map((t) => `${t.role === 'selected' ? 'selected ' : ''}${t.kind}${t.title ? ` “${t.title}”` : ''}`)].join(' · ');
}

/** The same, put into words for the agent with ids it can open. */
export function seeingForAgent(seeing: Seeing, things: Seen[], brand: { id: string; name: string } | null): string {
  const page = PAGES[seeing.page] ?? seeing.page;
  const lines = [`On screen when they wrote this: the ${page} page${seeing.step ? `, ${STEPS[seeing.step] ?? seeing.step} step` : ''}${brand ? `, brand “${brand.name}” (workspace ${brand.id})` : ''}.`];
  const open = things.filter((t) => t.role === 'open');
  const selected = things.filter((t) => t.role === 'selected');
  const list = (ts: Seen[]) => ts.map((t) => `${t.kind} “${t.title}” (id ${t.id})`).join('; ');
  if (open.length) lines.push(`Open: ${list(open)}.`);
  if (selected.length) lines.push(`Selected: ${list(selected)}.`);
  if (open.length || selected.length) lines.push(`“This”, “it” and “here” mean ${selected.length ? 'what is selected' : 'what is open'}, unless they say otherwise.`);
  return lines.join(' ');
}
