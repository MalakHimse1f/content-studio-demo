// Replacing anything the studio made (a picture, a clip, the finished video, the voice, the music) with the person's
// real one. Two ways, both kept by the studio: add the file right there on the canvas or in a comment on it, or send
// it to the agent from the Agent popover. Either way the file is used in the next assembly, the old one is kept, and
// the person's file is marked as theirs.
import { useRef, useState, useSyncExternalStore } from 'react';

import type { Doc } from '@studio/shared/domain';
import { isYours, replaceFits, replaceKind } from '@studio/shared/media';
import { InChat } from '../agent/InChat.tsx';
import { op, upload } from '../lib/api.ts';
import { send, useChoice } from '../lib/ask.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';

export type Replacing = { projectId: string; draftId: string; versionId: string | null; place: string; label: string };

/** Puts the person's file in place of what was made. The studio keeps the old one and marks this one as theirs. */
export async function replaceWith(draft: Doc<'draft'>, versionId: string | null, place: string, file: File): Promise<boolean> {
  const wrong = replaceFits(draft.data, place, file.type || '');
  if (wrong) { toast(wrong); return false; }
  try {
    return await replaceMedia(draft, versionId, place, (await upload(file)).id);
  } catch (error) {
    failed(error as Error);
    return false;
  }
}

/** The same, with a file already in the studio: one dropped on the time line, or dragged from the bin. */
export async function replaceMedia(draft: Doc<'draft'>, versionId: string | null, place: string, media: string): Promise<boolean> {
  try {
    const done = await op<{ label: string; from?: string; joining?: string }>('asset_replace', { draftId: draft.id, versionId: versionId ?? undefined, place, media }, draft.workspaceId);
    toast(done.from ? `Replaced in ${done.label}. ${done.from} keeps the old one.` : `Replaced with your file. The old one is kept.${done.joining ? ' Joining the video again.' : ''}`);
    return true;
  } catch (error) {
    failed(error as Error);
    return false;
  }
}

/** Takes the voice or the music out of a version. It stays in the version's history. */
export const takeOut = (version: Doc<'version'>, place: 'voice' | 'music') =>
  op('video_edit', { versionId: version.id, [place]: null }, version.workspaceId).then(() => toast(`Took the ${place} out.`)).catch(failed);

// ---- Sending it to the agent: a card in the Agent popover, with the asset named and a place for the file.

let held: Replacing | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const set = (next: Replacing | null) => { held = next; for (const l of listeners) l(); };
const useReplacing = () => useSyncExternalStore(subscribe, () => held);

/** Opens the Agent popover ready to take the file that replaces this asset. */
export function askToReplace(what: Replacing) {
  set(what);
  requestAnimationFrame(() => dispatchEvent(new Event('studio:open-chat')));
}

