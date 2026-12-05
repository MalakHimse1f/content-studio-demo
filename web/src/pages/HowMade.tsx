// How things get made: the library of styles agents follow, in the Knowledge page's layout. Search, filter by
// type, open one to read on the right, and have an agent craft a new style from an example.
import { useEffect, useRef, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { playbooksFor, stylesByType, typeName, type Playbook } from '@studio/shared/playbooks';
import { Markdown } from '../agent/Markdown.tsx';
import { op, upload } from '../lib/api.ts';
import { send, useChoice } from '../lib/ask.ts';
import { ago } from '../lib/format.ts';
import { go, swap } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { styleFromExample } from '../lib/tasks.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Menu, type Item } from '../ui/Menu.tsx';

const NARROW = '(max-width: 1050px)';
const LINKS = /https?:\/\/[^\s<>"]+/g;

const plain = (words: string) => words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const matches = (book: Playbook, type: string, query: string) => {
  const about = plain([book.title, book.purpose, book.body, type, book.key].join(' \n '));
  return plain(query).split(/\s+/).filter(Boolean).every((word) => about.includes(word));
};
const whose = (book: Playbook, brand: string) => (book.brandOnly ? `${brand} only` : 'Every brand');
const state = (book: Playbook) => (book.from === 'studio' ? 'As the studio ships it' : book.shipped ? `Changed ${ago(book.doc!.updatedAt)}` : `Crafted ${ago(book.doc!.createdAt)}`);

/** The styles in force for this brand, and the crafted ones that were removed and can come back. */
export function useStyles(workspace: Doc<'workspace'>) {
  const docs = useDocs('playbook', workspace.id);
  const books = playbooksFor(docs, workspace.id);
  const gone = docs.filter((d) => d.data.off && (d.data.scope === 'everyone' || d.workspaceId === workspace.id) && !books.some((b) => b.key === d.data.key))
    .filter((d, i, all) => all.findIndex((o) => o.data.key === d.data.key) === i);
  return { books, gone };
}

/** An example to study, a type, and who it is for: sent to the agent as one task. */
function MakeStyle({ workspace, types, type: start, onDone }: { workspace: Doc<'workspace'>; types: Array<{ type: string; name: string }>; type: string; onDone: () => void }) {
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<Array<{ id: string; name: string; mime: string }>>([]);
  const [adding, setAdding] = useState(0);
  const [type, setType] = useState(start);
  const [note, setNote] = useState('');
  const [brandOnly, setBrandOnly] = useState(false);
  const [sending, setSending] = useState(false);
  const [choice] = useChoice(workspace.id, 'how');
  const file = useRef<HTMLInputElement>(null);
  const links = [...new Set(link.match(LINKS) ?? [])].slice(0, 5);
  const ready = (links.length > 0 || files.length > 0 || note.trim().length >= 10) && adding === 0 && Boolean(choice.provider);
  const add = (list: FileList | null) => {
    for (const f of [...(list ?? [])].slice(0, 4 - files.length)) {
      setAdding((n) => n + 1);
      upload(f)
        .then((m) => (m.mime.startsWith('image/') || m.mime.startsWith('video/') ? setFiles((now) => [...now, m]) : Promise.reject(new Error(`${f.name} is not a picture or a video.`))))
        .catch(failed)
        .finally(() => setAdding((n) => n - 1));
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    const task = styleFromExample(workspace, { links, files: files.length, type, typeName: type ? typeName(type, types.map((t) => ({ key: t.type, type: t.type, title: t.name }))) : '', note: note.trim(), brandOnly });
    send(workspace.id, 'how', choice, { ...task, attachments: files.map((f) => f.id) })
      .then(() => {
        toast('Asked the agent. The new style shows here when it is saved.');
        onDone();
        document.querySelector<HTMLButtonElement>('.chat-b:not(.on)')?.click();
      })
      .catch((error) => { setSending(false); failed(error); });
  };
  return (
    <form className="kform add hm-make" onSubmit={submit} aria-label="Make a style from an example">
      <div className="hm-make-h"><b>Make a style from an example</b><span>Paste a link, or add a picture or video. The agent studies it and writes a style any agent can follow.</span></div>
      <label><span>Link</span><input className="nin" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" autoFocus /></label>
      <div className="files">
        {files.map((m) => (
          <span key={m.id} className="file">{m.mime.startsWith('image/') ? <img src={`/media/${m.id}`} alt={m.name} /> : <b>{m.name}</b>}<button type="button" aria-label={`Remove ${m.name}`} onClick={() => setFiles(files.filter((f) => f.id !== m.id))}><Icon svg={IC.x} /></button></span>
        ))}
        {adding > 0 && <span className="file loading" aria-label="Adding a file" />}
        {files.length < 4 && <button type="button" className="btn sm" disabled={adding > 0} onClick={() => file.current?.click()}><Icon svg={IC.clip} />Add a picture or video</button>}
        <input ref={file} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </div>
      <div className="kf-2">
        <label><span>Type</span><Combobox label="Type" value={type} onChange={setType} choices={[{ value: '', label: 'Let the agent pick' }, ...types.map((t) => ({ value: t.type, label: t.name }))]} /></label>
        <label><span>For</span><Combobox label="For" value={brandOnly ? 'brand' : ''} onChange={(v) => setBrandOnly(v === 'brand')} choices={[{ value: '', label: 'Every brand' }, { value: 'brand', label: `${workspace.data.name} only` }]} /></label>
      </div>
      <label><span>What to take from it <i>optional</i></span><textarea className="nin area" rows={2} value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} placeholder="e.g. the pacing and the handheld look, not the music" /></label>
      {!choice.provider && <p className="kf-say">Connect an agent under Agents first.</p>}
      <div className="kf-a">
        <button type="button" className="btn sm" onClick={onDone}>Cancel</button>
        <button className="btn sm pri" disabled={!ready || sending}>Ask the agent</button>
      </div>
    </form>
  );
}

function StyleCard({ book, type, brand, on, onOpen, onVariant }: { book: Playbook; type: string; brand: string; on: boolean; onOpen: () => void; onVariant: () => void }) {
  const items: Item[] = [
    { label: 'Open', icon: IC.chev, run: onOpen },
    { label: 'Edit and versions', icon: IC.pencil, run: () => go('style', book.key) },
    { label: 'New style of this type', icon: IC.plus, run: onVariant },
  ];
  return (
    <article className={`ncard${on ? ' on' : ''}`} data-style={book.key} aria-label={book.title}>
      <div className="ncard-h">
        <span className="ncard-t">{type}</span>
        <span className="ncard-s"><Icon svg={book.brandOnly ? IC.brand : IC.people} />{whose(book, brand)}</span>
        <Menu about={book.title} items={items} />
      </div>
      <h3><button type="button" onClick={onOpen}>{book.title}</button></h3>
      <p>{book.purpose}</p>
      <div className="ncard-f">
        <small><Icon svg={book.shipped ? IC.learn : IC.spark} /><span>{state(book)}</span></small>
        <button type="button" className="ncard-open" onClick={onOpen}>Open<Icon svg={IC.chev} /></button>
      </div>
    </article>
  );
}

export function HowMade({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const { books, gone } = useStyles(workspace);
  const types = stylesByType(books);
  const [view, setView] = useState<'styles' | 'removed'>('styles');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [whom, setWhom] = useState<'' | 'every' | 'brand'>('');
  const [making, setMaking] = useState<string | null>(null);
  const clear = () => { setQuery(''); setType(''); setWhom(''); };
  const nameOf = (t: string) => types.find((x) => x.type === t)?.name ?? t;
  const found = books.filter((b) => (!type || b.type === type) && (!whom || (whom === 'brand') === b.brandOnly) && matches(b, nameOf(b.type), query))
    .sort((a, b) => types.findIndex((t) => t.type === a.type) - types.findIndex((t) => t.type === b.type) || Number(b.shipped) - Number(a.shipped));
  const narrowed = Boolean(query || type || whom);
  const open = (b: Playbook) => (selected ? swap('how', b.key) : go('how', b.key));
  const bring = (d: Doc<'playbook'>) => op('playbook_save', { key: d.data.key, workspaceId: workspace.id, scope: d.data.scope, type: d.data.type || undefined, title: d.data.title, purpose: d.data.purpose, body: d.data.before || d.data.body, changeNote: 'Brought back' }, workspace.id)
    .then(() => toast('Style brought back')).catch(failed);
  const make = (t: string) => { setMaking(t); setView('styles'); };
  // Opened from a link: the filters make way for it.
  useEffect(() => {
    const book = books.find((b) => b.key === selected);
    if (!book) return;
    setView('styles');
    if (type && book.type !== type) setType('');
    if (whom && (whom === 'brand') !== book.brandOnly) setWhom('');
    if (!matches(book, nameOf(book.type), query)) setQuery('');
  }, [selected]);

  return (
    <div className="doc-in kn">
      <div className="kn-in">
        <div className="kn-h">
          <div><h1>How things get made</h1><p>The library of styles agents follow when they make something. The studio ships one style of each type. Craft more with your agent, for every brand or for {workspace.data.name} alone.</p></div>
          <button type="button" className="btn pri" disabled={making !== null} onClick={() => make(type)}><Icon svg={IC.plus} />Make a style from an example</button>
        </div>
        <div className="kn-find">
          <label className="kn-q"><Icon svg={IC.research} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search styles" aria-label="Search styles" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><Icon svg={IC.x} /></button>}</label>
          <Combobox label="Type" value={type} onChange={setType} choices={[{ value: '', label: 'All types' }, ...types.map((t) => ({ value: t.type, label: t.styles.length > 1 ? `${t.name} (${t.styles.length})` : t.name }))]} />
          <Combobox label="For" value={whom} onChange={(v) => setWhom(v as typeof whom)} choices={[{ value: '', label: 'Every style' }, { value: 'every', label: 'Every brand' }, { value: 'brand', label: `${workspace.data.name} only` }]} />
        </div>
        <div className="kn-tabs">
          <button type="button" aria-pressed={view === 'styles'} onClick={() => setView('styles')}>Styles</button>
          {gone.length > 0 && <button type="button" aria-pressed={view === 'removed'} onClick={() => setView('removed')}>Removed<em>{gone.length}</em></button>}
          <span aria-live="polite">{view === 'styles' ? `${found.length} ${found.length === 1 ? 'style' : 'styles'}` : ''}</span>
        </div>
        {making !== null && <MakeStyle key={making} workspace={workspace} types={types} type={making} onDone={() => setMaking(null)} />}
        {view === 'removed' ? (
          <div className="kn-grid">
            {gone.map((d) => (
              <article key={d.id} className="ncard" aria-label={d.data.title}>
                <div className="ncard-h"><span className="ncard-t">{nameOf(d.data.type || d.data.key)}</span></div>
                <h3>{d.data.title}</h3>
                <p>{d.data.purpose}</p>
                <div className="ncard-f"><small><span>Removed {ago(d.updatedAt)}</span></small><button type="button" className="btn sm" onClick={() => void bring(d)}>Bring back</button></div>
              </article>
            ))}
          </div>
        ) : found.length ? (
          <div className="kn-grid">
            {found.map((b) => <StyleCard key={b.key} book={b} type={nameOf(b.type)} brand={workspace.data.name} on={b.key === selected} onOpen={() => open(b)} onVariant={() => make(b.type)} />)}
          </div>
        ) : narrowed ? (
          <div className="kn-none"><h3>No matching styles</h3><button type="button" className="btn sm" onClick={clear}>Clear filters</button></div>
        ) : null}
      </div>
    </div>
  );
}

/** A style read in full beside the grid. Changing it, and its versions, are on its own page. */
export function StyleReader({ book, workspace }: { book: Playbook; workspace: Doc<'workspace'> }) {
  const books = playbooksFor(useDocs('playbook', workspace.id), workspace.id);
  const box = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const siblings = books.filter((b) => b.type === book.type).length;
  const close = () => {
    swap('how');
    setTimeout(() => document.querySelector<HTMLElement>(`.ncard[data-style="${book.key}"] h3 button`)?.focus({ preventScroll: true }), 30);
  };
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [book.key]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('.modal')) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key !== 'Tab' || !matchMedia(NARROW).matches) return;
      const stops = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')];
      const next = stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1);
      e.preventDefault();
      stops.at(next % stops.length)?.focus();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  return (
    <>
      <div className="kr-veil" onClick={close} />
      <aside className="right kr" aria-label="Style" ref={box}>
        <div className="kr-h">
          <span>{typeName(book.type, books)} · {whose(book, workspace.data.name)}</span>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close"><Icon svg={IC.x} /></button>
        </div>
        <div className="kr-b" key={book.key}>
          <h2 tabIndex={-1} ref={heading}>{book.title}</h2>
          <p>{book.purpose}</p>
          <p className="kr-say">{state(book)}{siblings > 1 ? ` · one of ${siblings} styles of this type` : ''}</p>
          {book.doc?.data.changeNote && <><h5>Last change</h5><p>{book.doc.data.changeNote}</p></>}
          <div className="kr-md"><Markdown text={book.body} /></div>
        </div>
        {/* Left, so the agent button in the corner never covers them. */}
        <div className="kr-f hm-f">
          <button type="button" className="btn sm pri" onClick={() => go('style', book.key)}>Ask for a change</button>
          <button type="button" className="lk" onClick={() => go('style', book.key)}>Edit and versions</button>
        </div>
      </aside>
    </>
  );
}
