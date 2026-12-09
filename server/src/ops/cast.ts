// Roles on a piece: which Brand asset fills each role its format names. The format never names an asset. The person
// picks for each piece, an agent may suggest with a reason, and the studio makes nothing until the person has
// confirmed the picks.
import { z } from 'zod';
import type { Doc } from '@studio/shared/domain';
import { castHold, castOf, castWords, filled, openRoles, ROLE_KIND_LABEL, type Cast, type Role } from '@studio/shared/roles';
import { StoreError } from '../store/store.ts';
import { pieceWorkflow } from '../workflows/context.ts';
import { defineOp, type Op, type OpContext } from './registry.ts';

const id = z.string().min(1).max(80);
type Reads = Pick<OpContext, 'store'>;

/** The roles this piece's format names, or none when it has no format or the format is gone. */
export function rolesOf(ctx: Reads, project: Doc<'project'>): { roles: Role[]; name: string } {
  try { const flow = pieceWorkflow(ctx, project); return { roles: flow.roles ?? [], name: flow.title }; } catch { return { roles: [], name: '' }; }
}

const assetsOf = (ctx: Reads, project: Doc<'project'>) => ctx.store.list('libraryItem', project.workspaceId ?? undefined).filter((a) => a.workspaceId === project.workspaceId);

/** Why nothing can be made for this piece yet, or '' when it can. */
export function holdFor(ctx: Reads, project: Doc<'project'>): string {
  const { roles, name } = rolesOf(ctx, project);
  return castHold(roles, castOf(project.data), name);
}

/** Refuses to start making while a required role is open or the picks are not confirmed. */
export function needCast(ctx: Reads, project: Doc<'project'>): void {
  const hold = holdFor(ctx, project);
  if (hold) throw new StoreError('conflict', hold);
}

/** The roles and what fills them, as a step's words and as an agent reads them on the piece. */
export function castFor(ctx: Reads, project: Doc<'project'>) {
  const { roles, name } = rolesOf(ctx, project);
  const cast = castOf(project.data);
  const assets = assetsOf(ctx, project);
  return {
    roles, cast, format: name, words: castWords(roles, cast, assets),
    byRole: Object.fromEntries(roles.map((r) => [r.key, (cast.picks[r.key]?.assetIds ?? []).map((a) => { const found = assets.find((x) => x.id === a); return found ? `${found.data.name} (library item ${a})` : `library item ${a}`; }).join(', ') || (cast.picks[r.key]?.make.trim() ? `a new one, to be made first: ${cast.picks[r.key]!.make.trim()}` : cast.picks[r.key]?.skipped ? 'skipped' : `not picked yet: ask the person to pick it under Roles on the piece`)])),
  };
}

/** What an agent is shown of a piece's roles. */
export function castBrief(ctx: Reads, project: Doc<'project'>) {
  const { roles, cast } = castFor(ctx, project);
  const assets = assetsOf(ctx, project);
  if (!roles.length) return undefined;
  return {
    confirmed: Boolean(cast.confirmedAt), hold: holdFor(ctx, project) || undefined,
    roles: roles.map((r) => {
      const pick = cast.picks[r.key];
      return {
        role: r.key, name: r.name, kind: r.kind, for: r.for, required: r.required, count: r.count,
        assets: (pick?.assetIds ?? []).map((a) => ({ id: a, name: assets.find((x) => x.id === a)?.data.name ?? '' })), make: pick?.make || undefined, skipped: pick?.skipped || undefined,
        by: pick ? pick.by : undefined, why: pick?.why || undefined,
      };
    }),
  };
}

const pickIn = z.object({
  role: z.string().regex(/^[a-z0-9-]{1,40}$/).describe('The role’s key, as project_get lists it.'),
  assetIds: z.array(id).max(6).optional().describe('Library items of the role’s kind that fill it.'),
  make: z.string().max(300).optional().describe('Instead of an asset from Brand, or beside one: a new one to be made first, in a few words (who or what it should be).'),
  skip: z.boolean().optional().describe('Leave an optional role out of this piece.'),
  why: z.string().max(300).default('').describe('One sentence on why this one. An agent always says.'),
});

