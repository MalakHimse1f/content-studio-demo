// The brand's own account and the people who post for it.
import { useState, type FormEvent } from 'react';

import { PLATFORMS, type Data, type Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL, PLATFORM_UNIT } from '@studio/shared/labels';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { compact, initials } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { findAccounts, learnVoice } from '../lib/tasks.ts';
import { failed, toast } from '../shell/Toasts.tsx';

type Account = Data<'account'>;
type Platform = Account['platforms'][number];

const BLANK: Account = { type: 'brand', name: '', role: '', platforms: [], voice: '', voiceRef: null };
const platformRow = (): Platform => ({ platform: 'instagram', handle: '', url: '', audience: null, unit: 'followers', source: '' });

function AccountForm({ workspace, account, onDone }: { workspace: Doc<'workspace'>; account: Doc<'account'> | null; onDone: () => void }) {
  const [was] = useState<Account>(account?.data ?? BLANK);
  const [now, setNow] = useState<Account>(was);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Account>) => setNow((n) => ({ ...n, ...patch }));
  const row = (i: number, patch: Partial<Platform>) => set({ platforms: now.platforms.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const save = (e: FormEvent) => {
    e.preventDefault();
    // A number typed here is the person's own, unless they say where it came from.
    const platforms = now.platforms.map((p) => (p.audience !== null && !p.source.trim() ? { ...p, source: 'you' } : p));
    const next = { ...now, name: now.name.trim(), platforms };
    // Only what was edited is sent, so an agent's change to the rest in the meantime stays.
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => !account || JSON.stringify(v) !== JSON.stringify(was[k as keyof Account])));
    setSaving(true);
    op<{ id: string }>('account_save', { workspaceId: workspace.id, ...(account ? { id: account.id } : {}), account: changed }, workspace.id)
      .then((saved) => { onDone(); go('brand', saved.id); })
      .catch(failed)
      .finally(() => setSaving(false));
  };
  return (
    <form className="form acct-form" onSubmit={save}>
      <div className="chips" role="radiogroup" aria-label="Kind of account">
        {(['brand', 'person'] as const).map((t) => <button type="button" key={t} role="radio" aria-checked={now.type === t} className={`chip${now.type === t ? ' on' : ''}`} onClick={() => set({ type: t })}>{t === 'brand' ? 'The brand' : 'A person'}</button>)}
      </div>
      <div className="field-row">
        <label className="field grow"><span>Name</span><input className="nin" value={now.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} required autoFocus /></label>
        <label className="field grow"><span>Role <em>optional</em></span><input className="nin" value={now.role} onChange={(e) => set({ role: e.target.value })} maxLength={120} placeholder={now.type === 'person' ? 'Founder, roaster' : 'Main account'} /></label>
      </div>
      {now.platforms.map((p, i) => (
        <div className="plat-row" key={i}>
          <select className="nin" value={p.platform} onChange={(e) => row(i, { platform: e.target.value as Platform['platform'] })} aria-label="Platform">{PLATFORMS.map((x) => <option key={x} value={x}>{PLATFORM_LABEL[x]}</option>)}</select>
          <input className="nin" value={p.handle} onChange={(e) => row(i, { handle: e.target.value })} placeholder="@handle" aria-label="Handle" maxLength={120} />
          <input className="nin" type="number" min={0} value={p.audience ?? ''} onChange={(e) => row(i, { audience: e.target.value === '' ? null : Math.max(0, Number(e.target.value)), source: '' })} placeholder={PLATFORM_UNIT[p.platform].replace(/^./, (c) => c.toUpperCase())} aria-label={PLATFORM_UNIT[p.platform]} />
          <button type="button" className="lk" onClick={() => set({ platforms: now.platforms.filter((_, j) => j !== i) })}>Remove</button>
        </div>
      ))}
      <button type="button" className="btn sm task" onClick={() => set({ platforms: [...now.platforms, platformRow()] })}>Add a platform</button>
      <label className="field"><span>How {now.type === 'person' ? 'they sound' : 'it sounds'} <em>optional, an agent can learn it from posts</em></span><textarea className="nin area" rows={3} value={now.voice} onChange={(e) => set({ voice: e.target.value })} maxLength={4000} /></label>
      <div className="form-f">
        <button type="button" className="lk" onClick={onDone}>Cancel</button>
        <button className="btn sm pri" disabled={saving || !now.name.trim()}>Save</button>
      </div>
    </form>
  );
}

