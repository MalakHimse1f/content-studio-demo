// Creating a workflow, as one journey with the same steps on every screen it crosses: New workflow (pick a mode, give
// it), the breakdown (study), its draft, and the save. This works out where a breakdown stands and its one next step,
// so the step header and the top bar always agree. See docs/superpowers/specs/2026-12-08-ux-rules.md, rule 2 and 3.
import type { Step } from '../ui/NextStep.tsx';

export const CREATE_STEPS: Step[] = [
  { key: 'mode', label: 'Pick a mode' },
  { key: 'give', label: 'Give it' },
  { key: 'study', label: 'Study' },
  { key: 'draft', label: 'Draft' },
  { key: 'save', label: 'Save' },
];

export type Where = {
  /** What the agent is doing now, in words ("Acting on 2 comments", "Studying the post"). Empty when it is not working. */
  working: string;
  /** A round on comments is running, so it can be stopped. */
  acting: boolean;
  /** The canvas is laid out and waits on the person: comment, act, or ask for the draft. */
  looking: boolean;
  /** Comments saved and waiting for Act, said as "2 comments" or "1 thing you gave". */
  toAct: number;
  actLabel: string;
  /** The mode has a step that acts on comments. Without one, comments go with the draft. */
  hasRevise: boolean;
  approved: boolean;
  draft: boolean;
  view: 'breakdown' | 'draft';
  outcome: '' | 'saved' | 'dropped';
  /** The saved workflow is still there to open. */
  savedThere: boolean;
  isFormat: boolean;
  /** The title of a step that did not finish. */
  failed: string;
  /** The run was stopped or failed. */
  ended: boolean;
};

export type NextKey = 'act' | 'approve' | 'showDraft' | 'save' | 'open' | 'retry' | 'again';
export type Next = {
  at: 'study' | 'draft' | 'save';
  /** What the main control does. Absent while the agent works. */
  key?: NextKey;
  label: string;
  working?: string;
  /** The one quieter control beside it. */
  also?: 'approve' | 'stop' | 'edit';
};

/** Where a breakdown stands in the journey, and the one thing to press next. */
export function breakdownNext(w: Where): Next {
  const save = w.isFormat ? 'Save format' : 'Save workflow';
  if (w.outcome === 'saved') return w.savedThere ? { at: 'save', key: 'open', label: w.isFormat ? 'Open the format' : 'Open the workflow' } : { at: 'save', key: 'again', label: 'Start a new one' };
  if (w.outcome === 'dropped') return { at: 'draft', key: 'again', label: 'Start a new one' };
  const at = w.approved ? 'draft' : 'study';
  if (w.acting) return { at, label: '', working: w.working || 'Acting on your comments', also: 'stop' };
  if (w.working) return { at, label: '', working: w.working };
  if (w.failed) return { at, key: 'retry', label: 'Try again' };
  if (w.ended) return { at, key: 'again', label: 'Start a new one' };
  if (w.approved && w.draft) return w.view === 'draft' ? { at: 'draft', key: 'save', label: save, also: 'edit' } : { at: 'study', key: 'showDraft', label: 'Next: Draft' };
  if (w.approved) return { at: 'draft', label: '', working: 'Drafting' };
  if (!w.looking) return { at: 'study', label: '', working: 'Studying' };
  if (w.toAct && w.hasRevise) return { at: 'study', key: 'act', label: `Act on ${w.actLabel}`, also: 'approve' };
  return { at: 'study', key: 'approve', label: 'Draft the format' };
}
