// What a complete sheet shows, so a missing view is visible instead of forgotten.
import type { Data } from './domain.ts';

export type SheetKind = 'character' | 'product' | 'environment' | 'brand_kit' | 'reference';

export const SHEETS: Array<{ kind: SheetKind; one: string; many: string; views: string[]; hint: string }> = [
  { kind: 'character', one: 'character', many: 'Characters', views: ['Front', 'Three-quarter', 'Profile', 'Full body'], hint: 'Anyone who appears more than once' },
  { kind: 'product', one: 'product', many: 'Products', views: ['Front', 'Side', 'Top', 'In hand', 'Label close-up'], hint: 'Anything that must look exactly right' },
  { kind: 'environment', one: 'place', many: 'Places', views: ['Wide', 'Other side', 'Detail'], hint: 'Rooms and spots you return to' },
  { kind: 'brand_kit', one: 'brand kit', many: 'Brand kit', views: ['Logo', 'Image style'], hint: 'Logo, colours, type and the look of your pictures' },
  { kind: 'reference', one: 'reference', many: 'References', views: [], hint: 'Pictures that show a mood or a light you want' },
];

export const sheetOf = (kind: Data<'libraryItem'>['kind']) => SHEETS.find((s) => s.kind === kind) ?? SHEETS.at(-1)!;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const pictureFor = (item: Data<'libraryItem'>, view: string) => item.media.find((m) => same(m.view, view))?.media ?? null;
export const missingViews = (item: Data<'libraryItem'>) => sheetOf(item.kind).views.filter((view) => !pictureFor(item, view));
