// Things a button asks an agent to do, so the same request reads the same wherever the button is.
import type { Doc } from '@studio/shared/domain';
import type { Playbook } from '@studio/shared/playbooks';
import { missingViews, sheetOf } from '@studio/shared/sheets';
import { STUDY_WORDS } from '@studio/shared/study';

export function readSite(workspace: Doc<'workspace'>) {
  const site = workspace.data.website.trim();
  if (!site) return null;
  const host = site.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]!;
  return {
    label: `Read ${host}`,
    text: `Read ${site}. Save the facts we must always get right about ${workspace.data.name} to notes (topic "facts"), one fact per note, in plain words, starting with one that says what they do and for whom. They will wait for the person to check them. Say shortly what you could not find.`,
  };
}

export const draftPlan = (workspace: Doc<'workspace'>) => ({
  label: 'Draft the strategy',
  text: `Draft strategy v1 for ${workspace.data.name}. Read workspace_overview, the team notes, concepts_list and peer_list. Where competitors haven't been studied, scan two or three of the most relevant accounts (account_scan) and read their best posts (capture_url) first. Save it with strategy_draft: one goal, three or four pillars with shares adding to 100, a cadence each account can keep up, with the reason for each line, and each account's role. If no accounts are listed, add them with account_save only from what the website or I have stated. Use no number you didn't read or that I didn't give. Finish with two sentences on what I should check before locking it.`,
});

export const changePlan = (workspace: Doc<'workspace'>, wanted: string) => ({
  label: `Change the strategy: ${wanted}`,
  text: `I want this changed in the strategy for ${workspace.data.name}: ${wanted}\nRead strategy_get and the team notes, check what you need against real posts, then put the smallest change that does it in front of me with strategy_propose, each change with its reason. If you think it is a mistake, say why in one sentence and still propose it.`,
});

export const recheckIdeas = (version: number, count: number) => ({
  label: `Check ${count === 1 ? 'the waiting idea' : `the ${count} waiting ideas`} against v${version}`,
  text: `Strategy v${version} was just applied. Read it with strategy_get, then go through the ideas still waiting for a decision (concepts_list, status new). Where one fits less well now, or better, revise its strength and risks with concept_save and say why in its risks. Don't decide any of them. Finish with one sentence on which fit best.`,
});

export const findAccounts = (workspace: Doc<'workspace'>) => {
  const site = workspace.data.website.trim();
  return site ? { label: 'Find them from the website', text: `Look through ${site} for the social accounts ${workspace.data.name} posts from, and add them with account_save: only handles the site itself links to, with follower counts only where you read them (say where in source). Say shortly what you could not find.` } : null;
};

export const findCompetitors = (workspace: Doc<'workspace'>) => ({
  label: 'Find competitors',
  text: `Find three real competitors of ${workspace.data.name} that post content, and save them with peer_save (kind competitor).
1. Know the business first: workspace_overview, the facts notes, strategy_get and its accounts. Work out what it sells, to whom and where. Anything that says what it sells is enough to go on: the name, the about line, a fact, the strategy or an account. If it sells locally and no place is given, compare it with similar small businesses elsewhere and say the place is missing. Only when nothing says what it sells (a bare name and a placeholder website such as example.com), save nothing and ask me in one sentence what it sells and to whom, or for its real website.
2. Search the web at least three different ways, such as "alternatives to <brand>", "<brand> vs", "best <product> for <buyer>", "<product> near <place>" for a local business, and "brands like <a good candidate>". Keep businesses whose main trade is selling the same kind of thing to the same buyers. Leave out marketplaces, publishers, review sites and creators: a channel whose main product is its videos is a creator, even if it sells merch.
3. Check each candidate before you keep it: list the accounts its own website links to with site_accounts, then open them with profile_stats. If none of those shows recent posts (Instagram hides its dates), look for the business by name on TikTok, YouTube or LinkedIn, and open what you find with profile_stats, passing site (its website and the accounts it links to); it is theirs only if linksToSite comes back. Keep the candidate if one of its accounts exists and posted in the last 30 days, and use that one; a business quiet on one platform is often active on another, LinkedIn included. If none did, try the next candidate. Stop looking once three pass.
4. Scan the account (account_scan) and read its strongest post from the last 60 days (capture_url): the one furthest above what is usual for them. Check its date before you pick it. Reading it with capture_url is enough here.
5. Save each with url (the account page), handle, platform, follower count with audienceFrom and posting rate with basis exactly as profile_stats gave them, a one-line summary of their approach, what works for them, fit (what they sell to whom, and how that competes), and the captureIds.
Use no number you didn't read. If fewer than three pass, save the ones that do and say what stopped the rest. Finish with one sentence on the gap they leave.`,
});

