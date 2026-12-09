// The roles a workflow needs filled from Brand: named slots, never particular assets. Shown on the workflow and the
// format; changed like any other part of a workflow that is yours, and saved with it as a new version.
import { ASSET_KINDS } from '@studio/shared/domain';
import { ROLE_KIND_LABEL, type Role } from '@studio/shared/roles';
import { Icon, W } from '../ui/icons.tsx';

const KINDS: Role['kind'][] = ['character', 'product', 'environment', 'voice', 'style', 'brand_kit', 'reference', 'guidelines', 'saved_post'];
const keyOf = (name: string, taken: string[]) => {
  const stem = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'role';
  let key = stem;
  for (let n = 2; taken.includes(key); n++) key = `${stem}-${n}`;
  return key;
};

export function RolesEditor({ roles, editable, onChange }: { roles: Role[]; editable: boolean; onChange?: (next: Role[]) => void }) {
  const set = (at: number, patch: Partial<Role>) => onChange?.(roles.map((r, i) => (i === at ? { ...r, ...patch } : r)));
  const add = () => onChange?.([...roles, { key: keyOf('role', roles.map((r) => r.key)), name: 'New role', kind: 'character', for: '', required: false, count: 1 }]);
  return (
    <section className="roles" aria-label="Roles">
      <div className="roles-h"><h3>Roles</h3><span>{roles.length ? 'filled from Brand when a piece is made' : 'none'}</span>{editable && roles.length < 12 && <button type="button" className="lk" onClick={add}>Add a role</button>}</div>
      <p className="limit">A role is a slot, such as a presenter or a product. The workflow never names a particular asset: you pick what fills each role for every piece, before anything is made. A step calls a role as {'{role.'}<i>key</i>{'}'}.</p>
      {roles.map((r, at) => editable ? (
        <div className="role-row" key={at}>
          <div className="rr-edit">
            <input type="text" value={r.name} maxLength={80} aria-label="Role name" onChange={(e) => set(at, { name: e.target.value })} />
            <select value={r.kind} aria-label="The kind of Brand asset it takes" onChange={(e) => set(at, { kind: e.target.value as Role['kind'] })}>{KINDS.filter((k) => (ASSET_KINDS as readonly string[]).includes(k)).map((k) => <option key={k} value={k}>{ROLE_KIND_LABEL[k]}</option>)}</select>
            <input type="text" className="wide" value={r.for} maxLength={300} placeholder="What it is for in this format" aria-label="What it is for" onChange={(e) => set(at, { for: e.target.value })} />
          </div>
          <div className="rr-top">
            <label className="chk"><input type="checkbox" checked={r.required} onChange={(e) => set(at, { required: e.target.checked })} />Required</label>
            <label className="chk">Up to <select value={r.count} aria-label="How many" onChange={(e) => set(at, { count: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
            <span className="mono">{'{role.'}{r.key}{'}'}</span>
            <span className="grow" />
            <button type="button" className="w-x" aria-label={`Remove the role ${r.name}`} onClick={() => onChange?.(roles.filter((_, i) => i !== at))}><Icon svg={W.x} /></button>
          </div>
        </div>
      ) : (
        <div className="role-row" key={r.key}>
          <div className="rr-top"><b>{r.name}</b><span className="tag">{ROLE_KIND_LABEL[r.kind]}</span><span className={`tag${r.required ? ' ink' : ''}`}>{r.required ? 'Required' : 'Optional'}</span>{r.count > 1 && <span className="tag">up to {r.count}</span>}<span className="grow" /><span className="mono">{'{role.'}{r.key}{'}'}</span></div>
          {r.for && <p className="rr-for">{r.for}</p>}
        </div>
      ))}
    </section>
  );
}
