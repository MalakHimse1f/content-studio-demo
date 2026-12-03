// How they sound: rules, words and examples, each saying where it came from. These are notes, so every agent follows them.
import { useState, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { NoteRow } from '../shell/NoteRow.tsx';
import { failed } from '../shell/Toasts.tsx';

type Kind = Data<'note'>['voiceKind'];

const QUESTIONS = [
  { key: 'rule', label: 'How should it sound?', hint: 'Short sentences, dry humour, no exclamation marks', rows: 2 },
  { key: 'avoid', label: 'What should never show up?', hint: 'Hype words, stock-photo smiles', rows: 2 },
  { key: 'good_example', label: 'Paste something that sounds right', hint: 'A caption, an email, a paragraph you liked', rows: 3 },
] as const;

const LEAD: Record<Kind, string> = { '': '', rule: '', prefer: 'Use: ', avoid: 'Never: ', good_example: 'Sounds right: ', bad_example: 'Sounds wrong: ' };

const KINDS: Array<[Exclude<Kind, ''>, string, string]> = [
  ['rule', 'Rule', 'Numbers over adjectives'],
  ['prefer', 'Word to use', 'brew, taste, grams'],
  ['avoid', 'Never', 'hack, game-changer, limited time'],
  ['good_example', 'Sounds right', 'Heat to 94 °C. Bloom for 30 seconds.'],
  ['bad_example', 'Sounds wrong', 'This insane hack will change your coffee forever!!'],
];

export function Voice({ workspace, notes }: { workspace: Doc<'workspace'>; notes: Doc<'note'>[] }) {
  const accounts = useDocs('account', workspace.id).filter((a) => a.workspaceId === workspace.id);
  const ideas = useDocs('concept', workspace.id);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [more, setMore] = useState('');
  const [kind, setKind] = useState<Exclude<Kind, ''>>('rule');
  const [who, setWho] = useState('');
  const [saving, setSaving] = useState(false);
  const add = (text: string, original: string, rest: Record<string, unknown>) =>
    op('note_save', { text: text.slice(0, 1500), original: original.slice(0, 2000), topic: 'voice', workspaceId: workspace.id, ...rest }, workspace.id);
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
        const words = answers[q.key]!.trim();
        await add(words, words, { voiceKind: q.key, source: 'setup' });
        // Cleared one at a time, so a failure part way never saves an answer twice.
        setAnswers((a) => ({ ...a, [q.key]: '' }));
      }
    }, () => {});
  };
  const another = (e: FormEvent) => {
    e.preventDefault();
    void run(() => add(more.trim(), more.trim(), { voiceKind: kind, ...(who ? { accountId: who } : {}) }), () => setMore(''));
  };

  if (notes.length === 0) {
    return (
      <form className="form voice-start" onSubmit={first}>
        {QUESTIONS.map((q) => (
          <label key={q.key} className="field"><span>{q.label}</span><textarea className="nin area" rows={q.rows} value={answers[q.key] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))} placeholder={q.hint} maxLength={1400} /></label>
        ))}
        <div className="form-f"><button className="btn sm pri" disabled={saving || !filled.length}>Save the voice</button></div>
      </form>
    );
  }

  const nameOf = (id: string) => accounts.find((a) => a.id === id)?.data.name ?? 'A removed account';
  const row = (n: Doc<'note'>) => {
    const idea = ideas.find((c) => c.id === n.data.conceptId);
    const by = n.data.source === 'setup' ? 'setup' : n.createdBy === 'you' ? `you · ${ago(n.createdAt)}` : `${n.createdBy} · ${ago(n.createdAt)}`;
    return (
      <NoteRow
        key={n.id}
        note={n}
        workspace={workspace}
        lead={`${n.data.accountId ? `${nameOf(n.data.accountId)}. ` : ''}${LEAD[n.data.voiceKind]}`}
        from={<>
          {idea ? <>learned from turning down <button type="button" className="lk" onClick={() => go('backlog', idea.id)}>“{idea.data.title}”</button></> : by}
          {n.data.scope === 'everyone' && ' · every client'}
        </>}
      />
    );
  };
  const everyone = notes.filter((n) => !n.data.accountId);
  const boxes: Array<[string, Doc<'note'>[], string]> = [
    ['Rules', everyone.filter((n) => n.data.voiceKind === '' || n.data.voiceKind === 'rule'), 'No rules yet'],
    ['Words', everyone.filter((n) => n.data.voiceKind === 'prefer' || n.data.voiceKind === 'avoid'), 'None to use or avoid yet'],
    ['Examples', everyone.filter((n) => n.data.voiceKind === 'good_example' || n.data.voiceKind === 'bad_example'), 'No examples yet'],
    ['People', notes.filter((n) => n.data.accountId), 'Nothing about one person yet'],
  ];
  return (
    <>
      <div className="vgr">
        {boxes.filter(([title, list]) => title !== 'People' || list.length || accounts.some((a) => a.data.type === 'person')).map(([title, list, none]) => (
          <div className="vbox" key={title}>
            <h4>{title} <span>{list.length || ''}</span></h4>
            {list.length ? <div className="notes">{list.map(row)}</div> : <p className="vnone">{none}</p>}
          </div>
        ))}
      </div>
      <p className="vmore"><button type="button" className="lk" onClick={() => go('knowledge', 'voice')}>View voice notes</button></p>
      <form className="reqline" onSubmit={another}>
        <select className="nin" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="What kind">{KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        {accounts.some((a) => a.data.type === 'person') && <select className="nin" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who it is for"><option value="">Everyone here</option>{accounts.filter((a) => a.data.type === 'person').map((a) => <option key={a.id} value={a.id}>{a.data.name}</option>)}</select>}
        <input className="nin" value={more} onChange={(e) => setMore(e.target.value)} placeholder={KINDS.find(([k]) => k === kind)![2]} aria-label="Add to the voice" maxLength={1500} />
        <button className="btn sm" disabled={saving || more.trim().length < 3}>Add</button>
      </form>
    </>
  );
}