export const castOps: Op[] = [
  defineOp({
    name: 'piece_cast', title: 'Say what fills a role on a piece',
    description: 'A format names roles (a presenter, a product, a setting), never particular assets. This says which Brand asset fills a role for one piece: `assetIds` from the Library of the role’s kind, `make` for a new one to be made first, or `skip` for an optional role. An agent’s pick is a suggestion with a reason: it never replaces a pick the person made, and only the person confirms (`confirm`). Nothing is generated for the piece until every required role is filled and they have confirmed.',
    input: z.object({ projectId: id, picks: z.array(pickIn).max(12).default([]), confirm: z.boolean().default(false).describe('Person only: these are the ones, go ahead and make from them.') }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      if (ctx.workspaceId && project.workspaceId !== ctx.workspaceId) throw new StoreError('invalid', 'That piece belongs to another brand.');
      const person = ctx.actor.type === 'user';
      const { roles, name } = rolesOf(ctx, project);
      if (!roles.length) throw new StoreError('invalid', name ? `“${name}” names no roles, so there is nothing to pick.` : 'This piece has no format yet, so it has no roles.');
      if (input.confirm && !person) throw new StoreError('invalid', 'Only the person confirms what fills the roles. Suggest with a reason and tell them to confirm under Roles on the piece.');
      const assets = assetsOf(ctx, project);
      const cast: Cast = structuredClone(castOf(project.data));
      let changed = false;
      for (const pick of input.picks) {
        const role = roles.find((r) => r.key === pick.role);
        if (!role) throw new StoreError('not_found', `“${name}” has no role called ${pick.role}. Its roles: ${roles.map((r) => `${r.key} (${r.name})`).join(', ')}.`);
        const before = cast.picks[role.key];
        if (!person && before?.by === 'you' && filled(role, cast)) throw new StoreError('conflict', `The person picked what fills ${role.name} themselves. Leave it, and say in your reply if you think another would be better.`);
        if (!person && pick.why.trim().length < 8) throw new StoreError('invalid', `Say in \`why\`, in one sentence, why this fills ${role.name}.`);
        const ids = [...new Set(pick.assetIds ?? [])];
        if (ids.length > role.count) throw new StoreError('invalid', `${role.name} takes ${role.count === 1 ? 'one asset' : `up to ${role.count} assets`}.`);
        for (const a of ids) {
          const found = assets.find((x) => x.id === a);
          if (!found) throw new StoreError('not_found', `There is no library item ${a} in this brand. library_list shows what there is.`);
          if (found.data.kind !== role.kind) throw new StoreError('invalid', `${role.name} takes a ${ROLE_KIND_LABEL[role.kind].toLowerCase()}, and “${found.data.name}” is a ${ROLE_KIND_LABEL[found.data.kind].toLowerCase()}.`);
        }
        if (pick.skip && role.required) throw new StoreError('invalid', `${role.name} is required in “${name}”. Pick an asset, or ask for a new one to be made.`);
        const skipped = Boolean(pick.skip) && !ids.length && !pick.make?.trim();
        cast.picks[role.key] = { assetIds: ids, make: (pick.make ?? '').trim(), skipped, why: pick.why.trim(), by: person ? 'you' : 'agent' };
        changed = true;
      }
      // Any change after a yes asks for the yes again, unless the person is giving it now.
      if (changed) cast.confirmedAt = '';
      if (input.confirm) {
        const open = openRoles(roles, cast);
        if (open.length) throw new StoreError('invalid', `Still to pick: ${open.map((r) => r.name).join(', ')}.`);
        cast.confirmedAt = new Date().toISOString();
      }
      const saved = ctx.store.write(ctx.actor, input.confirm ? 'Confirmed what fills the roles' : person ? 'Picked what fills a role' : 'Suggested what fills a role', (w) => w.update('project', project.id, { cast }));
      return { id: saved.id, ...castBrief(ctx, saved), ...(person ? {} : { next: 'The person sees your suggestion under Roles on the piece, changes it if they want and confirms. Nothing is made before that.' }) };
    },
  }),
];
