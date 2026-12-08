// The three ways anything gets into Brand: type it, paste a link or drop a file, or have an agent find it.
// The agent way names the workflow it runs, so nothing happens that cannot be read first.
import { useRef, useState, type FormEvent } from 'react';

import { PLATFORMS, VOICE_KINDS, type Data, type Doc } from '@studio/shared/domain';
import type { BrandSection } from '@studio/shared/knowledge';
import { VOICE_KIND_LABEL } from '@studio/shared/knowledge';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { workflowsFor } from '@studio/shared/workflows';
import { send, useChoice, useTask } from '../lib/ask.ts';
import { op, upload } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { findAccounts, findCompetitors, findCreators, findSources, learnFormat, learnVoice, nameAsset, readSite, sheetsFromSite, type Task } from '../lib/tasks.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { AccountForm } from './Accounts.tsx';

type AssetKind = Data<'libraryItem'>['kind'];
const ASSET_KINDS: Array<[AssetKind, string]> = [['product', 'A product'], ['character', 'A person'], ['environment', 'A place'], ['brand_kit', 'Brand kit: logo, marks'], ['guidelines', 'Guidelines: a file'], ['reference', 'A reference']];
const NOTE_TOPICS: Array<[Data<'note'>['topic'], string]> = [['facts', 'A fact to get right'], ['taste', 'Taste'], ['process', 'How you work'], ['other', 'Something else']];
const TITLE: Record<BrandSection, string> = {
  basics: 'Add to the basics', accounts: 'Add an account', strategy: 'Strategy', voice: 'Add to the voice', look: 'Add to the look', assets: 'Add an asset', competitors: 'Add a competitor', creators: 'Add a creator',
  formats: 'Add a type or a format', sources: 'Add a post', lessons: 'Add a lesson', notes: 'Add a note', prefs: 'Preferences',
};

