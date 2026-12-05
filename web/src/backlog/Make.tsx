// Make from a style: pick a style from How things get made, say what it should be, as much or as little as
// you like, and an agent makes one piece in it. It lands on the backlog with a first draft.
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';

import type { Doc, MediaInfo } from '@studio/shared/domain';
import { stylesByType, type Playbook } from '@studio/shared/playbooks';
import { upload } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useResearch } from '../lib/research.ts';
import { go } from '../lib/route.ts';
import { useStyles } from '../pages/HowMade.tsx';
import { failed } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';

/** Guidance every piece already follows, not something a piece is made in. */
const GUIDANCE = new Set(['humanizer', 'writing', 'fresh-eyes', 'sheets']);
const URLS = /https?:\/\/[^\s<>"]+/g;
const isLink = (s: string) => { try { return /^https?:$/.test(new URL(s).protocol); } catch { return false; } };
const plain = (words: string) => words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

type Draft = { style: string; text: string; link: string; images: MediaInfo[]; unreadable: string[] };
const fresh = (): Draft => ({ style: '', text: '', link: '', images: [], unreadable: [] });
// What was typed outlives the popover (a press outside closes it) but not a start.
const drafts = new Map<string, Draft>();

let shown: { workspaceId: string; style: string } | null = null;
const listeners = new Set<() => void>();
const set = (next: typeof shown) => { shown = next; for (const l of listeners) l(); };
const useShown = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => shown);
const close = () => set(null);

/** Opens Make from a style for a brand, beside the Generate ideas button; a style can come chosen. */
export function openMake(workspaceId: string, style = '') {
  if (style) drafts.set(workspaceId, { ...(drafts.get(workspaceId) ?? fresh()), style });
  set({ workspaceId, style });
}

export function MakeHost({ workspace }: { workspace: Doc<'workspace'> }) {
  const asked = useShown();
  useEffect(() => { if (asked && asked.workspaceId !== workspace.id) close(); }, [workspace.id, asked]);
  if (!asked || asked.workspaceId !== workspace.id) return null;
  // Under the split button's arrow, so pressing Generate ideas beside it closes this one.
  const anchor = document.querySelector<HTMLElement>('.split .split-c') ?? document.querySelector<HTMLElement>('[data-generate]');
  if (!anchor && innerWidth >= 560) return null;
  return <Make key={workspace.id} workspace={workspace} anchor={anchor} />;
}

