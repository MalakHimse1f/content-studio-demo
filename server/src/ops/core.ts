// Workspaces, accounts, the team's notes, client records, reading, history and files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { TOOL_NAMES } from '@studio/shared/labels';
import { account, id, KINDS, note, noteRev, record, VOICE_KINDS, workspace, type Data, type Kind, type Doc } from '@studio/shared/domain';
import { draftStrategy, lockedStrategy, openProposal } from '@studio/shared/strategy';
import { theirOwn } from '@studio/shared/research';
import { ownWords } from '@studio/shared/similar';
import { StoreError, now } from '../store/store.ts';
import { humanized } from './humanized.ts';
import { originFor } from './origin.ts';
import { bare, defineOp, patchOf, workspaceOf, type Op } from './registry.ts';
import { suggest } from './suggest.ts';
import { inside } from '../util/paths.ts';
import { fetchRemote } from '../util/fetch.ts';

const kind = z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]);
const maybeWorkspace = { workspaceId: id.optional().describe('Defaults to the workspace the person is in.') };

const brief = (doc: { id: string; rev: number; data: unknown }) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });

/** Records an agent drafted from the web that nobody has agreed to, or that are about strangers' pages. */
const fromStrangers = (doc: Doc) => (doc.kind === 'capture' && !theirOwn((doc as Doc<'capture'>).data)) || doc.kind === 'peer' || doc.kind === 'trend'
  || (doc.kind === 'strategy' && (doc as Doc<'strategy'>).data.fromWeb)
  || (doc.kind === 'proposal' && (doc as Doc<'proposal'>).data.fromWeb);

const oneLine = (words: string) => words.replace(/\s+/g, ' ').trim();

