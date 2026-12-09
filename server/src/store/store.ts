// One SQLite file holds every record, its history and the change log.
// Every write goes through `write`, which validates, versions and announces it.
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { KINDS, videoEdit, type Data, type Doc, type Kind } from '@studio/shared/domain';
import { ownSounds } from '@studio/shared/media';
import { actorName, type Actor, type Change } from '@studio/shared/protocol';

export class StoreError extends Error {
  readonly code: 'not_found' | 'conflict' | 'invalid';
  constructor(code: 'not_found' | 'conflict' | 'invalid', message: string) {
    super(message);
    this.code = code;
  }
}

export type Committed = { seq: number; actor: Actor; changes: Change[]; summary: string };

export type Writer = {
  create<K extends Kind>(kind: K, data: unknown, options: { workspaceId: string | null; id?: string }): Doc<K>;
  /** Shallow-merges `patch` into the record. `rev` refuses the write if someone changed it since it was read. */
  update<K extends Kind>(kind: K, id: string, patch: Partial<Data<K>> | ((data: Data<K>) => Data<K>), options?: { rev?: number; workspaceId?: string | null }): Doc<K>;
  remove(id: string): void;
  get<K extends Kind>(kind: K, id: string): Doc<K>;
  list<K extends Kind>(kind: K, workspaceId?: string | null): Doc<K>[];
};

// Chat is written many times a second while an agent talks; keeping every revision of it is no use to anyone.
const CHATTER: ReadonlySet<string> = new Set(['message', 'thread']);

type Row = { id: string; kind: string; workspace_id: string | null; rev: number; data: string; created_at: string; updated_at: string; created_by: string; updated_by: string };

const PREFIX: Partial<Record<Kind, string>> = {
  workspace: 'ws', account: 'acc', concept: 'idea', project: 'pc', boardItem: 'bi', connector: 'ln', draft: 'dr', version: 'v',
  capture: 'cap', libraryItem: 'lib', note: 'note', suggestion: 'sug', playbook: 'pb', thread: 'th', message: 'msg', slot: 'sl', estimate: 'est', charge: 'chg',
  workflow: 'wf', workflowRun: 'wfrun',
};

export const newId = (kind: string) => `${PREFIX[kind as Kind] ?? kind.toLowerCase().slice(0, 6)}_${randomBytes(6).toString('hex')}`;

export const now = () => new Date().toISOString();

function fillMissing(data: Record<string, unknown>, fields: Record<string, { safeParse: (v: unknown) => { success: boolean; data?: unknown } }>) {
  for (const [key, field] of Object.entries(fields)) {
    if (key in data) continue;
    const start = field.safeParse(undefined);
    if (start.success && start.data !== undefined) data[key] = start.data;
  }
}

/** A record saved before a field existed reads as if it had been given the field's default. */
function filled<K extends Kind>(kind: K, data: Record<string, unknown>): Data<K> {
  fillMissing(data, KINDS[kind]?.shape ?? {});
  if (kind === 'version' && data.edit && typeof data.edit === 'object' && !Array.isArray(data.edit)) {
    const edit = data.edit as Record<string, unknown>;
    // Saved before the person's own voice and music had a field: it was a line in what the version was made with.
    if (!('yours' in edit)) {
      const was = ownSounds(data as Parameters<typeof ownSounds>[0]);
      edit.yours = was.yours;
      data.madeWith = was.madeWith;
    }
    fillMissing(edit, videoEdit.shape);
  }
  return data as Data<K>;
}

const toDoc = <K extends Kind>(row: Row): Doc<K> => ({
  id: row.id,
  kind: row.kind as K,
  workspaceId: row.workspace_id,
  rev: row.rev,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  createdBy: row.created_by,
  updatedBy: row.updated_by,
  data: filled(row.kind as K, JSON.parse(row.data)),
});

function validate<K extends Kind>(kind: K, data: unknown): Data<K> {
  const parsed = KINDS[kind].safeParse(data);
  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 6).map((i) => `${i.path.join('.') || kind}: ${i.message}`);
    throw new StoreError('invalid', problems.join('; '));
  }
  return parsed.data as Data<K>;
}

