// Every action in the studio is defined once here. The web app calls it over HTTP, agents call it as a tool.
// That is what makes "the agent can do everything the user can do" true by construction.
import { z } from 'zod';

import type { Doc } from '@studio/shared/domain';
import type { Actor } from '@studio/shared/protocol';
import type { AgentManager } from '../agents/manager.ts';
import type { Backup } from '../backup/backup.ts';
import { mediaIn } from '../backup/release.ts';
import type { Config } from '../config.ts';
import type { Making } from '../media/making.ts';
import type { Media } from '../media/media.ts';
import type { Research } from '../research/capture.ts';
import { Store, StoreError } from '../store/store.ts';
import type { Runner } from '../workflows/runner.ts';
import { protectReviewedCut } from './finalComment.ts';
import { suggest } from './suggest.ts';
import { guardPieceWrite } from './stepGuard.ts';

export type Services = { config: Config; store: Store; media: Media; agents: AgentManager; research: Research; making: Making; backup: Backup; runner: Runner };

/** One action that has just run, and what it returned. */
export type Called = { name: string; input: any; result: unknown; ctx: OpContext };

export type OpContext<S extends Services = Services> = S & {
  actor: Actor;
  /** The workspace the caller is looking at; agents the app runs get the one they were asked in. */
  workspaceId: string | null;
  threadId: string | null;
  /** The person has just said yes to exactly this. */
  approved?: boolean;
  reviewedSource?: Doc<'version'>;
};

export type Op = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  /** Only the person at the screen may call it (approving money, for one). Hidden from agents. */
  personOnly?: boolean;
  /** Offered to agents as safe to call without asking. */
  readOnly?: boolean;
  /** Only agents call it; the web app has its own way. */
  agentOnly?: boolean;
  /** What it returns was written by strangers on the web. */
  web?: boolean;
  /** Changes what every agent follows, or removes things. From an agent that has read the web, it waits for the person. */
  guarded?: boolean;
  /** Records something only the person knows to be true: from any agent, it waits for their yes. */
  asksPerson?: boolean;
  /** Open to an agent taking a fresh look, which otherwise may only read. */
  looking?: boolean;
  run: (ctx: OpContext, input: any) => unknown;
};

/** A result that also hands the agent pictures to look at. */
export type WithImages = { images: string[]; [key: string]: unknown };

export function defineOp<I extends z.ZodObject>(op: Omit<Op, 'input' | 'run'> & { input: I; run: (ctx: OpContext, input: z.infer<I>) => unknown }): Op {
  return op as Op;
}

/** A field without its default: a change that leaves it out must leave the stored value alone. */
export function bare<T extends z.ZodType>(field: T): T {
  return (field instanceof z.ZodDefault ? bare(field.unwrap() as z.ZodType) : field) as T;
}

/**
 * The same fields, each optional and with no default, so a change touches only what it names.
 * (`schema.partial()` is not enough: Zod still fills defaults in, which would reset everything else.)
 * An object field is replaced whole, so all of its own fields are required.
 */
export function patchOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>): ReturnType<z.ZodObject<S>['partial']> {
  const whole = (field: z.ZodType): z.ZodType => {
    const inner = bare(field);
    return inner instanceof z.ZodObject ? z.object(Object.fromEntries(Object.entries(inner.shape).map(([k, v]) => [k, bare(v as z.ZodType)]))) : inner;
  };
  return z.object(Object.fromEntries(Object.entries(schema.shape).map(([k, v]) => [k, whole(v as z.ZodType).optional()]))) as never;
}

export class Registry {
  readonly ops = new Map<string, Op>();
  #calls = new Set<(call: Called) => void>();

  /** Hears every action that has run to the end, after it is saved. */
  onCall(listener: (call: Called) => void): () => void {
    this.#calls.add(listener);
    return () => this.#calls.delete(listener);
  }

  add(...ops: Op[]): this {
    for (const op of ops) {
      if (this.ops.has(op.name)) throw new Error(`two operations are named ${op.name}`);
      this.ops.set(op.name, op);
    }
    return this;
  }

  forAgents(): Op[] {
    return [...this.ops.values()].filter((op) => !op.personOnly);
  }

  async call(name: string, raw: unknown, ctx: OpContext): Promise<unknown> {
    const op = this.ops.get(name);
    if (!op) throw new StoreError('not_found', `There is no action called ${name}.`);
    if (op.personOnly && ctx.actor.type !== 'user') throw new StoreError('invalid', `Only the user can ${op.title.toLowerCase()}. Ask them to do it in the app.`);
    if (!op.readOnly && !op.looking && ctx.threadId && ctx.store.find('thread', ctx.threadId)?.data.aside) throw new StoreError('invalid', 'You are here to look at this piece with fresh eyes. Change nothing; report what you saw with review_report.');
    const parsed = op.input.safeParse(raw ?? {});
    if (!parsed.success) {
      throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `${i.path.join('.') || name}: ${i.message}`).join('; '));
    }
    guardPieceWrite(ctx, name, parsed.data);
    const guardedReview = !op.readOnly && ctx.actor.type === 'agent' && (parsed.data.versionId || parsed.data.draftId || parsed.data.id);
    const waits = (op.asksPerson && ctx.actor.type !== 'user') || (op.guarded && ctx.agents.hasReadWeb(ctx));
    if (waits && !ctx.approved) {
      if (guardedReview) protectReviewedCut(ctx, name, parsed.data);
      return suggest(ctx, op, parsed.data);
    }
    if (op.web) ctx.agents.sawWeb(ctx);
    // A file named here may be needed here. If it can't be fetched, whatever needs it will say so.
    const named = [...mediaIn(parsed.data)];
    for (const file of named) await ctx.backup.fetch(file).catch(() => {});
    try {
      const reviewedSource = guardedReview
        ? protectReviewedCut(ctx, name, parsed.data) : undefined;
      const result = await op.run(reviewedSource ? { ...ctx, reviewedSource } : ctx, parsed.data);
      for (const listener of this.#calls) {
        try {
          listener({ name, input: parsed.data, result, ctx });
        } catch (error) {
          console.error(`[after ${name}]`, error);
        }
      }
      return result;
    } finally {
      for (const file of named) ctx.backup.touch(file);
    }
  }
}

export function workspaceOf(ctx: OpContext, given?: string | null): string {
  const id = given ?? ctx.workspaceId;
  if (!id) throw new StoreError('invalid', 'Say which workspace: pass workspaceId (see workspaces_list).');
  ctx.store.get('workspace', id);
  return id;
}