const waiting = (doc: Doc<'note'>) => ({ ...brief(doc), next: 'This waits for the person’s OK because you have been reading the web. Say it is waiting, not saved.' });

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
    name: 'workspace_update', title: 'Change a workspace', guarded: true,
    description: 'Rename a workspace, change its website, description, time zone, monthly media budget, scheduling mode or setup step, or archive it.',
    input: z.object({ id, patch: patchOf(workspace) }),
    run: (ctx, input) => {
      if (input.patch.budget && ctx.actor.type !== 'user') throw new StoreError('invalid', 'Only the user can change the spending limit. Ask them to do it in the app.');
      if (input.patch.checkBy !== undefined && ctx.actor.type !== 'user') throw new StoreError('invalid', 'Only the user chooses which agent checks finished work. Ask them to do it in the app, under Brand, Preferences.');
      // Each of the basics remembers who last said it, and how.
      const SOURCED = ['name', 'website', 'about', 'address', 'phone', 'look', 'postTypes', 'budget', 'scheduling'] as const;
      const before = ctx.store.get('workspace', input.id).data;
      const told = SOURCED.filter((k) => input.patch[k] !== undefined && JSON.stringify(input.patch[k]) !== JSON.stringify(before[k]));
      const origins = told.length && !input.patch.origins ? { origins: { ...before.origins, ...Object.fromEntries(told.map((k) => [k, originFor(ctx)])) } } : {};
      return ctx.store.write(ctx.actor, 'Updated the workspace', (w) => brief(w.update('workspace', input.id, { ...input.patch, ...origins } as never)));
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
      const current = lockedStrategy(mine('strategy'));
      const draft = draftStrategy(mine('strategy'));
      return {
        workspace: brief(ctx.store.get('workspace', ws)),
        accounts: mine('account').map(brief),
        strategy: current ? brief(current) : null,
        strategyStatus: current ? `v${current.data.version}, locked${openProposal(mine('proposal')) ? ', with a change waiting for the person' : ''}` : draft ? 'v1 is drafted but not locked yet (strategy_get)' : 'none yet (strategy_draft)',
        projects: mine('project').filter((p) => p.data.stage !== 'done').slice(-40).map(brief),
        counts,
      };
    },
  }),
  defineOp({
    name: 'account_save', title: 'Add or change an account', guarded: true,
    description: 'A brand account or a person who posts, with their platforms, handles, audience sizes (say where each number came from) and voice.',
    // Checked here, before anything waits for an OK, so what the person is shown can really be done.
    input: z.object({ ...maybeWorkspace, id: id.optional(), account: patchOf(account).superRefine((given, issues) => {
      for (const [i, p] of (given.platforms ?? []).entries()) {
        if (p.audience !== null && p.audience !== undefined && !p.source?.trim()) issues.addIssue({ code: 'custom', path: ['platforms', i, 'source'], message: 'Say where this audience number comes from, in words for the person.' });
        if (TOOL_NAMES.test(p.source ?? '')) issues.addIssue({ code: 'custom', path: ['platforms', i, 'source'], message: 'Name where you saw it, such as "their profile page, Dec 3", not a tool.' });
      }
    }).describe('Only the fields you pass change. A list such as `platforms` is replaced whole.') }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Saved an account', (w) =>
      brief(input.id ? w.update('account', input.id, input.account as never) : w.create('account', { ...input.account, origin: originFor(ctx) }, { workspaceId: workspaceOf(ctx, input.workspaceId) }))),
  }),
  defineOp({
    name: 'account_remove', title: 'Remove an account', guarded: true, description: 'Removes an account. Its history stays restorable.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed an account', (w) => (w.get('account', input.id), w.remove(input.id), { removed: input.id })),
  }),

  defineOp({
    name: 'notes_list', title: 'Read the team notes', readOnly: true,
    description: 'What the user has told agents to remember: taste, voice, visual and video preferences, process and facts. Read these before creating anything.',
    input: z.object(maybeWorkspace),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      return ctx.store.list('note', workspaceId).filter((n) => n.workspaceId === workspaceId && n.data.active && !n.data.proposed).map(brief);
    },
  }),
  defineOp({
    name: 'note_save', title: 'Save a note for future agents',
    description: 'Whenever the user gives feedback that should apply beyond this one piece (a preference, a dislike, a fact, a way of working), save it here in one or two plain sentences, keeping their own words in `original`, and give it a `title`. A note is for this brand only. If a note on the same point exists, update it instead of adding another. Anything about how they sound is a voice note: pass voiceKind (and accountId if it is one person’s). Once you have read the web, anything that isn\u2019t their own words waits for their OK: the reply says `proposed`.',
    input: z.object({ ...maybeWorkspace, id: id.optional(), topic: bare(note.shape.topic).optional(), voiceKind: z.enum(VOICE_KINDS).exclude(['']).optional().describe('For voice notes: rule, prefer, avoid (words), good_example or bad_example.'), accountId: id.nullable().optional().describe('When a voice note is about one account only.'), conceptId: id.nullable().optional().describe('The turned-down idea this was learned from.'), text: z.string().min(3).max(1500).optional(), original: z.string().max(2000).optional(), source: z.string().max(300).optional(), active: z.boolean().optional(), title: z.string().max(80).optional().describe('The takeaway in 3\u20138 plain words, sentence case, such as \u201cLeave the oven temperature open\u201d. Faithful to the note, never its opening words cut off.'), ifRev: z.number().int().optional().describe('Used by the app: refuse if the note\u2019s words have changed since this version.') }),
    run: (ctx, input) => {
      const { id: noteId, workspaceId, ifRev, title, ...given } = input;
      if (given.voiceKind) given.topic = 'voice';
      if (given.conceptId) ctx.store.get('concept', given.conceptId);
      if (given.accountId) {
        const about = ctx.store.get('account', given.accountId);
        const home = noteId ? ctx.store.get('note', noteId).workspaceId : workspaceOf(ctx, workspaceId);
        if (about.workspaceId !== (home ?? workspaceOf(ctx, workspaceId))) throw new StoreError('invalid', 'A note about one account stays in that account’s workspace.');
      }
      const agent = ctx.actor.type !== 'user';
      // What a stranger's page says must not become something every agent follows unchecked.
      const read = agent && !ctx.approved && ctx.agents.hasReadWeb(ctx);
      const before = noteId ? ctx.store.get('note', noteId) : null;
      if (ifRev !== undefined && before && noteRev(before) !== ifRev) throw new StoreError('conflict', 'This note changed while you were editing.');
      // A name the person gave stays; one an agent gave goes when the words under it are rewritten.
      const named = (current: Doc<'note'>['data'] | undefined) => {
        if (title !== undefined && !(agent && current?.titleOrigin === 'person')) {
          const clean = oneLine(title);
          return { title: clean, titleOrigin: (clean ? (agent ? 'agent' : 'person') : '') as Doc<'note'>['data']['titleOrigin'], titling: '' as const };
        }
        const stale = agent && current?.titleOrigin === 'agent' && given.text !== undefined && given.text !== current.text;
        return stale ? { title: '', titleOrigin: '' as const } : {};
      };
      if (read && before && !before.data.proposed && given.active === false) return suggest(ctx, { name: 'note_save', title: 'Turn off a note' }, input);
      // Their own words, handed back, need no second look.
      const theirs = ctx.threadId !== null && given.text !== undefined && ownWords(given.text, ctx.agents.lastSaid(ctx.threadId));
      if (!theirs) humanized(ctx, before?.workspaceId ?? workspaceId ?? ctx.workspaceId ?? '', [given.text, title], [before?.data.text, before?.data.title]);
      return ctx.store.write(ctx.actor, noteId ? 'Updated a note' : 'Saved a note', (w) => {
      // Where an agent saved it from shows a receipt, new or changed.
      const from = ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {};
      const existing = noteId ? w.get('note', noteId) : null;
      if (existing?.data.proposed && agent) {
        return waiting(w.update('note', existing.id, { ...given, ...named(existing.data), ...from, active: false, contentRev: null } as never));
      }
      if (read && !theirs) {
        const base = existing?.data;
        const text = given.text ?? base?.text;
        if (!text) throw new StoreError('invalid', 'Pass the note’s text.');
        const home = existing ? existing.workspaceId : workspaceOf(ctx, workspaceId);
        return waiting(w.create('note', { ...base, ...given, ...named(base), ...from, scope: 'workspace', text, origin: originFor(ctx), receipt: null, active: false, proposed: true, replaces: existing?.id ?? null, replacesRev: existing ? noteRev(existing) : 0, contentRev: null, titling: '' }, { workspaceId: home }));
      }
      if (noteId) {
        const current = existing!;
        const { text, topic, active } = current.data;
        const receipt = ctx.threadId ? { receipt: { text: given.text ?? text, before: { text, topic, active } } } : {};
        return brief(w.update('note', noteId, { ...given, ...named(current.data), ...from, ...receipt, contentRev: null } as never));
      }
      const receipt = ctx.threadId ? { receipt: { text: given.text ?? '', before: null } } : {};
      return brief(w.create('note', { ...given, ...named(undefined), ...from, ...receipt, origin: originFor(ctx, given.conceptId ? { how: 'declined-idea' } : {}), scope: 'workspace' }, { workspaceId: workspaceOf(ctx, workspaceId) }));
      });
    },
  }),
  defineOp({
    name: 'note_decide', title: 'Keep or discard a suggested note', personOnly: true,
    description: 'The person’s answer to a note an agent saved after reading the web.',
    input: z.object({ id, rev: z.number().int().describe('The version of the suggestion the person saw.'), keep: z.boolean() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, input.keep ? 'Kept a suggested note' : 'Discarded a suggested note', (w) => {
      const offered = w.get('note', input.id);
      if (!offered.data.proposed) throw new StoreError('conflict', 'That note has already been decided.');
      if (noteRev(offered) !== input.rev) throw new StoreError('conflict', 'This suggestion changed while you were reading it. Read it again.');
      if (!input.keep) {
        w.remove(offered.id);
        return { discarded: offered.id };
      }
      const old = offered.data.replaces ? ctx.store.find('note', offered.data.replaces) : null;
      if (offered.data.replaces && !ctx.store.find('note', offered.data.replaces)) throw new StoreError('conflict', 'The saved note changed. Discard this suggestion to continue.');
      if (old && offered.data.replacesRev && noteRev(old) !== offered.data.replacesRev) throw new StoreError('conflict', 'The note this would replace has changed since. Discard this and ask again.');
      if (!old) return brief(w.update('note', offered.id, { active: true, proposed: false, replaces: null, receipt: { text: offered.data.text, before: null }, contentRev: null }));
      const { text, topic, scope, original, source, voiceKind, accountId, conceptId, threadId, threadAt } = offered.data;
      w.remove(offered.id);
      const before = { text: old.data.text, topic: old.data.topic, active: old.data.active };
      // The name the person gave the saved note stays; otherwise the suggestion brings its own.
      const name = old.data.titleOrigin === 'person' ? {} : { title: offered.data.title, titleOrigin: offered.data.titleOrigin };
      return brief(w.update('note', old.id, { ...name, text, topic, scope, original, source, voiceKind, accountId, conceptId, threadId, threadAt, active: true, receipt: { text, before }, contentRev: null, titling: '' }, { workspaceId: offered.workspaceId }));
    }),
  }),
  defineOp({
    name: 'note_remove', title: 'Remove a note', guarded: true, description: 'Deletes a note that no longer applies.',
    input: z.object({ id, ifRev: z.number().int().optional().describe('Used by the app: refuse if the note changed since this version.') }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed a note', (w) => {
      if (input.ifRev !== undefined && noteRev(w.get('note', input.id)) !== input.ifRev) throw new StoreError('conflict', 'This note changed. Review it before deleting.');
      w.get('note', input.id);
      w.remove(input.id);
      return { removed: input.id };
    }),
  }),
  defineOp({
    name: 'notes_title_start', title: 'Write missing note titles', personOnly: true,
    description: 'Has the chosen agent name notes that have no title, in one short run that sees only their words.',
    input: z.object({ ids: z.array(id).min(1).max(60) }),
    run: (ctx, input) => ({ queued: ctx.agents.writeTitles(input.ids) }),
  }),

  defineOp({
    name: 'record_set', title: 'Set a client status', guarded: true,
    description: 'Record that a piece, a version, a campaign or a whole client project is in review, sent, needs changes, approved, rejected, posted or archived, with who it went to, how, and a note. Keeps the full history.',
    input: z.object({ targetKind: record.shape.targetKind, targetId: id, status: record.shape.status, recipient: z.string().max(200).optional(), channel: z.string().max(120).optional(), note: z.string().max(1500).optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, `Marked ${input.status.replace('_', ' ')}`, (w) => {
      const target = ctx.store.get(input.targetKind, input.targetId);
      const workspaceId = input.targetKind === 'workspace' ? target.id : target.workspaceId;
      if (input.targetKind !== 'workspace') w.update(input.targetKind, input.targetId, { record: input.status, ...(input.targetKind === 'campaign' && input.status === 'archived' ? { status: 'archived' } : {}) } as never);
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
      const found = input.id ? ctx.store.any(input.id) : null;
      if (input.kind === 'peer' || (found && fromStrangers(found))) ctx.agents.sawWeb(ctx);
      if (input.id) {
        const doc = found;
        if (!doc) throw new StoreError('not_found', `There is nothing with id ${input.id}.`);
        return { kind: doc.kind, workspaceId: doc.workspaceId, ...brief(doc) };
      }
      if (!input.kind) throw new StoreError('invalid', 'Pass a kind or an id.');
      const docs = ctx.store.list(input.kind, input.workspaceId ?? ctx.workspaceId ?? undefined)
        .filter((d) => Object.entries(input.where ?? {}).every(([k, v]) => (d.data as Record<string, unknown>)[k] === v))
        .slice(-(input.limit ?? 100));
      if (docs.some(fromStrangers) || (input.kind === 'capture' && !docs.length)) ctx.agents.sawWeb(ctx);
      return docs.map(brief);
    },
  }),
  defineOp({
    name: 'history', title: 'See earlier versions', readOnly: true,
    description: 'Earlier states of one record, newest first, with who made each.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const doc = ctx.store.any(input.id);
      if (doc ? fromStrangers(doc) : input.id.startsWith('cap_')) ctx.agents.sawWeb(ctx);
      return ctx.store.history(input.id).slice(0, 30);
    },
  }),
  defineOp({
    name: 'restore', title: 'Restore an earlier version', guarded: true,
    description: 'Puts a record back to how it was at an earlier rev (see history). The restore is itself a new rev.',
    input: z.object({ id, rev: z.number().int().min(1) }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Restored an earlier version', (w) => {
      const past = ctx.store.history(input.id).find((h) => h.rev === input.rev);
      if (!past) throw new StoreError('not_found', `There is no rev ${input.rev}.`);
      const current = ctx.store.any(input.id);
      if (!current) throw new StoreError('invalid', 'That record was deleted. Restore is for records that still exist.');
      const byAgent = ctx.actor.type !== 'user';
      if (byAgent && (current.kind === 'estimate' || current.kind === 'charge' || current.kind === 'record' || current.kind === 'suggestion')) throw new StoreError('invalid', 'Approvals and client records can only be changed by the user.');
      if (byAgent && (current.kind === 'strategy' || current.kind === 'proposal')) throw new StoreError('invalid', 'Only the person changes the strategy. Propose it with strategy_propose.');
      const placed = current.data as { author?: string; edited?: boolean; sent?: boolean };
      if (byAgent && (current.kind === 'boardItem' || current.kind === 'connector') && (placed.author === 'user' || (placed.edited && !placed.sent))) throw new StoreError('invalid', 'That is the person’s own. Only they take it back.');
      // A note stays with its brand, even going back to a time it was shared by every brand.
      const home = current.kind === 'note' && !current.workspaceId ? { workspaceId: workspaceOf(ctx) } : {};
      // Some things only the person can say, so an agent going back in time doesn't take them back.
      const keep = (now: unknown) => {
        if (current.kind === 'note') {
          const [then, is] = [past.data as Data<'note'>, now as Data<'note'>];
          // No run is naming an old version, and a name the person gave isn’t an agent’s to take back.
          const name = byAgent && is.titleOrigin === 'person' ? { title: is.title, titleOrigin: is.titleOrigin } : {};
          return { ...then, ...name, scope: 'workspace', titling: '', contentRev: null };
        }
        if (!byAgent) return past.data;
        if (current.kind === 'workspace') return { ...(past.data as object), budget: (now as { budget: unknown }).budget };
        if (current.kind !== 'libraryItem') return past.data;
        const [then, is] = [past.data as { isAi?: boolean; check?: boolean }, now as { isAi: boolean; check: boolean }];
        return { ...then, isAi: is.isAi || Boolean(then.isAi), check: is.check || Boolean(then.check), approved: false };
      };
      return brief(w.update(current.kind, input.id, (now) => keep(now) as never, home));
    }),
  }),

  defineOp({
    name: 'doc_history', title: 'See the past versions of one thing', readOnly: true,
    description: 'The past versions of one record, newest first, each with its number, who saved it and when. The store keeps up to 100. A person restores one with doc_restore.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const doc = ctx.store.any(input.id);
      if (doc ? fromStrangers(doc) : input.id.startsWith('cap_')) ctx.agents.sawWeb(ctx);
      return { id: input.id, kind: doc?.kind ?? null, rev: doc?.rev ?? null, versions: ctx.store.history(input.id).filter((h) => !h.deleted).map((h) => ({ rev: h.rev, at: h.at, by: h.by, data: h.data })) };
    },
  }),
  defineOp({
    name: 'doc_restore', title: 'Restore a past version', personOnly: true,
    description: 'Writes a past version of a record back as a new version. Nothing is deleted: the version it replaces stays in history.',
    input: z.object({ id, rev: z.number().int().min(1), fields: z.array(z.string().max(40)).max(20).optional().describe('Restore only these fields, leaving the rest as it is now.') }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Restored a past version', (w) => {
      const past = ctx.store.history(input.id).find((h) => h.rev === input.rev && !h.deleted);
      if (!past) throw new StoreError('not_found', `There is no version ${input.rev} of that.`);
      const current = ctx.store.any(input.id);
      if (!current) throw new StoreError('invalid', 'That was removed. Restore is for things that still exist.');
      if (current.kind === 'estimate' || current.kind === 'charge' || current.kind === 'record' || current.kind === 'suggestion') throw new StoreError('invalid', 'Approvals and client records are not restored.');
      if (current.kind === 'playbook' && (current.data as Data<'playbook'>).key === 'safety-rules') throw new StoreError('invalid', 'The safety rules are locked.');
      const then = input.fields
        ? { ...(current.data as Record<string, unknown>), ...Object.fromEntries(input.fields.filter((f) => f in (past.data as object)).map((f) => [f, (past.data as Record<string, unknown>)[f]])) }
        : past.data as Record<string, unknown>;
      // A note stays this brand's own and is not mid-naming; a locked strategy version keeps its lock as it stands.
      const keep = current.kind === 'note' ? { ...then, scope: 'workspace', titling: '', contentRev: null }
        : current.kind === 'strategy' ? { ...then, version: (current.data as Data<'strategy'>).version, locked: (current.data as Data<'strategy'>).locked, lockedAt: (current.data as Data<'strategy'>).lockedAt }
        : then;
      const home = current.kind === 'note' && !current.workspaceId ? { workspaceId: workspaceOf(ctx) } : {};
      const saved = w.update(current.kind, input.id, () => keep as never, home);
      return { id: saved.id, rev: saved.rev, restored: input.rev };
    }),
  }),

  defineOp({
    name: 'media_import', title: 'Add a file', agentOnly: true,
    description: 'Bring a picture, video, sound or font file into the studio: pass `url` (for example a download link from a generation tool) or `path` (a file you created in your working folder). If you made it from files in the studio, include their media IDs in sourceIds. Returns a media id to attach to a version, library item or board.',
    input: z.object({ url: z.string().url().optional(), path: z.string().max(1000).optional(), name: z.string().max(200).optional(), sourceIds: z.array(id).max(100).default([]) }),
    run: async (ctx, input) => {
      for (const source of input.sourceIds) ctx.media.get(source);
      if (input.url) {
        const { bytes, name } = await fetchRemote(input.url);
        return ctx.media.add(bytes, input.name ?? name, input.sourceIds);
      }
      if (!input.path) throw new StoreError('invalid', 'Pass url or path.');
      const file = path.resolve(input.path);
      const roots = [ctx.config.workDir, ctx.config.mediaDir, os.tmpdir(), path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), '.codex', 'generated_images'), path.join(os.homedir(), '.t3', 'userdata', 'providers', 'antigravity')];
      const real = await fs.promises.realpath(file).catch(() => file);
      if (!roots.some((root) => inside(root, real))) throw new StoreError('invalid', `Agents can add files from their working folder, temp or Downloads. Copy it there first (working folders live under ${ctx.config.workDir}).`);
      return ctx.media.addFile(real, input.name, input.sourceIds);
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
    description: 'Returns the pictures themselves so you can see them. Up to 6 at once. A video shows only its first frame: use clip_frames to look through it.',
    input: z.object({ ids: z.array(id).min(1).max(6) }),
    run: (ctx, input) => ({ images: input.ids, files: input.ids.map((m) => ctx.media.get(m)) }),
  }),
];
