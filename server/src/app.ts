// Puts the studio together: storage, actions, tools for agents and the web server.
import type { Snapshot } from '@studio/shared/protocol';

import { loadConfig, type Config } from './config.ts';
import { Hub } from './http/hub.ts';
import { createHttpServer } from './http/server.ts';
import { Tokens } from './mcp/tokens.ts';
import { Media } from './media/media.ts';
import { coreOps } from './ops/core.ts';
import { Registry, type Services } from './ops/registry.ts';
import { Store } from './store/store.ts';

export type Studio = Awaited<ReturnType<typeof createStudio>>;

export async function createStudio(overrides: { home?: string; port?: number } = {}) {
  const config: Config = loadConfig(overrides);
  const store = new Store(config.database);
  const media = new Media(store, config.mediaDir);
  const hub = new Hub();
  const tokens = new Tokens(config.agentToken);
  const services: Services = { config, store, media };
  const registry = new Registry().add(...coreOps);

  store.onCommit(({ seq, actor, changes, summary }) => hub.publish({ type: 'changes', seq, actor, changes, summary }));
  media.onAdd((info) => hub.publish({ type: 'media', media: info }));

  const snapshot = (): Snapshot => ({ seq: store.seq(), docs: store.all(), media: media.list(), providers: [], activity: hub.activity() });

  const routes = new Map<string, (body: any) => unknown>();
  const web = createHttpServer({ config, services, registry, tokens, hub, snapshot, routes });

  return {
    config, store, media, hub, tokens, registry, services, routes,
    listen: web.listen,
    port: web.port,
    async close() {
      await web.close();
      store.close();
    },
  };
}
