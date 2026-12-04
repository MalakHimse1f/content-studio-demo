// What an agent asks to change, as lines a person reads above the yes/no buttons: never field names or ids.
import { PLATFORM_LABEL, PLATFORM_UNIT } from './labels.ts';

type Input = Record<string, any>;
export type AskedLine = { label: string; value: string; link?: string };

const ID = /^[a-z]{2,8}_[0-9a-f]{6,}$/i;
const platformName = (p: unknown) => PLATFORM_LABEL[p as keyof typeof PLATFORM_LABEL] ?? String(p ?? '');
const count = (n: number) => n.toLocaleString('en-US');
const posts = (n: number) => `${n} ${n === 1 ? 'post' : 'posts'}`;
const when = (iso: unknown, zone?: string) => {
  const d = new Date(String(iso));
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: zone || undefined });
};
const filled = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);

/** Words for keys no case below knows: "audienceFrom" becomes "Audience from". Ids are never shown. */
const NAMES: Input = {
  voice: 'How they sound', worksForThem: 'What works for them', perWeek: 'Posts a week', fit: 'Why them', style: 'How it looks',
  summary: 'In short', about: 'About', website: 'Website', timezone: 'Time zone', recipient: 'Sent to', channel: 'How', note: 'Note', reason: 'Why', role: 'Role',
};
const labelOf = (key: string) => NAMES[key] ?? key.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());
function said(value: unknown): string {
  if (Array.isArray(value)) return value.filter((v) => !(typeof v === 'string' && ID.test(v))).map(said).filter(Boolean).join('; ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return count(value);
  if (value && typeof value === 'object') return Object.entries(value).filter(([k, v]) => filled(v) && !/Ids?$/.test(k)).map(([k, v]) => `${labelOf(k).toLowerCase()} ${said(v)}`).join(', ');
  return typeof value === 'string' && ID.test(value) ? '' : String(value ?? '');
}
const generic = (given: Input = {}, skip: string[] = []): AskedLine[] => Object.entries(given)
  .filter(([k, v]) => filled(v) && !skip.includes(k) && !/Ids?$|^id$|^inUse$|^threadAt$/.test(k))
  .map(([k, v]) => ({ label: labelOf(k), value: k === 'platform' ? platformName(v) : said(v) }))
  .filter((l) => l.value);

function where(platform: unknown, handle: unknown, url: unknown): AskedLine | null {
  const text = [platform ? platformName(platform) : '', String(handle ?? '')].filter(Boolean).join(' ');
  if (!text && !url) return null;
  return { label: 'Where', value: text || String(url), ...(url ? { link: String(url) } : {}) };
}

function peerLines(p: Input = {}): AskedLine[] {
  const lines: (AskedLine | null)[] = [where(p.platform, p.handle, p.url)];
  if (typeof p.audience === 'number') {
    const unit = PLATFORM_UNIT[p.platform as keyof typeof PLATFORM_UNIT] ?? 'followers';
    lines.push({ label: unit.charAt(0).toUpperCase() + unit.slice(1), value: `${count(p.audience)}${p.audienceFrom ? `, from ${p.audienceFrom}` : ''}` });
  }
  if (typeof p.perWeek === 'number') lines.push({ label: 'Posts a week', value: `${p.perWeek}${p.basis ? `, counted from ${p.basis}` : ''}` });
  if (p.summary) lines.push({ label: 'In short', value: String(p.summary) });
  if (p.style) lines.push({ label: 'How it looks', value: String(p.style) });
  if (p.fit) lines.push({ label: 'Why them', value: String(p.fit) });
  if (filled(p.worksForThem)) lines.push({ label: 'What works for them', value: (p.worksForThem as string[]).join('; ') });
  if (filled(p.captureIds)) lines.push({ label: 'Learned from', value: `${posts(p.captureIds.length)} it read` });
  return lines.filter((l): l is AskedLine => Boolean(l));
}

function accountLines(a: Input = {}): AskedLine[] {
  const lines: AskedLine[] = [];
  if (a.name) lines.push({ label: 'Name', value: String(a.name) });
  if (a.type) lines.push({ label: 'Who', value: a.type === 'person' ? 'A person' : 'The brand' });
  if (a.role) lines.push({ label: 'Role', value: String(a.role) });
  for (const p of (a.platforms ?? []) as Input[]) {
    // "followers" is only the stored default; each platform counts in its own words.
    const unit = p.unit && p.unit !== 'followers' ? p.unit : PLATFORM_UNIT[p.platform as keyof typeof PLATFORM_UNIT] ?? 'followers';
    const audience = typeof p.audience === 'number' ? `, ${count(p.audience)} ${unit}${p.source ? ` (from ${p.source})` : ''}` : '';
    lines.push({ label: 'Posts on', value: `${platformName(p.platform)}${p.handle ? ` ${p.handle}` : ''}${audience}`, ...(p.url ? { link: String(p.url) } : {}) });
  }
  if (a.voice) lines.push({ label: 'How they sound', value: String(a.voice) });
  return lines;
}

function workspaceLines(patch: Input = {}): AskedLine[] {
  const lines: AskedLine[] = [];
  if (patch.name) lines.push({ label: 'Name', value: String(patch.name) });
  if (patch.kind) lines.push({ label: 'This is', value: patch.kind === 'client' ? 'A client' : 'Your own brand' });
  if ('website' in patch) lines.push({ label: 'Website', value: String(patch.website || 'None') });
  if (patch.about) lines.push({ label: 'About', value: String(patch.about) });
  if (patch.timezone) lines.push({ label: 'Time zone', value: String(patch.timezone) });
  if (patch.budget && typeof patch.budget.monthlyLimit === 'number') lines.push({ label: 'Monthly limit', value: patch.budget.monthlyLimit ? `${count(patch.budget.monthlyLimit)} ${patch.budget.unit ?? ''}`.trim() : 'None' });
  return [...lines, ...generic(patch, ['name', 'kind', 'website', 'about', 'timezone', 'budget'])];
}

/** The lines for one request. Empty when the summary says it all. */
export function askedLines(op: string, input: Input, zone?: string): AskedLine[] {
  switch (op) {
    case 'peer_save': return peerLines(input.peer);
    case 'account_save': return accountLines(input.account);
    case 'workspace_update': return workspaceLines(input.patch);
    case 'slot_posted': return [
      ...(input.at ? [{ label: 'Went out', value: when(input.at, zone) }] : []),
      ...(input.url ? [{ label: 'Link', value: String(input.url), link: String(input.url) }] : []),
    ];
    case 'plan_save': return [
      ...(input.platform ? [{ label: 'Platform', value: platformName(input.platform) }] : []),
      ...(typeof input.perWeek === 'number' ? [{ label: 'Posts a week', value: String(input.perWeek) }] : []),
      ...(input.reason ? [{ label: 'Why', value: String(input.reason) }] : []),
    ];
    case 'record_set': return generic({ recipient: input.recipient, channel: input.channel, note: input.note });
    default: return [];
  }
}

/** The same lines as plain text, for the stored copy agents and the record read. */
export const askedText = (op: string, input: Input, zone?: string) => askedLines(op, input, zone).map((l) => `${l.label}: ${l.value}`).join('\n').slice(0, 1500);