/** Posts the account really wrote: what its voice is learned from. Pasting one is the way in where a site won't show them. */
function OwnPosts({ workspace, account }: { workspace: Doc<'workspace'>; account: Doc<'account'> }) {
  const own = useDocs('capture', workspace.id).filter((c) => c.data.ownBy === account.id);
  const task = useTask(workspace.id, 'brand');
  const [adding, setAdding] = useState(false);
  const [words, setWords] = useState('');
  const [link, setLink] = useState('');
  const [saving, setSaving] = useState(false);
  const platform = account.data.platforms.find((p) => p.platform === 'linkedin' || p.platform === 'x')?.platform ?? account.data.platforms[0]?.platform ?? 'linkedin';
  const learn = learnVoice(account);
  const add = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    op('capture_text', { workspaceId: workspace.id, accountId: account.id, platform, text: words.trim(), ...(link.trim() ? { url: link.trim() } : {}) }, workspace.id)
      .then(() => { setWords(''); setLink(''); toast('Added. Add another, or learn the voice from them.'); })
      .catch(failed).finally(() => setSaving(false));
  };
  const who = account.data.type === 'person' ? 'they' : 'it';
  return (
    <section className="own-posts" aria-label={`Posts ${account.data.name} wrote`}>
      <div className="own-h">
        <div><b>{own.length ? `${own.length} ${own.length === 1 ? 'post' : 'posts'} ${who} wrote` : `Posts ${who} wrote`}</b><span>{own.length ? 'The voice is learned from these.' : `Paste a few real posts and agents write the way ${who} do${account.data.type === 'person' ? '' : 'es'}.`}</span></div>
        <div className="own-a">
          {!adding && <button type="button" className="btn sm" onClick={() => setAdding(true)}>Add a post</button>}
          {own.length > 0 && <button type="button" className="btn sm pri" disabled={!task.ready || task.busy} onClick={() => void task.run(learn.label, learn.text)}>Learn the voice</button>}
        </div>
      </div>
      {own.length > 0 && <ul className="own-l">{own.slice(-4).reverse().map((c) => <li key={c.id}>{c.data.caption.split('\n').find((l) => l.trim())?.slice(0, 140)}</li>)}</ul>}
      {adding && (
        <form className="own-f" onSubmit={add}>
          <textarea className="nin area" rows={5} value={words} onChange={(e) => setWords(e.target.value)} maxLength={8000} placeholder="Paste the whole post, line breaks and all" aria-label="The post" autoFocus />
          <input className="nin" value={link} onChange={(e) => setLink(e.target.value)} maxLength={1000} placeholder="Link to it (optional)" aria-label="Link to the post" />
          <div className="form-f">
            <button type="button" className="lk" onClick={() => setAdding(false)}>Done</button>
            <button className="btn sm pri" disabled={saving || words.trim().length < 20}>Add it</button>
          </div>
        </form>
      )}
    </section>
  );
}

