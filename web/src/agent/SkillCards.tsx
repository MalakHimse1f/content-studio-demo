// Skills in the Agent popover: the confirm card (add a skill the studio read to the steps the agent proposes), the
// question of which workflows were meant, and "Give it" when the studio could not read a link. All three wait on the
// person only, so they are yellow with the hand and words. Their buttons act on the card. The agent can press none.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { skillsOf } from '@studio/shared/workflows';
import { op, upload } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { needsYou } from '../ui/NeedsYou.tsx';

type Part = Data<'message'>['parts'][number];
type Skill = Data<'skill'>;

const short = (commit: string) => commit.slice(0, 7);
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const wordsIn = (s: Skill) => s.files.filter((f) => f.kind === 'text' && f.read).reduce((n, f) => n + (f.text.match(/\S+/g)?.length ?? 0), 0);
const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Where a skill came from, in a line. */
export const fromLine = (s: Skill): string => s.origin === 'given' ? 'Given by you' : s.origin === 'copy' ? `Yours, copied from ${s.from?.key ?? 'a skill'}${s.from?.commit ? ` at ${short(s.from.commit)}` : ''}`
  : s.source ? `github.com/${s.source.owner}/${s.source.repo}${s.source.path ? `/${s.source.path}` : ''}` : 'From outside';
export const licenceLine = (s: Skill): string => s.licence || 'No licence found';
export const readLine = (s: Skill): string => {
  const missing = s.files.filter((f) => f.kind === 'text' && !f.read).map((f) => f.path);
  return `${s.parts.read} of ${s.parts.total} text ${s.parts.total === 1 ? 'file' : 'files'}, ${wordsIn(s).toLocaleString()} words${missing.length ? `. Not read: ${missing.join(', ')}` : ''}`;
};

/** Every file of a skill, as kept, over everything else. Scripts and other files are named, never shown as something to run. */
export function SkillFiles({ skill, files, close }: { skill: Skill; files?: Skill['files']; close: () => void }) {
  const list = files ?? skill.files;
  const [at, setAt] = useState(list.find((f) => f.path === skill.main)?.path ?? list[0]?.path ?? '');
  const el = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = el.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const file = list.find((f) => f.path === at);
  return (
    <dialog className="sk-dialog" ref={el} aria-label={`${skill.title}, every file as kept`} onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); close(); }}>
      <header><h3>{skill.title}</h3><span className="mono">{fromLine(skill)}{skill.source ? ` · ${short(skill.source.commit)}` : ''}</span><button type="button" autoFocus className="btn sm" onClick={close}>Done</button></header>
      <div className="sk-dialog-b">
        <ul className="sk-files" aria-label="Files">
          {list.map((f) => (
            <li key={f.path}><button type="button" aria-current={f.path === at || undefined} className={f.kind !== 'text' || !f.read ? 'off' : ''} onClick={() => setAt(f.path)}>
              <b>{f.path}</b><small>{f.kind === 'script' ? 'Script. Not used.' : f.kind === 'other' ? 'Not text. Not used.' : !f.read ? 'Not read.' : f.path === skill.main ? 'Main text' : kb(f.bytes)}</small>
            </button></li>
          ))}
        </ul>
        {file?.kind === 'text' && file.read ? <pre className="sk-text" tabIndex={0} aria-label={file.path}>{file.text}</pre>
          : <p className="sk-text none">{file?.kind === 'script' ? `${file.path} is a script, ${kb(file.bytes)}. The studio does not run a skill's scripts, so it is not kept to be shown or used.` : file ? `${file.path} is ${file.kind === 'other' ? 'not text' : 'not read'}, ${kb(file.bytes)}. It is not used.` : 'No file.'}</p>}
      </div>
    </dialog>
  );
}

/** What the studio noticed: a scan for words, not a judgement. */
export function Noticed({ skill }: { skill: Skill }) {
  return (
    <>
      <p className="mono sk-hint">A scan for words, not a judgement.</p>
      {skill.notices.length === 0 ? <p className="say">Nothing noticed. Read it anyway.</p> : (
        <ul className="sk-notes">
          {skill.notices.map((n, i) => <li key={i}><b>{n.what}</b><small>{n.file && <span className="mono">{n.file}{n.line ? ` line ${n.line}` : ''}</span>}{n.file ? ': ' : ''}{n.quote}</small></li>)}
        </ul>
      )}
    </>
  );
}

const HOW: Record<string, string> = { shipped: 'Shipped', builtin: 'Default', yours: 'Yours' };

