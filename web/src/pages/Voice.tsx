// How they sound. A few plain answers, saved as the person wrote them, for every agent to follow.
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { NoteRow } from '../shell/Learning.tsx';
import { failed } from '../shell/Toasts.tsx';

const QUESTIONS = [
  { key: 'sound', label: 'How should it sound?', hint: 'Short sentences, dry humour, no exclamation marks', lead: 'Voice: ', rows: 2 },
  { key: 'never', label: 'What should never show up?', hint: 'Hype words, stock-photo smiles', lead: 'Never: ', rows: 2 },
  { key: 'example', label: 'Paste something that sounds right', hint: 'A caption, an email, a paragraph you liked', lead: 'An example that sounds right: ', rows: 3 },
] as const;

export function Voice({ workspace, notes }: { workspace: Doc<'workspace'>; notes: Doc<'note'>[] }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [more, setMore] = useState('');
  const [saving, setSaving] = useState(false);
  const add = (text: string, original: string) => op('note_save', { text: text.slice(0, 1500), original: original.slice(0, 2000), topic: 'voice', workspaceId: workspace.id }, workspace.id);
  const filled = QUESTIONS.filter((q) => (answers[q.key]?.trim().length ?? 0) >= 3);
  const run = async (work: () => Promise<unknown>, done: () => void) => {
    setSaving(true);
    try {
      await work();
      done();
    } catch (error) {
      failed(error as Error);
    } finally {
      setSaving(false);
    }
  };
  const first = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      for (const q of filled) {
        await add(`${q.lead}${answers[q.key]!.trim()}`, answers[q.key]!.trim());
        // Cleared one at a time, so a failure part way never saves an answer twice.
        setAnswers((a) => ({ ...a, [q.key]: '' }));
      }
    }, () => {});
  };
  const another = (e: FormEvent) => {
    e.preventDefault();
    void run(() => add(more.trim(), more.trim()), () => setMore(''));
  };
  return (
    <section className="sec" id="voice">
      <h2>How they sound</h2>
      {notes.length === 0 ? (
        <form className="form" onSubmit={first}>
          {QUESTIONS.map((q) => (
            <label key={q.key} className="field"><span>{q.label}</span><textarea className="nin area" rows={q.rows} value={answers[q.key] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))} placeholder={q.hint} maxLength={1400} /></label>
          ))}
          <div className="form-f"><button className="btn sm pri" disabled={saving || !filled.length}>Save the voice</button></div>
        </form>
      ) : (
        <>
          <div className="notes">{notes.map((n) => <NoteRow key={n.id} note={n} workspace={workspace} />)}</div>
          <form className="addline" onSubmit={another}>
            <input className="nin" value={more} onChange={(e) => setMore(e.target.value)} placeholder="Add something about the voice" aria-label="Add something about the voice" maxLength={1500} />
            <button className="btn sm" disabled={saving || more.trim().length < 3}>Add</button>
          </form>
        </>
      )}
    </section>
  );
}
