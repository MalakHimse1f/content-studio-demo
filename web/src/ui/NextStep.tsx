// The one way forward on a screen, always in the same place: the right end of the bar at the top. The steps of the
// journey sit in the middle of that bar, with Back on their left. See docs/superpowers/specs/2026-12-08-ux-rules.md.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { Dots } from '../agent/Activity.tsx';
import { IC, Icon } from './icons.tsx';
import { NeedsYou } from './NeedsYou.tsx';

export type NextProps = {
  /** What pressing it does, as a verb: "Study it", "Draft the format", "Save workflow", "Use these and make it". */
  label: string;
  onClick: () => void;
  /**
   * What is still missing, in the person's words: "a voice", "2 assets". While set, the button is disabled and the words
   * show beside it in yellow, so the person always sees why they cannot go on and what to do.
   */
  missing?: string;
  /** The agent is working on this step. The control says what it is doing instead, and cannot be pressed. */
  working?: string;
  /** A second, quieter way on, shown to the left of the main one (Act on comments beside Draft, say). At most one. */
  also?: ReactNode;
  /** A name other code finds the button by (`data-mark`), such as a popover that opens beside it. */
  mark?: string;
};

/** The single next-step control of a screen. Put it in <HeadNext> so it lands at the right of the top bar. */
export function NextStep({ label, onClick, missing, working, also, mark }: NextProps) {
  if (working) {
    return (
      <div className="next" role="status">
        {also}
        <button type="button" className="btn sm next-b" disabled><Dots /><span className="t">{working}</span></button>
      </div>
    );
  }
  return (
    <div className="next">
      {missing && <span className="next-miss" id="next-miss"><NeedsYou compact />Needs {missing}</span>}
      {also}
      <button type="button" className="btn sm pri next-b" data-mark={mark} disabled={Boolean(missing)} aria-describedby={missing ? 'next-miss' : undefined} onClick={onClick}>
        <span className="t">{label}</span><Icon svg={IC.ar} />
      </button>
    </div>
  );
}

export type Step = { key: string; label: string };

/**
 * Where the person is in a journey: Back on the left, then each step with the one they are on in bold and the ones
 * done ticked. A step that waits on the person carries the needs-you mark.
 */
export function StepHeader({ steps, at, back, waiting }: { steps: Step[]; at: string; back?: { label: string; onClick: () => void }; waiting?: string }) {
  const now = Math.max(0, steps.findIndex((s) => s.key === at));
  return (
    <nav className="steps-h" aria-label="Steps">
      {back && <button type="button" className="steps-back" onClick={back.onClick}><Icon svg={IC.al} /><span>{back.label}</span></button>}
      <ol>
        {steps.map((s, i) => (
          <li key={s.key} className={i < now ? 'done' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>
            <i aria-hidden="true">{i < now ? <Icon svg={IC.ok} /> : i + 1}</i>
            <span>{s.label}</span>
            {i === now && waiting && <NeedsYou compact title={waiting}>{waiting}</NeedsYou>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The slot, found again whenever the bar is rebuilt (the Studio's bar offers its slot only on some views). */
function usePortal(id: string) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const find = () => { const el = document.getElementById(id); setSlot((was) => (was === el ? was : el)); };
    find();
    const bar = new MutationObserver(find);
    bar.observe(document.body, { childList: true, subtree: true });
    return () => bar.disconnect();
  }, [id]);
  return slot;
}

/** Puts a <NextStep> at the right end of the top bar. A screen has exactly one. */
export function HeadNext(props: NextProps) {
  const slot = usePortal('head-next');
  return slot ? createPortal(<NextStep {...props} />, slot) : null;
}

/** Puts a <StepHeader> in the middle of the top bar. */
export function HeadSteps(props: Parameters<typeof StepHeader>[0]) {
  const slot = usePortal('head-steps');
  return slot ? createPortal(<StepHeader {...props} />, slot) : null;
}