/** The confirm card: add a skill to the ticked steps, or not now. */
export function SkillCard({ part, message }: { part: Extract<Part, { type: 'skill' }>; message: Doc<'message'> }) {
  const doc = useDoc('skill', part.skillId);
  const workspaceId = message.workspaceId;
  const flows = useDocs('workflow', workspaceId);
  const [ticks, setTicks] = useState<Record<string, string[]>>(() => Object.fromEntries(part.targets.map((t) => [t.key, t.steps.filter((s) => s.suggested).map((s) => s.id)])));
  const [move, setMove] = useState(true);
  const [licenceYes, setLicenceYes] = useState(false);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  if (!doc) return <p className="answered">The skill on this card is gone from the Skills shelf.</p>;
  const s = doc.data;
  const title = `Add “${s.title}” to ${part.targets.map((t) => t.title).join(', ')}?`;
  if (part.state !== 'waiting') {
    const using = flows.filter((f) => f.workspaceId === workspaceId && f.data.steps.some((st) => skillsOf(st).includes(s.key)));
    return (
      <div className="answered sk-done">
        <span>{title} {part.state === 'added' ? 'You added it.' : 'Not now.'} {part.said}</span>
        {part.state === 'added' && using.map((f) => <button key={f.id} type="button" className="lk" onClick={() => go('workflow', f.data.key)}>Open {f.data.title}</button>)}
        <button type="button" className="lk" onClick={() => go('skill', s.key)}>Open the skill</button>
      </div>
    );
  }
  const count = Object.values(ticks).reduce((n, l) => n + l.length, 0);
  const ideas = part.targets.reduce((n, t) => n + t.ideas, 0);
  const needsSecondYes = s.licenceKind !== 'ok';
  const scripts = s.files.filter((f) => f.kind === 'script');
  const main = s.files.find((f) => f.path === s.main);
  const decide = (add: boolean) => {
    setSending(true);
    op('skill_decide', { messageId: message.id, askId: part.askId, add, targets: Object.entries(ticks).map(([key, steps]) => ({ key, steps })), moveIdeas: move && ideas > 0, licenceYes }, workspaceId)
      .catch((e) => { failed(e); setSending(false); });
  };
  const tick = (key: string, id: string, on: boolean) => setTicks((t) => ({ ...t, [key]: on ? [...(t[key] ?? []), id] : (t[key] ?? []).filter((x) => x !== id) }));
  return (
    <div className="agbox skc" data-pending-decision={part.askId} {...needsYou(true, 'Only you can add a skill')} role="group" aria-label={title}>
      <b className="skc-h"><Icon svg={IC.you} />{title}</b>
      <div className="skc-in">
        <dl className="sk-facts">
          <dt>From</dt><dd className="mono">{s.source ? <a href={s.source.url} target="_blank" rel="noreferrer">{fromLine(s)}</a> : fromLine(s)}</dd>
          {s.source && <><dt>Pinned at</dt><dd>commit <span className="mono">{short(s.source.commit)}</span>{s.source.committedAt ? `, ${day(s.source.committedAt)}` : ''}{s.source.author ? `, by ${s.source.author}` : ''}. It will not change unless you read a newer one.</dd></>}
          <dt>Licence</dt><dd>{licenceLine(s)}</dd>
          <dt>Read</dt><dd>{readLine(s)}</dd>
        </dl>
        {s.purpose && <><h5>What it is, in its author’s words</h5><blockquote className="sk-quote">“{s.purpose}”</blockquote></>}
        <h5>Its main text, as kept <button type="button" className="lk" onClick={() => setReading(true)}>Read all of it</button></h5>
        <pre className="sk-main" tabIndex={0} aria-label={`${s.main}, as kept`}>{main?.text ?? ''}</pre>
      </div>
      <div className="skc-in">
        <h5>What the studio noticed</h5>
        <Noticed skill={s} />
        {(scripts.length > 0 || s.asksFor.length > 0) && <p className="say">What will not happen: {[scripts.length ? `${scripts.map((f) => f.path).join(', ')} ${scripts.length === 1 ? 'is' : 'are'} not run` : '', s.asksFor.length ? `the tools it asks for (${s.asksFor.join(', ')}) are not granted` : ''].filter(Boolean).join('; ')}.</p>}
      </div>
      {part.note && <p className="say skc-note">{part.note}</p>}
      {part.targets.map((t) => {
        const copy = flows.find((f) => f.workspaceId === workspaceId && f.data.from?.key === t.key && f.data.key !== t.key && !f.data.draft);
        return (
          <div className="skc-in" key={t.key}>
            <h5>{t.title} <span className="tag">{HOW[t.how]}</span></h5>
            <p className="say">{t.how === 'shipped' ? (copy ? `You have your own copy, “${copy.data.title}”. This saves a new version of it with the skill on the steps you tick. The shipped one stays.` : 'This makes your own copy of the format, both halves, with the skill on the steps you tick. The shipped one stays and can be gone back to.')
              : t.how === 'builtin' ? 'This makes your own version of it. The default is kept, and Reset to the default takes the skill off with everything else.'
              : 'This saves a new version. History can restore the one before.'}</p>
            <ul className="skc-steps">
              {t.steps.map((st) => (
                <li key={st.id}><label>
                  <input type="checkbox" checked={(ticks[t.key] ?? []).includes(st.id)} onChange={(e) => tick(t.key, st.id, e.target.checked)} />
                  <span><b>{st.title}</b><small>Agent: {st.suggested ? st.why : 'not suggested.'}</small></span>
                </label></li>
              ))}
            </ul>
            <p className="mono sk-hint">Only agent steps can follow a skill. Fresh eyes never does: it comes to the piece knowing nothing of how it was made.</p>
            {t.ideas > 0 && <label className="skc-tick"><input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} /><span><b>Move the {t.ideas === 1 ? 'idea' : `${t.ideas} ideas`} waiting in {t.title} to your copy</b><small>Otherwise {t.ideas === 1 ? 'it stays' : 'they stay'} on the shipped one, without the skill.</small></span></label>}
          </div>
        );
      })}
      {needsSecondYes && (
        <label className="skc-tick skc-licence"><input type="checkbox" checked={licenceYes} onChange={(e) => setLicenceYes(e.target.checked)} />
          <span><b>{s.licenceKind === 'none' ? 'No licence was found. Use it anyway.' : `Its licence (${s.licence}) may limit how it can be used. Use it anyway.`}</b><small>A second yes, because using someone’s words without a licence you can check is your call.</small></span></label>
      )}
      <div className="r2">
        <button type="button" className="btn sm" disabled={sending} onClick={() => decide(false)}>Not now</button>
        <button type="button" className="btn sm pri" disabled={sending || count === 0 || (needsSecondYes && !licenceYes)} onClick={() => decide(true)}>Add to {count === 1 ? '1 step' : `${count} steps`}</button>
      </div>
      <p className="mono sk-hint">Your reading is the check. The studio cannot tell whether advice is good.</p>
      {reading && <SkillFiles skill={s} close={() => setReading(false)} />}
    </div>
  );
}

