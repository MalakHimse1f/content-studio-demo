// The studio's actions, served to agents over MCP (streamable HTTP). Used by the in-app agents
// and by any agent the user connects from outside.
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import { viewable } from '../media/viewable.ts';
import type { Registry, Services, WithImages } from '../ops/registry.ts';
import { StoreError } from '../store/store.ts';
import type { Caller } from './tokens.ts';
import { instructionsFor } from './instructions.ts';

export function buildMcpServer(registry: Registry, services: Services, caller: () => Caller, onCall?: (tool: string, caller: Caller) => void): McpServer {
  const brand = caller().workspaceId;
  const server = new McpServer({ name: 'content-studio', version: '0.1.0' }, { instructions: instructionsFor(services.store.list('playbook', brand), brand) });
  for (const op of registry.forAgents()) {
    server.registerTool(
      op.name,
      { title: op.title, description: op.description, inputSchema: op.input, annotations: { readOnlyHint: op.readOnly ?? false } },
      async (args: unknown) => {
        const who = caller();
        onCall?.(op.name, who);
        try {
          const result = await registry.call(op.name, args, { ...services, ...who });
          const images = (result as WithImages | null)?.images;
          const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = [
            { type: 'text', text: JSON.stringify(result ?? { ok: true }) },
          ];
          for (const media of Array.isArray(images) ? images.slice(0, 8) : []) {
            const picture = await viewable(services.media, media);
            if (picture) content.push({ type: 'image', data: (await fs.promises.readFile(picture.file)).toString('base64'), mimeType: picture.mime });
          }
          return { content };
        } catch (error) {
          const expected = error instanceof StoreError;
          if (expected) console.log(`[tool ${op.name}] refused: ${(error as Error).message.slice(0, 300)}`);
          else console.error(`[tool ${op.name}]`, error);
          return { content: [{ type: 'text' as const, text: expected ? (error as Error).message : `${op.name} failed: ${(error as Error).message}` }], isError: true };
        }
      },
    );
  }
  return server;
}

export async function handleMcp(request: IncomingMessage, response: ServerResponse, server: McpServer, body: unknown): Promise<void> {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  response.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(request, response, body);
}
