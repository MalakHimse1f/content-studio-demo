// New workflow. The person picks a mode: one the studio ships (Prompt, Image, Carousel, Video, Post) or one of their
// own. A mode is itself a workflow, so how it works is shown beside the form in full: every step, what the agent is
// told, the playbooks it follows and its model. Starting one opens its breakdown. Nothing is saved as a workflow
// until the person saves the draft at the end.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import type { Doc, Step } from '@studio/shared/domain';
import { knowledge, KNOWLEDGE } from '@studio/shared/knowledge';
import { isShippedMode, modeNeeds, type ModeInput } from '@studio/shared/modes';
import { modesFor, onShelves, playbooksOf, workflowReads, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { effortName, modelName } from '../lib/agents.ts';
import { op, upload } from '../lib/api.ts';
import { useChoice } from '../lib/ask.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { FIC, IC, Icon, W } from '../ui/icons.tsx';
import { HeadNext, HeadSteps } from '../ui/NextStep.tsx';
import { CREATE_STEPS } from '../modes/journey.ts';
import { createName, nameCreate, takeCreateShelf } from '../modes/naming.ts';
import { Pop } from '../ui/Pop.tsx';
import { KindMark } from '../workflows/Flow.tsx';
import { Chips, Told } from '../workflows/Know.tsx';
import { KINDS } from '../workflows/layout.ts';
import { SHELF_NAME } from '../workflows/shelf.ts';
import { clearStudying, modeOf, studyingFor, useFormats } from '../formats/use.ts';

const LINKS = /https?:\/\/[^\s<>"')\]]+/g;
const SHELVES = ['making', 'research', 'upkeep'] as const;
const MODE_ICON: Record<string, string> = { 'mode-prompt': W.pen, 'mode-image': FIC.img, 'mode-carousel': FIC.car, 'mode-video': FIC.short, 'mode-post': FIC.text };
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
type Held = { id: string; name: string; mime: string };
/** The mode last picked for each brand, so coming back from a mode's page lands on it. */
const picked = new Map<string, string>();
export const pickMode = (workspaceId: string, key: string) => void picked.set(workspaceId, key);

/** The kinds of brand knowledge the person's words point at: a kind is suggested when they name it or what it holds. */
export function suggestedKnowledge(words: string, start: string[]): string[] {
  const said = words.toLowerCase();
  const hints: Record<string, RegExp> = {
    voice: /\bvoice|sound like|tone|our words|wording\b/, look: /\blook|colou?rs?|logo|fonts?|visual|brand kit\b/, assets: /\bproducts?|sheets?|photos? of|our (beans|gear|shop|people)|characters?\b/,
    creators: /\bcreators?|influencers?|like @|posts? like|videos? like\b/, competitors: /\bcompetitors?|rivals?\b/, formats: /\bformats?|hook|structure|series|template\b/,
    strategy: /\bstrategy|pillars?|goal|cadence\b/, accounts: /\baccounts?|tiktok|instagram|linkedin|youtube|x\.com\b/, sources: /\bsources?|examples?|posts? we read\b/,
    notes: /\bnotes?|preferences?|always|never\b/, lessons: /\blessons?|learned|what worked\b/,
  };
  const hit = KNOWLEDGE.filter((k) => hints[k.key]?.test(said)).map((k) => k.key);
  return [...new Set([...start, ...hit])].filter((k) => knowledge(k));
}

const STATE_WORD = (b: Doc<'breakdown'>['data'], run: Doc<'workflowRun'> | undefined) =>
  b.outcome === 'saved' ? 'Saved as a workflow' : b.outcome === 'dropped' ? 'Draft thrown away'
  : !run ? 'Ended' : run.data.status === 'failed' ? 'Did not finish' : run.data.status === 'stopped' ? 'Stopped'
  : b.rounds.some((r) => r.status === 'acting') ? 'Acting on your comments'
  : run.data.status === 'running' ? (b.approvedAt ? 'Drafting' : 'Studying')
  : b.approvedAt ? 'Draft waiting for you' : 'Breakdown waiting for you';

export function NewWorkflow({ workspace }: { workspace: Doc<'workspace'> }) {
  const docs = useDocs('workflow', workspace.id);
  const all = workflowsFor(docs, workspace.id);
  const modes = modesFor(all);
  const goes = useDocs('breakdown', workspace.id).filter((b) => b.workspaceId === workspace.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const runs = useDocs('workflowRun', workspace.id);
  const [choice, setChoice] = useChoice(workspace.id, 'workflows');
  // Opened from an idea that needs study, a format to study, or "study a post in this format": it knows what it is a study of.
  const [studying, setStudying] = useState(() => studyingFor(workspace.id));
  useEffect(() => () => clearStudying(workspace.id), [workspace.id]);
  const { formats: allFormats, studies } = useFormats(workspace.id);
  const study = studies.find((s) => s.id === studying?.studyId);
  const grounds = allFormats.find((f) => f.key === studying?.ground);
  const forIdea = useDocs('concept', workspace.id).find((c) => c.id === studying?.conceptId);
  const captures = useDocs('capture', workspace.id);
  const held = study ? study.data.captureIds.flatMap((c) => captures.find((x) => x.id === c)?.data.url ?? []) : [];
  const [key, setKeyState] = useState(() => (studying ? modeOf(studying) : picked.get(workspace.id) ?? 'mode-prompt'));
  const mode = modes.find((m) => m.key === key) ?? modes[0]!;
  const setKey = (k: string) => { picked.set(workspace.id, k); setKeyState(k); };
  const [text, setText] = useState<Record<string, string>>({});
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<Held[]>([]);
  const [adding, setAdding] = useState(0);
  const [from, setFrom] = useState('');
  const [shelf, setShelf] = useState<(typeof SHELVES)[number]>(() => takeCreateShelf(workspace.id));
  const [pickedK, setPickedK] = useState<string[] | null>(null);
  const [addK, setAddK] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState(false);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);

  const start = all.find((w) => w.key === from);
  // The shelf it is made for. Only a way of making a whole piece, on Making, is saved as a format Generate ideas can use.
  const onShelf = start?.shelf && start.shelf !== 'modes' && start.shelf !== 'setup' ? start.shelf as (typeof SHELVES)[number] : shelf;
  const makesFormat = Boolean(study || grounds) || onShelf === 'making';
  const name = createName(makesFormat);
  const goLabel = name === 'Study a format' ? 'Study a format' : 'Start the new workflow';
  useEffect(() => nameCreate(makesFormat ? 'making' : onShelf), [makesFormat, onShelf]);
  const typed = Object.values(text).join('\n');
  const links = [...new Set([...held, ...(`${link}\n${typed}`.match(LINKS) ?? [])])].slice(0, 8);
  const suggested = useMemo(() => suggestedKnowledge(typed, start ? workflowReads(start).slice(0, 4) : []), [typed, from]);
  const reads = pickedK ?? suggested;
  const takes = (type: ModeInput['type']) => mode.inputs.some((i) => i.type === type);
  // What this mode does not ask for is not sent, even if it was added while another mode was picked.
  const images = takes('images') ? files.filter((f) => f.mime.startsWith('image/')) : [];
  const videos = takes('video') ? files.filter((f) => f.mime.startsWith('video/')) : [];
  const sentText = Object.fromEntries(mode.inputs.filter((i) => i.type === 'text').map((i) => [i.key, (text[i.key] ?? '').trim()]).filter(([, v]) => v));
  const sentLinks = takes('links') ? links : [...new Set(typed.match(LINKS) ?? [])].slice(0, 8);
  const needs = modeNeeds(mode.inputs, { text: sentText, links: sentLinks, images: images.length, videos: videos.length });
  // What still keeps it from studying, in the words that follow "Needs" beside the next step.
  const missing = !choice.provider ? 'an agent, connected under Settings' : needs || undefined;
  const ready = !missing && adding === 0;
  // The page holds two steps: picking the mode, then giving it what it asks for. Once anything is given, it is on the second.
  const givenAny = Boolean(typed.trim() || link.trim() || files.length || study || grounds);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    op<{ id: string }>('mode_start', {
      workspaceId: workspace.id, key: mode.key, text: sentText, links: takes('links') ? links : [], media: [...images, ...videos].map((f) => f.id), knowledge: reads,
      ...(study ? { studyId: study.id } : {}), ...(forIdea && study ? { conceptId: forIdea.id } : {}), ...(grounds ? { ground: grounds.key } : {}),
      from: start?.key ?? '', shelf: onShelf, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined,
    }, workspace.id).then((r) => go('breakdown', r.id)).catch(failed).finally(() => setSending(false));
  };
  const make = (fromKey?: string) => {
    setBusy(true);
    op<{ key: string; title: string }>('mode_new', { workspaceId: workspace.id, ...(fromKey ? { from: fromKey } : {}) }, workspace.id)
      .then((r) => { toast(fromKey ? `Made “${r.title}”, a copy that is yours to change. The shipped one stays as it is.` : 'Made a new mode. Change its steps, then use it from New workflow.'); picked.set(workspace.id, r.key); go('workflow', r.key); })
      .catch(failed).finally(() => setBusy(false));
  };

  return (
    <div className="bw fill newp modes">
      <HeadSteps steps={CREATE_STEPS} at={givenAny ? 'give' : 'mode'} />
      <HeadNext label={goLabel} onClick={() => submit()} missing={missing} working={sending ? 'Starting the study' : adding ? 'Adding a file' : undefined} />
      <form className="newf" onSubmit={submit}>
        <h1>{name}</h1>
        <p className="w-sub">{study || grounds ? 'It studies what makes these posts work and why we think they performed, shows you that on a canvas to correct, then drafts the format: what makes it work, and the steps that make it. Nothing is a format until you save it.' : makesFormat ? 'Pick a mode and give it what it asks for. It studies that, shows you what it learned on a canvas for you to correct, then drafts a format: what makes it work, and the workflow that makes it. Nothing is saved until you say so.' : `Pick a mode and give it what it asks for. It studies that, shows you what it learned on a canvas for you to correct, then drafts a workflow for the ${SHELF_NAME[onShelf]} shelf. Nothing is saved until you say so.`}</p>
        <p className="w-sub new-after">{makesFormat ? 'Saved, it becomes a format Generate ideas can pitch ideas in.' : `Saved, it is a workflow on the ${SHELF_NAME[onShelf]} shelf, not a format, so Generate ideas does not pitch ideas in it. To make posts from ideas, put it on the Making shelf under More options.`}</p>
        {(study || grounds) && (
          <div className="study-ctx">
            <b>{study ? `Studying “${study.data.name}”` : `Studying a post in “${grounds!.name}”`}</b>
            <span>{study
              ? `${study.data.says ? `${study.data.says} ` : ''}It opens with ${held.length === 1 ? 'the post' : `the ${held.length} posts`} that ${held.length === 1 ? 'shows' : 'show'} it${forIdea ? `, the one “${forIdea.data.title}” came from first` : ''}. When you save the format, ${forIdea ? 'you land back on that idea, and ' : ''}every idea waiting on it is made in it.`
              : `Add the post below. Saving makes your own copy of “${grounds!.name}”, grounded in that post. The ${grounds!.shipped ? 'shipped' : 'original'} one stays as it is.`}</span>
            <span className="mono">Mode: {mode.title}, because {study ? `it is a ${study.data.format.replace(/_/g, ' ')}` : `“${grounds!.name}” makes ${(grounds!.kind || 'post').replace(/_/g, ' ')} pieces`}. Change it below if that is wrong.</span>
            <button type="button" className="lk" onClick={() => { clearStudying(workspace.id); setStudying(undefined); }}>Not this: start a study of something else</button>
          </div>
        )}
        <div className="w-field"><span>Mode</span>
          <div className="mode-pick" role="radiogroup" aria-label="Mode">
            {modes.map((m) => (
              <button type="button" key={m.key} role="radio" aria-checked={m.key === mode.key} className={`mode-t${m.key === mode.key ? ' on' : ''}`} onClick={() => setKey(m.key)}>
                <i><Icon svg={MODE_ICON[m.key] ?? IC.flow} /></i><b>{m.title}</b><small>{isShippedMode(m.key) ? 'Shipped' : `Yours v${m.doc?.rev ?? 1}`}</small>
              </button>
            ))}
            <button type="button" className="mode-t add" disabled={busy} onClick={() => make()}><i><Icon svg={W.plus} /></i><b>New mode</b><small>your own</small></button>
          </div>
          <small>{mode.purpose}</small>
        </div>
        {mode.inputs.map((input) => (
          <Field key={`${mode.key}:${input.key}`} input={input} text={text[input.key] ?? ''} onText={(v) => setText({ ...text, [input.key]: v })} link={link} onLink={setLink} links={links}
            files={files} adding={adding} onFiles={setFiles} onAdding={setAdding} />
        ))}
        {mode.inputs.length === 0 && <p className="mono">This mode asks for nothing. Open it and add what it should ask for.</p>}
        <button type="button" className="lk more-t" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Fewer options' : 'More options'}<span className="mono">{[reads.length ? counted(reads.length, 'kind') + ' of brand knowledge' : 'no brand knowledge', start ? `starts from ${start.title}` : `a blank workflow on ${SHELF_NAME[shelf]}`].join(' · ')}</span></button>
        {more && (
          <>
            <div className="w-field"><span>Brand knowledge to use<em>{pickedK ? 'your pick' : 'suggested from your words'}</em></span>
              <div className="kcs">
                <Chips workspace={workspace} brand={reads} onRemove={(_kind, k) => setPickedK(reads.filter((x) => x !== k))} empty="None. The breakdown is of what you gave, not of this brand." />
                <button type="button" className="w-kc add" onClick={(e) => setAddK(e.currentTarget)}><Icon svg={W.plus} />Add</button>
              </div>
            </div>
            <div className="w-field"><span>Start the draft from</span>
              <Combobox label="Start from" value={from} onChange={setFrom} choices={[{ value: '', label: 'A blank workflow' }, ...all.filter(onShelves).map((w) => ({ value: w.key, label: `${w.title} (${SHELF_NAME[w.shelf]}, ${counted(w.steps.length, 'step')}${w.yours ? ', yours' : ''})` }))]} />
            </div>
            {!start && <div className="w-field"><span>Shelf</span><Combobox label="Shelf" value={shelf} onChange={(v) => setShelf((v || 'making') as typeof shelf)} choices={SHELVES.map((k) => ({ value: k, label: SHELF_NAME[k] }))} /></div>}
          </>
        )}
        <div className="w-field"><span>Who runs it<em>a step of the mode can set its own</em></span><AgentPicker choice={choice} onChange={setChoice} /></div>
        <p className="mono new-go">When it has what it needs, press <b>{goLabel}</b> at the top right.</p>
      </form>
      <div className="newv">
        <ModeView workspace={workspace} mode={mode} busy={busy} onCopy={() => make(mode.key)} />
        {goes.length > 0 && (
          <div className="under goes">
            <h4>Your goes</h4>
            <ul className="goes-l">{goes.slice(0, 12).map((g) => (
              <li key={g.id}><button type="button" onClick={() => go('breakdown', g.id)}><b>{g.data.title || g.data.given.wanted || `${g.data.modeTitle} breakdown`}</b><small>{g.data.modeTitle} · {ago(g.createdAt)} · {STATE_WORD(g.data, runs.find((r) => r.id === g.data.runId))}</small></button></li>
            ))}</ul>
          </div>
        )}
      </div>
      {addK && (
        <Pop anchor={addK} title="Brand knowledge" sub="What the agent reads before it drafts." onClose={() => setAddK(null)} width={340}>
          <div className="bw kpop"><ul className="pick tall">{KNOWLEDGE.filter((k) => !reads.includes(k.key)).map((k, i) => (
            <li key={k.key}><button type="button" data-first={i === 0 || undefined} onClick={() => { setPickedK([...reads, k.key]); setAddK(null); }}>{k.name}<small>{k.says}</small></button></li>
          ))}</ul></div>
        </Pop>
      )}
    </div>
  );
}

type FieldProps = {
  input: ModeInput; text: string; onText: (v: string) => void; link: string; onLink: (v: string) => void; links: string[];
  files: Held[]; adding: number; onFiles: (next: Held[] | ((now: Held[]) => Held[])) => void; onAdding: (next: (n: number) => number) => void;
};

/** One thing a mode asks for: words, links, pictures or a video. */
function Field({ input, text, onText, link, onLink, links, files, adding, onFiles, onAdding }: FieldProps) {
  const file = useRef<HTMLInputElement>(null);
  const label = <span>{input.label}{!input.required && <em>optional</em>}</span>;
  if (input.type === 'text') {
    return <label className="w-field">{label}<textarea className="nin" rows={3} value={text} maxLength={4000} onChange={(e) => onText(e.target.value)} placeholder={input.hint ?? ''} /></label>;
  }
  if (input.type === 'links') {
    return (
      <label className="w-field">{label}
        <textarea className="nin" rows={2} value={link} onChange={(e) => onLink(e.target.value)} placeholder="Paste links, one per line" />
        <small>{links.length ? `${counted(links.length, 'link')} to read. ` : ''}{input.hint ?? ''}</small>
      </label>
    );
  }
  if (input.type !== 'images' && input.type !== 'video') return null;
  const video = input.type === 'video';
  const own = files.filter((f) => f.mime.startsWith(video ? 'video/' : 'image/'));
  const most = video ? 1 : 10;
  const add = (list: FileList | null) => {
    for (const f of [...(list ?? [])].slice(0, most - own.length)) {
      onAdding((n) => n + 1);
      upload(f)
        .then((m) => (m.mime.startsWith(video ? 'video/' : 'image/') ? onFiles((now) => [...now, m]) : Promise.reject(new Error(`${f.name} is not ${video ? 'a video' : 'a picture'}.`))))
        .catch(failed)
        .finally(() => onAdding((n) => n - 1));
    }
  };
  return (
    <div className="w-field">{label}
      <div className="w-files" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
        {own.map((m) => (
          <div key={m.id} className={`w-file${video ? '' : ' img'}`}>
            <i>{video ? <Icon svg={W.film} /> : <img src={`/media/${m.id}`} alt="" />}</i><small title={m.name}>{m.name}</small>
            <button type="button" className="w-file-x" aria-label={`Remove ${m.name}`} onClick={() => onFiles(files.filter((f) => f.id !== m.id))}><Icon svg={W.x} /></button>
          </div>
        ))}
        {adding > 0 && <div className="w-file"><i className="loading" aria-label="Adding a file" /></div>}
        {own.length < most && <button type="button" className={`w-file add${video ? '' : ' img'}`} disabled={adding > 0} onClick={() => file.current?.click()}><i><Icon svg={W.plus} /></i><small>{video ? 'Add a video' : own.length ? 'Add another' : 'Add a picture'}</small></button>}
        <input ref={file} type="file" accept={video ? 'video/*' : 'image/*'} multiple={!video} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </div>
      {input.hint && <small>{input.hint}</small>}
    </div>
  );
}

/** Who runs a step, in words. */
function ModelWords({ step }: { step: Step }) {
  const providers = useStudio((s) => s.providers);
  if (!step.model) return <>The agent you pick on the left</>;
  if (step.model === 'other-agent') return <>Your choice for checks</>;
  const m = step.model;
  const p = providers.find((x) => x.id === m.provider);
  return <>{[p?.label ?? m.provider, m.model && modelName(p, m.model), m.effort && effortName(m.effort)].filter(Boolean).join(' · ')}</>;
}

/** How a mode works, in full: it is a workflow like any other, and nothing in it is hidden. */
function ModeView({ workspace, mode, busy, onCopy }: { workspace: Doc<'workspace'>; mode: WorkflowInForce; busy: boolean; onCopy: () => void }) {
  const shipped = isShippedMode(mode.key);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [mode.key]);
  const line = mode.steps.filter((s) => !s.on);
  return (
    <>
      <div className="under">
        <div className="under-t"><span className={`tag${shipped ? '' : ' ink'}`}>{shipped ? 'Shipped mode' : `Yours v${mode.doc?.rev ?? 1}`}</span><span className="mono">{shipped ? 'never changes · copy it to change it' : `for ${workspace.data.name} only · every save is kept`}</span></div>
        <h3>How “{mode.title}” works</h3>
        <p className="under-p">{mode.purpose} These are its steps, exactly as the agent gets them.</p>
        <div className="w-acts">
          {shipped
            ? <button type="button" className="btn sm" disabled={busy} onClick={onCopy}><Icon svg={IC.copy} />Make a copy to change</button>
            : <button type="button" className="btn sm" onClick={() => go('workflow', mode.key)}><Icon svg={W.pen} />Change this mode</button>}
          <button type="button" className="lk" onClick={() => go('workflow', mode.key)}>{shipped ? 'Open it on its own page' : 'History and versions'}</button>
          <span className="grow" /><button type="button" className="lk" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the instructions' : 'Show every instruction'}</button>
        </div>
      </div>
      <div className="mini">
        {mode.steps.map((s, i) => (
          <div className="mini-i" key={s.id}>
            {i > 0 && <span className={`mini-a${s.on || mode.steps[i - 1]!.on ? ' off' : ''}`} aria-hidden="true" />}
            <article className={`w-bcard${s.on ? ' side' : ''}`}>
              <div className="w-bk"><KindMark kind={s.kind} />{KINDS[s.kind].name}<span className="grow" /><span className="tag">{s.on ? 'Each time you press Act' : `Step ${line.indexOf(s) + 1}`}</span></div>
              <div className="w-bb">
                <h3>{s.title}</h3>
                <p>{s.says}</p>
                {s.ask && <p className="mono">{s.ask.asks}</p>}
                {playbooksOf(s).length > 0 && <div className="rd"><span>Follows</span><Chips workspace={workspace} books={playbooksOf(s)} /></div>}
                {(s.kind === 'agent' || s.kind === 'check') && <p className="mono">Runs on: <ModelWords step={s} /></p>}
                {s.instructions && <details open={open} key={String(open)}><summary>Instructions</summary><div className="instr"><Told workspace={workspace} text={s.instructions} /></div></details>}
              </div>
            </article>
          </div>
        ))}
      </div>
    </>
  );
}