export function AddPop({ workspace, section, anchor, onClose, onOpen }: { workspace: Doc<'workspace'>; section: BrandSection; anchor: HTMLElement; onClose: () => void; onOpen: (target: string) => void }) {
  const task = useTask(workspace.id, 'brand');
  const accounts = useDocs('account', workspace.id).filter((a) => a.workspaceId === workspace.id);
  const flows = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const [words, setWords] = useState('');
  const [name, setName] = useState('');
  const [choice] = useChoice(workspace.id, 'brand');
  const [link, setLink] = useState('');
  const [voiceKind, setVoiceKind] = useState<Exclude<(typeof VOICE_KINDS)[number], ''>>('rule');
  const [topic, setTopic] = useState<Data<'note'>['topic']>('facts');
  const [platform, setPlatform] = useState('instagram');
  const [assetKind, setAssetKind] = useState<AssetKind>('product');
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const done = (said: string, open?: string) => { toast(said); onClose(); if (open) onOpen(open); };
  const act = <T,>(job: Promise<T>, then: (result: T) => void) => { setBusy(true); job.then(then).catch(failed).finally(() => setBusy(false)); };
  const note = (e: FormEvent, extra: Record<string, unknown>, said: string) => {
    e.preventDefault();
    act(op<{ id: string }>('note_save', { workspaceId: workspace.id, text: words.trim(), original: words.slice(0, 2000), ...extra }, workspace.id), (saved) => done(said, saved.id));
  };
  const peer = (e: FormEvent, kind: 'competitor' | 'creator') => {
    e.preventDefault();
    const given = name.trim();
    act(op<{ id: string }>('peer_save', { workspaceId: workspace.id, peer: { kind, name: given, platform, ...(given.startsWith('@') ? { handle: given } : {}) } }, workspace.id), (made) => done('Added.', made.id));
  };
  const read = (e: FormEvent) => {
    e.preventDefault();
    act(op<{ id: string; existing?: boolean }>('capture_url', { url: link.trim() }, workspace.id), (found) => done(found.existing ? 'Already read. Here it is.' : 'Reading it now. It shows under Sources read.', found.id));
  };
  const files = async (list: File[]) => {
    if (!list.length) return;
    setBusy(true);
    try {
      if (section === 'sources') {
        for (const file of list) await op('capture_import', { media: (await upload(file)).id, title: file.name }, workspace.id);
        done(list.length === 1 ? 'Added. The studio is reading it.' : `Added ${list.length}. The studio is reading them.`);
      } else {
        const typed = name.trim();
        const called = typed || list[0]!.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80) || 'New asset';
        const made = await op<{ id: string }>('library_save', { workspaceId: workspace.id, item: { kind: section === 'look' ? 'brand_kit' : assetKind, name: called, named: Boolean(typed) } }, workspace.id);
        for (const file of list.filter((f) => f.type.startsWith('image/'))) await op('library_picture', { id: made.id, media: (await upload(file)).id }, workspace.id);
        const pictured = list.some((f) => f.type.startsWith('image/'));
        if (!typed && pictured && choice.provider) void send(workspace.id, 'brand', choice, nameAsset(made.id, called)).catch(() => {});
        done(typed ? 'Added.' : pictured && choice.provider ? 'Added. The studio is suggesting a name. Accept it or change it.' : 'Added. Give it a name so steps can call it.', made.id);
      }
    } catch (error) {
      failed(error as Error);
    } finally {
      setBusy(false);
    }
  };
  const asset = (e: FormEvent) => {
    e.preventDefault();
    act(op<{ id: string }>('library_save', { workspaceId: workspace.id, item: { kind: assetKind, name: name.trim() } }, workspace.id), (made) => done('Added. Add its pictures on the sheet.', made.id));
  };

  // The agent way, when a shipped workflow does this job.
  const found: Array<Task | { label: string; text: string } | null> =
    section === 'accounts' ? [findAccounts(workspace)]
    : section === 'voice' ? accounts.slice(0, 3).map((a) => ({ ...learnVoice(a), label: `Learn the voice of ${a.data.name}` }))
    : section === 'assets' ? [sheetsFromSite(workspace)]
    : section === 'competitors' ? [findCompetitors(workspace)]
    : section === 'creators' ? [findCreators(workspace)]
    : section === 'formats' ? [learnFormat(workspace)]
    : section === 'sources' ? [findSources(workspace)]
    : section === 'notes' || section === 'basics' ? [readSite(workspace)]
    : [];
  const jobs = found.filter((j): j is Task => Boolean(j));
  const runs = (job: Task) => (job.workflow ? flows.find((w) => w.key === job.workflow!.key)?.title : undefined);

  return (
    <Pop anchor={anchor} title={TITLE[section]} onClose={onClose} width={400}>
      <div className="addways">
        {section === 'accounts' && <div className="way"><b>Type it</b><AccountForm workspace={workspace} account={null} onDone={onClose} /></div>}
        {section === 'voice' && (
          <form className="way" onSubmit={(e) => note(e, { topic: 'voice', voiceKind }, 'Saved to Voice.')}>
            <b>Type it</b>
            <select className="nin" value={voiceKind} aria-label="Kind of voice note" onChange={(e) => setVoiceKind(e.target.value as typeof voiceKind)}>{VOICE_KINDS.filter((k) => k !== '').map((k) => <option key={k} value={k}>{VOICE_KIND_LABEL[k]}</option>)}</select>
            <textarea className="nin" value={words} maxLength={1500} placeholder="Numbers over adjectives: say 94 °C, never hot" aria-label="The voice note" autoFocus onChange={(e) => setWords(e.target.value)} />
            <div className="r"><button className="btn sm pri" disabled={busy || words.trim().length < 3}>Save</button></div>
          </form>
        )}
        {section === 'look' && (
          <>
            <form className="way" onSubmit={(e) => note(e, { topic: 'visual' }, 'Saved to Styles and colors.')}>
              <b>Type it</b>
              <textarea className="nin" value={words} maxLength={1500} placeholder="One window, warm surfaces, no studio light" aria-label="A note on the look" autoFocus onChange={(e) => setWords(e.target.value)} />
              <div className="r"><button className="btn sm pri" disabled={busy || words.trim().length < 3}>Save</button><button type="button" className="lk" onClick={() => { onClose(); onOpen('part-look'); }}>Set colors and type</button></div>
            </form>
            <div className="way"><b>Drop a file</b><small>A logo, a mark or a guidelines file. It is kept under Assets as the brand kit.</small><div className="r"><button type="button" className="btn sm" disabled={busy} onClick={() => picker.current?.click()}><Icon svg={W.file} />Choose files</button></div></div>
          </>
        )}
        {section === 'assets' && (
          <>
            <form className="way" onSubmit={asset}>
              <b>Name it</b>
              <small>You name each asset. Steps and prompts call it by that name.</small>
              <div className="r">
                <input className="nin" value={name} maxLength={160} placeholder="House blend 340 g" aria-label="Name" autoFocus onChange={(e) => setName(e.target.value)} />
                <select className="nin" style={{ flex: 'none', width: 150 }} value={assetKind} aria-label="Kind of asset" onChange={(e) => setAssetKind(e.target.value as AssetKind)}>{ASSET_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
              </div>
              <div className="r"><button className="btn sm pri" disabled={busy || !name.trim()}>Add</button><button type="button" className="btn sm" disabled={busy} onClick={() => picker.current?.click()}><Icon svg={W.file} />Or choose photos</button></div>
            </form>
          </>
        )}
        {(section === 'competitors' || section === 'creators') && (
          <form className="way" onSubmit={(e) => peer(e, section === 'creators' ? 'creator' : 'competitor')}>
            <b>Type it</b>
            <div className="r">
              <input className="nin" value={name} maxLength={120} placeholder="Name or @handle" aria-label="Name or handle" autoFocus onChange={(e) => setName(e.target.value)} />
              <select className="nin" style={{ flex: 'none', width: 120 }} value={platform} aria-label="Platform" onChange={(e) => setPlatform(e.target.value)}>{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>
            </div>
            <div className="r"><button className="btn sm pri" disabled={busy || !name.trim()}>Add</button></div>
          </form>
        )}
        {section === 'formats' && <div className="way"><b>Pick the types you want</b><small>The kinds of posts ideas are pitched for, and how many of each.</small><div className="r"><button type="button" className="btn sm" onClick={() => { onClose(); onOpen('part-types'); }}>Pick content types</button></div><small>A format is never typed in. It is learned from at least three real posts that worked.</small></div>}
        {section === 'sources' && (
          <>
            <form className="way" onSubmit={read}>
              <b>Paste a link</b>
              <small>A post, a video or a page. The studio reads it all the way through.</small>
              <div className="r"><input className="nin" value={link} inputMode="url" placeholder="https://" aria-label="Link to read" autoFocus onChange={(e) => setLink(e.target.value)} /><button className="btn sm pri" disabled={busy || link.trim().length < 4}>Read it</button></div>
            </form>
            <div className="way"><b>Drop a file</b><small>A video, a screenshot or a PDF.</small><div className="r"><button type="button" className="btn sm" disabled={busy} onClick={() => picker.current?.click()}><Icon svg={W.file} />Choose files</button></div></div>
          </>
        )}
        {section === 'lessons' && (
          <form className="way" onSubmit={(e) => note(e, { topic: 'process', source: 'A lesson you typed' }, 'Saved to Lessons.')}>
            <b>Type it</b>
            <small>Something a past post or campaign taught. Research reads it so it does not pitch the same thing twice.</small>
            <textarea className="nin" value={words} maxLength={1500} placeholder="Discount posts got reach but no orders. Do not pitch them." aria-label="The lesson" autoFocus onChange={(e) => setWords(e.target.value)} />
            <div className="r"><button className="btn sm pri" disabled={busy || words.trim().length < 3}>Save</button></div>
          </form>
        )}
        {section === 'notes' && (
          <form className="way" onSubmit={(e) => note(e, { topic }, 'Saved to General notes.')}>
            <b>Type it</b>
            <select className="nin" value={topic} aria-label="What it is" onChange={(e) => setTopic(e.target.value as typeof topic)}>{NOTE_TOPICS.map(([t, label]) => <option key={t} value={t}>{label}</option>)}</select>
            <textarea className="nin" value={words} maxLength={1500} placeholder="We do not run discounts. Free shipping over $40 is the only offer." aria-label="The note" autoFocus onChange={(e) => setWords(e.target.value)} />
            <div className="r"><button className="btn sm pri" disabled={busy || words.trim().length < 3}>Save</button></div>
          </form>
        )}
        {jobs.map((job) => (
          <div className="way" key={job.label}>
            <b>Have an agent find it</b>
            <small>{job.label}. What it finds on the web waits for your OK.</small>
            <div className="r">
              <button type="button" className="btn sm" disabled={!task.ready || task.busy} title={task.ready ? undefined : 'Connect an agent first'} onClick={() => { void task.run(job); onClose(); }}><Icon svg={W.spark} />{job.label}</button>
              {job.workflow && <button type="button" className="lk" onClick={() => { onClose(); go('workflow', job.workflow!.key); }}>See the workflow</button>}
            </div>
            {runs(job) && <span className="runs">Runs the workflow {runs(job)}</span>}
          </div>
        ))}
        <input ref={picker} type="file" hidden multiple accept={section === 'sources' ? 'video/*,image/*,audio/*,.pdf' : 'image/*,.pdf,.svg'} onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ''; void files(list); }} />
      </div>
    </Pop>
  );
}
