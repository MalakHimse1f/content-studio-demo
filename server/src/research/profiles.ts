// One account's public numbers and how recently it posted, read from the platform's own pages:
// enough to tell whether an account is real, active and how big, without signing in anywhere.
import { StoreError } from '../store/store.ts';
import { fetchRemote } from '../util/fetch.ts';
import type { PageRead } from './browser.ts';
import { platformOf, type Listed, type Platform } from './ytdlp.ts';

const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// Instagram shows its counts to link previews only.
const PREVIEW = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const PLACE: Record<Platform, string> = { tiktok: 'TikTok profile', youtube: 'YouTube channel', instagram: 'Instagram page', linkedin: 'LinkedIn page', x: 'X profile', facebook: 'Facebook page', web: 'page' };

export type Recent = Pick<Listed, 'url' | 'title' | 'postedAt' | 'views'>;
export type Profile = {
  platform: Platform; url: string; handle: string; name: string;
  /** As read. `followersShown` is the platform's own wording, kept when it rounds. */
  followers: number | null; followersShown: string; exact: boolean;
  posts: number | null;
  lastPostAt: string | null;
  /** Posts a week over the dated posts read, with what was counted. */
  perWeek: number | null; basis: string;
  recent: Recent[];
  /** What the account says about itself, and the addresses it links out to (through a link-in-bio page too). */
  bio: string; links: string[];
  /** The link that leads to one of the websites or accounts asked about, or '' when none does. */
  linksToSite: string;
  /** Ready to save as where the follower count came from. */
  source: string;
  readAt: string;
  missing: string[];
};

/** "2,608" is exact; "520K", "2.37K" and "1.2M" are the platform rounding. */
export function shownNumber(shown: string): { value: number; exact: boolean } | null {
  const m = /^([\d.,]+)\s*([KMB]|thousand|million|billion)?$/i.exec(shown.trim());
  if (!m) return null;
  const unit = (m[2] ?? '').toLowerCase()[0];
  const scale = unit === 'k' || unit === 't' ? 1e3 : unit === 'm' ? 1e6 : unit === 'b' ? 1e9 : 1;
  const value = Number(scale === 1 ? m[1]!.replace(/[,.]/g, '') : m[1]!.replace(/,/g, ''));
  return Number.isFinite(value) ? { value: Math.round(value * scale), exact: scale === 1 } : null;
}

const unescape = (s: string) => s.replace(/&#064;/g, '@').replace(/&amp;/g, '&').replace(/&#x27;|&#039;/g, "'").replace(/&quot;/g, '"');

export function tiktokProfile(html: string, handle: string) {
  const user = new RegExp(`"uniqueId":"${handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}","nickname":"((?:[^"\\\\]|\\\\.)*)"`, 'i').exec(html);
  if (!user) return null;
  const exact = /"statsV2":\{[^}]*?"followerCount":"(\d+)"[^}]*?"videoCount":"(\d+)"/.exec(html);
  const rounded = /"stats":\{[^}]*?"followerCount":(\d+)[^}]*?"videoCount":(\d+)/.exec(html);
  const [followers, posts] = exact ? [Number(exact[1]), Number(exact[2])] : rounded ? [Number(rounded[1]), Number(rounded[2])] : [null, null];
  return { name: JSON.parse(`"${user[1]}"`) as string, followers, exact: Boolean(exact), posts };
}

export function instagramPreview(html: string) {
  const tag = /<meta property="og:description" content="([^"]*)"/.exec(html)?.[1];
  const m = tag && /^([\d.,]+[KMB]?) Followers, [\d.,]+[KMB]? Following, ([\d.,]+[KMB]?) Posts - See Instagram photos and videos from (.*) \(([^)]*)\)/.exec(unescape(tag));
  if (!m) return null;
  return { followersShown: m[1]!, followers: shownNumber(m[1]!), posts: shownNumber(m[2]!)?.value ?? null, name: m[3]!.trim(), handle: m[4]!.replace(/^@/, '') };
}