export class Store {
  readonly db: DatabaseSync;
  #listeners = new Set<(c: Committed) => void>();

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS docs (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, workspace_id TEXT, rev INTEGER NOT NULL, data TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_by TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS docs_kind ON docs(kind, workspace_id) WHERE deleted = 0;
      CREATE TABLE IF NOT EXISTS history (
        id TEXT NOT NULL, rev INTEGER NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (id, rev)
      );
      CREATE TABLE IF NOT EXISTS log (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, summary TEXT NOT NULL, workspace_id TEXT, ids TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS media (
        id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes INTEGER NOT NULL, name TEXT NOT NULL, width INTEGER, height INTEGER, duration REAL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  onCommit(listener: (c: Committed) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  seq(): number {
    return Number((this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM log').get() as { s: number }).s);
  }

  find<K extends Kind>(kind: K, id: string): Doc<K> | null {
    const row = this.db.prepare('SELECT * FROM docs WHERE id = ? AND deleted = 0').get(id) as Row | undefined;
    return row && row.kind === kind ? toDoc<K>(row) : null;
  }

  any(id: string): Doc | null {
    const row = this.db.prepare('SELECT * FROM docs WHERE id = ? AND deleted = 0').get(id) as Row | undefined;
    return row ? toDoc(row) : null;
  }

  get<K extends Kind>(kind: K, id: string): Doc<K> {
    const doc = this.find(kind, id);
    if (!doc) throw new StoreError('not_found', `There is no ${kind} with id ${id}.`);
    return doc;
  }

  /** Records of one kind. A workspace id also returns records shared by every workspace. */
  list<K extends Kind>(kind: K, workspaceId?: string | null): Doc<K>[] {
    const rows = (workspaceId === undefined
      ? this.db.prepare('SELECT * FROM docs WHERE kind = ? AND deleted = 0 ORDER BY created_at, rowid').all(kind)
      : this.db.prepare('SELECT * FROM docs WHERE kind = ? AND deleted = 0 AND (workspace_id IS ? OR workspace_id IS NULL) ORDER BY created_at, rowid').all(kind, workspaceId)) as Row[];
    return rows.map((row) => toDoc<K>(row));
  }

  all(): Doc[] {
    return (this.db.prepare('SELECT * FROM docs WHERE deleted = 0 ORDER BY created_at, rowid').all() as Row[]).map((row) => toDoc(row));
  }

  history(id: string): Array<{ rev: number; at: string; by: string; data: unknown; deleted: boolean }> {
    return (this.db.prepare('SELECT rev, at, by, data, deleted FROM history WHERE id = ? ORDER BY rev DESC LIMIT 100').all(id) as Array<{ rev: number; at: string; by: string; data: string; deleted: number }>)
      .map((r) => ({ rev: r.rev, at: r.at, by: r.by, data: JSON.parse(r.data), deleted: Boolean(r.deleted) }));
  }

  log(workspaceId: string | null, limit = 50) {
    return this.db.prepare('SELECT seq, at, actor, summary, ids FROM log WHERE (? IS NULL OR workspace_id IS ? OR workspace_id IS NULL) ORDER BY seq DESC LIMIT ?').all(workspaceId, workspaceId, limit);
  }

  setting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /** Runs `work` in one transaction and announces its changes once, after they are saved. */
  write<T>(actor: Actor, summary: string, work: (w: Writer) => T): T {
    const changes: Change[] = [];
    const by = actorName(actor);
    const at = now();
    const save = this.db.prepare(`INSERT INTO docs(id, kind, workspace_id, rev, data, created_at, updated_at, created_by, updated_by, deleted)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id, rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by, deleted = excluded.deleted`);
    const remember = this.db.prepare('INSERT OR REPLACE INTO history(id, rev, data, at, by, deleted) VALUES(?, ?, ?, ?, ?, ?)');
    const put = (doc: Doc, deleted = false) => {
      const json = JSON.stringify(doc.data);
      save.run(doc.id, doc.kind, doc.workspaceId, doc.rev, json, doc.createdAt, doc.updatedAt, doc.createdBy, doc.updatedBy, deleted ? 1 : 0);
      if (!CHATTER.has(doc.kind)) remember.run(doc.id, doc.rev, json, at, by, deleted ? 1 : 0);
    };

    const writer: Writer = {
      get: (kind, id) => this.get(kind, id),
      list: (kind, workspaceId) => this.list(kind, workspaceId),
      create: (kind, data, options) => {
        const id = options.id ?? newId(kind);
        if (this.db.prepare('SELECT 1 FROM docs WHERE id = ?').get(id)) throw new StoreError('conflict', `${id} already exists.`);
        const doc = { id, kind, workspaceId: options.workspaceId, rev: 1, createdAt: at, updatedAt: at, createdBy: by, updatedBy: by, data: validate(kind, data) };
        put(doc as Doc);
        changes.push({ type: 'put', doc: doc as Doc });
        return doc;
      },
      update: (kind, id, patch, options) => {
        const current = this.get(kind, id);
        if (options?.rev !== undefined && options.rev !== current.rev) {
          throw new StoreError('conflict', `${kind} ${id} was changed by ${current.updatedBy} since you read it (now rev ${current.rev}). Read it again before writing.`);
        }
        const next = typeof patch === 'function' ? patch(structuredClone(current.data)) : { ...current.data, ...patch };
        const workspaceId = options?.workspaceId === undefined ? current.workspaceId : options.workspaceId;
        const doc = { ...current, workspaceId, rev: current.rev + 1, updatedAt: at, updatedBy: by, data: validate(kind, next) };
        put(doc as Doc);
        changes.push({ type: 'put', doc: doc as Doc });
        return doc;
      },
      remove: (id) => {
        const current = this.any(id);
        if (!current) throw new StoreError('not_found', `There is nothing with id ${id}.`);
        put({ ...current, rev: current.rev + 1, updatedAt: at, updatedBy: by }, true);
        changes.push({ type: 'delete', id, kind: current.kind, workspaceId: current.workspaceId });
      },
    };

    this.db.exec('BEGIN IMMEDIATE');
    let result: T;
    let seq = 0;
    try {
      result = work(writer);
      seq = this.seq();
      if (changes.some((c) => !CHATTER.has(c.type === 'put' ? c.doc.kind : c.kind))) {
        const first = changes[0]!;
        const workspaceId = first.type === 'put' ? first.doc.workspaceId : first.workspaceId;
        const ids = changes.map((c) => (c.type === 'put' ? c.doc.id : c.id));
        seq = Number(this.db.prepare('INSERT INTO log(at, actor, summary, workspace_id, ids) VALUES(?, ?, ?, ?, ?)').run(at, by, summary, workspaceId, JSON.stringify(ids.slice(0, 200))).lastInsertRowid);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    if (changes.length) for (const listener of this.#listeners) listener({ seq, actor, changes, summary });
    return result;
  }

  close(): void {
    this.db.close();
  }
}
