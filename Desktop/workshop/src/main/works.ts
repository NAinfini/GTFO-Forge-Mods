// Saved works as files (FORGE-FRAMEWORK §3.7 「作品存储」): <data>/works/<kinds>/<work name>.json, one file per work, for every kind the
// page stores (Rundowns, rooms, behaviors, enemies, the record libraries, and the room library's immutable revisions and parts). The
// work's identity is the id inside the file, the file name follows its name (characters Windows refuses replaced, a number added when
// the name is taken), and a write is compared against the SHA-256 of the file as last read or written, so a change made outside
// (another copy, an editor) is a conflict instead of being overwritten. Several files change together in one commit (all compared
// first, then replaced). Draft journals and caches stay in the page's browser storage.
//
// File: {"forgeWork":{format,version,kind,id,name,updatedAt,card},"document":<the work's stored JSON, byte for byte>}.
import { shell } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { WorkChange, WorkCommitResult, WorkFileRow, WorkFiles, WorkWriteResult } from '../../../../Web/src/shared/desktop-host';

const FORMAT = 'forge-workshop-work';
// A kind names its folder: `room` → works/rooms, `enemy` → works/enemies.
const KIND = /^[a-z][a-z0-9-]{0,39}$/;
const folderOf = (kind: string) => (kind.endsWith('y') ? kind.slice(0, -1) + 'ies' : kind + 's');
// The id is the stored key the page uses (a Rundown id, a room id, a record id, a revision key); it only lives inside the file.
const ID = /^[^\u0000-\u001f]{1,512}$/;
const DOCUMENT = ',"document":';

type Entry = { file: string; mtimeMs: number; size: number; hash: string; row: WorkFileRow; text?: string };

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** A file name Windows takes: forbidden characters and control characters become `_`, no trailing dot or space, no device name. */
export function fileNameOf(name: string): string {
  let base = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 100);
  if (!base) base = 'untitled';
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base += '_';
  return base;
}

function parse(text: string, file: string): Omit<Entry, 'file' | 'mtimeMs' | 'size'> {
  const hash = sha256(text);
  const unreadable = (error: string): Omit<Entry, 'file' | 'mtimeMs' | 'size'> => ({
    hash,
    row: { id: 'file:' + file, name: file.replace(/\.json$/i, ''), updatedAt: 0, hash, bytes: Buffer.byteLength(text), error },
  });
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return unreadable(`not JSON: ${(e as Error).message}`);
  }
  const header = (value as { forgeWork?: Record<string, unknown> })?.forgeWork;
  if (!header || header.format !== FORMAT || typeof header.id !== 'string' || !ID.test(header.id) || typeof header.name !== 'string')
    return unreadable('not a workshop work file (forgeWork header missing or incomplete)');
  const document = (value as { document?: unknown }).document;
  if (document === undefined) return unreadable('the file holds no document');
  // The document's own bytes when the file is as this program wrote it; a file reformatted outside gives its document re-serialized.
  const at = text.indexOf(DOCUMENT);
  const own = at > 0 && text.endsWith('}') && text.slice(0, at) === `{"forgeWork":${JSON.stringify(header)}`;
  const documentText = own ? text.slice(at + DOCUMENT.length, -1) : JSON.stringify(document);
  return {
    hash,
    text: documentText,
    row: {
      id: header.id,
      name: header.name,
      updatedAt: typeof header.updatedAt === 'number' ? header.updatedAt : 0,
      hash,
      bytes: Buffer.byteLength(text),
      card: typeof header.card === 'object' && header.card ? (header.card as Record<string, unknown>) : undefined,
    },
  };
}

