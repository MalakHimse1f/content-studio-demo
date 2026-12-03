// Workspaces, accounts, the team's notes, client records, reading, history and files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { account, id, KINDS, note, record, workspace, type Kind } from '@studio/shared/domain';
import { StoreError, now } from '../store/store.ts';
import { bare, defineOp, patchOf, workspaceOf, type Op } from './registry.ts';
import { inside } from '../util/paths.ts';
import { fetchRemote } from '../util/fetch.ts';

const kind = z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]);
const maybeWorkspace = { workspaceId: id.optional().describe('Defaults to the workspace the person is in.') };

const brief = (doc: { id: string; rev: number; data: unknown }) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });

export const coreOps: Op[] = [
  defineOp({
    name: 'workspaces_list', title: 'List workspaces', readOnly: true,
    description: 'Every client or brand workspace in the studio.',
    input: z.object({}),
    run: (ctx) => ctx.store.list('workspace').map(brief),
  }),
  defineOp({
    name: 'workspace_create', title: 'Create a workspace',
    description: 'A new client or brand, with its own accounts, strategy, backlog, library, schedule and notes.',
    input: z.object({ name: z.string().min(1).max(120), kind: workspace.shape.kind.optional(), website: z.string().max(300).optional(), about: z.string().max(4000).optional(), timezone: z.string().max(60).optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, `Created ${input.name}`, (w) => {
      const doc = w.create('workspace', input, { workspaceId: null });
      // A workspace owns itself, so it travels with its own records.
      return brief(doc);
    }),
  }),
  defineOp({
    name: 'workspace_update', title: 'Change a workspace',
    description: 'Rename a workspace, change its website, description, time zone, monthly media budget, scheduling mode or setup step, or archive it.',
    input: z.object({ id, patch: patchOf(workspace) }),
    run: (ctx, input) => {
      if (input.patch.budget && ctx.actor.type !== 'user') throw new StoreError('invalid', 'Only the user can change the spending limit. Ask them to do it in the app.');
      return ctx.store.write(ctx.actor, 'Updated the workspace', (w) => brief(w.update('workspace', input.id, input.patch as never)));
    },
  }),
  defineOp({
    name: 'workspace_overview', title: 'Read the workspace', readOnly: true,
    description: 'Start here: what this client or brand is, who posts, the current strategy, what is in the backlog and how much of each thing the studio holds.',
    input: z.object(maybeWorkspace),
    run: (ctx, input) => {
      const ws = workspaceOf(ctx, input.workspaceId);
      const mine = <K extends Kind>(k: K) => ctx.store.list(k, ws).filter((d) => d.workspaceId === ws);
      const counts: Record<string, number> = {};
      for (const k of ['capture', 'recipe', 'concept', 'project', 'libraryItem', 'playbook', 'slot', 'peer'] as const) counts[k] = mine(k).length;
      const strategies = mine('strategy').sort((a, b) => b.data.version - a.data.version);
      return {
        workspace: brief(ctx.store.get('workspace', ws)),
        accounts: mine('account').map(brief),
        strategy: strategies[0] ? brief(strategies[0]) : null,
        projects: mine('project').filter((p) => p.data.stage !== 'done').slice(-40).map(brief),
        counts,
      };
    },
  }),
  defineOp({
    name: 'account_save', title: 'Add or change an account',
    description: 'A brand account or a person who posts, with their platforms, handles, audience sizes (say where each number came from) and voice.',
    input: z.object({ ...maybeWorkspace, id: id.optional(), account: patchOf(account).describe('Only the fields you pass change. A list such as `platforms` is replaced whole.') }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Saved an account', (w) =>
      brief(input.id ? w.update('account', input.id, input.account as never) : w.create('account', input.account, { workspaceId: workspaceOf(ctx, input.workspaceId) }))),
  }),
  defineOp({
    name: 'account_remove', title: 'Remove an account', description: 'Removes an account. Its history stays restorable.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed an account', (w) => (w.get('account', input.id), w.remove(input.id), { removed: input.id })),
  }),

  defineOp({
    name: 'notes_list', title: 'Read the team notes', readOnly: true,
    description: 'What the user has told agents to remember: taste, voice, visual and video preferences, process and facts. Read these before creating anything.',
    input: z.object(maybeWorkspace),
    run: (ctx, input) => ctx.store.list('note', input.workspaceId ?? ctx.workspaceId).filter((n) => n.data.active).map(brief),
  }),
  defineOp({
    name: 'note_save', title: 'Save a note for future agents',
    description: 'Whenever the user gives feedback that should apply beyond this one piece (a preference, a dislike, a fact, a way of working), save it here in one or two plain sentences, keeping their own words in `original`. Scope "everyone" applies to every client. If a note on the same point exists, update it instead of adding another.',
    input: z.object({ ...maybeWorkspace, id: id.optional(), scope: note.shape.scope.optional(), topic: bare(note.shape.topic).optional(), text: z.string().min(3).max(1500).optional(), original: z.string().max(2000).optional(), source: z.string().max(300).optional(), active: z.boolean().optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, input.id ? 'Updated a note' : 'Saved a note', (w) => {
      const { id: noteId, workspaceId, ...given } = input;
      // Where an agent saved it from shows a receipt, new or changed.
      const from = ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {};
      if (noteId) {
        const current = w.get('note', noteId);
        const { text, topic, active } = current.data;
        const receipt = ctx.threadId ? { receipt: { text: given.text ?? text, before: { text, topic, active } } } : {};
        const moved = given.scope && given.scope !== current.data.scope ? { workspaceId: given.scope === 'everyone' ? null : workspaceOf(ctx, workspaceId) } : {};
        return brief(w.update('note', noteId, { ...given, ...from, ...receipt } as never, moved));
      }
      const scope = given.scope ?? (workspaceId ?? ctx.workspaceId ? 'workspace' : 'everyone');
      const receipt = ctx.threadId ? { receipt: { text: given.text ?? '', before: null } } : {};
      return brief(w.create('note', { ...given, ...from, ...receipt, scope }, { workspaceId: scope === 'everyone' ? null : workspaceOf(ctx, workspaceId) }));
    }),
  }),
  defineOp({
    name: 'note_remove', title: 'Remove a note', description: 'Deletes a note that no longer applies.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed a note', (w) => (w.get('note', input.id), w.remove(input.id), { removed: input.id })),
  }),

  defineOp({
    name: 'record_set', title: 'Set a client status',
    description: 'Record that a piece, a version or a whole client project is in review, sent, needs changes, approved, rejected, posted or archived, with who it went to, how, and a note. Keeps the full history.',
    input: z.object({ targetKind: record.shape.targetKind, targetId: id, status: record.shape.status, recipient: z.string().max(200).optional(), channel: z.string().max(120).optional(), note: z.string().max(1500).optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, `Marked ${input.status.replace('_', ' ')}`, (w) => {
      const target = ctx.store.get(input.targetKind, input.targetId);
      const workspaceId = input.targetKind === 'workspace' ? target.id : target.workspaceId;
      if (input.targetKind !== 'workspace') w.update(input.targetKind, input.targetId, { record: input.status } as never);
      else if (input.status === 'archived') w.update('workspace', input.targetId, { status: 'archived' });
      return brief(w.create('record', { ...input, by: ctx.actor.type === 'user' ? 'user' : 'agent', at: now() }, { workspaceId }));
    }),
  }),

  defineOp({
    name: 'records_search', title: 'Search records', readOnly: true,
    description: 'The status history across every client, newest first.',
    input: z.object({ workspaceId: id.optional(), status: record.shape.status.optional() }),
    run: (ctx, input) => ctx.store.list('record')
      .filter((r) => (!input.workspaceId || r.workspaceId === input.workspaceId) && (!input.status || r.data.status === input.status))
      .reverse().slice(0, 200).map((r) => ({ ...brief(r), workspaceId: r.workspaceId })),
  }),

  defineOp({
    name: 'read', title: 'Read records', readOnly: true,
    description: 'Read records by kind in a workspace, or one record by id. Kinds include account, strategy, concept, project, boardItem, connector, draft, version, comment, capture, recipe, libraryItem, playbook, slot, checkin, plan.',
    input: z.object({ ...maybeWorkspace, kind: kind.optional(), id: id.optional(), where: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional().describe('Keep records whose fields equal these values, for example {"projectId": "pc_1"}.'), limit: z.number().int().min(1).max(300).optional() }),
    run: (ctx, input) => {
      if (input.id) {
        const doc = ctx.store.any(input.id);
        if (!doc) throw new StoreError('not_found', `There is nothing with id ${input.id}.`);
        return { kind: doc.kind, workspaceId: doc.workspaceId, ...brief(doc) };
      }
      if (!input.kind) throw new StoreError('invalid', 'Pass a kind or an id.');
      const docs = ctx.store.list(input.kind, input.workspaceId ?? ctx.workspaceId ?? undefined)
        .filter((d) => Object.entries(input.where ?? {}).every(([k, v]) => (d.data as Record<string, unknown>)[k] === v));
      return docs.slice(-(input.limit ?? 100)).map(brief);
    },
  }),
  defineOp({
    name: 'history', title: 'See earlier versions', readOnly: true,
    description: 'Earlier states of one record, newest first, with who made each.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.history(input.id).slice(0, 30),
  }),
  defineOp({
    name: 'restore', title: 'Restore an earlier version',
    description: 'Puts a record back to how it was at an earlier rev (see history). The restore is itself a new rev.',
    input: z.object({ id, rev: z.number().int().min(1) }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Restored an earlier version', (w) => {
      const past = ctx.store.history(input.id).find((h) => h.rev === input.rev);
      if (!past) throw new StoreError('not_found', `There is no rev ${input.rev}.`);
      const current = ctx.store.any(input.id);
      if (!current) throw new StoreError('invalid', 'That record was deleted. Restore is for records that still exist.');
      const byAgent = ctx.actor.type !== 'user';
      if (byAgent && (current.kind === 'estimate' || current.kind === 'record')) throw new StoreError('invalid', 'Approvals and client records can only be changed by the user.');
      // A note's scope decides which workspace holds it, so the two are restored together.
      const scope = current.kind === 'note' ? (past.data as { scope: string }).scope : null;
      const home = scope === 'everyone' ? { workspaceId: null } : scope === 'workspace' && !current.workspaceId ? { workspaceId: workspaceOf(ctx) } : {};
      return brief(w.update(current.kind, input.id, (now) => (byAgent && current.kind === 'workspace' ? { ...(past.data as object), budget: (now as { budget: unknown }).budget } : past.data) as never, home));
    }),
  }),

  defineOp({
    name: 'media_import', title: 'Add a file', agentOnly: true,
    description: 'Bring a picture, video or sound into the studio: pass `url` (for example a download link from a generation tool) or `path` (a file you created in your working folder). Returns a media id to attach to a version, library item or board.',
    input: z.object({ url: z.string().url().optional(), path: z.string().max(1000).optional(), name: z.string().max(200).optional() }),
    run: async (ctx, input) => {
      if (input.url) {
        const { bytes, name } = await fetchRemote(input.url);
        return ctx.media.add(bytes, input.name ?? name);
      }
      if (!input.path) throw new StoreError('invalid', 'Pass url or path.');
      const file = path.resolve(input.path);
      const roots = [ctx.config.workDir, ctx.config.mediaDir, os.tmpdir(), path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), '.codex', 'generated_images'), path.join(os.homedir(), '.t3', 'userdata', 'providers', 'antigravity')];
      const real = await fs.promises.realpath(file).catch(() => file);
      if (!roots.some((root) => inside(root, real))) throw new StoreError('invalid', `Agents can add files from their working folder, temp or Downloads. Copy it there first (working folders live under ${ctx.config.workDir}).`);
      return ctx.media.addFile(real, input.name);
    },
  }),
  defineOp({
    name: 'media_path', title: 'Get a file path', readOnly: true, agentOnly: true,
    description: 'Where a media file is on disk, so you can use it as a reference with your own tools.',
    input: z.object({ id }),
    run: (ctx, input) => ({ ...ctx.media.get(input.id), path: ctx.media.file(input.id) }),
  }),
  defineOp({
    name: 'media_view', title: 'Look at pictures', readOnly: true, agentOnly: true,
    description: 'Returns the pictures themselves so you can see them. Up to 6 at once.',
    input: z.object({ ids: z.array(id).min(1).max(6) }),
    run: (ctx, input) => ({ images: input.ids, files: input.ids.map((m) => ctx.media.get(m)) }),
  }),
];
