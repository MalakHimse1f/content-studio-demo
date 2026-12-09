// Tell an agent something about the thing on screen, with whichever agent and effort suit it.
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';

import type { MediaInfo } from '@studio/shared/domain';
import { op, upload } from '../lib/api.ts';
import type { Choice } from '../lib/agents.ts';
import { go } from '../lib/route.ts';
import { getState, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { AgentPicker } from './AgentPicker.tsx';
import { mediaKind } from './MediaPart.tsx';

/** Half-written words, and files picked for them, stay with the thing they were written about. */
const drafts = new Map<string, { text: string; attached: MediaInfo[] }>();

type Props = {
  draftKey: string;
  placeholder: string;
  choice: Choice;
  onChoice: (c: Choice) => void;
  working: boolean;
  threadId: string | null;
  files: File[] | null;
  onFiles: () => void;
  onSend: (text: string, attachments: string[]) => Promise<void>;
};

const joined = (...texts: string[]) => texts.map((t) => t.trimEnd()).filter(Boolean).join('\n\n');
const merged = (a: MediaInfo[], b: MediaInfo[]) => [...a, ...b.filter((m) => !a.some((x) => x.id === m.id))];

const FILL = 'studio:fill-ask';
/** Puts words in the composer for the person to finish and send: "Add this skill to this workflow: ". */
export const fillAsk = (text: string) => dispatchEvent(new CustomEvent(FILL, { detail: text }));

export function AskBox({ draftKey, placeholder, choice, onChoice, working, threadId, files, onFiles, onSend }: Props) {
  const [text, setText] = useState(() => drafts.get(draftKey)?.text ?? '');
  const [attached, setAttached] = useState<MediaInfo[]>(() => drafts.get(draftKey)?.attached ?? []);
  const [busy, setBusy] = useState(0);
  const [sending, setSending] = useState(false);
  const checking = useStudio((s) => s.providers.some((p) => p.state === 'checking'));
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => void drafts.set(draftKey, { text, attached }), [draftKey, text, attached]);
  useEffect(() => {
    const on = (e: Event) => {
      setText((e as CustomEvent<string>).detail);
      requestAnimationFrame(() => { const el = field.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
    };
    addEventListener(FILL, on);
    return () => removeEventListener(FILL, on);
  }, []);
  useEffect(() => {
    const el = field.current!;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const add = (list: Iterable<File>) => {
    for (const file of list) {
      setBusy((n) => n + 1);
      upload(file).then((m) => setAttached((a) => merged(a, [m]))).catch(failed).finally(() => setBusy((n) => n - 1));
    }
  };
  useEffect(() => {
    if (!files) return;
    add(files);
    onFiles();
  }, [files]);

  const ready = Boolean(choice.provider);
  const canSend = ready && !sending && !busy && (text.trim().length > 0 || attached.length > 0);
  const submit = (e?: FormEvent | KeyboardEvent) => {
    e?.preventDefault();
    if (!canSend) return;
    setSending(true);
    onSend(text, attached.map((a) => a.id)).then(() => { setText(''); setAttached([]); }).catch(failed).finally(() => setSending(false));
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };
  const paste = (e: ClipboardEvent) => {
    const pasted = [...e.clipboardData.files];
    if (!pasted.length) return;
    e.preventDefault();
    add(pasted);
  };
  const stop = () => op<{ unsent: string; attachments: string[] }>('agent_stop', { threadId }).then((r) => {
    if (r.unsent) setText((now) => joined(r.unsent, now));
    const files = r.attachments.map((id) => getState().media.get(id)).filter((m) => m !== undefined);
    setAttached((a) => merged(a, files));
  }).catch(failed);

  return (
    <form className="composer" onSubmit={submit}>
      {!ready && !checking && <div className="agbox"><b>No agent is ready yet</b><div className="r2"><button type="button" className="btn sm pri" onClick={() => go('settings', 'agents')}>Connect an agent</button></div></div>}
      <div className="box">
        {(attached.length > 0 || busy > 0) && (
          <div className="files">
            {attached.map((m) => (
              <span key={m.id} className="file">
                {m.mime.startsWith('image/') ? <img src={`/media/${m.id}`} alt={m.name} /> : <b className={`k-${mediaKind(m.mime)}`}>{m.mime.startsWith('audio/') ? 'Audio: ' : m.mime.startsWith('video/') ? 'Video: ' : ''}{m.name}</b>}
                <button type="button" aria-label={`Remove ${m.name}`} onClick={() => setAttached((a) => a.filter((x) => x.id !== m.id))}><Icon svg={IC.x} /></button>
              </span>
            ))}
            {busy > 0 && <span className="file loading" aria-label="Adding a file" />}
          </div>
        )}
        <textarea ref={field} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onPaste={paste} placeholder={working ? 'Add something. It’s done next.' : placeholder} aria-label={placeholder} />
        <div className="box-f">
          <button type="button" className="tool-btn" onClick={() => picker.current?.click()} aria-label="Attach a picture, voice, music, video or file" title="Attach a picture, voice, music, video or file"><Icon svg={IC.clip} /></button>
          <input ref={picker} type="file" multiple hidden onChange={(e) => { add(e.target.files ?? []); e.target.value = ''; }} />
          <AgentPicker choice={choice} onChange={onChoice} />
          <span className="grow" />
          {working && <button type="button" className="send stop" onClick={stop} aria-label="Stop" title="Stop"><Icon svg={IC.stop} /></button>}
          {(!working || canSend) && <button className="send" disabled={!canSend} aria-label={working ? 'Add to the line' : 'Send'} title={working ? 'Do this next' : 'Send'}><Icon svg={IC.send} /></button>}
        </div>
      </div>
    </form>
  );
}