/** The count on a channel's About page, which names no other channel's. */
export function youtubeSubscribers(html: string) {
  const shown = /"subscriberCountText":"([\d.,]+[KMB]?) subscribers"/.exec(html)?.[1];
  const count = shown ? shownNumber(shown) : null;
  return count && { shown: shown!, ...count };
}

const json = (s: string) => { try { return JSON.parse(`"${s}"`) as string; } catch { return s; } };

/** What an account's own page says about it: its bio and the addresses it links out to. */
export function profileBio(platform: Platform, html: string, handle = ''): { bio: string; links: string[] } {
  if (platform === 'tiktok') {
    // The page holds other people too; the account's own details follow its handle.
    const at = html.search(new RegExp(`"uniqueId":"${handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'i'));
    const own = at < 0 ? '' : html.slice(at, at + 6000);
    const bio = /"signature":"((?:[^"\\]|\\.)*)"/.exec(own)?.[1];
    const link = /"bioLink":\{"link":"((?:[^"\\]|\\.)*)"/.exec(own)?.[1];
    return { bio: bio ? json(bio) : '', links: link ? [json(link)] : [] };
  }
  if (platform === 'youtube') {
    const bio = /"channelMetadataRenderer":\{"title":"(?:[^"\\]|\\.)*","description":"((?:[^"\\]|\\.)*)"/.exec(html)?.[1];
    const links = [...html.matchAll(/"channelExternalLinkViewModel":\{"title":\{"content":"(?:[^"\\]|\\.)*"\},"link":\{"content":"((?:[^"\\]|\\.)*)"/g)].map((m) => `https://${json(m[1]!).replace(/^https?:\/\//, '')}`);
    return { bio: bio ? json(bio) : '', links: [...new Set(links)] };
  }
  if (platform === 'linkedin') {
    const bio = /<meta name="description" content="[^"]*?followers on LinkedIn\. ([^"]*)"/.exec(html)?.[1] ?? '';
    const site = /"sameAs":"([^"]+)"/.exec(html)?.[1] ?? decodeURIComponent(/about_website" href="[^"]*?redirect\?url=([^&"]+)/.exec(html)?.[1] ?? '');
    return { bio: unescape(bio), links: site ? [site] : [] };
  }
  return { bio: '', links: [] };
}

// Pages whose whole job is listing someone's links. One hop through them finds the website behind a "link in bio".
const LINK_PAGES = /(^|\.)(linktr\.ee|beacons\.ai|linkin\.bio|stan\.store|bio\.site|lnk\.bio|campsite\.bio|solo\.to|hoo\.be|tap\.bio|msha\.ke|taplink\.cc|linkpop\.com|allmylinks\.com|komi\.io|snipfeed\.co|carrd\.co|withkoji\.com|link\.me)$/i;
const hostOf = (address: string) => {
  try { return new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
};

/** The addresses a link-in-bio page lists, other than its own. */
export function linkPageLinks(html: string, pageHost: string): string[] {
  const found = new Set<string>();
  for (const [, raw] of html.replace(/\\u002F/gi, '/').replace(/&amp;/g, '&').matchAll(/(?:href="|"url":")(https?:\/\/[^"\s]+)"/g)) {
    const host = hostOf(raw!);
    if (host && host !== pageHost && !host.endsWith(`.${pageHost}`)) found.add(raw!);
  }
  return [...found].slice(0, 40);
}

/**
 * The first link (or website named in the bio) that leads to one of `sites`: a website matches by its domain,
 * an account address by the account, so a channel that links to the business's Instagram counts too.
 */
export function linkTo(sites: string[], links: string[], bio: string): string {
  const named = [...bio.matchAll(/\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s]*)?/gi)].map((m) => m[0]);
  const account = (address: string) => socialAccounts(/^https?:\/\//i.test(address) ? address : `https://${address}`)[0]?.url.toLowerCase() ?? '';
  for (const site of sites) {
    const want = account(site);
    const host = hostOf(site);
    const hit = [...links, ...named].find((l) => {
      if (want) return account(l) === want;
      const h = hostOf(l);
      return Boolean(host && h && !account(l) && (h === host || h.endsWith(`.${host}`) || host.endsWith(`.${h}`)));
    });
    if (hit) return hit;
  }
  return '';
}

/** When a post was made, from its address alone: TikTok video ids and LinkedIn post ids both hold their time. */
export function postedFromId(address: string): string | null {
  const tiktok = /tiktok\.com\/@[^/]+\/(?:video|photo)\/(\d{15,20})/.exec(address)?.[1];
  const linkedin = /linkedin\.com\/.*?activity[-:](\d{19})/.exec(address)?.[1];
  const ms = tiktok ? Number(BigInt(tiktok) >> 32n) * 1000 : linkedin ? Number(BigInt(linkedin) >> 22n) : NaN;
  // Anything outside the platforms' lifetimes is not one of their ids.
  return ms > Date.UTC(2010, 0) && ms < Date.now() + 86_400_000 ? new Date(ms).toISOString() : null;
}

/** The channel's latest uploads, long and short, newest first, from its public feed. */
export function youtubeFeed(xml: string): Recent[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    url: /<link rel="alternate" href="([^"]+)"/.exec(e!)?.[1] ?? '',
    title: unescape(/<title>([^<]*)<\/title>/.exec(e!)?.[1] ?? ''),
    postedAt: /<published>([^<]+)<\/published>/.exec(e!)?.[1] ? new Date(/<published>([^<]+)<\/published>/.exec(e!)![1]!).toISOString() : null,
    views: /<media:statistics views="(\d+)"/.exec(e!) ? Number(/<media:statistics views="(\d+)"/.exec(e!)![1]) : null,
  })).filter((p) => p.url).sort((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? ''));
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** How often an account posts, from the dated posts read, counted up to today. */
export function activity(posts: Recent[], where: string, today = new Date()) {
  const dated = posts.flatMap((p) => (p.postedAt ? [p.postedAt] : [])).sort();
  if (!dated.length) return { lastPostAt: null, perWeek: null, basis: '' };
  const weeks = Math.max(1, (today.getTime() - Date.parse(dated[0]!)) / (7 * 86_400_000));
  return {
    lastPostAt: dated.at(-1)!,
    perWeek: Math.round((dated.length / weeks) * 10) / 10,
    basis: `${dated.length} posts, ${day(dated[0]!)} to ${day(dated.at(-1)!)}, on their ${where}`,
  };
}

