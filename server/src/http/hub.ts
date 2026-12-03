// Pushes every change to every open window, so nobody has to reload.
import type { Activity, ServerEvent } from '@studio/shared/protocol';

type Send = (data: string) => void;

export class Hub {
  #clients = new Set<Send>();
  #activity = new Map<string, Activity>();

  add(send: Send): () => void {
    this.#clients.add(send);
    return () => this.#clients.delete(send);
  }

  publish(event: ServerEvent): void {
    if (event.type === 'activity') {
      if (event.activity.state === 'idle') this.#activity.delete(event.activity.threadId);
      else this.#activity.set(event.activity.threadId, event.activity);
    }
    const data = JSON.stringify(event);
    for (const send of this.#clients) send(data);
  }

  activity(): Activity[] {
    return [...this.#activity.values()];
  }
}