/** The card in the popover for the asset being replaced. Mounted once with the piece. */
export function ReplaceInChat({ workspace, project, drafts }: { workspace: Doc<'workspace'>; project: Doc<'project'>; drafts: Doc<'draft'>[] }) {
  const what = useReplacing();
  const [choice] = useChoice(workspace.id, `project:${project.id}`);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const draft = what && what.projectId === project.id ? drafts.find((d) => d.id === what.draftId) : undefined;
  if (!what || !draft) return null;
  const kind = replaceKind(draft.data, what.place);
  const wrong = file ? replaceFits(draft.data, what.place, file.type || '') : '';
  const close = () => { set(null); setFile(null); setNote(''); };
  const go = async () => {
    if (!file || wrong) return;
    setSending(true);
    try {
      const media = await upload(file);
      const where = `${what.label} of draft ${draft.data.label}`;
      await send(workspace.id, `project:${project.id}`, choice, {
        label: `Replace ${where} with my ${kind.word}${note.trim() ? `: ${note.trim()}` : ''}`,
        text: `I attached my own ${kind.word} to replace ${where}. Put it in with asset_replace: draftId ${draft.id}${what.versionId ? `, versionId ${what.versionId}` : ''}, place ${what.place}, media ${media.id}. Then say in one sentence what changed.${note.trim() ? ` They also said: ${note.trim()}` : ''}`,
        attachments: [media.id],
      });
      close();
    } catch (error) {
      failed(error as Error);
    } finally {
      setSending(false);
    }
  };
  return (
    <InChat id={`replace:${what.draftId}:${what.place}`} title={`Replace ${what.label} with a real one`}>
      <div className="rp-card">
        <p>Attach your {kind.word}. The agent puts it in, the old one is kept, and it is marked as yours.</p>
        <div className="rp-row">
          <button type="button" className="btn sm" onClick={() => picker.current?.click()}><Icon svg={IC.add} />{file ? 'Another file' : `Attach a ${kind.word}`}</button>
          {file && <span className="rp-file" title={file.name}>{file.name}</span>}
          <input ref={picker} type="file" hidden accept={kind.accept} onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        </div>
        {wrong && <p className="rp-wrong" role="alert">{wrong}</p>}
        <input className="nin" value={note} maxLength={300} placeholder="Anything to say about it (optional)" aria-label="Anything to say about it" onChange={(e) => setNote(e.target.value)} />
        <div className="rp-row">
          <button type="button" className="btn sm pri" disabled={!file || Boolean(wrong) || sending || !choice.provider} onClick={() => void go()}><Icon svg={IC.send} />{sending ? 'Sending' : 'Send to the agent'}</button>
          <button type="button" className="lk" onClick={close}>Not now</button>
        </div>
      </div>
    </InChat>
  );
}

/**
 * "Replace with a real one" on a made asset: add the file here, or send it to the agent. Shows "Yours" once the file in
 * it is the person's own.
 */
export function ReplaceButton({ draft, version, place, label, compact }: { draft: Doc<'draft'>; version: Doc<'version'> | undefined; place: string; label: string; compact?: boolean }) {
  const sound = place === 'voice' || place === 'music' ? place : null;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const kind = replaceKind(draft.data, place);
  const yours = version ? isYours(version.data, place) : false;
  return (
    <span className={`rp${compact ? ' sm' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
      {yours && !compact && <span className="rp-yours" title="Your own file. No agent replaces it unless you ask.">Yours</span>}
      <button type="button" className="rp-b" aria-expanded={open} onClick={() => setOpen(!open)} disabled={busy}>{busy ? 'Adding' : yours ? 'Replace' : 'Replace with a real one'}</button>
      {open && (
        <span className="rp-m" role="menu">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); file.current?.click(); }}><b>Add my {kind.word}</b><small>goes in now, the old one is kept</small></button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); askToReplace({ projectId: draft.data.projectId, draftId: draft.id, versionId: version?.id ?? null, place, label }); }}><b>Send it to the agent</b><small>with a note, in the chat</small></button>
          {sound && version && <button type="button" role="menuitem" onClick={() => { setOpen(false); void takeOut(version, sound); }}><b>Take the {sound} out</b><small>the video plays without it</small></button>}
        </span>
      )}
      <input ref={file} type="file" hidden accept={kind.accept} onChange={(e) => {
        const given = e.target.files?.[0];
        e.target.value = '';
        if (!given) return;
        setBusy(true);
        void replaceWith(draft, version?.id ?? null, place, given).finally(() => setBusy(false));
      }} />
    </span>
  );
}

/** What a place is called when it is replaced: "slide 2", "the Hook shot", "the finished video", "the voice". */
export function placeLabel(draft: Doc<'draft'>, place: string): string {
  if (place === 'cut') return 'the finished video';
  if (place === 'voice' || place === 'music') return `the ${place}`;
  const frame = draft.data.frames.findIndex((f) => f.id === place);
  if (frame >= 0) return draft.data.frames.length > 1 ? `slide ${frame + 1}` : 'the picture';
  const shot = draft.data.video?.shots.find((s) => s.id === place);
  return shot ? `the ${shot.part || 'untitled'} shot` : 'this';
}