function Make({ workspace, anchor }: { workspace: Doc<'workspace'>; anchor: HTMLElement | null }) {
  const name = workspace.data.name;
  const research = useResearch(workspace.id);
  const { books } = useStyles(workspace);
  const types = stylesByType(books.filter((b) => !GUIDANCE.has(b.key)));
  const [draft, setDraft] = useState<Draft>(() => drafts.get(workspace.id) ?? fresh());
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => void drafts.set(workspace.id, draft), [workspace.id, draft]);
  const change = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const style = books.find((b) => b.key === draft.style && !GUIDANCE.has(b.key)) ?? null;
  const step = style ? 'brief' : 'style';
  const nameOf = (t: string) => types.find((x) => x.type === t)?.name ?? t;
  const found = types.filter((t) => !type || t.type === type)
    .flatMap((t) => t.styles.filter((b) => plain([b.title, b.purpose, t.name].join(' ')).includes(plain(query.trim()))));
  const links = [...new Set([...(draft.text.match(URLS) ?? []), draft.link.trim()].filter(isLink))].slice(0, 5);
  const badLink = draft.link.trim() && !isLink(draft.link.trim()) ? draft.link.trim() : '';

  // Each step starts where its first choice is, for someone on the keyboard.
  useEffect(() => {
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true }));
  }, [step]);

  const pick = (b: Playbook) => change({ style: b.key });
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (!style) return found[0] && pick(found[0]);
    if (!research.ready || sending || adding > 0) return;
    setSending(true);
    research.make({ style: style.key, prompt: draft.text.trim(), links, images: draft.images.map((i) => i.id) })
      .then(() => {
        drafts.delete(workspace.id);
        close();
        if (!/^#\/backlog\b/.test(location.hash)) go('backlog');
      })
      .catch(failed)
      .finally(() => setSending(false));
  };
  const add = (files: FileList | null) => {
    for (const f of [...(files ?? [])].slice(0, 4 - draft.images.length)) {
      setAdding((n) => n + 1);
      upload(f)
        .then((m) => (m.mime.startsWith('image/') ? setDraft((d) => ({ ...d, images: [...d.images, m] })) : Promise.reject(new Error())))
        .catch(() => setDraft((d) => ({ ...d, unreadable: [...d.unreadable, f.name || 'That image'] })))
        .finally(() => setAdding((n) => n - 1));
    }
  };
  // Up and down move through the styles from the search, the way a list should.
  const arrows = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...(form.current?.querySelectorAll<HTMLElement>('.mk-list button') ?? [])];
    if (!all.length) return;
    e.preventDefault();
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[at < 0 ? (e.key === 'ArrowDown' ? 0 : all.length - 1) : Math.max(0, Math.min(all.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  const connect = () => { close(); go('agents'); };

  if (research.running) {
    const run = research.running;
    return (
      <Pop anchor={anchor} title={run.data.style ? 'A piece is being made' : 'Research is running'} sub={`${name} · started ${ago(run.data.startedAt)}`} onClose={close} width={400}>
        <p className="fly-n">One thing at a time here. A new piece can start when this ends.</p>
        <div className="fly-a">
          <button type="button" className="btn sm" onClick={() => { void research.stop(); }}>Stop</button>
          <button type="button" className="btn sm pri" data-first onClick={() => { close(); go('backlog'); }}>Watch</button>
        </div>
      </Pop>
    );
  }

  return (
    <Pop anchor={anchor} title={style ? 'What should it be?' : 'Make from a style'} sub={style ? (nameOf(style.type) === style.title ? name : `${name} · a style of ${nameOf(style.type).toLowerCase()}`) : `${name} · pick the style the piece follows`} onClose={close} width={460}>
      <form ref={form} className="gi mkf" onSubmit={start} onKeyDown={step === 'style' ? arrows : undefined}>
        {!research.ready && <p className="fly-n">Making needs an agent. What you choose here is kept while you <button type="button" className="lk" onClick={connect}>connect one</button>.</p>}
        <div key={step} className="gi-s">
          {step === 'style' ? <>
            <div className="mk-find">
              <label className="kn-q"><Icon svg={IC.research} /><input data-first value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); pick(found[0]); } }} placeholder="Search styles" aria-label="Search styles" aria-controls="mk-list" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><Icon svg={IC.x} /></button>}</label>
              <Combobox label="Type" value={type} onChange={setType} choices={[{ value: '', label: 'All types' }, ...types.map((t) => ({ value: t.type, label: t.name }))]} />
            </div>
            {found.length ? (
              <ul className="mk-list" id="mk-list" aria-label="Styles">
                {found.map((b) => (
                  <li key={b.key}>
                    <button type="button" onClick={() => pick(b)}>
                      <span><b>{b.title}</b><small>{b.purpose}</small></span>
                      {nameOf(b.type) !== b.title && <em>{nameOf(b.type)}</em>}
                      <Icon svg={IC.chev} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="fly-n mk-none">No style matches. <button type="button" className="lk" onClick={() => { setQuery(''); setType(''); }}>Clear the search</button> or <button type="button" className="lk" onClick={() => { close(); go('how'); }}>make a new style</button>.</p>
            )}
          </> : <>
            <span className="fchip">{style!.title}<button type="button" aria-label="Pick another style" onClick={() => change({ style: '' })}><Icon svg={IC.x} /></button></span>
            <label className="field">
              <span>What you want <em>as much or as little as you like</em></span>
              <textarea className="nin area" data-first rows={5} value={draft.text} onChange={(e) => change({ text: e.target.value })} maxLength={2000}
                placeholder={'“I need one for tomorrow.” Or an outline: the point, what goes in, in what order.'} />
            </label>
            <p className="fly-n mk-say">Say a little and the agent researches what {name} should say now and what is working in this style. Give an outline and it follows yours.</p>
            <label className="field"><span>A link to a post or page <em>optional</em></span><input className="nin" type="url" inputMode="url" value={draft.link} onChange={(e) => change({ link: e.target.value })} placeholder="https://" maxLength={1000} /></label>
            <div className="files">
              {draft.images.map((m) => (
                <span key={m.id} className="file"><img src={`/media/${m.id}`} alt={m.name} /><button type="button" aria-label={`Remove ${m.name}`} onClick={() => change({ images: draft.images.filter((i) => i.id !== m.id) })}><Icon svg={IC.x} /></button></span>
              ))}
              {adding > 0 && <span className="file loading" aria-label="Adding an image" />}
              {draft.images.length < 4 && <button type="button" className="btn sm" disabled={adding > 0} onClick={() => file.current?.click()}><Icon svg={IC.clip} />Add an image</button>}
              <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
            </div>
            {badLink && <p className="fly-n">“{badLink}” isn’t a link the studio can read. It will be made without it.</p>}
            {draft.unreadable.map((n, i) => <p className="fly-n" key={`${n}${i}`}>Couldn’t read {n}. It will be made without it.</p>)}
          </>}
        </div>
        {step === 'brief' && (
          <div className="fly-a">
            <button type="button" className="btn sm" onClick={() => change({ style: '' })}>Back</button>
            {research.ready
              ? <button className="btn sm pri" disabled={sending || adding > 0}><Icon svg={IC.spark} />Make it</button>
              : <button type="button" className="btn sm pri" onClick={connect}>Connect an agent</button>}
          </div>
        )}
      </form>
    </Pop>
  );
}
