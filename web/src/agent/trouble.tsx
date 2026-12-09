// When something the agent was asked to do could not start or did not finish, the person hears it from the agent, in
// the popover, with what to do about it. A toast would vanish and leave them guessing. Errors from every other action
// (saving a name, removing a note) stay a short notice where they happened.
import { useSyncExternalStore } from 'react';

import { IC, Icon } from '../ui/icons.tsx';

/** The actions that hand work to an agent. When one of these fails, the popover says so. */
export const AGENT_OPS: ReadonlySet<string> = new Set([
  'agent_ask', 'agent_answer', 'step_run', 'step_run_from', 'step_answer', 'piece_step', 'run_start', 'setup_start', 'research_start',
  'mode_start', 'study_fold', 'board_build', 'drafts_make', 'media_make', 'feedback_act', 'review_start', 'version_start',
  'screen_ask', 'format_find', 'idea_format', 'breakdown_give', 'asset_replace',
]);

export type Trouble = { id: number; op: string; text: string; todo: string };

let list: Trouble[] = [];
let next = 1;
const listeners = new Set<() => void>();
const set = (value: Trouble[]) => {
  list = value;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useTrouble = () => useSyncExternalStore(subscribe, () => list);
export const dismissTrouble = (id: number) => set(list.filter((t) => t.id !== id));

/** What the person can do about an error, in plain words. Kept short: one thing to try. */
export function todoFor(text: string): string {
  const t = text.toLowerCase();
  if (/no agent|connect an agent|not connected|not signed in|sign in/.test(t)) return 'Connect an agent under Settings, Agents, then press the same button again.';
  if (/format/.test(t) && /pick|no format|without a format/.test(t)) return 'Pick a format for this piece in the top bar, then go on.';
  if (/picked|role|assets? (?:to )?pick|use these and make it/.test(t)) return 'Pick what fills each yellow slot on the Board, then press Use these and make it.';
  if (/budget|spend|cost|price|limit/.test(t)) return 'Look at the month’s spend under Brand, Preferences, or approve the price the agent asked for.';
  if (/already|busy|running|in progress|working/.test(t)) return 'Wait for the work that is running to finish, or stop it, then try again.';
  if (/rate|overloaded|too many|quota|usage/.test(t)) return 'The agent’s service is busy. Wait a few minutes, then press the same button again.';
  if (/did not answer|network|fetch|reconnect|timed? ?out/.test(t)) return 'The studio did not answer. Check it is still running, then press the same button again.';
  return 'Press the same button again. If it fails the same way, tell me here what you were doing and I will look.';
}

/** Puts an agent error in the popover and opens it. */
export function reportTrouble(opName: string, text: string): void {
  const said = text.trim() || 'That did not work.';
  const kept = list.filter((t) => !(t.op === opName && t.text === said)).slice(-2);
  set([...kept, { id: next++, op: opName, text: said, todo: todoFor(said) }]);
  dispatchEvent(new Event('studio:open-chat'));
}

/** The errors, as cards at the top of the popover. */
export function TroubleCards() {
  const all = useTrouble();
  if (!all.length) return null;
  return (
    <>
      {all.map((t) => (
        <section key={t.id} className="in-chat trouble" role="alert">
          <h4 className="in-chat-h">That did not work</h4>
          <p className="trouble-t">{t.text}</p>
          <p className="trouble-do"><b>What to do:</b> {t.todo}</p>
          <button type="button" className="lk trouble-x" onClick={() => dismissTrouble(t.id)}><Icon svg={IC.x} /><span>Got it</span></button>
        </section>
      ))}
    </>
  );
}
