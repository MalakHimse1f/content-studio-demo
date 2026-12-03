import type { ProviderInfo } from '@studio/shared/protocol';

export const EFFORT: Record<string, string> = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' };
export const effortName = (effort: string) => EFFORT[effort] ?? effort;
export const modelName = (provider: ProviderInfo | undefined, model: string) => provider?.models.find((m) => m.id === model)?.label ?? model;
export const STATE: Record<ProviderInfo['state'], string> = { checking: 'Checking…', ready: 'Ready', sign_in: 'Needs sign-in', missing: 'Not installed', error: 'Not working' };

export type Choice = { provider: ProviderInfo['id'] | ''; model: string; effort: string };

/** The model and effort an agent should start with: what was last used, else its own default. */
export function choiceFor(provider: ProviderInfo | undefined, saved?: { model: string; effort: string }): Choice {
  if (!provider) return { provider: '', model: '', effort: '' };
  const model = provider.models.find((m) => m.id === saved?.model) ?? provider.models.find((m) => m.id === provider.defaultModel) ?? provider.models[0];
  const effort = saved?.effort && model?.efforts.includes(saved.effort) ? saved.effort : model?.efforts.includes('medium') ? 'medium' : model?.defaultEffort ?? '';
  return { provider: provider.id, model: model?.id ?? saved?.model ?? '', effort };
}
