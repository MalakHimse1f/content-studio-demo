// Everything the studio knows and owns for one brand, in one place. Workflow steps read from here and nowhere else.
// Every item says where it came from, which steps use it, and keeps its past versions.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import {
  BRAND_GROUPS, brandParts, isLesson, kindsIn, LOOK_TOPICS, GENERAL_TOPICS, originOf, originWords, SECTION_NAME, usedBy, VOICE_KIND_LABEL, type BrandSection,
} from '@studio/shared/knowledge';
import { FORMAT_LABEL, LIBRARY_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { draftStrategy, lockedStrategy } from '@studio/shared/strategy';
import { workflowsFor } from '@studio/shared/workflows';
import { openChat } from '../agent/Chat.tsx';
import { ChangesInChat, changesWord } from '../brand/Waits.tsx';
import { NeedsYou } from '../ui/NeedsYou.tsx';
import { AddPop } from '../brand/AddPop.tsx';
import { Drawer } from '../brand/Drawer.tsx';
import { useReads } from '../brand/reads.ts';
import { Strategy } from '../brand/Strategy.tsx';
import { send, useChoice, useTask } from '../lib/ask.ts';
import { op, upload } from '../lib/api.ts';
import { compact } from '../lib/format.ts';
import { go, swap } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { nameAsset, readSite } from '../lib/tasks.ts';
import { HeadSlot } from '../shell/HeadSlot.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { checkWords, useCheckers } from '../workflows/CheckChoice.tsx';
import { IC, Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { Setup } from './Research.tsx';
import { kindName, originTag, useFormats } from '../formats/use.ts';
import { Kind } from './WorkspaceForm.tsx';

const ORIGIN_ICON = { user: W.user, web: W.web, flow: W.workflows, link: W.link, file: W.file, spark: W.spark } as const;
const FIRST = 4;
const sectionIds = new Set<string>(BRAND_GROUPS.flatMap((g) => g.sections));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Row = { id: string; open: string; title: string; text: string; tag: string; src?: Doc; srcLine?: string; pend?: boolean; off?: boolean; extra?: ReactNode };

function Krow({ row, on, onOpen }: { row: Row; on: boolean; onOpen: (target: string) => void }) {
  const from = row.src ? originWords(originOf(row.src)) : null;
  return (
    <button type="button" id={`b-${row.id}`} className={`krow${on ? ' on' : ''}${row.pend ? ' pend' : ''}${row.off ? ' off' : ''}`} aria-pressed={on} onClick={() => onOpen(row.open)}>
      <b>{row.title}</b>
      {row.extra ?? (row.text && <p>{row.text}</p>)}
      <span className="w-src">{from && <Icon svg={ORIGIN_ICON[from.icon]} />}{from ? `${from.line} · v${row.src!.rev}` : row.srcLine}</span>
      <span className="w-rt">{row.pend ? <span className="tag warn">Waiting for your OK</span> : <span className="tag">{row.off ? 'Turned off' : row.tag}</span>}<Icon svg={W.right} /></span>
    </button>
  );
}

function Rows({ rows, open, onOpen, name }: { rows: Row[]; open: string; onOpen: (target: string) => void; name: string }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
  return (
    <>
      <div className="krows">{shown.map((r) => <Krow key={r.id} row={r} on={open === r.open} onOpen={onOpen} />)}</div>
      {shown.length < rows.length && <div className="addrow"><button type="button" className="lk" onClick={() => setAll(true)}>Show all {rows.length} {name}</button></div>}
    </>
  );
}

export function Brand({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const data = workspace.data;
  const reads = useReads();
  const notes = useDocs('note', workspace.id).filter((n) => n.workspaceId === workspace.id).slice().reverse();
  const accounts = useDocs('account', workspace.id).filter((a) => a.workspaceId === workspace.id).sort((a, b) => Number(b.data.type === 'brand') - Number(a.data.type === 'brand'));
  const strategies = useDocs('strategy', workspace.id).filter((s) => s.workspaceId === workspace.id);
  const peers = useDocs('peer', workspace.id).filter((p) => p.workspaceId === workspace.id);
  // The formats, as the Making shelf on Workflows shows them: the brand's own, the ones to study, and the shipped ones.
  const { formats, studies } = useFormats(workspace.id);
  const captures = useDocs('capture', workspace.id).filter((c) => c.workspaceId === workspace.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const assets = useDocs('libraryItem', workspace.id).filter((i) => i.workspaceId === workspace.id);
  const turned = useDocs('concept', workspace.id).filter((c) => c.workspaceId === workspace.id && c.data.status === 'rejected' && c.data.rejectReason.trim()).slice().reverse();
  // Changes to how things get made are decided on the Workflows page, not here.
  const suggestions = useDocs('suggestion', workspace.id).filter((s) => s.data.status === 'open' && /^(peer|account|workspace|note|library|strategy|plan|recipe)_/.test(s.data.op));
  const libraryItems = useDocs('libraryItem', workspace.id);
  /** A name the studio suggests for a file not named yet, from what it shows. It sits on the asset until accepted or changed. */
  const nameOffer = (itemId: string) => {
    const found = suggestions.find((s) => s.data.op === 'library_save' && (s.data.input as { id?: string }).id === itemId);
    const name = (found?.data.input as { item?: { name?: unknown } } | undefined)?.item?.name;
    return found && typeof name === 'string' && name.trim() && libraryItems.some((i) => i.id === itemId && !i.data.named) ? { id: found.id, name: name.trim() } : null;
  };
  const asked = suggestions.filter((s) => !(s.data.op === 'library_save' && nameOffer(String((s.data.input as { id?: string }).id ?? ''))));
  const flows = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const task = useTask(workspace.id, 'brand');
  const main = useRef<HTMLDivElement>(null);

  // The address says which item is open, or which section to stand at.
  const open = selected && !sectionIds.has(selected) ? selected : '';
  const [at, setAt] = useState<BrandSection>(sectionIds.has(selected) ? selected as BrandSection : 'basics');
  const [adding, setAdding] = useState<{ section: BrandSection; anchor: HTMLElement } | null>(null);
  const [usedFor, setUsedFor] = useState<{ section: BrandSection; anchor: HTMLElement } | null>(null);
  const [filter, setFilter] = useState('all');
  const [choice] = useChoice(workspace.id, 'brand');
  const [renaming, setRenaming] = useState('');
  const [newName, setNewName] = useState('');
  const [any, setAny] = useState('');
  const [filing, setFiling] = useState(false);
  const [over, setOver] = useState(false);
  const [edits, setEdits] = useState<Partial<Data<'workspace'>>>({});
  const [saving, setSaving] = useState(false);
  const onOpen = (target: string) => go('brand', target === open ? '' : target);
  const jump = (id: BrandSection) => { setAt(id); document.getElementById(`b-${id}`)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }); };

  useEffect(() => {
    if (!selected) return;
    requestAnimationFrame(() => document.getElementById(`b-${selected.replace(/^part-/, '')}`)?.scrollIntoView({ block: sectionIds.has(selected) ? 'start' : 'nearest' }));
    if (sectionIds.has(selected)) setAt(selected as BrandSection);
  }, [selected]);
  // The rail follows the page as it scrolls.
  const onScroll = () => {
    const box = main.current;
    if (!box) return;
    const top = box.getBoundingClientRect().top + 90;
    let now: BrandSection = 'basics';
    for (const id of sectionIds) { const el = document.getElementById(`b-${id}`); if (el && el.getBoundingClientRect().top <= top) now = id as BrandSection; }
    if (now !== at) setAt(now);
  };

  const parts = brandParts(reads, workspace.id);
  const filled = parts.filter((p) => p.state === 'full' || p.state === 'ask').length;
  const missing = parts.filter((p) => p.state !== 'full' && p.missing).map((p) => p.missing);
  const stateOf = (id: BrandSection) => parts.find((p) => p.section === id)?.state ?? 'empty';
  const usedIn = (id: BrandSection) => { const seen = new Set<string>(); return kindsIn(id).flatMap((k) => usedBy(k.key, flows)).filter((u) => !seen.has(`${u.workflow}/${u.stepId}`) && seen.add(`${u.workflow}/${u.stepId}`)); };

  // ---- Basics, saved together ----
  const now = { ...data, ...edits };
  const dirty = Object.entries(edits).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(data[k as keyof typeof data]));
  const edit = (patch: Partial<Data<'workspace'>>) => setEdits((e) => ({ ...e, ...patch }));
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!now.name.trim() || !dirty) return;
    setSaving(true);
    op('workspace_update', { id: workspace.id, patch: edits }, workspace.id).then(() => { setEdits({}); toast('Saved. The version before stays in history.'); }).catch(failed).finally(() => setSaving(false));
  };
  const fromOf = (field: string) => { const o = data.origins[field]; return o ? originWords({ at: workspace.createdAt, ...o }).line : (data as Record<string, unknown>)[field] ? 'You typed it' : ''; };
  const site = readSite(workspace);

  // ---- The rows of each section ----
  const noteRow = (n: Doc<'note'>, tag: string): Row => ({ id: n.id, open: n.id, title: n.data.title || n.data.text.split(/(?<=[.!?])\s/)[0]!.slice(0, 90), text: n.data.title ? n.data.text : n.data.text.split(/(?<=[.!?])\s/).slice(1).join(' '), tag, src: n, pend: n.data.proposed, off: !n.data.active && !n.data.proposed });
  const shownNotes = notes.filter((n) => !n.data.replaces || n.data.proposed);
  const voice = shownNotes.filter((n) => n.data.topic === 'voice').map((n) => noteRow(n, VOICE_KIND_LABEL[n.data.voiceKind]));
  const lookNotes = shownNotes.filter((n) => LOOK_TOPICS.includes(n.data.topic)).map((n) => noteRow(n, n.data.topic === 'video' ? 'Video' : 'Look'));
  const lessonNotes = shownNotes.filter((n) => !LOOK_TOPICS.includes(n.data.topic) && n.data.topic !== 'voice' && isLesson(n)).map((n) => noteRow(n, 'Lesson'));
  const general = shownNotes.filter((n) => GENERAL_TOPICS.includes(n.data.topic) && !isLesson(n)).map((n) => noteRow(n, ({ facts: 'Fact', taste: 'Taste', process: 'How you work', other: 'Note' } as Record<string, string>)[n.data.topic] ?? 'Note'));
  const peerRows = (kind: 'competitor' | 'creator'): Row[] => peers.filter((p) => p.data.kind === kind).map((p) => ({
    id: p.id, open: p.id, title: p.data.name, tag: kind === 'creator' ? (p.data.inUse ? 'In use' : 'Creator') : 'Competitor', src: p, off: !p.data.active,
    text: [[p.data.platform ? PLATFORM_LABEL[p.data.platform] : '', p.data.audience !== null ? `${compact(p.data.audience)} followers` : '', p.data.perWeek !== null ? `${p.data.perWeek} posts a week` : ''].filter(Boolean).join(', '), p.data.summary || p.data.style || p.data.fit].filter(Boolean).join('. '),
  }));
  const accountRows: Row[] = accounts.map((a) => ({
    id: a.id, open: a.id, title: a.data.name, tag: a.data.type === 'brand' ? 'Brand' : 'Person', src: a,
    text: [a.data.role, a.data.platforms.map((p) => `${PLATFORM_LABEL[p.platform]}${p.handle ? ` ${p.handle}` : ''}${p.audience !== null ? `, ${compact(p.audience)} ${p.unit}` : ''}`).join('. '), a.data.voice ? 'Voice written.' : 'No voice yet.'].filter(Boolean).join('. '),
  }));
  const strategy = lockedStrategy(strategies) ?? draftStrategy(strategies);
  const palette = data.look.palette;
  const lookRows: Row[] = [
    { id: 'look-colors', open: 'part-look', title: palette.length || data.look.type || data.look.notes ? 'Colors and type' : 'No colors or type yet', text: [data.look.type, data.look.notes].filter(Boolean).join('. '), tag: 'Palette', srcLine: `${fromOf('look') || 'Set them yourself, or have the website read'} · v${workspace.rev}`,
      extra: palette.length ? <><div className="swatches">{palette.map((c, i) => <i key={i} style={{ background: c.hex }} title={`${c.name} ${c.hex}`.trim()} />)}</div>{(data.look.type || data.look.notes) && <p>{[data.look.type, data.look.notes].filter(Boolean).join('. ')}</p>}</> : undefined },
    ...lookNotes,
  ];
  const formatRows: Row[] = [
    { id: 'types', open: 'part-types', title: data.postTypes.length ? data.postTypes.map((t) => FORMAT_LABEL[t]).join(', ') : 'Whatever fits the accounts and strategy', tag: 'Types wanted', srcLine: `${fromOf('postTypes') || 'You pick these'} · v${workspace.rev}`,
      text: data.postTypes.length ? `${data.postTypes.map((t) => `${data.typeAsks[t]?.count ?? 1} ${FORMAT_LABEL[t].toLowerCase()}`).join(', ')} each time ideas are generated.` : 'No types picked. Pick the kinds of posts you want ideas for.' },
    ...formats.filter((f) => !f.shipped).map((f): Row => ({ id: `format-${f.key}`, open: `format:${f.key}`, title: f.name, text: `${kindName(f.kind)}. ${f.works}`, tag: 'Yours', srcLine: originTag(f), off: !f.active })),
    ...studies.map((s): Row => ({ id: `study-${s.id}`, open: `study:${s.id}`, title: s.data.name, tag: 'To study', srcLine: `${FORMAT_LABEL[s.data.format]} · seen in ${s.data.captureIds.length} ${s.data.captureIds.length === 1 ? 'post' : 'posts'}`,
      text: `Not a format yet. A shape seen in real posts that no format here covers, noted so it can be studied. Ideas in it wait until you study it on Workflows and save the format.${s.data.says ? ` ${s.data.says}` : ''}` })),
    ...formats.filter((f) => f.shipped).map((f): Row => ({ id: `format-${f.key}`, open: `format:${f.key}`, title: f.name, text: `${kindName(f.kind)}. ${f.works}`, tag: 'Shipped', srcLine: 'Shipped. Not studied from real posts', off: !f.active })),
  ];
  const sourceRows: Row[] = captures.filter((c) => c.data.status !== 'blocked').map((c) => ({
    id: c.id, open: c.id, title: c.data.title || c.data.url, tag: c.data.status === 'reading' ? 'Reading' : c.data.analysis ? 'Broken down' : 'Read', src: c,
    text: [c.data.account, c.data.platform === 'web' ? 'Web' : PLATFORM_LABEL[c.data.platform], c.data.stats.views !== null ? `${compact(c.data.stats.views)} views` : '', c.data.analysis?.whyItWorks ?? ''].filter(Boolean).join('. '),
  }));
  const lessonRows: Row[] = [...turned.map((c): Row => ({ id: c.id, open: c.id, title: `“${c.data.title}”`, text: `Turned down: ${c.data.rejectReason}`, tag: 'Turned down', srcLine: `You wrote the reason in Backlog · v${c.rev}` })), ...lessonNotes];
  const spend = data.budget.monthlyLimit ? `Spend up to ${data.budget.monthlyLimit} ${data.budget.unit} a month` : 'No monthly spending limit';
  const checkers = useCheckers();
  const prefRows: Row[] = [
    { id: 'spend', open: 'part-preferences', title: spend, text: 'Every paid picture or clip is priced first and waits for your yes.', tag: 'Spending', srcLine: `${fromOf('budget') || 'You set it'} · v${workspace.rev}` },
    { id: 'sched', open: 'part-preferences', title: data.scheduling === 'agent' ? 'Agents propose a schedule, you approve it' : 'Agents ask before scheduling anything', text: '', tag: 'Scheduling', srcLine: `${fromOf('scheduling') || 'You set it'} · v${workspace.rev}` },
    { id: 'checks', open: 'part-preferences', title: `Checks: ${checkWords(workspace, checkers).replace(/^The/, 'the')}`, text: 'Nothing goes to a second agent unless you pick one.', tag: 'Checks', srcLine: `${data.checkBy ? 'You chose it' : 'Not chosen yet'} · v${workspace.rev}` },
    { id: 'never', open: 'part-never-cite', title: data.droppedPeers.length ? `Never cite: ${data.droppedPeers.map((p) => p.name).join(', ')}` : 'Never cite: nobody yet', text: 'Research never reads, cites or adds them again.', tag: 'Removed', srcLine: `You removed them · v${workspace.rev}` },
  ];
  const count: Partial<Record<BrandSection, number | string>> = {
    accounts: accounts.length, strategy: strategy ? `v${strategy.data.version}` : '', voice: voice.length, look: lookRows.length - (palette.length || data.look.type || data.look.notes ? 0 : 1), assets: assets.length,
    competitors: peerRows('competitor').length, creators: peerRows('creator').length, formats: formatRows.length, sources: sourceRows.length, lessons: lessonRows.length, notes: general.length,
  };

  // ---- Waiting for your OK ----
  const offered = notes.filter((n) => n.data.proposed);
  const unnamed = assets.filter((a) => !a.data.named);
  const waiting = offered.length + asked.length + unnamed.length;
  const look = () => {
    const first = offered[0]?.id ?? unnamed[0]?.id;
    if (first) go('brand', first);
    // The changes an agent asks for are answered in the Agent popover.
    else openChat();
  };

  // ---- Add anything: a link is read, a file is kept, words become a note. Each says where it went. ----
  const fileAny = async (files: File[] = []) => {
    const words = any.trim();
    if (!files.length && words.length < 3) return;
    setFiling(true);
    try {
      if (files.length) {
        for (const file of files) {
          if (file.type.startsWith('image/')) {
            const made = await op<{ id: string }>('library_save', { workspaceId: workspace.id, item: { kind: 'reference', name: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80) || 'New asset', named: false } }, workspace.id);
            await op('library_picture', { id: made.id, media: (await upload(file)).id }, workspace.id);
            // The studio suggests a name from what the file shows. It stays "needs a name" until the person accepts or changes it.
            if (choice.provider) void send(workspace.id, 'brand', choice, nameAsset(made.id, file.name)).catch(() => {});
            toast(choice.provider ? 'Kept under Assets. The studio is suggesting a name. Accept it or change it.' : 'Kept under Assets. Give it a name so steps can call it.', { label: 'Open', run: () => go('brand', made.id) });
          } else {
            await op('capture_import', { media: (await upload(file)).id, title: file.name }, workspace.id);
            toast('Filed under Sources read. The studio is reading it.', { label: 'Open', run: () => go('brand', 'sources') });
          }
        }
      } else if (/^(https?:\/\/|www\.)\S+$/i.test(words)) {
        const found = await op<{ id: string }>('capture_url', { url: words }, workspace.id);
        toast('Filed under Sources read. The studio is reading it.', { label: 'Open', run: () => go('brand', found.id) });
      } else {
        const saved = await op<{ id: string }>('note_save', { workspaceId: workspace.id, text: words.slice(0, 1500), original: words.slice(0, 2000) }, workspace.id);
        toast('Filed under General notes. Open it to move it.', { label: 'Open', run: () => go('brand', saved.id) });
      }
      setAny('');
    } catch (error) {
      failed(error as Error);
    } finally {
      setFiling(false);
    }
  };

  const rename = (item: Doc<'libraryItem'>, name = newName.trim()) => op('library_save', { id: item.id, item: { name, named: true } }, workspace.id)
    .then(() => {
      // The suggestion is answered by the name the person saved, whichever it was.
      const offer = nameOffer(item.id);
      if (offer) void op('suggestion_decide', { id: offer.id, allow: false }, workspace.id).catch(() => {});
    })
    .then(() => { setRenaming(''); toast(item.data.named ? 'Renamed. Steps call it by the new name.' : 'Named. Steps and prompts can call it now.'); }).catch(failed);

  const section = (id: BrandSection, say: string, body: ReactNode, add: string | null = 'Add', extra?: ReactNode) => {
    const used = usedIn(id);
    return (
      <section className="w-bsec" id={`b-${id}`} key={id}>
        <div className="bsec-h">
          <h2>{SECTION_NAME[id]}</h2>
          {count[id] ? <span className="w-cnt">{count[id]}</span> : null}
          <button type="button" className="usedby" onClick={(e) => setUsedFor({ section: id, anchor: e.currentTarget })}><Icon svg={W.workflows} />Used by {used.length} {used.length === 1 ? 'step' : 'steps'}</button>
          {extra}
          {add && <button type="button" className="btn sm" onClick={(e) => setAdding({ section: id, anchor: e.currentTarget })}><Icon svg={W.plus} />{add}</button>}
        </div>
        <p className="w-say">{say}</p>
        {body}
      </section>
    );
  };
  const empty = (words: string) => <div className="krows"><div className="krow flat"><p>{words}</p></div></div>;
  const AK: Array<[string, string, (i: Doc<'libraryItem'>) => boolean]> = [
    ['all', 'All', () => true], ['product', 'Products', (i) => i.data.kind === 'product'], ['environment', 'Places', (i) => i.data.kind === 'environment'], ['character', 'People', (i) => i.data.kind === 'character'],
    ['brand_kit', 'Brand kit', (i) => i.data.kind === 'brand_kit'], ['guidelines', 'Files', (i) => i.data.kind === 'guidelines'], ['reference', 'References', (i) => !['product', 'environment', 'character', 'brand_kit', 'guidelines'].includes(i.data.kind)],
  ];
  const shownAssets = [...assets].sort((a, b) => Number(a.data.named) - Number(b.data.named)).filter(AK.find(([k]) => k === filter)![2]);
  const groupName = (id: BrandSection) => BRAND_GROUPS.find((g) => g.sections[0] === id)?.name;

  return (
    <div className="bw fill">
      <HeadSlot><button type="button" className="btn sm" onClick={() => go('workflows', 'setup')}><Icon svg={W.workflows} />How this was set up</button></HeadSlot>
      <div className={`w-brand${open ? ' open' : ''}`}>
        <nav className="w-rail" aria-label="Parts of the brand">
          {BRAND_GROUPS.map((g) => (
            <div key={g.name}>
              <p>{g.name}</p>
              {g.sections.map((id) => (
                <button type="button" key={id} className={at === id ? 'on' : ''} aria-current={at === id || undefined} onClick={() => jump(id)} title={stateOf(id) === 'ask' ? 'Something here waits for your OK' : stateOf(id) === 'half' ? 'Partly filled' : stateOf(id) === 'empty' ? 'Empty' : 'Filled'}>
                  <i className={`w-dot ${stateOf(id) === 'full' ? '' : stateOf(id) === 'ask' ? 'ask' : stateOf(id) === 'half' ? 'half' : 'none'}`} />{SECTION_NAME[id].replace('Content types and formats', 'Types and formats')}{count[id] ? <em>{count[id]}</em> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="bmain" ref={main} onScroll={onScroll}>
          <h1>{data.name}</h1>
          <p className="w-sub">Everything the studio knows and owns for this brand. Workflow steps read from here and nowhere else. Every item says where it came from, which steps use it, and keeps its past versions.</p>
          <div className="w-meter">
            <span className="mbar"><i style={{ width: `${Math.round((filled / parts.length) * 100)}%` }} /></span>
            <b>{filled} of {parts.length} parts filled</b>
            <span>{missing.length ? `Missing: ${missing.slice(0, 2).join(', ')}${missing.length > 2 ? `, and ${missing.length - 2} more` : ''}.` : 'Nothing is missing.'}</span>
            {missing.length > 0 && <button type="button" className="btn sm" onClick={() => go('workflow', 'fill-missing')}><Icon svg={W.spark} />Fill what is missing</button>}
          </div>
          <form className={`anyb${over ? ' over' : ''}`} onSubmit={(e) => { e.preventDefault(); void fileAny(); }}
            onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void fileAny([...e.dataTransfer.files]); }}>
            <Icon svg={W.plus} />
            <input value={any} onChange={(e) => setAny(e.target.value)} placeholder="Add anything: paste a link, drop a file, or type what the studio should know" aria-label="Add anything" />
            <button className="btn sm" disabled={filing || any.trim().length < 3}>{filing ? 'Filing' : 'Add'}</button>
          </form>
          {waiting > 0 && (
            <div className="okbar" data-you style={{ marginTop: 10 }}>
              <NeedsYou>{waiting === 1 ? 'Waits for your OK' : `${waiting} wait for your OK`}</NeedsYou>
              <span>{[offered.length ? `${offered.length} ${offered.length === 1 ? 'note' : 'notes'} an agent read on the web` : '', asked.length ? `${changesWord(asked.length)} an agent asks for, in the Agent chat` : '', unnamed.length ? `${unnamed.length} ${unnamed.length === 1 ? 'asset needs' : 'assets need'} a name` : ''].filter(Boolean).join(', ')}.</span>
              <button type="button" className="btn sm" onClick={look}>{offered.length || unnamed.length ? 'Look' : 'Open the Agent chat'}</button>
            </div>
          )}
          <ChangesInChat id={`brand-changes:${workspace.id}`} workspaceId={workspace.id} asked={asked} about="An agent that has read the web cannot change Brand by itself. Say yes or no to each." />

          <p className="grpl">{groupName('basics')}</p>
          <section className="w-bsec" id="b-basics">
            <div className="bsec-h">
              <h2>Basics</h2>
              <button type="button" className="usedby" onClick={(e) => setUsedFor({ section: 'basics', anchor: e.currentTarget })}><Icon svg={W.workflows} />Used by {usedIn('basics').length} steps</button>
              {site && !('website' in edits) && <button type="button" className="btn sm" disabled={!task.ready || task.busy} title="Runs the workflow Read the website" onClick={() => void task.run(site)}><Icon svg={W.web} />{site.label}</button>}
              <button type="button" className="btn sm" onClick={() => onOpen('part-basics')}><Icon svg={W.hist} />History</button>
            </div>
            <form className="fields" onSubmit={save}>
              <label className="w-field"><span>Brand name</span><input className="nin" value={now.name} maxLength={120} required onChange={(e) => edit({ name: e.target.value })} /><small>{fromOf('name')}</small></label>
              <label className="w-field"><span>Website<em>optional</em></span><input className="nin" value={now.website} maxLength={300} inputMode="url" placeholder="No website yet is fine" onChange={(e) => edit({ website: e.target.value })} /><small>{fromOf('website')}</small></label>
              <label className="w-field"><span>Address<em>optional</em></span><input className="nin" value={now.address} maxLength={300} onChange={(e) => edit({ address: e.target.value })} /><small>{fromOf('address')}</small></label>
              <label className="w-field"><span>Phone<em>optional</em></span><input className="nin" value={now.phone} maxLength={60} onChange={(e) => edit({ phone: e.target.value })} /><small>{fromOf('phone')}</small></label>
              <label className="w-field" style={{ gridColumn: '1/-1' }}><span>What it sells, and to whom</span><textarea className="nin" rows={3} value={now.about} maxLength={4000} onChange={(e) => edit({ about: e.target.value })} /><small>{fromOf('about')}</small></label>
              <div className="w-field"><Kind value={now.kind} onChange={(kind) => edit({ kind })} /></div>
              <label className="w-field"><span>Time zone</span><input className="nin" value={now.timezone} maxLength={60} onChange={(e) => edit({ timezone: e.target.value })} /></label>
              <button hidden />
            </form>
          </section>
          {section('accounts', 'Who posts, where, and how each one sounds.', accountRows.length ? <Rows rows={accountRows} open={open} onOpen={onOpen} name="accounts" /> : empty('No account yet. Add the brand’s own account, and anyone who posts for it.'))}
          {section('strategy', 'The goal, the pillars and how often each account posts. Once locked, only you change it.', <div className="bsec-body"><Strategy workspace={workspace} /></div>, null,
            strategy && <button type="button" className="btn sm" onClick={() => onOpen(strategy.id)}><Icon svg={W.hist} />History</button>)}

          <p className="grpl">{groupName('voice')}</p>
          {section('voice', 'How the brand sounds: rules, words to use, words to never use, and lines that sound right.', voice.length ? <Rows rows={voice} open={open} onOpen={onOpen} name="voice notes" /> : empty('No voice notes yet. Type a rule, or have an agent learn the voice from real posts.'))}
          {section('look', 'Colors, type and the look they like. Agents read this before making any picture or graphic.', <Rows rows={lookRows} open={open} onOpen={onOpen} name="look notes" />)}

          <p className="grpl">{groupName('assets')}</p>
          {section('assets', 'What the brand owns and shows. You name each asset, and steps and prompts call it by that name. A sheet keeps a person, product or place looking the same in every picture and clip.', (
            <>
              <div className="afil">{AK.map(([k, label, fits]) => <button type="button" key={k} className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}<em>{assets.filter(fits).length}</em></button>)}</div>
              <div className="w-sheets">
                {shownAssets.map((item) => {
                  const cover = item.data.media[0]?.media;
                  const rn = renaming === item.id || (!item.data.named && renaming !== `skip-${item.id}`);
                  const offer = nameOffer(item.id);
                  const shownName = offer?.name ?? item.data.name;
                  const state = !item.data.named ? 'needs a name' : item.data.check ? 'check details' : item.data.approved ? 'approved' : 'draft';
                  return (
                    <div key={item.id} id={`b-${item.id}`} className={`w-sheet${open === item.id ? ' on' : ''}${rn ? ' rn' : ''}`}>
                      <i role="button" tabIndex={0} onClick={() => onOpen(item.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(item.id)} aria-label={`Open ${item.data.name}`} style={cover ? { backgroundImage: `url(/media/${cover})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>{!cover && <Icon svg={item.data.kind === 'guidelines' ? W.file : item.data.kind === 'character' ? W.user : W.img} />}</i>
                      {rn ? (
                        <>
                          <form className="rnrow" onSubmit={(e) => { e.preventDefault(); if ((renaming === item.id ? newName : shownName).trim()) void (renaming === item.id ? rename(item) : rename(item, shownName)); }}>
                            <input className="nin" value={renaming === item.id ? newName : shownName} maxLength={160} aria-label="Name" onFocus={() => { if (renaming !== item.id) { setRenaming(item.id); setNewName(shownName); } }} onChange={(e) => { setRenaming(item.id); setNewName(e.target.value); }} onKeyDown={(e) => e.key === 'Escape' && setRenaming(item.data.named ? '' : `skip-${item.id}`)} />
                            <button className="btn sm pri">{item.data.named ? 'Save name' : 'Use this name'}</button>
                          </form>
                          <small>{item.data.named ? 'steps call it by this name' : offer ? 'new · suggested from what it shows' : 'new · name it so steps can call it'}</small>
                        </>
                      ) : (
                        <>
                          <span className="w-nm"><b role="button" tabIndex={0} onClick={() => onOpen(item.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(item.id)}>{item.data.name}</b><button type="button" title="Rename" aria-label={`Rename ${item.data.name}`} onClick={() => { setRenaming(item.id); setNewName(item.data.name); }}><Icon svg={W.pen} /></button></span>
                          <small>{({ character: 'person', environment: 'place' } as Record<string, string>)[item.data.kind] ?? LIBRARY_LABEL[item.data.kind].replace(/ sheet$/, '').toLowerCase()} · {state}</small>
                        </>
                      )}
                    </div>
                  );
                })}
                {(filter === 'all' || filter === 'character') && !assets.some((a) => a.data.kind === 'character') && (
                  <button type="button" className="w-sheet none" onClick={(e) => setAdding({ section: 'assets', anchor: e.currentTarget })}><i><Icon svg={W.user} /></i><b>No people yet</b><small>add who is on camera</small></button>
                )}
              </div>
            </>
          ))}

          <p className="grpl">{groupName('competitors')}</p>
          {section('competitors', 'Businesses that sell the same kind of thing to the same buyers.', peerRows('competitor').length ? <Rows rows={peerRows('competitor')} open={open} onOpen={onOpen} name="competitors" /> : empty('No competitors yet. Type one, or have an agent find three that post.'))}
          {section('creators', 'Influencers whose structure and pacing are worth borrowing. Never their footage or words.', peerRows('creator').length ? <Rows rows={peerRows('creator')} open={open} onOpen={onOpen} name="creators" /> : empty('No creators yet. Type one, or have an agent find some.'))}

          <p className="grpl">{groupName('formats')}</p>
          {section('formats', `What they usually make, and the ${formats.length} formats ideas are made in: your own, the ones the studio ships, and ${studies.length ? `${studies.length} still to study` : 'none still to study'}. The same list as the Making shelf on Workflows.`, <Rows rows={formatRows} open={open} onOpen={(t) => (t.startsWith('format:') ? go('format', t.slice(7)) : t.startsWith('study:') ? go('workflows', 'making') : onOpen(t))} name="types and formats" />)}
          {section('sources', 'Real posts the studio has read and broken down. They are the evidence. Ideas cite them and formats are learned from them.', (
            <>
              <Setup />
              {sourceRows.length ? <Rows rows={sourceRows} open={open} onOpen={onOpen} name="posts" /> : empty('Nothing read yet. Paste a link, or have an agent go looking.')}
            </>
          ), 'Add a post')}
          {section('lessons', 'Why ideas were turned down, and what past campaigns taught. Research reads these so it does not pitch the same thing twice.', lessonRows.length ? <Rows rows={lessonRows} open={open} onOpen={onOpen} name="lessons" /> : empty('Nothing yet. When you turn an idea down in the Backlog, the reason is kept here.'), 'Add a lesson')}

          <p className="grpl">{groupName('notes')}</p>
          {section('notes', 'Anything else the AI should know while it researches and makes things.', general.length ? <Rows rows={general} open={open} onOpen={onOpen} name="notes" /> : empty('No notes yet. Type anything the studio should always get right.'))}
          {section('prefs', 'How you like the studio to work for this brand.', <Rows rows={prefRows} open={open} onOpen={onOpen} name="preferences" />, null)}

          <div className={`savebar${dirty ? ' on' : ''}`} inert={!dirty}>
            <span>Unsaved changes to the basics</span>
            <button type="button" className="btn sm" onClick={() => setEdits({})}>Discard</button>
            <button type="button" className="btn sm pri" disabled={saving} onClick={() => save()}>Save</button>
          </div>
        </div>
        {open && <Drawer workspace={workspace} target={open} onClose={() => swap('brand')} />}
      </div>
      {adding && <AddPop workspace={workspace} section={adding.section} anchor={adding.anchor} onClose={() => setAdding(null)} onOpen={(target) => go('brand', target)} />}
      {usedFor && (
        <Pop anchor={usedFor.anchor} title={`Steps that read ${SECTION_NAME[usedFor.section].toLowerCase()}`} sub={kindsIn(usedFor.section).map((k) => k.says).join(' ')} onClose={() => setUsedFor(null)} width={360}>
          <div className="waitl">
            {usedIn(usedFor.section).map((u) => <button type="button" key={`${u.workflow}/${u.stepId}`} className="waitl-r" onClick={() => { setUsedFor(null); go('workflow', u.workflow); }}><b>{u.workflowTitle}</b><small>{u.stepTitle}</small></button>)}
            {!usedIn(usedFor.section).length && <p className="kr-say">No step reads this yet. Add it to a step on the Workflows page.</p>}
            <button type="button" className="lk" onClick={() => { setUsedFor(null); go('workflows'); }}>All workflows</button>
          </div>
        </Pop>
      )}
    </div>
  );
}
