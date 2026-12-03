// Words the app uses for stored values, so the screens and the agents say the same thing.
import type { Data, Kind } from './domain.ts';

export const PLATFORM_LABEL: Record<Data<'concept'>['platform'], string> = {
  instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', x: 'X', facebook: 'Facebook', blog: 'Blog', newsletter: 'Newsletter',
};

export const FORMAT_LABEL: Record<Data<'concept'>['format'], string> = {
  image_post: 'Image post', carousel: 'Carousel', meme: 'Meme', short_video: 'Short video', ugc_video: 'UGC video',
  brand_video: 'Brand video', motion_graphic: 'Motion graphic', long_video: 'Long video', text_post: 'Text post',
  blog_post: 'Blog post', newsletter: 'Newsletter', story: 'Story', ad: 'Ad', tandem: 'Tandem posts', campaign: 'Campaign',
};

export const VIDEO_FORMATS: ReadonlyArray<Data<'concept'>['format']> = ['short_video', 'ugc_video', 'brand_video', 'motion_graphic', 'long_video'];
export const isVideoFormat = (f: Data<'concept'>['format']) => VIDEO_FORMATS.includes(f);

export const STAGE_LABEL: Record<Data<'project'>['stage'], string> = { todo: 'To develop', board: 'Board', draft: 'Draft', media: 'Media', done: 'Done' };

export const RECORD_LABEL: Record<Data<'project'>['record'], string> = {
  not_sent: 'Not sent', in_review: 'In review', sent: 'Sent', changes_requested: 'Changes requested',
  approved: 'Approved', rejected: 'Rejected', posted: 'Posted', archived: 'Archived',
};

export const LIBRARY_LABEL: Record<Data<'libraryItem'>['kind'], string> = {
  character: 'Character sheet', product: 'Product sheet', environment: 'Environment sheet', brand_kit: 'Brand kit',
  guidelines: 'Guidelines', voice: 'Voice', saved_post: 'Saved post', style: 'Campaign style', reference: 'Reference',
};

export const KIND_LABEL: Partial<Record<Kind, string>> = {
  concept: 'idea', project: 'piece', draft: 'draft', version: 'version', boardItem: 'board', connector: 'board', comment: 'comment',
  note: 'note', playbook: 'playbook', libraryItem: 'library', slot: 'schedule', capture: 'research', estimate: 'estimate',
};
