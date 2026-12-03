import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';

import type { MediaInfo } from '@studio/shared/domain';
import { op, upload } from '../lib/api.ts';
import type { Choice } from '../lib/agents.ts';
import { go } from '../lib/route.ts';
import { taken, useSeed } from '../lib/seed.ts';
import { useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { AgentPicker } from './AgentPicker.tsx';

/** Half-written messages stay with the place they were written in. */
const drafts = new Map<string, string>();

type Props = {
  draftKey: string;
  choice: Choice;
  onChoice: (c: Choice) => void;
  working: boolean;
  threadId: string | null;
  files: File[] | null;
  onFiles: () => void;
  onSend: (text: string, attachments: string[]) => Promise<void>;
};

export function Composer({ draftKey, choice, onChoice, working, threadId, files, onFiles, onSend }: Props) {
  const seed = useSeed();
  const [text, setText] = useState(() => drafts.get(draftKey) ?? '');
  const [attached, setAttached] = useState<MediaInfo[]>([]);
  const [busy, setBusy] = useState(0);
  const [sending, setSending] = useState(false);
  const checking = useStudio((s) => s.providers.some((p) => p.state === 'checking'));
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => void drafts.set(draftKey, text), [draftKey, text]);
  useEffect(() => {
    if (!seed) return;
    setText(seed.text);
    field.current?.focus();
    taken();
  }, [seed]);
  useEffect(() => {
    const el = field.current!;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const add = (list: Iterable<File>) => {
    for (const file of list) {
      setBusy((n) => n + 1);
      upload(file).then((m) => setAttached((a) => (a.some((x) => x.id === m.id) ? a : [...a, m]))).catch(failed).finally(() => setBusy((n) => n - 1));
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
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };
  const paste = (e: ClipboardEvent) => {
    const pasted = [...e.clipboardData.files];
    if (!pasted.length) return;
    e.preventDefault();
    add(pasted);
  };
  const stop = () => op<{ unsent: string }>('conversation_stop', { threadId }).then((r) => r.unsent && setText((t) => [r.unsent, t].filter(Boolean).join('\n\n'))).catch(failed);

  return (
    <form className="composer" onSubmit={submit}>
      {!ready && !checking && <div className="agbox"><b>No agent is ready yet</b><div className="r2"><button type="button" className="btn sm pri" onClick={() => go('agents')}>Connect an agent</button></div></div>}
      <div className="box">
        {(attached.length > 0 || busy > 0) && (
          <div className="files">
            {attached.map((m) => (
              <span key={m.id} className="file">
                {m.mime.startsWith('image/') ? <img src={`/media/${m.id}`} alt={m.name} /> : <b>{m.name}</b>}
                <button type="button" aria-label={`Remove ${m.name}`} onClick={() => setAttached((a) => a.filter((x) => x.id !== m.id))}><Icon svg={IC.x} /></button>
              </span>
            ))}
            {busy > 0 && <span className="file loading" aria-label="Adding a file" />}
          </div>
        )}
        <textarea ref={field} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} onPaste={paste} placeholder={working ? 'Add something. It’s read next.' : 'Ask, or say what to change'} aria-label="Message" />
        <div className="box-f">
          <button type="button" className="tool-btn" onClick={() => picker.current?.click()} aria-label="Attach a picture or file" title="Attach a picture or file"><Icon svg={IC.clip} /></button>
          <input ref={picker} type="file" multiple hidden onChange={(e) => { add(e.target.files ?? []); e.target.value = ''; }} />
          <AgentPicker choice={choice} onChange={onChoice} />
          <span className="grow" />
          {working && <button type="button" className="send stop" onClick={stop} aria-label="Stop" title="Stop"><Icon svg={IC.stop} /></button>}
          {(!working || canSend) && <button className="send" disabled={!canSend} aria-label={working ? 'Queue message' : 'Send'} title={working ? 'Queue message' : 'Send'}><Icon svg={IC.send} /></button>}
        </div>
      </div>
    </form>
  );
}