async function page(url: string, agent: string, signal: AbortSignal): Promise<string> {
  try {
    return (await fetchRemote(url, { 'user-agent': agent, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,application/xhtml+xml,application/xml' }, signal)).bytes.toString('utf8');
  } catch (error) {
    if (/\((404|410)\)/.test((error as Error).message)) return '';
    throw error;
  }
}

/** Who an address belongs to: platform and handle, or why it can't be read here. */
export function profileAddress(url: URL): { platform: Platform; handle: string } {
  const platform = platformOf(url);
  const [first = '', second = ''] = url.pathname.split('/').filter(Boolean);
  const handle = platform === 'tiktok' || (platform === 'youtube' && first.startsWith('@')) ? first.replace(/^@/, '')
    : platform === 'youtube' && ['channel', 'c', 'user'].includes(first) ? `${first}/${second}`
      : platform === 'instagram' && !['p', 'reel', 'reels', 'tv', 'stories', 'explore'].includes(first) ? first
        : platform === 'linkedin' && ['company', 'showcase', 'school'].includes(first) && second ? `${first}/${second}` : '';
  if (!handle || handle.endsWith('/')) throw new StoreError('invalid', 'Give the address of an account’s own page, such as https://www.tiktok.com/@name, https://www.youtube.com/@name, https://www.instagram.com/name or https://www.linkedin.com/company/name.');
  return { platform, handle };
}

const videoId = (address: string) => /(?:shorts\/|[?&]v=|youtu\.be\/)([\w-]{11})/.exec(address)?.[1] ?? '';

/** What a video site's list leaves out: YouTube upload dates from the channel's feed, a TikTok follower count from its page. */
export async function fillIn<T extends { audience: number | null; channelId: string; posts: Listed[] }>(url: URL, found: T, signal: AbortSignal): Promise<T> {
  const platform = platformOf(url);
  if (platform === 'youtube' && found.channelId) {
    const id = encodeURIComponent(found.channelId);
    const [xml, about] = await Promise.all([
      page(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, BROWSER, signal).catch(() => ''),
      found.audience === null ? page(`https://www.youtube.com/channel/${id}/about`, BROWSER, signal).catch(() => '') : '',
    ]);
    const when = new Map(youtubeFeed(xml).map((p) => [videoId(p.url), p.postedAt]));
    return { ...found, audience: found.audience ?? youtubeSubscribers(about)?.value ?? null, posts: found.posts.map((p) => (p.postedAt ? p : { ...p, postedAt: when.get(videoId(p.url)) ?? null })) };
  }
  const handle = url.pathname.split('/')[1]?.replace(/^@/, '') ?? '';
  if (platform === 'tiktok' && found.audience === null && handle) {
    const read = tiktokProfile(await page(`https://www.tiktok.com/@${encodeURIComponent(handle)}`, BROWSER, signal).catch(() => ''), handle);
    return { ...found, audience: read?.followers ?? null };
  }
  return found;
}

/**
 * An organisation's public LinkedIn page as plain HTML: its name, follower count and own posts.
 * A post id holds its time (id >> 22 is milliseconds since 1970), so no date text is needed.
 */
export function linkedinPage(html: string, slug: string): { name: string; followers: number | null; posts: Recent[] } | null {
  const name = /<meta property="og:title" content="([^"]*?)(?: \| LinkedIn)?"/.exec(html)?.[1] ?? '';
  // Its own count repeats on every post card; a count shown once belongs to someone it mentions.
  const counts = new Map<string, number>();
  for (const m of html.matchAll(/([\d,]+) followers/g)) counts.set(m[1]!, (counts.get(m[1]!) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const seen = new Set<string>();
  const posts: Recent[] = [];
  for (const m of html.matchAll(/(?:https:\/\/www\.linkedin\.com)?\/posts\/([\w-]+?)_[\w-]*?activity-(\d{19})-[\w-]+/g)) {
    if (m[1]!.toLowerCase() !== slug.toLowerCase() || seen.has(m[2]!)) continue;
    seen.add(m[2]!);
    posts.push({ url: `https://www.linkedin.com${m[0].replace(/^https:\/\/www\.linkedin\.com/, '')}`, title: '', postedAt: new Date(Number(BigInt(m[2]!) >> 22n)).toISOString(), views: null });
  }
  if (!name && top === undefined) return null;
  return { name, followers: top === undefined ? null : Number(top.replace(/,/g, '')), posts: posts.sort((a, b) => b.postedAt!.localeCompare(a.postedAt!)) };
}

type Lister =(url: URL, limit: number, signal: AbortSignal) => Promise<{ account: string; audience: number | null; channelId?: string; posts: Listed[] }>;

/** Reads one account's page. `list` reads its recent posts where the page alone doesn't date them. */
export async function readProfile(url: URL, list: Lister, signal: AbortSignal, today = new Date(), sites: string[] = []): Promise<Profile> {
  const { platform, handle } = profileAddress(url);
  const readAt = today.toISOString();
  const where = PLACE[platform];
  const shell: Profile = { platform, url: url.href, handle, name: '', followers: null, followersShown: '', exact: false, posts: null, lastPostAt: null, perWeek: null, basis: '', recent: [], bio: '', links: [], linksToSite: '', source: '', readAt, missing: [] };
  const done = async (p: Profile): Promise<Profile> => {
    if (p.followers !== null) p.source = `their ${where}, ${day(readAt)}${p.exact ? '' : `, shown as ${p.followersShown}`}`;
    else p.missing.push(`Follower count: their ${where} did not show one.`);
    if (!p.lastPostAt && !p.missing.some((m) => m.startsWith('Post dates'))) p.missing.push(`Post dates: their ${where} did not show when they last posted.`);
    // A link-in-bio page stands between many accounts and their website: read through it once.
    for (const link of p.links.filter((l) => LINK_PAGES.test(hostOf(l))).slice(0, 2)) {
      const listed = linkPageLinks(await page(link, BROWSER, signal).catch(() => ''), hostOf(link));
      p.links = [...new Set([...p.links, ...listed])];
    }
    if (sites.length) p.linksToSite = linkTo(sites, p.links, p.bio);
    return p;
  };
  const notFound = () => { throw new StoreError('not_found', `No ${where} answers at ${url.href}. Check the handle on the brand’s own website.`); };
  const listed = async (target: URL) => {
    try {
      const found = await list(target, 15, signal);
      const recent = found.posts.map(({ url: u, title, postedAt, views }) => ({ url: u, title, postedAt, views }));
      return { recent, audience: found.audience, account: found.account, channelId: found.channelId ?? '' };
    } catch (error) {
      signal.throwIfAborted();
      shell.missing.push(`Post dates: ${(error as Error).message}`);
      return { recent: [], audience: null, account: '', channelId: '' };
    }
  };

  if (platform === 'tiktok') {
    const [html, posts] = await Promise.all([page(`https://www.tiktok.com/@${encodeURIComponent(handle)}`, BROWSER, signal), listed(new URL(`https://www.tiktok.com/@${handle}`))]);
    const read = tiktokProfile(html, handle);
    // TikTok answers every handle; one that doesn't exist says so in the page's data.
    if (!read && (!html || /"webapp\.user-detail":\{"statusCode":[1-9]/.test(html))) notFound();
    if (!read) shell.missing.push('TikTok showed a page without the account’s details.');
    const recent = posts.recent.sort((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? ''));
    return done({ ...shell, ...profileBio('tiktok', html, handle), name: read?.name || posts.account, followers: read?.followers ?? null, followersShown: read?.followers?.toLocaleString('en-US') ?? '', exact: Boolean(read?.exact), posts: read?.posts ?? null, recent: recent.slice(0, 6), ...activity(recent, where, today) });
  }
  if (platform === 'youtube') {
    const posts = await listed(new URL(`https://www.youtube.com/${handle.includes('/') ? handle : `@${handle}`}`));
    if (!posts.channelId) notFound();
    const channel = `https://www.youtube.com/channel/${encodeURIComponent(posts.channelId)}`;
    const [about, xml] = await Promise.all([page(`${channel}/about`, BROWSER, signal), page(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(posts.channelId)}`, BROWSER, signal)]);
    const feed = youtubeFeed(xml);
    if (!feed.length) shell.missing.push('Post dates: the channel’s public feed listed no uploads.');
    const count = youtubeSubscribers(about);
    const shown = count?.shown ?? (posts.audience === null ? '' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 }).format(posts.audience));
    return done({ ...shell, ...profileBio('youtube', about), name: posts.account, followers: count?.value ?? posts.audience, followersShown: shown, exact: Boolean(count?.exact), recent: feed.slice(0, 6), ...activity(feed, 'YouTube feed (latest 15 uploads)', today) });
  }
  if (platform === 'instagram') {
    const html = await page(`https://www.instagram.com/${encodeURIComponent(handle)}/`, PREVIEW, signal);
    const read = instagramPreview(html);
    if (!read) notFound();
    shell.missing.push('Post dates: Instagram shows them only to signed-in visitors. Read one of their recent posts with capture_url to see its date, or check how recently they post on another platform.');
    shell.missing.push('Bio and links: Instagram shows them only to signed-in visitors.');
    return done({ ...shell, name: read!.name, handle: read!.handle || handle, followers: read!.followers?.value ?? null, followersShown: read!.followersShown, exact: Boolean(read!.followers?.exact), posts: read!.posts });
  }
  if (platform === 'linkedin') {
    const [posts, html] = await Promise.all([listed(url), page(`https://www.linkedin.com/${handle}`, BROWSER, signal).catch(() => '')]);
    Object.assign(shell, profileBio('linkedin', html));
    if (!posts.recent.length) {
      // The studio's window can meet a sign-in wall where the plain public page still answers.
      const read = linkedinPage(html, handle.split('/')[1]!);
      if (read && (read.followers !== null || read.posts.length)) {
        shell.missing = shell.missing.filter((m) => !m.startsWith('Post dates'));
        return done({ ...shell, name: read.name, followers: read.followers, followersShown: read.followers?.toLocaleString('en-US') ?? '', exact: read.followers !== null, recent: read.posts.slice(0, 6), ...activity(read.posts, where, today) });
      }
    }
    if (!posts.account && !posts.recent.length) return done(shell);
    return done({ ...shell, name: posts.account, followers: posts.audience, followersShown: posts.audience?.toLocaleString('en-US') ?? '', exact: posts.audience !== null, recent: posts.recent.slice(0, 6), ...activity(posts.recent, where, today) });
  }
  throw new StoreError('invalid', `${where === 'page' ? 'That site' : `An ${where}`} can’t be read without signing in. Use a TikTok, YouTube, Instagram or LinkedIn page for this account.`);
}

const SOCIAL = /https?:\/\/(?:www\.|m\.)?(?:instagram\.com|tiktok\.com|youtube\.com|linkedin\.com|x\.com|twitter\.com|facebook\.com|threads\.(?:net|com)|pinterest\.com)\/[^\s"'<>\\)]+/gi;
// Paths on those sites that are a post, a share button or a page of the site itself, never an account.
const NOT_AN_ACCOUNT = /^\/(?:p|reel|reels|tv|stories|explore|accounts|about|legal|privacy|terms|help|share|sharer|sharer\.php|dialog|intent|home|i|hashtag|search|watch|embed|shorts|playlist|results|feed|tr|plugins|pin|login|signup|policies|business|ads|developers|legal|music|tag|discover)(?:[/?#.]|$)/i;

/** The accounts a page links to, one address each: profiles only, not posts or share buttons. */
export function socialAccounts(text: string): Array<{ platform: string; url: string }> {
  const found = new Map<string, { platform: string; url: string }>();
  for (const [raw] of text.replace(/\\\//g, '/').replace(/&amp;/g, '&').matchAll(SOCIAL)) {
    let url: URL;
    try { url = new URL(raw); } catch { continue; }
    const host = url.hostname.replace(/^(www|m)\./, '').replace('twitter.com', 'x.com').replace('threads.com', 'threads.net');
    const parts = url.pathname.split('/').filter(Boolean);
    if (!parts.length || NOT_AN_ACCOUNT.test(url.pathname)) continue;
    const keep = host === 'youtube.com' ? (parts[0]!.startsWith('@') ? 1 : ['channel', 'c', 'user'].includes(parts[0]!) && parts[1] ? 2 : 0)
      : host === 'linkedin.com' ? (['company', 'showcase', 'school', 'in'].includes(parts[0]!) && parts[1] ? 2 : 0)
        : host === 'tiktok.com' || host === 'threads.net' ? (parts[0]!.startsWith('@') ? 1 : 0)
          : host === 'facebook.com' && parts[0] === 'profile.php' ? 0 : 1;
    if (!keep) continue;
    const path = parts.slice(0, keep).join('/');
    const address = `https://www.${host}/${path}`;
    const platform = host.split('.')[0]!;
    if (!found.has(address.toLowerCase())) found.set(address.toLowerCase(), { platform, url: address });
  }
  return [...found.values()];
}

/** The accounts a business's own website links to: from the page as sent, else as the browser draws it. */
export async function siteAccounts(url: URL, read: (url: URL, signal: AbortSignal) => Promise<PageRead>, signal: AbortSignal) {
  let html = '';
  try {
    html = (await fetchRemote(url.href, { 'user-agent': BROWSER, accept: 'text/html' }, signal)).bytes.toString('utf8');
  } catch {
    // Some sites turn plain requests away; the browser is tried next.
  }
  const sent = socialAccounts(html);
  if (sent.length) return { site: url.href, accounts: sent, readFrom: 'the page as the site sent it' };
  const page = await read(url, signal);
  if (page.problem) throw new StoreError('invalid', page.problem);
  return { site: url.href, accounts: socialAccounts(page.links.join(' ')), readFrom: 'the page as a browser shows it' };
}
