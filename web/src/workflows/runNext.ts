// A run's one way on, at the right of the top bar: what the person does next, worked out from where the run stands.
// See docs/superpowers/specs/2026-12-08-ux-rules.md, rule 2.
import type { Step, WorkflowRun } from '@studio/shared/domain';
import { answerOf, stateOf, type Screen } from './live.ts';

export type RunNext = {
  label: string;
  /** What pressing it does. */
  does: { to: 'screen'; screen: Screen } | { to: 'done'; said: string } | { to: 'child' } | { to: 'retry'; stepId: string } | { to: 'piece' } | { to: 'again' } | { to: 'none' };
  /** Only the person can unblock it, and this says how (in yellow, beside the disabled control). */
  missing?: string;
  /** The agent is working; the control says on what. */
  working?: string;
};

type RunLike = Pick<WorkflowRun, 'steps' | 'states' | 'status' | 'at'>;

/**
 * - A You step waiting: go to the screen where it is answered, or go on with what was kept, or (said in words only)
 *   the answer waits in the Agent chat.
 * - A run it started waits on the person: open that one.
 * - Running: what is running. Failed: try that step again. Done: open the piece, or run it again.
 */
export function runNext(run: RunLike, { child, piece }: { child?: { title: string } | null; piece?: boolean } = {}): RunNext {
  const at = run.steps.find((s) => s.id === run.at);
  if (run.status === 'waiting' && at) {
    const answer = answerOf(at);
    if (answer?.screen) return { label: `Go on: ${at.title}`, does: { to: 'screen', screen: answer.screen } };
    if (answer?.done) return { label: answer.done, does: { to: 'done', said: `${answer.done}.` } };
    return { label: 'Go on', does: { to: 'none' }, missing: 'your answer in the Agent chat' };
  }
  if (child) return { label: `Go on: open “${child.title}”`, does: { to: 'child' } };
  if (run.status === 'running') {
    const now = run.steps.find((s) => stateOf(run, s.id).status === 'running') ?? at;
    return { label: 'Go on', does: { to: 'none' }, working: now ? `Running: ${now.title}` : 'Running' };
  }
  const failed = run.steps.find((s: Step) => stateOf(run, s.id).status === 'failed');
  if (failed && run.status !== 'done') return { label: `Try “${failed.title}” again`, does: { to: 'retry', stepId: failed.id } };
  if (piece) return { label: 'Open the piece', does: { to: 'piece' } };
  return { label: 'Run it again', does: { to: 'again' } };
}
