// Skills on a workflow's steps: a chip on each step that follows one, the line above the canvas that says which skills
// the workflow uses, and the step's Details. On a run, each chip says what the studio recorded: Read, Not read or Off.
import type { Doc, Step, WorkflowRun } from '@studio/shared/domain';
import { skillLine, skillsOf } from '@studio/shared/workflows';
import { fromLine } from '../agent/SkillCards.tsx';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';

type State = WorkflowRun['states'][string];
const short = (commit: string) => commit.slice(0, 7);
const WORD = { read: 'Read', unread: 'Not read', off: 'Off' } as const;

const useSkills = () => useDocs('skill', null);
const titleOf = (skills: Doc<'skill'>[], key: string) => skills.find((s) => s.data.key === key)?.data.title ?? key;

/** The chips on a step's node. */
export function SkillChips({ step, look }: { step: Step; look?: { skills?: State['skills'] } | null }) {
  const skills = useSkills();
  const keys = skillsOf(step);
  if (!keys.length) return null;
  return (
    <div className="rd sk-node">
      <span className="l">Skill</span>
      {keys.map((k) => {
        const got = look?.skills?.find((s) => s.key === k);
        const off = skills.find((s) => s.data.key === k)?.data.state === 'off';
        return <button type="button" key={k} className={`sk-chip${off || got?.state === 'off' ? ' off' : ''}`} title="A skill from outside the studio" onClick={(e) => { e.stopPropagation(); go('skill', k); }}>{titleOf(skills, k)}{got ? ` · ${WORD[got.state]}` : off ? ' · Off' : ''}</button>;
      })}
    </div>
  );
}

/** Above the canvas: which skills the workflow follows and on how many steps, and a way to ask for another. */
export function SkillsLine({ steps, onAdd }: { steps: Step[]; onAdd?: () => void }) {
  const skills = useSkills();
  const keys = [...new Set(steps.flatMap(skillsOf))];
  const agentSteps = steps.filter((s) => s.kind === 'agent' || s.kind === 'check').length;
  if (!keys.length && !onAdd) return null;
  return (
    <div className="wf-skills" aria-label="Skills this workflow follows">
      <b>Skills</b>
      {keys.length === 0 && <span className="mono">None. A skill is how-to from outside the studio, added to the steps you choose.</span>}
      {keys.map((k) => {
        const doc = skills.find((s) => s.data.key === k);
        const on = steps.filter((s) => skillsOf(s).includes(k)).length;
        return (
          <span key={k}>
            <button type="button" className={`sk-chip${doc?.data.state === 'off' ? ' off' : ''}`} onClick={() => go('skill', k)}>{doc?.data.title ?? k}</button>
            {' '}<span className="mono">on {on} of {agentSteps} agent steps{doc ? ` · ${fromLine(doc.data)}` : ''}{doc?.data.state === 'off' ? ' · switched off' : ''}</span>
          </span>
        );
      })}
      {onAdd && <button type="button" className="lk" onClick={onAdd}>Add a skill</button>}
    </div>
  );
}

/** In a step's Details: the skills it follows, with source and pin, and a way to take one off. */
export function StepSkills({ step, editable, onRemove, state }: { step: Step; editable: boolean; onRemove?: (key: string) => void; state?: State }) {
  const skills = useSkills();
  const keys = state?.skills?.map((s) => s.key) ?? skillsOf(step);
  if (!keys.length) return null;
  return (
    <>
      <h5>{state ? 'Skills it followed, from outside' : 'Skills, from outside'}</h5>
      <div className="sk-step">
        {keys.map((k) => {
          const doc = skills.find((s) => s.data.key === k);
          const got = state?.skills?.find((s) => s.key === k);
          return (
            <div key={k}>
              <div className="row">
                <button type="button" className={`sk-chip${doc?.data.state === 'off' || got?.state === 'off' ? ' off' : ''}`} onClick={() => go('skill', k)}>{doc?.data.title ?? k}</button>
                {got && <span className={`sk-state ${got.state}`}>{WORD[got.state]}</span>}
                <button type="button" className="lk" onClick={() => go('skill', k)}>Open</button>
                {editable && onRemove && <button type="button" className="lk" onClick={() => onRemove(k)}>Take off this step</button>}
              </div>
              <span className="mono">
                {got ? `Version ${short(got.commit)}${got.state === 'read' ? `${got.readAt ? `, read at ${new Date(got.readAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''}${got.files.length ? `: ${got.files.join(', ')}` : ''}` : got.state === 'unread' ? '. The step named it and its agent never asked for it.' : '. It was switched off when the step ran.'}`
                  : doc ? `${fromLine(doc.data)}${doc.data.decidedAt ? ` · added by you, ${new Date(doc.data.decidedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}${doc.data.state === 'off' ? ' · switched off: the step runs without it' : ''}` : 'Not on the Skills shelf.'}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** The skill line the step's agent is sent, word for word. */
export const skillWords = (step: Step, off: string[]) => skillLine(skillsOf(step), off);
