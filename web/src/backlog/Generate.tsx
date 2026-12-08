// Generate ideas: the one way to ask for ideas, from any button. It walks through the types, a few
// questions when little is known about the brand, optional steering, then starts research.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';

import type { Doc, MediaInfo } from '@studio/shared/domain';
import { asksFor, cannotRead, MOST_OF_A_TYPE, TYPE_LABEL, typesInWords } from '@studio/shared/posts';
import { progressInWords, progressOf } from '@studio/shared/research';
import { FirstAsk, saveAnswers, thinBrand, type Said } from '../idea/FirstAsk.tsx';
import { upload } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useResearch } from '../lib/research.ts';
import { go, useRoute } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { useTools } from '../research/useTools.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { TypePick, usePostTypes, type Format } from './TypePick.tsx';

type Like = { id: string; title: string };
type Draft = {
  /** Null until changed here: the brand's own choice. */
  types: Format[] | null;
  asks: Partial<Record<Format, { note: string; count: number }>>;
  said: Said;
  text: string;
  link: string;
  images: MediaInfo[];
  unreadable: string[];
  like: Like | null;
  /** Carry the ideas kept straight into making: Idea to post instead of Generate ideas. */
  chain: boolean;
};
const fresh = (): Draft => ({ types: null, asks: {}, said: {}, text: '', link: '', images: [], unreadable: [], like: null, chain: false });

// Choices outlive the popover (going to connect an agent and coming back keeps them) but not a start.
const drafts = new Map<string, Draft>();
let shown: { workspaceId: string; anchor: HTMLElement | null } | null = null;
const listeners = new Set<() => void>();
const set = (next: typeof shown) => {
  shown = next;
  for (const l of listeners) l();
};

/**
 * Opens Generate ideas for a brand, beside the button that asked; More like this passes the idea to start from, and
 * `chain` starts with "make the ideas I keep" chosen.
 */
export function openGenerate(workspaceId: string, anchor: HTMLElement | null = null, like?: Like, options: { chain?: boolean } = {}) {
  if (shown?.workspaceId === workspaceId && anchor && shown.anchor === anchor) return set(null);
  if (like) drafts.set(workspaceId, { ...(drafts.get(workspaceId) ?? fresh()), like });
  if (options.chain !== undefined) drafts.set(workspaceId, { ...(drafts.get(workspaceId) ?? fresh()), chain: options.chain });
  set({ workspaceId, anchor });
}
const closeGenerate = () => set(null);
const useShown = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => shown);

