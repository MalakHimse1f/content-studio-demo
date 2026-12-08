// What an agent that has been reading the web wants changed waits here for one tap from the person.
// A stranger's page can talk an agent into things. It can't press the button.
import { z } from 'zod';

import { id, type Data } from '@studio/shared/domain';
import { askedText } from '@studio/shared/asked';
import { now, StoreError } from '../store/store.ts';
import { defineOp, type Op, type OpContext, type Registry } from './registry.ts';

type Input = Record<string, any>;

const quoted = (data: Input | undefined) => {
  const label: string = data?.title || data?.name || data?.text || data?.url || 'this';
  return `\u201c${label.length > 90 ? `${label.slice(0, 89)}\u2026` : label}\u201d`;
};

/** What is being asked, in the words the person reads above the button. */
function describe(op: string, title: string, input: Input, target: Input | undefined, zone: string): { summary: string; detail: string } {
  const it = quoted(target);
  const say = (summary: string, detail = '') => ({ summary, detail });
  switch (op) {
    case 'concept_decide': return say(`${input.decision === 'keep' ? 'Keep' : input.decision === 'reject' ? 'Turn down' : 'Reopen'} ${it}`, input.reason);
    case 'concept_remove': return say(`Delete the idea ${it}`);
    case 'slot_posted': return say(input.undo ? `Take the posted mark off ${it}` : `Mark ${it} as posted`, askedText(op, input, zone));
    case 'slot_remove': return say(`Take ${it} off the schedule`);
    case 'plan_save': return say('Change how often an account posts', askedText(op, input));
    case 'draft_remove': return say(`Remove draft ${target?.label ?? ''}`.trim(), target?.note);
    case 'recipe_remove': return say(`Remove the format ${it}`);
    case 'capture_remove': return say(`Remove the source ${it}`);
    case 'note_remove': return say(`Delete the note ${it}`);
    case 'note_save': return say(`Stop following the note ${it}`);
    case 'account_remove': return say(`Remove the account ${it}`);
    case 'peer_remove': return say(`Stop watching ${it}`);
    case 'peer_save': return say(input.peer?.inUse === false ? `Stop borrowing from ${it}` : `Use ${target ? it : quoted(input.peer)} as inspiration`, askedText(op, input));
    case 'account_save': return say(input.id ? `Change the account ${it}` : 'Add an account', askedText(op, input));
    case 'workspace_update': return say(`Change the details of ${it}`, askedText(op, input));
    case 'record_set': return say(`Mark ${it} ${String(input.status).replace(/_/g, ' ')}`, askedText(op, input));
    case 'restore': return say(`Put ${it} back to an earlier version`);
    case 'library_save': return say(`Change the sheet ${it}`);
    case 'library_remove': return say(`Remove the sheet ${it}`);
    case 'library_picture': return say(input.remove ? `Take a picture off ${it}` : input.view ? `Change the ${String(input.view).toLowerCase()} picture on ${it}` : `Rearrange the pictures on ${it}`);
    case 'playbook_save': return say(`${input.version === 'none' ? 'Add the style' : 'Change the style'} \u201c${input.title ?? input.key}\u201d${input.scope === 'everyone' ? ' for every brand' : ' for this brand'}`, input.changeNote);
    case 'playbook_reset': return say(`Drop the changes to the style ${it}`);
    case 'playbook_remove': return say(`Remove the style \u201c${input.key}\u201d`);
    default: return say(target ? `${title}: ${it}` : title);
  }
}

export function suggest(ctx: OpContext, op: { name: string; title: string }, input: Input) {
  const targetId: string | undefined = input.targetId ?? input.id;
  const target = targetId ? ctx.store.any(targetId) : null;
  if (targetId && !target) throw new StoreError('not_found', `There is nothing with id ${targetId}.`);
  if (op.name === 'restore' && target && ['estimate', 'charge', 'record', 'suggestion', 'strategy', 'proposal'].includes(target.kind)) throw new StoreError('invalid', 'Approvals, client records and the strategy can only be changed by the user.');
  const home = target ? (target.kind === 'workspace' ? target.id : target.workspaceId) : (input.workspaceId as string | undefined);
  const workspaceId = (ctx.threadId ? ctx.workspaceId : home) ?? ctx.workspaceId;
  const same = JSON.stringify(input);
  const asked = ctx.store.list('suggestion').find((s) => s.data.status === 'open' && s.data.op === op.name && JSON.stringify(s.data.input) === same)
    ?? ctx.store.write(ctx.actor, 'Asked for your OK', (w) => w.create('suggestion', {
      // A slot is known to the person by its piece.
      op: op.name, input, ...describe(op.name, op.title, input, (target?.kind === 'slot' ? ctx.store.any((target.data as Data<'slot'>).projectId)?.data : target?.data) as Input | undefined, (workspaceId ? (ctx.store.any(workspaceId)?.data as Input | undefined)?.timezone : '') ?? ''),
      targets: target ? [{ id: target.id, rev: target.rev }] : [],
      actor: ctx.actor as Data<'suggestion'>['actor'], threadId: ctx.threadId, threadAt: ctx.threadId ? now() : '',
    }, { workspaceId }));
  return {
    waiting: true,
    suggestionId: asked.id,
    next: 'Nothing has changed yet. The person has been asked to OK this in the app, and it happens if they do. Don\u2019t try again or do it another way; say in one line that it is waiting for them.',
  };
}

export const suggestionOps = (registry: Registry): Op[] => [
  defineOp({
    name: 'suggestion_decide', title: 'Answer what an agent asked to do', personOnly: true,
    description: 'The person\u2019s answer to something an agent asked for after reading the web.',
    input: z.object({ id, allow: z.boolean() }),
    run: async (ctx, input) => {
      const asked = ctx.store.get('suggestion', input.id);
      if (asked.data.status !== 'open') throw new StoreError('conflict', 'That has already been answered.');
      const mark = (status: Data<'suggestion'>['status']) => ctx.store.write(ctx.actor, status === 'done' ? 'Said yes' : status === 'dropped' ? 'Said no' : 'Still waiting', (w) => w.update('suggestion', asked.id, { status }));
      if (!input.allow) return (mark('dropped'), { dropped: asked.id });
      // A change to a brand's details names the fields it sets. It still holds when the brand changed elsewhere since
      // (two such changes can wait at once, and setup moves on meanwhile), so long as those fields are as they were.
      const changed = (t: { id: string; rev: number }) => {
        const is = ctx.store.any(t.id);
        if (!is || is.rev === t.rev) return !is;
        if (asked.data.op !== 'workspace_update' || is.kind !== 'workspace') return true;
        const was = ctx.store.history(t.id).find((h) => h.rev === t.rev)?.data as Record<string, unknown> | undefined;
        const fields = Object.keys((asked.data.input.patch ?? {}) as Record<string, unknown>);
        return !was || fields.some((k) => JSON.stringify(was[k]) !== JSON.stringify((is.data as Record<string, unknown>)[k]));
      };
      if (asked.data.targets.some(changed)) throw new StoreError('conflict', 'This has changed since it was asked. Say no here, then ask again if you still want it.');
      mark('done');
      try {
        await registry.call(asked.data.op, asked.data.input, { ...ctx, actor: asked.data.actor, threadId: null, workspaceId: asked.workspaceId, approved: true });
      } catch (error) {
        mark('open');
        throw error;
      }
      return { done: asked.id };
    },
  }),
];
