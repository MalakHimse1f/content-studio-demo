// Words the app uses for stored values, so the screens and the agents say the same thing.
import type { Data, Kind } from './domain.ts';

export const PLATFORM_LABEL: Record<Data<'concept'>['platform'], string> = {
  instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X', facebook: 'Facebook', blog: 'Blog', newsletter: 'Newsletter',
};

/** What an audience on each platform is counted in. */
export const PLATFORM_UNIT: Record<Data<'concept'>['platform'], string> = {
  instagram: 'followers', tiktok: 'followers', youtube: 'subscribers', linkedin: 'followers', x: 'followers', facebook: 'followers', blog: 'visits a month', newsletter: 'subscribers',
};

/** Names of the tools agents read with, which mean nothing to the person. */
export const TOOL_NAMES = /\b(account_scan|capture_\w+|videos_search|web_?search|web_?fetch)\b/i;

export const FORMAT_LABEL: Record<Data<'concept'>['format'], string> = {
  image_post: 'Image post', carousel: 'Carousel', meme: 'Meme', short_video: 'Short video', ugc_video: 'UGC video',
  brand_video: 'Brand video', motion_graphic: 'Motion graphic', long_video: 'Long video', text_post: 'Text post',
  blog_post: 'Blog post', newsletter: 'Newsletter', story: 'Story', ad: 'Ad', tandem: 'Tandem posts', campaign: 'Campaign',
};

export const VIDEO_FORMATS: ReadonlyArray<Data<'concept'>['format']> = ['short_video', 'ugc_video', 'brand_video', 'motion_graphic', 'long_video'];
export const isVideoFormat = (f: Data<'concept'>['format']) => VIDEO_FORMATS.includes(f);

export const STAGE_LABEL: Record<Data<'project'>['stage'], string> = { todo: 'To develop', board: 'Board', draft: 'Draft', media: 'Media', done: 'Approved' };

export const RECORD_LABEL: Record<Data<'project'>['record'], string> = {
  not_sent: 'Not sent', in_review: 'In review', sent: 'Sent', changes_requested: 'Changes requested',
  approved: 'Approved', rejected: 'Rejected', posted: 'Posted', archived: 'Archived',
};

export const LIBRARY_LABEL: Record<Data<'libraryItem'>['kind'], string> = {
  character: 'Character sheet', product: 'Product sheet', environment: 'Environment sheet', brand_kit: 'Brand kit',
  guidelines: 'Guidelines', voice: 'Voice', saved_post: 'Saved post', style: 'Campaign style', reference: 'Reference',
};

export const KIND_LABEL: Partial<Record<Kind, string>> = {
  concept: 'idea', campaign: 'campaign', project: 'piece', draft: 'draft', version: 'version', boardItem: 'board', connector: 'board', comment: 'comment',
  note: 'note', playbook: 'playbook', libraryItem: 'library', slot: 'schedule', capture: 'research', estimate: 'estimate', charge: 'paid request',
};

/** A connected service as people know it: "mcp__claude_ai_Paid_Art" reads as "Paid Art". */
export const serviceName = (raw: string) => raw.replace(/^mcp__/, '').replace(/__.*$/, '').replace(/^(claude_ai|claude\.ai|plugin)[_ ]/i, '').replace(/[_-]+/g, ' ').trim() || raw;