const HINT: Partial<Record<Format, string>> = {
  text_post: 'Founder stories, no hashtags', image_post: 'Product on a plain table', carousel: 'One tip per slide',
  short_video: 'Founder talking to camera, no music', long_video: 'A ten-minute how-to',
};
const URLS = /https?:\/\/[^\s<>"]+/g;
const isLink = (s: string) => { try { return /^https?:$/.test(new URL(s).protocol); } catch { return false; } };

/** Where the popover opens from: the button that asked, else the Generate ideas button on the page. */
export function GenerateHost({ workspace }: { workspace: Doc<'workspace'> }) {
  const asked = useShown();
  const route = useRoute();
  // Looked up again once a new page is on screen, so a button on the way to the Backlog can open it there.
  const [, bump] = useState(0);
  useLayoutEffect(() => bump((n) => n + 1), [route.page, route.id]);
  const anchor = asked?.anchor?.isConnected ? asked.anchor : document.querySelector<HTMLElement>('[data-generate]');
  // Another brand has its own choices; switching closes this one.
  useEffect(() => { if (asked && asked.workspaceId !== workspace.id) closeGenerate(); }, [workspace.id, asked]);
  if (!asked || asked.workspaceId !== workspace.id || (!anchor && innerWidth >= 560)) return null;
  return <Generate key={workspace.id} workspace={workspace} anchor={anchor} />;
}

function Generate({ workspace, anchor }: { workspace: Doc<'workspace'>; anchor: HTMLElement | null }) {
  const name = workspace.data.name;
  const research = useResearch(workspace.id);
  const saved = usePostTypes(workspace.id);
  const notes = useDocs('note', workspace.id);
  const ideas = useDocs('concept', workspace.id);
  const { tools } = useTools();
  const [draft, setDraft] = useState<Draft>(() => drafts.get(workspace.id) ?? fresh());
  const [at, setAt] = useState(0);
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(0);
  const [describing, setDescribing] = useState<Set<Format>>(new Set());
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => void drafts.set(workspace.id, draft), [workspace.id, draft]);
  const change = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const thin = useRef(thinBrand(workspace, notes)).current;
  const steps = ['types', ...(thin ? ['about'] : []), 'steer', 'go'] as const;
  const step = steps[at]!;
  const form = useRef<HTMLFormElement>(null);
  // Each step starts where its first choice is, for someone on the keyboard.
  useEffect(() => {
    if (at === 0) return;
    form.current?.querySelector<HTMLElement>('[data-first], input, textarea')?.focus({ preventScroll: true });
  }, [at]);
  const types = draft.types ?? saved.types;
  const remembered = asksFor(workspace, types);
  const asks = types.map((type, i) => ({ type, note: draft.asks[type]?.note ?? remembered[i]!.note, count: draft.asks[type]?.count ?? remembered[i]!.count }));
  const setAsk = (type: Format, patch: Partial<{ note: string; count: number }>) => {
    const now = asks.find((a) => a.type === type)!;
    change({ asks: { ...draft.asks, [type]: { note: now.note, count: now.count, ...patch } } });
  };
  const links = [...new Set([...(draft.text.match(URLS) ?? []), draft.link.trim()].filter(isLink))].slice(0, 5);
  const badLink = draft.link.trim() && !isLink(draft.link.trim()) ? draft.link.trim() : '';
  const steered = Boolean(draft.text.trim() || links.length || draft.images.length || draft.like);

  const next = async (e?: FormEvent) => {
    e?.preventDefault();
    if (step === 'about' && Object.values(draft.said).some((v) => v.trim())) {
      setSending(true);
      try {
        await saveAnswers(workspace, draft.said);
        change({ said: {} });
      } catch (error) {
        return void failed(error as Error);
      } finally {
        setSending(false);
      }
    }
    if (step === 'go') return void start();
    setAt(at + 1);
  };
  const start = () => {
    if (!research.ready || sending) return;
    setSending(true);
    const like = draft.like ? `More like “${draft.like.title}”, each different enough to stand as its own piece.` : '';
    research.start({ asks, prompt: [draft.text.trim(), like].filter(Boolean).join(' ').slice(0, 600), links, images: draft.images.map((i) => i.id), chain: draft.chain })
      .then((started) => {
        // The types and the choice to make what is kept stay with the brand; the steering was for this run only.
        drafts.set(workspace.id, { ...fresh(), types: draft.types, asks: draft.asks, chain: draft.chain });
        closeGenerate();
        if (draft.chain && started.runId) toast('Started. Keep the ideas worth making, and each one goes on to be made.', { label: 'See the run', run: () => go('run', started.runId!) });
        if (!/^#\/(backlog|deck)\b/.test(location.hash)) go('backlog');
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
  const connect = () => { closeGenerate(); go('settings', 'agents'); };

  // Opens toward the page from the button that asked, wherever that is.
  const align = anchor && anchor.getBoundingClientRect().left < innerWidth / 2 ? 'start' : 'end';

  if (research.running) {
    const run = research.running;
    const progress = progressOf(run.data, ideas.filter((c) => c.data.runId === run.id));
    return (
      <Pop anchor={anchor} title="Research is running" sub={`${name} · started ${ago(run.data.startedAt)}`} onClose={closeGenerate} width={400} align={align}>
        <p className="ask-run" role="status"><i />Saved so far: {progressInWords(progress)}</p>
        <p className="fly-n">Finding {typesInWords(run.data.formats) || 'ideas'}. A new run can start when this one ends.</p>
        <div className="fly-a">
          <button type="button" className="btn sm" onClick={() => { void research.stop(); }}>Stop</button>
          <button type="button" className="btn sm pri" data-first onClick={() => { closeGenerate(); go('backlog'); }}>Watch</button>
        </div>
      </Pop>
    );
  }

  const title = step === 'types' ? `What should ${name} make?` : step === 'about' ? 'A few things make the ideas yours' : step === 'steer' ? 'Anything to steer by?' : 'Ready';
  const sub = step === 'types' ? 'Choose one or more. Kept for this brand.' : step === 'about' ? 'Answer what you can. Saved for every agent.' : step === 'steer' ? 'Optional. Leave it empty and research starts from the brand.' : name;
  return (
    <Pop anchor={anchor} title={title} sub={sub} onClose={closeGenerate} width={440} align={align}>
      <form ref={form} className="gi" onSubmit={next}>
        {!research.ready && step !== 'go' && <p className="fly-n">Research needs an agent. What you choose here is kept while you <button type="button" className="lk" onClick={connect}>connect one</button>.</p>}
        <div key={step} className="gi-s">
        {step === 'types' && <>
          <TypePick value={types} onChange={(t) => change({ types: t })} />
          <div className="pl"><ul>
            {asks.map((a) => {
              const label = TYPE_LABEL[a.type]!;
              const warn = [saved.offPlan([a.type]).length ? 'The strategy plans none of these, so research may skip them.' : '', tools ? cannotRead(a.type, tools) : ''].filter(Boolean).join(' ');
              const open = describing.has(a.type) || a.note;
              return (
                <li key={a.type}>
                  <div>
                    <b>{label}</b>
                    {(warn || !open) && <small>{warn}{warn && !open && ' '}{!open && <button type="button" className="lk" onClick={() => setDescribing(new Set(describing).add(a.type))} aria-label={`Describe what you want from ${label}`}>Describe it</button>}</small>}
                  </div>
                  <span className="stp" role="group" aria-label={`Ideas of ${label}`}>
                    <button type="button" disabled={a.count <= 1} onClick={() => setAsk(a.type, { count: a.count - 1 })} aria-label={`Fewer ${label} ideas`}>−</button>
                    <b>{a.count}</b>
                    <button type="button" disabled={a.count >= MOST_OF_A_TYPE} onClick={() => setAsk(a.type, { count: a.count + 1 })} aria-label={`More ${label} ideas`}>+</button>
                    <small>{a.count === 1 ? 'idea' : 'ideas'}</small>
                  </span>
                  {open && <input className="nin" autoFocus={!a.note} value={a.note} onChange={(e) => setAsk(a.type, { note: e.target.value })} placeholder={`For example: ${HINT[a.type] ?? ''}`} aria-label={`What you want from ${label}, optional`} maxLength={300} />}
                </li>
              );
            })}
          </ul></div>
        </>}
        {step === 'about' && <FirstAsk workspace={workspace} said={draft.said} onSaid={(said) => change({ said })} />}
        {step === 'steer' && <>
          {draft.like && <span className="fchip">More like “{draft.like.title}”<button type="button" aria-label="Don’t start from this idea" onClick={() => change({ like: null })}><Icon svg={IC.x} /></button></span>}
          <label className="field"><span>What you like or want</span><textarea className="nin" data-first rows={3} value={draft.text} onChange={(e) => change({ text: e.target.value })} placeholder="I like how this one explains the roast. Make ideas like it." maxLength={500} /></label>
          <label className="field"><span>A link to a post or page</span><input className="nin" type="url" inputMode="url" value={draft.link} onChange={(e) => change({ link: e.target.value })} placeholder="https://" maxLength={1000} /></label>
          <div className="files">
            {draft.images.map((m) => (
              <span key={m.id} className="file"><img src={`/media/${m.id}`} alt={m.name} /><button type="button" aria-label={`Remove ${m.name}`} onClick={() => change({ images: draft.images.filter((i) => i.id !== m.id) })}><Icon svg={IC.x} /></button></span>
            ))}
            {adding > 0 && <span className="file loading" aria-label="Adding an image" />}
            {draft.images.length < 4 && <button type="button" className="btn sm" disabled={adding > 0} onClick={() => file.current?.click()}><Icon svg={IC.clip} />Add an image</button>}
            <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          </div>
          {badLink && <p className="fly-n">“{badLink}” isn’t a link the studio can read. Research will run without it.</p>}
          {draft.unreadable.map((n, i) => <p className="fly-n" key={`${n}${i}`}>Couldn’t read {n}. Research will run without it.</p>)}
        </>}
        {step === 'go' && <>
          <div className="pl"><ul>
            <li><div><b>Ideas</b><small>{asks.map((a) => `${TYPE_LABEL[a.type]}: ${a.count} ${a.count === 1 ? 'idea' : 'ideas'}${a.note ? ` (${a.note})` : ''}`).join(' · ')}</small></div></li>
            <li><div><b>Steering</b><small>{steered ? [draft.like ? `More like “${draft.like.title}”` : '', draft.text.trim() ? `“${draft.text.trim().slice(0, 160)}”` : '', ...links.filter((l) => !draft.text.includes(l)), draft.images.length ? `${draft.images.length} ${draft.images.length === 1 ? 'image' : 'images'}` : ''].filter(Boolean).join(' · ') : 'None. It starts from the brand.'}</small></div></li>
          </ul></div>
          <label className="gi-chain">
            <input type="checkbox" checked={draft.chain} onChange={(e) => change({ chain: e.target.checked })} />
            <span><b>Make the ideas I keep</b><small>Each idea you keep becomes a piece, and its making starts: the board, then drafts.</small></span>
          </label>
          {research.ready && <div className="gi-who"><span>Who does it</span><AgentPicker choice={research.choice} onChange={research.choose} /></div>}
          {!research.ready && <p className="fly-n">Research needs an agent. Connect Claude, ChatGPT or Gemini on your own subscription; what you chose here is kept.</p>}
        </>}
        </div>
        <div className="fly-a">
          {at > 0 && <button type="button" className="btn sm" onClick={() => setAt(at - 1)}>Back</button>}
          {step === 'go' && !research.ready
            ? <button type="button" className="btn sm pri" data-first onClick={connect}>Connect an agent</button>
            : <button className="btn sm pri" data-first={step === 'go' || undefined} disabled={sending || adding > 0 || !types.length}>{step === 'go' ? 'Generate ideas' : (step === 'about' || step === 'steer') && !(step === 'about' ? Object.values(draft.said).some((v) => v.trim()) : steered) ? 'Skip' : 'Next'}</button>}
        </div>
      </form>
    </Pop>
  );
}