/** Which workflows were meant: ticked, then sent back to the agent. */
export function SkillWhich({ part, message }: { part: Extract<Part, { type: 'skillWhich' }>; message: Doc<'message'> }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  if (part.answered) return <p className="answered">{part.title} You picked {part.options.filter((o) => part.picked.includes(o.key)).map((o) => `“${o.title}”`).join(', ')}.</p>;
  const send = () => {
    setSending(true);
    op('skill_which_answer', { messageId: message.id, askId: part.askId, picked }, message.workspaceId).catch((e) => { failed(e); setSending(false); });
  };
  return (
    <div className="agbox skc" data-pending-decision={part.askId} {...needsYou(true, 'Say which you meant')} role="group" aria-label={part.title}>
      <b className="skc-h"><Icon svg={IC.you} />{part.title}</b>
      <ul className="skc-steps skc-in">
        {part.options.map((o) => (
          <li key={o.key}><label>
            <input type="checkbox" checked={picked.includes(o.key)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.key] : p.filter((x) => x !== o.key)))} />
            <span><b>{o.title}</b>{o.why && <small>{o.why}</small>}</span>
          </label></li>
        ))}
      </ul>
      <div className="r2"><span className="mono sk-hint">or answer in your own words below</span><button type="button" className="btn sm pri" disabled={sending || !picked.length} onClick={send}>Go on with these</button></div>
    </div>
  );
}

/** The studio could not read the link: paste the text, attach the files, or give another link. */
export function SkillGive({ part, message }: { part: Extract<Part, { type: 'skillGive' }>; message: Doc<'message'> }) {
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (part.state === 'waiting') area.current?.focus({ preventScroll: true }); }, [part.state]);
  if (part.state !== 'waiting') return <p className="answered">Give the skill yourself: {part.state === 'given' ? 'you gave it.' : 'left.'}</p>;
  const give = async () => {
    setSending(true);
    try {
      const media = await Promise.all(files.map((f) => upload(f).then((m) => m.id)));
      await op('skill_give', { messageId: message.id, askId: part.askId, ...(link.trim() ? { url: link.trim() } : {}), ...(text.trim() ? { text } : {}), ...(media.length ? { media } : {}) }, message.workspaceId);
    } catch (e) {
      failed(e);
      setSending(false);
    }
  };
  const leave = () => op('skill_give', { messageId: message.id, askId: part.askId, leave: true }, message.workspaceId).catch(failed);
  return (
    <div className="agbox skc" data-pending-decision={part.askId} {...needsYou(true, 'Give the skill yourself')} role="group" aria-label="Give the skill yourself">
      <b className="skc-h"><Icon svg={IC.you} />Give the skill yourself</b>
      <p className="say">{part.why}</p>
      <div className="skc-in skc-give">
        <label><b>Paste its text</b><small>the SKILL.md</small><textarea ref={area} className="nin" rows={5} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <label><b>Attach the files</b><small>text files; a zip is not opened yet</small><input type="file" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} /></label>
        <label><b>Another link</b><input className="nin" value={link} placeholder="github.com/owner/repo/tree/main/skill" onChange={(e) => setLink(e.target.value)} /></label>
      </div>
      <p className="mono sk-hint">A skill given this way says “Given by you”. It has no commit, is pinned by its own fingerprint and cannot be checked for a newer one.</p>
      <div className="r2">
        <button type="button" className="btn sm" disabled={sending} onClick={() => void leave()}>Leave it</button>
        <button type="button" className="btn sm pri" disabled={sending || !(text.trim() || link.trim() || files.length)} onClick={() => void give()}>Give it</button>
      </div>
    </div>
  );
}
