// What the agent needs from the person, asked on the idea it is about.
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { useTask } from '../lib/ask.ts';

/** `place` is where the answer is worked on: the idea itself, or the campaign it is part of. */
export function Questions({ idea, place = `backlog:${idea.id}` }: { idea: Doc<'concept'>; place?: string }) {
  const { questions } = idea.data;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const task = useTask(idea.workspaceId!, place);
  const given = questions.filter((q) => answers[q]?.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const said = given.map((q) => `Q: ${q}\nA: ${answers[q]!.trim()}`).join('\n\n');
    void task.run(given.map((q) => answers[q]!.trim()).join(' · ').slice(0, 2000), `My answers about idea ${idea.id}:\n\n${said}\n\nSave anything that should hold beyond this idea with note_save, then revise the idea with concept_save and remove the questions I answered.`);
    setAnswers({});
  };
  return (
    <section className="in-sec">
      <h4>Needs from you</h4>
      <form className="asks" onSubmit={submit}>
        {questions.map((q) => (
          <label className="field" key={q}><span>{q}</span><input className="nin" value={answers[q] ?? ''} onChange={(e) => setAnswers({ ...answers, [q]: e.target.value })} maxLength={600} /></label>
        ))}
        <button className="btn sm pri" disabled={!given.length || !task.ready}>Send answers</button>
      </form>
    </section>
  );
}
