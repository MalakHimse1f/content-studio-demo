// Roles: what a workflow needs filled from Brand, and what fills each on one piece. A workflow names the slot (a
// presenter, a product, a setting), never a particular asset. The person picks what fills it when a piece is made,
// and the studio makes nothing until every required role is filled and they have said these are the ones.
import type { Data } from './domain.ts';

export type Role = Data<'workflow'>['roles'][number];
export type Cast = Data<'project'>['cast'];
export type RolePick = Cast['picks'][string];
type Asset = { id: string; data: Pick<Data<'libraryItem'>, 'name' | 'kind'> };

/** Kinds that are never invented: a product and a screen come from real photos or captures. */
export const REAL_ONLY: readonly string[] = ['product', 'reference'];

export const ROLE_KIND_LABEL: Record<Role['kind'], string> = {
  character: 'Person or character', product: 'Product', environment: 'Place', brand_kit: 'Brand kit', guidelines: 'Guidelines',
  voice: 'Voice', saved_post: 'Saved post', style: 'Style', reference: 'Reference, screenshot or recording',
};

const NO_CAST: Cast = { picks: {}, confirmedAt: '' };
export const castOf = (project: { cast?: Cast }): Cast => project.cast ?? NO_CAST;

/** Whether a role has been dealt with on this piece: assets picked, a new one asked for, or skipped when it may be. */
export const filled = (role: Role, cast: Cast): boolean => {
  const pick = cast.picks[role.key];
  return Boolean(pick && (pick.assetIds.length || pick.make.trim() || (pick.skipped && !role.required)));
};
/** The required roles nothing fills yet. */
export const openRoles = (roles: Role[], cast: Cast): Role[] => roles.filter((r) => r.required && !filled(r, cast));
/** Roles an agent suggested for and the person has not looked at. */
export const suggested = (roles: Role[], cast: Cast): Role[] => roles.filter((r) => cast.picks[r.key]?.by === 'agent' && filled(r, cast));

/**
 * Why nothing can be made for this piece yet, in words for whoever asked, or '' when it can. Required roles must be
 * filled, and the person must have said the picks are right: a suggestion from an agent is never enough.
 */
export function castHold(roles: Role[], cast: Cast, formatName: string): string {
  if (!roles.length) return '';
  const open = openRoles(roles, cast);
  if (open.length) return `Nothing is made yet: “${formatName}” needs ${open.map((r) => `${r.name} (${ROLE_KIND_LABEL[r.kind].toLowerCase()})`).join(', ')} picked for this piece. They pick each on its slot on the Board (a Brand asset, a new one to be made, or a file), then press Use these and make it.`;
  if (!cast.confirmedAt) return `Nothing is made yet: the person has not confirmed which Brand assets fill the roles of “${formatName}” for this piece. They confirm with Use these and make it, on the Board.`;
  return '';
}

/** What fills one role, in words an agent can act on. */
export function roleWords(role: Role, cast: Cast, assets: Asset[]): string {
  const pick = cast.picks[role.key];
  if (!pick || !filled(role, cast)) return pick?.skipped ? 'skipped' : 'not picked yet';
  if (pick.skipped && !pick.assetIds.length && !pick.make.trim()) return 'skipped: leave it out';
  const named = pick.assetIds.map((a) => { const found = assets.find((x) => x.id === a); return found ? `${found.data.name} (library item ${a})` : `library item ${a}`; });
  const fresh = REAL_ONLY.includes(role.kind)
    ? `a new sheet to be built first from real photos or captures the person gives (ask for the files, never invent it): ${pick.make.trim()}`
    : `a new one to be made first: ${pick.make.trim()}`;
  return [...named, ...(pick.make.trim() ? [fresh] : [])].join(', ');
}

/** Every role and what fills it, one line each, for a step's words. Empty when the workflow has no roles. */
export const castWords = (roles: Role[], cast: Cast, assets: Asset[]): string =>
  roles.map((r) => `- ${r.name} (role ${r.key}, ${ROLE_KIND_LABEL[r.kind].toLowerCase()}, ${r.required ? 'required' : 'optional'}${r.for ? `; ${r.for}` : ''}): ${roleWords(r, cast, assets)}${cast.picks[r.key]?.by === 'agent' && !cast.confirmedAt ? ' (suggested by an agent, not confirmed yet)' : ''}`).join('\n');

/** The role keys a text calls, as {role.<key>}. */
export const slotsIn = (text: string): string[] => [...new Set([...text.matchAll(/\{role\.([a-z0-9-]{1,40})\}/g)].map((m) => m[1]!))];

/** Where one role's slot on the Board stands: open (required, nothing yet), suggested by an agent, filled, or left out. */
export type SlotState = 'open' | 'empty' | 'suggested' | 'filled' | 'skipped';
export function slotState(role: Role, cast: Cast): SlotState {
  const pick = cast.picks[role.key];
  if (!filled(role, cast)) return role.required ? 'open' : 'empty';
  if (pick?.skipped && !pick.assetIds.length && !pick.make.trim()) return 'skipped';
  return pick?.by === 'agent' && !cast.confirmedAt ? 'suggested' : 'filled';
}

/**
 * What the Board's next step says about the roles: what is still missing, in the person's words ("2 assets picked"),
 * or '' when everything required is filled. `confirm` is true when the picks still wait for the person's yes.
 */
export function castNext(roles: Role[], cast: Cast): { missing: string; confirm: boolean; open: Role[] } {
  const open = openRoles(roles, cast);
  const missing = open.length ? `${open.length === 1 ? 'an asset' : `${open.length} assets`} picked` : '';
  return { missing, confirm: roles.length > 0 && !open.length && !cast.confirmedAt, open };
}
