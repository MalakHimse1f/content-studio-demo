// The right pane has one meaning everywhere: details of the thing that is selected. It never holds a conversation with
// the agent and never asks the person to pick assets. Every screen that has a right pane draws it with these pieces,
// so it reads the same wherever it is. See docs/superpowers/specs/2026-12-08-ux-rules.md.
import type { ReactNode } from 'react';

type Props = {
  /** What kind of thing is selected: "Idea", "Step 3 of 9", "Scheduled post". */
  kind: string;
  /** Its name. */
  title: ReactNode;
  /** One or two plain lines on what it is. Never an instruction from the agent. */
  about?: ReactNode;
  /** Tabs or a switch between parts of the same thing, under the title. */
  tabs?: ReactNode;
  children?: ReactNode;
};

export function Details({ kind, title, about, tabs, children }: Props) {
  return (
    <div className="ctx dt">
      <header className="in-sec ctx-h dt-h">
        <div className="in-k"><span>{kind}</span></div>
        <h3>{title}</h3>
        {about && <p>{about}</p>}
      </header>
      {tabs}
      <div className="ctx-b dt-b">{children}</div>
    </div>
  );
}

/** One labelled part of the details: facts, a list, a preview. */
export function DetailSection({ label, children, aside }: { label: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="dt-s" aria-label={label}>
      <h5 className="dt-sh"><span>{label}</span>{aside && <span className="dt-sa">{aside}</span>}</h5>
      {children}
    </section>
  );
}

/** Nothing is selected, so there are no details: says how to get some. */
export function NoDetails({ children }: { children: ReactNode }) {
  return <p className="dt-none">{children}</p>;
}
