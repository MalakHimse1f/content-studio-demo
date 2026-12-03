// Who is calling the agent tools. Each agent session the app runs gets its own key; outside agents share one.
import { randomBytes, timingSafeEqual } from 'node:crypto';

import type { Actor } from '@studio/shared/protocol';

export type Caller = { actor: Actor; workspaceId: string | null; threadId: string | null };

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class Tokens {
  #sessions = new Map<string, () => Caller>();
  readonly outside: string;

  constructor(outside: string) {
    this.outside = outside;
  }

  issue(caller: () => Caller): { token: string; revoke: () => void } {
    const token = randomBytes(24).toString('hex');
    this.#sessions.set(token, caller);
    return { token, revoke: () => void this.#sessions.delete(token) };
  }

  resolve(token: string, outsideName: string, workspaceId: string | null): Caller | null {
    const session = this.#sessions.get(token);
    if (session) return session();
    if (same(token, this.outside)) return { actor: { type: 'outside', name: outsideName || 'an outside agent' }, workspaceId, threadId: null };
    return null;
  }
}
