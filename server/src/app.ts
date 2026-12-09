// Puts the studio together: storage, actions, tools for agents, the agents themselves and the web server.
import type { Doc } from '@studio/shared/domain';
import type { Snapshot } from '@studio/shared/protocol';

import { antigravityDriver } from './agents/acp.ts';
import { claudeDriver } from './agents/claude.ts';
import { codexDriver } from './agents/codex.ts';
import { AgentManager } from './agents/manager.ts';
import type { AgentDriver } from './agents/types.ts';
import { Backup } from './backup/backup.ts';
import { loadConfig, type Config } from './config.ts';
import { Hub } from './http/hub.ts';
import { createHttpServer } from './http/server.ts';
import { Tokens } from './mcp/tokens.ts';
import { Making } from './media/making.ts';
import { Media } from './media/media.ts';
import type { Renderer } from './media/render.ts';
import type { Browsing } from './research/browser.ts';
import { Research } from './research/capture.ts';
import { agentOps } from './ops/agents.ts';
import { attachFeedback, feedbackOps } from './ops/feedback.ts';
import { attachSetup, setupOps } from './ops/setup.ts';
import { attachModes, keepSaved, modeOps } from './ops/modes.ts';
import { backupOps } from './ops/backup.ts';
import { coreOps } from './ops/core.ts';
import { formatOps } from './ops/formats.ts';
import { contentFormatOps, formatsArrived } from './ops/contentFormats.ts';
import { castOps } from './ops/cast.ts';
import { ideaOps } from './ops/ideas.ts';
import { brandOps } from './ops/brand.ts';
import { campaignOps } from './ops/campaigns.ts';
import { libraryOps } from './ops/library.ts';
import { playbookOps } from './ops/playbooks.ts';
import { skillOps } from './ops/skills.ts';
import { workflowOps, workflowRunOps } from './ops/workflows.ts';
import { researchOps } from './ops/research.ts';
import { productionOps } from './ops/production.ts';
import { reviewOps } from './ops/review.ts';
import { runOps } from './ops/runs.ts';
import { scheduleOps } from './ops/schedule.ts';
import { screenOps } from './ops/screen.ts';
import { studioOps } from './ops/studio.ts';
import { suggestionOps } from './ops/suggest.ts';
import { versionOps } from './ops/versions.ts';
import { Registry, type Services } from './ops/registry.ts';
import { Store } from './store/store.ts';
import { reconcileRuns, Runner } from './workflows/runner.ts';

export type Studio = Awaited<ReturnType<typeof createStudio>>;

/** STUDIO_AGENTS names the agents this studio may use (say `codex`), for a machine where only some should ever run. Unset, all of them. */
function agentsAllowed(all: AgentDriver[]): AgentDriver[] {
  const named = (process.env.STUDIO_AGENTS ?? '').split(',').map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (!named.length) return all;
  const kept = all.filter((d) => named.includes(d.id));
  if (!kept.length) throw new Error(`STUDIO_AGENTS names no agent the studio knows (${all.map((d) => d.id).join(', ')}).`);
  return kept;
}

export async function createStudio(overrides: { home?: string; port?: number; drivers?: AgentDriver[]; browsing?: Browsing; renderer?: Renderer; nameNotes?: boolean } = {}) {
  const config: Config = loadConfig(overrides);
  const store = new Store(config.database);
  const media = new Media(store, config.mediaDir);
  const hub = new Hub();
  const tokens = new Tokens(config.agentToken);
  const registry = new Registry().add(...coreOps, ...agentOps, ...researchOps, ...ideaOps, ...campaignOps, ...formatOps, ...contentFormatOps, ...castOps, ...libraryOps, ...playbookOps, ...skillOps, ...workflowOps, ...workflowRunOps, ...setupOps, ...feedbackOps, ...modeOps, ...brandOps, ...runOps, ...studioOps, ...productionOps, ...versionOps, ...screenOps, ...scheduleOps, ...reviewOps, ...backupOps);
  registry.add(...suggestionOps(registry));
  let port = () => config.port;
  // Steps left running when the studio closed are settled before the agents tidy their threads up.
  reconcileRuns(store);
  const agents = new AgentManager({
    config, store, media, hub, tokens, registry,
    drivers: overrides.drivers ?? agentsAllowed([claudeDriver, codexDriver, antigravityDriver]),
    url: () => `http://127.0.0.1:${port()}`,
  });
  const research = new Research({ config, store, media, browsing: overrides.browsing });
  const making = new Making({ config, store, media, renderer: overrides.renderer });
  const backup = new Backup(store, media, config.home, () => agents.busy() || research.busy() || making.busy());
  const runner = new Runner({ registry, services: () => services });
  const services: Services = { config, store, media, agents, research, making, backup, runner };
  runner.attach();
  const offFeedback = attachFeedback({ store, agents, runner });
  const offSetup = attachSetup({ store, runner });
  const offModes = attachModes({ store, runner, registry });
  // Formats arrived: every piece and idea a brand already has gets its format, once, written down and undoable.
  try { formatsArrived(store); } catch (error) { console.error('[formats]', error); }
  try { keepSaved(store); } catch (error) { console.error('[modes]', error); }

  // Knowledge belongs to one brand. Notes once shared by every brand are dropped, through the usual remove so their history stays.
  const shared = store.list('note').filter((n) => n.workspaceId === null);
  if (shared.length) store.write({ type: 'system' }, 'Dropped notes shared by every brand', (w) => { for (const n of shared) w.remove(n.id); });

  store.onCommit(({ seq, actor, changes, summary }) => hub.publish({ type: 'changes', seq, actor, changes, summary }));
  media.onAdd((info) => hub.publish({ type: 'media', media: info }));
  // Notes the person types have a tick box for their title. Those an agent writes, or the studio writes
  // from something the person did (they say where from), are named on their own.
  if (overrides.nameNotes) store.onCommit(({ actor, changes }) => {
    if (actor.type === 'system') return;
    agents.nameSoon(changes.flatMap((c) => (c.type === 'put' && c.doc.kind === 'note' && (actor.type !== 'user' || (c.doc as Doc<'note'>).data.source) ? [c.doc.id] : [])));
  });

  const snapshot = (): Snapshot => ({ seq: store.seq(), docs: agents.overlay(store.all()), media: media.list(), providers: agents.providers(), prefs: agents.prefs(), activity: hub.activity(), outside: hub.outside() });

  const routes = new Map<string, (body: any) => unknown>();
  const web = createHttpServer({ config, services, registry, tokens, hub, snapshot, routes });
  port = web.port;

  return {
    config, store, media, hub, tokens, registry, services, agents, research, runner, routes,
    async listen(): Promise<number> {
      const listening = await web.listen();
      void agents.probe();
      backup.start();
      runner.resume();
      return listening;
    },
    port: web.port,
    async close() {
      runner.close();
      offFeedback();
      offSetup();
      offModes();
      await agents.close();
      await research.close();
      await making.close();
      await web.close();
      await backup.close();
      store.close();
    },
  };
}
