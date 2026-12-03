// How much real evidence stands behind an idea.
import type { Data } from '@studio/shared/domain';

export const STRENGTH: Record<Data<'concept'>['strength'], string> = { strong: 'Strong evidence', promising: 'Promising', thin: 'Thin evidence' };