export const findCreators = (workspace: Doc<'workspace'>) => ({
  label: 'Find creators',
  text: `Find three independent creators whose audience overlaps with ${workspace.data.name}'s and whose work is worth borrowing structure from. Scan each (account_scan), read one strong post (capture_url) and save it with peer_save (kind creator): handle, platform, follower count as read with where it came from, their style, why their audience fits, and the captureIds. Say shortly what you could not check.`,
});

export const readPeer = (peer: Doc<'peer'>) => ({
  label: `Read ${peer.data.name}’s latest posts`,
  text: `Study ${peer.data.name} (peer ${peer.id}): scan the account (account_scan), read its two strongest recent posts (capture_url, capture_frames, capture_analyze), and update it with peer_save: what works for them, a one-line summary, posting rate and follower count only as read, and the captureIds. Finish with the one thing worth learning from them.`,
});

export const learnVoice = (account: Doc<'account'>) => ({
  label: account.data.type === 'person' ? 'Learn their voice from their posts' : 'Learn the voice from its posts',
  text: `Learn how ${account.data.name} (account ${account.id}) really writes. First read the posts marked as their own writing (captures_list shows ownWritingOf ${account.id}; open each with capture_get). Then read more of their recent posts where you can: account_scan for a YouTube, TikTok or LinkedIn company page; for a person on LinkedIn, find their public post addresses with your own web search and read each with capture_url, then mark the ones they wrote with capture_own. Write how ${account.data.type === 'person' ? 'they sound' : 'it sounds'} in a few specific sentences into the account's voice with account_save: how they open, how long their lines and posts run, the words they reach for, what they never do, quoting only lines you read. Save any rule that should hold with note_save (voiceKind, accountId ${account.id}). If you can't read enough of their own writing, say so and change nothing.`,
});

export const checkNumbers = (account: Doc<'account'>) => ({
  label: 'Check follower counts',
  text: `Look up the current follower counts for ${account.data.name} (account ${account.id}) on each platform listed and update them with account_save, saying in source where and when each was read. Leave any you can't read as they are and say which.`,
});

export const learnFormat = (workspace: Doc<'workspace'>) => ({
  label: 'Learn a format',
  text: `Learn one repeatable format that is working for businesses or creators like ${workspace.data.name}. Find at least three posts that share a shape, from at least two accounts, each far above what is usual for its account, and one ordinary post from one of those accounts to compare. Read each with capture_url, study it with capture_frames and save a breakdown with capture_analyze. Then save the format with recipe_save: the posts that worked in captureIds, the ordinary one in contrastIds. Finish with one sentence on when to use it.`,
});

export const findSources = (workspace: Doc<'workspace'>) => ({
  label: 'Find posts worth learning from',
  text: `Find four recent posts that are working unusually well for businesses or creators like ${workspace.data.name}. Prefer posts far above what is usual for their account. Read each with capture_url, look at its frames, and save a breakdown with capture_analyze. Finish with the one pattern they share, in two sentences.`,
});

export const breakDown = (source: Doc<'capture'>) => ({
  label: 'Break this one down',
  text: `Study source ${source.id}. Read it with capture_get and look at it with capture_frames (look at more moments with \`at\` if the opening or a transition is unclear; for a video, also show: "movement" and show: "sound", and use its \`movement\` and \`sound\` measurements for camera, pacing and sound). Save your reading with capture_analyze: the hook, the beats with times, framing, light, sound, pacing, on-screen text, what commenters keep saying, and why it works. Then say in two sentences what is worth borrowing.`,
});

