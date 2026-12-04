// Copies of every file in the person's own Cloudflare R2 bucket, and what leaves this computer once posted.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';

import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { holdFocus } from '../ui/focus.ts';

type Status = {
  on: boolean; freeUp: boolean; endpoint: string; bucket: string; keyEnds: string; files: number; copied: number; away: number; freed: number;
  working: boolean; error: string; lastAt: string; lost: string[];
};

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(bytes ? 1 : 0, Math.round(bytes / 1e3))} KB`);
const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

export function Backup() {
  const [status, setStatus] = useState<Status | null>(null);
  const [changing, setChanging] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [busy, setBusy] = useState(false);
  const look = useCallback(() => op<Status>('backup_status').then(setStatus).catch(failed), []);
  useEffect(() => {
    void look();
    const every = setInterval(() => void op<Status>('backup_status').then(setStatus).catch(() => {}), 2500);
    return () => clearInterval(every);
  }, [look]);
  const run = (name: string, input: unknown, done?: string) => {
    setBusy(true);
    return op<Status>(name, input).then((s) => { setStatus(s); if (done) toast(done); return true; }).catch((error) => { failed(error); return false; }).finally(() => setBusy(false));
  };

  return (
    <div className="doc-in bk">
      <div className="pg-h">
        <div><h1>Backup</h1><p className="doc-l">A copy of every file in your own Cloudflare R2 bucket.</p></div>
      </div>
      {!status ? <i className="bar-load" /> : !status.on || changing ? (
        <Setup status={status} busy={busy} onCancel={status.on ? () => setChanging(false) : undefined}
          onSave={(input) => run('backup_save', input, 'Connected').then((ok) => { if (ok) setChanging(false); })} />
      ) : (
        <>
          <section className="bk-card" aria-live="polite">
            <div className="bk-top">
              <div><h2>{status.lost.length ? `${files(status.lost.length)} gone from the bucket` : status.working ? 'Copying…' : status.error ? 'Something didn’t copy' : status.copied >= status.files ? 'Everything is copied' : 'Waiting to copy'}</h2>
                <p>{status.bucket} · {new URL(status.endpoint).host}{status.lastAt ? ` · checked ${ago(status.lastAt)}` : ''}</p></div>
            </div>
            <div className="bk-bar" role="progressbar" aria-label="Files copied" aria-valuemin={0} aria-valuemax={status.files} aria-valuenow={status.copied}><i style={{ width: `${status.files ? Math.min(100, (status.copied / status.files) * 100) : 100}%` }} /></div>
            <dl className="bk-n">
              <div><dt>Copied</dt><dd>{status.copied} of {files(status.files)}</dd></div>
              <div><dt>Only in the bucket</dt><dd>{status.away ? `${files(status.away)} · ${size(status.freed)} freed` : 'None yet'}</dd></div>
              <div><dt>Key</dt><dd>ends in {status.keyEnds}</dd></div>
            </dl>
            {status.lost.length > 0
              ? <p className="bk-err" role="alert">{status.lost.slice(0, 4).join(', ')}{status.lost.length > 4 ? ` and ${status.lost.length - 4} more` : ''} {status.lost.length === 1 ? 'was' : 'were'} only in the bucket. If you can put {status.lost.length === 1 ? 'it' : 'them'} back there, press Back up now. If not, stop backing up to give {status.lost.length === 1 ? 'it' : 'them'} up.</p>
              : status.error && <p className="bk-err" role="alert">{status.error}</p>}
            <div className="bk-a">
              <button type="button" className="lk" onClick={() => setStopping(true)}>Stop backing up</button>
              <button type="button" className="btn sm" onClick={() => setChanging(true)}>Change keys or bucket</button>
              <button type="button" className="btn sm pri" disabled={busy || status.working} onClick={() => void run('backup_run', {})}>Back up now</button>
            </div>
          </section>
          <section className="bk-card">
            <label className="bk-check">
              <input type="checkbox" checked={status.freeUp} disabled={busy} onChange={(e) => void run('backup_keep', { freeUp: e.target.checked })} />
              <span>Remove files from this computer once their post is out<small>A few minutes after you mark it posted, and only once the stored copy is read back and matches. Anything unfinished, or kept in the library or brand, stays. You can still watch removed files, and they come back when work needs them, or if you turn this off.</small></span>
            </label>
          </section>
        </>
      )}
      {stopping && status && <Stop away={status.away - status.lost.length} lost={status.lost.length} busy={busy} onClose={() => setStopping(false)} onStop={() => void run('backup_off', { withoutLost: status.lost.length > 0 }, 'Backup is off').then((ok) => { if (ok) setStopping(false); else void look(); })} />}
    </div>
  );
}

function Setup({ status, busy, onSave, onCancel }: { status: Status; busy: boolean; onSave: (input: Record<string, unknown>) => void; onCancel: (() => void) | undefined }) {
  const [account, setAccount] = useState(status.endpoint);
  const [bucket, setBucket] = useState(status.bucket);
  const [accessKeyId, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [freeUp, setFreeUp] = useState(status.freeUp);
  const ready = account.trim() && bucket.trim() && accessKeyId.trim() && (secret.trim() || status.on);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (ready && !busy) onSave({ account, bucket, accessKeyId, secretAccessKey: secret || undefined, freeUp });
  };
  return (
    <form className="bk-card bk-f" onSubmit={save} aria-label="Connect Cloudflare R2">
      <div><h2>Connect Cloudflare R2</h2><p>In Cloudflare, open R2 and create a bucket. Then create an API token with Object Read &amp; Write for that bucket only. Leave expiry rules off: for a removed file, the bucket has the only copy.</p></div>
      <label><span>Account ID or S3 address</span><input className="nin" value={account} onChange={(e) => setAccount(e.target.value)} autoComplete="off" spellCheck={false} /></label>
      <label><span>Bucket</span><input className="nin" value={bucket} onChange={(e) => setBucket(e.target.value)} autoComplete="off" spellCheck={false} /></label>
      <label><span>Access key ID</span><input className="nin" value={accessKeyId} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} placeholder={status.on ? `Ends in ${status.keyEnds}: enter it again` : ''} /></label>
      <label><span>Secret access key</span><input className="nin" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" placeholder={status.on ? 'Leave empty to keep it' : ''} /></label>
      <label className="bk-check">
        <input type="checkbox" checked={freeUp} onChange={(e) => setFreeUp(e.target.checked)} />
        <span>Remove files from this computer once their post is out<small>Only after the stored copy is read back and matches.</small></span>
      </label>
      <p className="bk-say">The keys are kept in a file on this computer. The studio never gives them to agents, though anything running as you could read that file.</p>
      <div className="bk-a">
        {onCancel && <button type="button" className="btn sm" onClick={onCancel}>Cancel</button>}
        <button className="btn sm pri" disabled={!ready || busy}>{busy ? 'Checking…' : 'Connect'}</button>
      </div>
    </form>
  );
}

function Stop({ away, lost, busy, onStop, onClose }: { away: number; lost: number; busy: boolean; onStop: () => void; onClose: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && (e.preventDefault(), onClose());
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose, busy]);
  return createPortal(
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal-c kdel" role="alertdialog" aria-modal="true" aria-labelledby="bk-stop" onKeyDown={holdFocus}>
        <h2 id="bk-stop">Stop backing up?</h2>
        {lost > 0 && <p><b>{files(lost)} the bucket no longer has can’t be brought back.</b></p>}
        <p>{away ? `${files(away)} ${away === 1 ? 'is' : 'are'} only in the bucket, and ${away === 1 ? 'is' : 'are'} downloaded to this computer first. Then the keys are forgotten.` : lost ? 'The keys are forgotten.' : 'Everything is still on this computer. The keys are forgotten.'} What is in the bucket stays there.</p>
        <div className="kf-a">
          <button type="button" className="btn sm" ref={cancel} disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn sm pri" disabled={busy} onClick={onStop}>{busy ? 'Bringing files back…' : lost ? `Stop without ${lost === 1 ? 'it' : 'them'}` : 'Stop backing up'}</button>
        </div>
      </div>
    </div>,
    document.querySelector('.app') ?? document.body,
  );
}
