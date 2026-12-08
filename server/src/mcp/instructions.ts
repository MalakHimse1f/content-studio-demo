// What every agent is told when it connects to the studio's tools. The words are two playbooks anyone can read
// under Workflows, Playbooks: "What every agent is told", which a brand can change, and "Safety rules", which
// nobody can.
import type { Doc } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';

export function instructionsFor(books: Doc<'playbook'>[], workspaceId: string | null): string {
  const inForce = playbooksFor(books, workspaceId);
  const told = inForce.find((b) => b.key === 'every-agent')!.body;
  const safety = inForce.find((b) => b.key === 'safety-rules')!;
  return `${told}\n\n## ${safety.title}\n${safety.body}`;
}