export function createWorkFiles(dataDir: () => string, log: (kind: string, detail: unknown) => void): WorkFiles {
  const folder = (kind: string) => {
    if (typeof kind !== 'string' || !KIND.test(kind)) throw new Error(`Unknown work kind ${kind}`);
    const dir = join(dataDir(), 'works', folderOf(kind));
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  // Per folder: what each file held when last read, kept while its size and write time stay the same.
  const cache = new Map<string, Entry>();
  // Writes run one after another: each compares and replaces whole files.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job, job);
    queue = next.catch(() => undefined);
    return next;
  };
  const reported = new Set<string>();

  async function scan(kind: string): Promise<Entry[]> {
    const dir = folder(kind);
    const entries: Entry[] = [];
    for (const name of await readdir(dir)) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      const path = join(dir, name);
      const s = await stat(path).catch(() => null);
      if (!s?.isFile()) continue;
      let entry = cache.get(path);
      if (!entry || entry.mtimeMs !== s.mtimeMs || entry.size !== s.size) {
        entry = { file: path, mtimeMs: s.mtimeMs, size: s.size, ...parse(await readFile(path, 'utf8'), name) };
        cache.set(path, entry);
      }
      entries.push(entry);
    }
    // Two files with one id (a copy made by hand): the newer one is the work, the other is listed as unreadable and reported once.
    const byId = new Map<string, Entry>();
    for (const entry of entries.sort((a, b) => b.mtimeMs - a.mtimeMs)) {
      if (entry.row.error || !byId.has(entry.row.id)) {
        if (!entry.row.error) byId.set(entry.row.id, entry);
        continue;
      }
      if (!reported.has(entry.file)) {
        reported.add(entry.file);
        log('works', `${entry.file} has the id ${entry.row.id} of ${byId.get(entry.row.id)!.file}; listed as unreadable`);
      }
      entry.row = { ...entry.row, id: 'file:' + basename(entry.file), error: `another file (${byId.get(entry.row.id)!.file}) holds the same work id` };
    }
    return entries;
  }
  const find = async (kind: string, id: string) => (await scan(kind)).find((e) => e.row.id === id);

  /** A file name in `dir` for `name` that no other file uses (`own` may keep its own) and no other change of this commit took. */
  async function freeName(dir: string, name: string, own?: string, claimed = new Set<string>()): Promise<string> {
    const base = fileNameOf(name);
    const taken = new Set((await readdir(dir)).map((f) => f.toLowerCase()));
    for (let n = 1; ; n++) {
      const file = join(dir, n === 1 ? `${base}.json` : `${base} (${n}).json`);
      if (claimed.has(file.toLowerCase())) continue;
      if (file === own || !taken.has((n === 1 ? `${base}.json` : `${base} (${n}).json`).toLowerCase())) return file;
    }
  }

  /** The commit itself, run inside the write queue. */
  async function apply(changes: WorkChange[], reads: { kind: string; id: string; hash: string | null }[]): Promise<WorkCommitResult> {
    const lists = new Map<string, Entry[]>();
    const current = async (kind: string, id: string) => {
      if (!lists.has(kind)) lists.set(kind, await scan(kind));
      return lists.get(kind)!.find((e) => e.row.id === id);
    };
    const seen = new Set<string>();
    for (const change of changes) {
      if (typeof change.id !== 'string' || !ID.test(change.id)) throw new Error(`Work id must be 1–512 characters without control characters`);
      const key = change.kind + '\n' + change.id;
      if (seen.has(key)) throw new Error(`One commit changes ${change.kind} ${change.id} twice`);
      seen.add(key);
    }
    for (const read of reads) if (((await current(read.kind, read.id))?.hash ?? null) !== read.hash) return { ok: false, code: 'DOCUMENT_CONFLICT', detail: `${read.kind} ${read.id}` };
    for (const change of changes)
      if (change.base !== undefined && ((await current(change.kind, change.id))?.hash ?? null) !== change.base) return { ok: false, code: 'DOCUMENT_CONFLICT', detail: `${change.kind} ${change.id}` };
    // Every new file is written beside its target first; only when all are complete do they take their names.
    const updatedAt = Date.now();
    const staged: { temp: string; path: string; old?: Entry }[] = [];
    const removed: { entry: Entry; trash: boolean }[] = [];
    const results: { hash: string; updatedAt: number }[] = [];
    const claimed = new Set<string>();
    try {
      for (const change of changes) {
        const entry = await current(change.kind, change.id);
        if ('remove' in change) {
          if (entry) removed.push({ entry, trash: change.trash !== false });
          results.push({ hash: '', updatedAt });
          continue;
        }
        const { kind, id, name, card, text } = change;
        const file = `{"forgeWork":${JSON.stringify({ format: FORMAT, version: 1, kind, id, name, updatedAt, card })}${DOCUMENT}${text}}`;
        const path = entry && fileNameOf(entry.row.name) === fileNameOf(name) ? entry.file : await freeName(folder(kind), name, entry?.file, claimed);
        claimed.add(path.toLowerCase());
        const temp = `${path}.${randomUUID()}.tmp`;
        staged.push({ temp, path, old: entry });
        await writeFile(temp, file);
        results.push({ hash: sha256(file), updatedAt });
      }
    } catch (error) {
      await Promise.all(staged.map((s) => unlink(s.temp).catch(() => undefined)));
      throw error;
    }
    for (const { temp, path, old } of staged) {
      await rename(temp, path);
      cache.delete(path);
      // Renamed: the new file is complete before the old one goes.
      if (old && old.file !== path) {
        await unlink(old.file);
        cache.delete(old.file);
      }
    }
    for (const { entry, trash } of removed) {
      // The page has already kept a deleted work in its recycle bin; the file itself goes to the system's Recycle Bin, not away.
      if (trash) await shell.trashItem(entry.file);
      else await unlink(entry.file);
      cache.delete(entry.file);
    }
    return { ok: true, results };
  }

  async function replace(path: string, text: string) {
    const temp = `${path}.${randomUUID()}.tmp`;
    await writeFile(temp, text);
    await rename(temp, path);
    cache.delete(path);
  }

  const one = (result: WorkCommitResult): WorkWriteResult => (result.ok ? { ok: true, ...result.results[0]! } : { ok: false, code: result.code });
  // Reads take the same queue as writes: a commit that replaces several files is never seen half done.
  return {
    list: (kind) => serial(async () => (await scan(kind)).map((e) => e.row)),
    readAll: (kind) => serial(async () => (await scan(kind)).map((e) => ({ id: e.row.id, hash: e.hash, ...(e.text === undefined ? { error: e.row.error } : { text: e.text }) }))),
    read: (kind, id) =>
      serial(async () => {
        const entry = await find(kind, id);
        return entry ? { hash: entry.hash, ...(entry.text === undefined ? { error: entry.row.error } : { text: entry.text }) } : null;
      }),
    raw: (kind, id) =>
      serial(async () => {
        const entry = await find(kind, id);
        return entry ? { hash: entry.hash, raw: await readFile(entry.file, 'utf8'), name: entry.row.name } : null;
      }),
    commit: ({ changes, reads }) => serial(() => apply(changes, reads)),
    write: (kind, id, base, name, card, text) => serial(async () => one(await apply([{ kind, id, base, name, card, text }], []))),
    remove: (kind, id, base) => serial(async () => one(await apply([{ kind, id, base, remove: true }], []))),
    restoreRaw: (kind, raw, name) =>
      serial(async () => {
        await replace(await freeName(folder(kind), name), raw);
      }),
  };
}