export const makeViews = (item: Doc<'libraryItem'>, canDraw: boolean) => {
  const missing = missingViews(item.data).join(', ');
  const open = `Open sheet ${item.id} with library_get, look at its pictures with media_view, and read the playbooks "sheets" and "images".`;
  return canDraw
    ? { label: item.data.media.length ? 'Make the missing views' : 'Make the first views', text: `${open} Make these missing views: ${missing}. Use your own image tool with the existing pictures as references; if it would cost money, propose an estimate first. Bring each result in with media_import, compare it with the others, and add it with library_picture under its view name only if it is clearly the same ${sheetOf(item.data.kind).one}. Say shortly which you added and which you couldn't make.` }
    : { label: item.data.media.length ? 'Make the missing views' : 'Make the first views', text: `${open} Missing views: ${missing}. If an image tool is connected here, propose an estimate and, once I approve it, make them, bring each in with media_import and add the ones that clearly match with library_picture. If none is connected, write the exact image prompt for each, following those playbooks and repeating the sheet's promptText, in your reply under its view name, ready to paste.` };
};

export const describeSheet = (item: Doc<'libraryItem'>) => ({
  label: 'Write its prompt words',
  text: `Open sheet ${item.id} with library_get and look at its pictures with media_view. Following the "sheets" playbook, write promptText, a short description and only the details you can actually see, with library_save. Say what you need from me, such as real dimensions.`,
});

export const checkSheet = (item: Doc<'libraryItem'>) => ({
  label: 'Check the views match',
  text: `Look at every picture on sheet ${item.id} side by side (library_get, media_view). Say in at most three sentences whether they are clearly the same ${sheetOf(item.data.kind).one}, and name any view that drifts and why. Change nothing.`,
});

export function sheetsFromSite(workspace: Doc<'workspace'>) {
  const site = workspace.data.website.trim();
  if (!site) return null;
  return {
    label: 'Start sheets from the website',
    text: `Look through ${site} for the products, and any recurring people or places, that content about ${workspace.data.name} would show. Make up to three sheets with library_save, bring in real photos from the site with media_import and add them with library_picture, and record only what the site states. Say shortly what is missing.`,
  };
}

export const tryPlaybook = (workspace: Doc<'workspace'>, book: Playbook) => ({
  label: 'Preview a sample prompt',
  text: `Read the playbook "${book.key}" (playbook_get) and look in the Library. Write the exact prompt, or the exact words for a writing playbook, that you would use for one sample piece for ${workspace.data.name}. Put it in your reply, then name in one line the two rules that shaped it most. Generate nothing and save nothing.`,
});

/** Has an agent study an example (links, pictures, video) and craft a style of a type from it. CS-021 tunes the wording. */
export const styleFromExample = (workspace: Doc<'workspace'>, ask: { links: string[]; files: number; type: string; typeName: string; note: string; brandOnly: boolean }) => ({
  label: `Make a style from ${ask.links.length + ask.files === 1 ? 'an example' : 'these examples'}${ask.type ? `: ${ask.typeName}` : ''}`,
  text: [
    `Study ${[...ask.links, ask.files ? `the ${ask.files === 1 ? 'file' : `${ask.files} files`} attached` : ''].filter(Boolean).join(' and ')} and craft a new style from it, so another agent could make something like it for ${workspace.data.name}.`,
    'Read a link with capture_url and look at it with capture_frames (movement and sound for a video). Look at an attached picture or video with media_view.',
    STUDY_WORDS,
    ask.type ? `It is a style of ${ask.type} (${ask.typeName}).` : 'Pick the type from playbooks_list that it fits best, or name a new one if none does.',
    'Read the styles of that type first (playbook_get), then save one with playbook_save: a new key, the type, a title that says how it differs, what it covers, and a body that covers the shape beat by beat, pacing, framing, light, sound and words.',
    ask.brandOnly ? `It is for ${workspace.data.name} only (scope "workspace").` : 'It is for every brand.',
    ask.note ? `What they want from it: ${ask.note}` : '',
    'Then say in two sentences what it captured and what you could not read.',
  ].filter(Boolean).join(' '),
});