export function Accounts({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const rules = useDocs('note', workspace.id).filter((n) => n.data.active && n.data.accountId);
  const voiceOf = (a: Doc<'account'>) => {
    const n = rules.filter((r) => r.data.accountId === a.id).length;
    return a.data.voice ? 'Voice written' : n ? `${n} voice ${n === 1 ? 'rule' : 'rules'}` : 'No voice yet';
  };
  const accounts = useDocs('account', workspace.id).filter((a) => a.workspaceId === workspace.id)
    .sort((a, b) => Number(b.data.type === 'brand') - Number(a.data.type === 'brand'));
  const [editing, setEditing] = useState('');
  const [removing, setRemoving] = useState('');
  const task = useTask(workspace.id, 'brand');
  const find = findAccounts(workspace);
  const picked = accounts.find((a) => a.id === selected);
  const remove = (id: string) => op('account_remove', { id }, workspace.id).then(() => { setRemoving(''); go('brand'); }).catch(failed);
  const finding = find !== null && task.doing(find.label);

  return (
    <>
      {accounts.length > 0 && (
        <div className="agr">
          {accounts.map((a) => (
            <button type="button" key={a.id} id={`b-${a.id}`} className={`acard${a.id === selected ? ' sel' : ''}`} aria-pressed={a.id === selected} onClick={() => { setEditing(''); setRemoving(''); go('brand', a.id === selected ? '' : a.id); }}>
              <span className="acard-h"><i className={`av${a.data.type === 'brand' ? ' f' : ''}`}>{initials(a.data.name)}</i><span><b>{a.data.name}</b><small>{a.data.role || (a.data.type === 'brand' ? 'Brand account' : 'Person')}</small></span></span>
              <span className="plats">
                {a.data.platforms.map((p, i) => <span key={i}><span>{PLATFORM_LABEL[p.platform]}{p.handle && ` · ${p.handle}`}</span>{p.audience !== null && <b title={`${p.unit === 'followers' ? PLATFORM_UNIT[p.platform] : p.unit}, from ${p.source || 'an unknown source'}`}>{compact(p.audience)}</b>}</span>)}
                {!a.data.platforms.length && <span><span>No platforms yet</span></span>}
              </span>
              <span className="tag vtag">{voiceOf(a)}</span>
            </button>
          ))}
        </div>
      )}
      {picked && editing !== picked.id && (
        <div className="acct-open">
          {picked.data.voice && <p>{picked.data.voice}</p>}
          {picked.data.platforms.some((p) => p.audience !== null) && <small>Audience: {picked.data.platforms.filter((p) => p.audience !== null).map((p) => `${PLATFORM_LABEL[p.platform]} from ${p.source || 'an unknown source'}`).join('; ')}</small>}
          <div>
            <button type="button" className="btn sm" onClick={() => setEditing(picked.id)}>Edit {picked.data.name}</button>
            {removing === picked.id
              ? <><button type="button" className="lk" onClick={() => void remove(picked.id)}>Yes, remove it</button><button type="button" className="lk" onClick={() => setRemoving('')}>Keep it</button></>
              : <button type="button" className="lk" onClick={() => setRemoving(picked.id)}>Remove</button>}
          </div>
          <OwnPosts key={picked.id} workspace={workspace} account={picked} />
        </div>
      )}
      {editing === 'new' && <AccountForm workspace={workspace} account={null} onDone={() => setEditing('')} />}
      {picked && editing === picked.id && <AccountForm key={picked.id} workspace={workspace} account={picked} onDone={() => setEditing('')} />}
      {finding && <i className="bar-load" role="status" aria-label="Looking for accounts" />}
      {editing !== 'new' && (accounts.length === 0 ? (
        <div className="nextup">
          <div><b>Who posts?</b><span>The brand’s own account, and anyone who posts for it.</span></div>
          <div className="nextup-a">
            {find && <button type="button" className="btn" disabled={!task.ready || task.busy} onClick={() => { go('brand'); void task.run(find.label, find.text); }}>{find.label}</button>}
            <button type="button" className="btn pri" onClick={() => setEditing('new')}>Add an account</button>
          </div>
        </div>
      ) : <button type="button" className="btn sm task" onClick={() => { go('brand'); setEditing('new'); }}>Add an account</button>)}
    </>
  );
}
