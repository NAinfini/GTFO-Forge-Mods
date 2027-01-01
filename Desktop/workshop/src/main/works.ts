// Saved works as files (FORGE-FRAMEWORK §3.7 「作品存储」): <data>/works/<kinds>/<work name>.json, one file per work, for every kind the
// page stores (Rundowns, rooms, behaviors, enemies, the record libraries, and the room library's immutable revisions and parts). The
// work's identity is the id inside the file, the file name follows its name (characters Windows refuses replaced, a number added when
// the name is taken), and a write is compared against the SHA-256 of the file as last read or written, so a change made outside
// (another copy, an editor) is a conflict instead of being overwritten. Several files change together in one commit (all compared
// first, then replaced). Draft journals and caches stay in the page's browser storage.
//
// File: {"forgeWork":{format,version,kind,id,name,updatedAt,card,packs?},"document":<the work's stored JSON, byte for byte>}.
//
// `packs` is the work's content-package identity (the Thunderstore team, name, entry and version it exports as), keyed as the page
// names it; it goes where the file goes. It is not part of the hash, so writing it never conflicts with an open editor. Reads and
// writes of it are synchronous (the page does both while rendering), so a commit takes its names synchronously and re-reads `packs`
// at that moment, and an identity is found without reading documents: each call names its work, an index says which file that is,
// and only the file's header is read.
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { RecycleRow, WorkChange, WorkCommitResult, WorkFileRow, WorkFiles, WorkIdentities, WorkRecycle, WorkWriteResult } from '../../../../Web/src/shared/desktop-host';
import { createRecycleArea } from './recycle.ts';

const FORMAT = 'forge-workshop-work';
// A kind names its folder: `room` → works/rooms, `enemy` → works/enemies.
const KIND = /^[a-z][a-z0-9-]{0,39}$/;
const folderOf = (kind: string) => (kind.endsWith('y') ? kind.slice(0, -1) + 'ies' : kind + 's');
// The id is the stored key the page uses (a Rundown id, a room id, a record id, a revision key); it only lives inside the file.
const ID = /^[^\u0000-\u001f]{1,512}$/;
const DOCUMENT = ',"document":';
// The kinds whose files hold a package identity (a level's own behaviour: in its Rundown).
const IDENTITY_KINDS = ['weapon', 'enemy', 'behavior', 'room', 'rundown'];

type Header = Record<string, unknown>;
type Packs = Record<string, string>;
type Entry = { file: string; mtimeMs: number; size: number; hash: string; row: WorkFileRow; text?: string };
// A file's header alone; `prefix` is how many bytes it takes in a file as this program wrote it (undefined: reformatted outside).
type Head = { mtimeMs: number; size: number; header: Header; packs?: Packs; prefix?: number };

/** A work file's bytes. Without `packs` it is what the hash covers. */
function compose(header: Header, packs: Packs | undefined, text: string): string {
  return `${prefixOf(header, packs)}${DOCUMENT}${text}}`;
}
/** The file up to its document. */
function prefixOf({ packs: _, ...header }: Header, packs: Packs | undefined): string {
  return `{"forgeWork":${JSON.stringify(packs && Object.keys(packs).length ? { ...header, packs } : header)}`;
}
const readHeader = (header: unknown): header is Header => {
  const h = header as Header | undefined;
  return !!h && h.format === FORMAT && typeof h.id === 'string' && ID.test(h.id) && typeof h.name === 'string';
};
/** The header from the file's first bytes; a file this program did not write that way is read whole. */
function readHead(path: string): { header: Header; prefix?: number } | undefined {
  const fd = openSync(path, 'r');
  try {
    for (let length = 4096; ; length *= 8) {
      const buffer = Buffer.alloc(length);
      const read = readSync(fd, buffer, 0, length, 0);
      const at = buffer.subarray(0, read).indexOf(DOCUMENT);
      if (at > 0) {
        const prefix = buffer.toString('utf8', 0, at);
        try {
          const header = (JSON.parse(prefix + '}') as { forgeWork?: unknown }).forgeWork;
          if (readHeader(header) && prefix === `{"forgeWork":${JSON.stringify(header)}`) return { header, prefix: at };
        } catch {
          /* read whole below */
        }
        break;
      }
      if (read < length) break;
    }
  } finally {
    closeSync(fd);
  }
  const header = (JSON.parse(readFileSync(path, 'utf8')) as { forgeWork?: unknown }).forgeWork;
  return readHeader(header) ? { header } : undefined;
}

// On disk before the rename makes it the work: a power cut leaves the old file or the new one, never an empty one.
const FLUSHED = { flush: true } as const;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** A file name Windows takes: forbidden characters and control characters become `_`, no trailing dot or space, no device name. */
export function fileNameOf(name: string): string {
  let base = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, 100)
    .replace(/[. ]+$/, '')
    .trim();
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
  if (!readHeader(header)) return unreadable('not a workshop work file (forgeWork header missing or incomplete)');
  const document = (value as { document?: unknown }).document;
  if (document === undefined) return unreadable('the file holds no document');
  // The document's own bytes when the file is as this program wrote it; a file reformatted outside gives its document re-serialized.
  const at = text.indexOf(DOCUMENT);
  const own = at > 0 && text.endsWith('}') && text.slice(0, at) === `{"forgeWork":${JSON.stringify(header)}`;
  const documentText = own ? text.slice(at + DOCUMENT.length, -1) : JSON.stringify(document);
  const identified = header.packs === undefined ? hash : sha256(compose(header, undefined, documentText));
  return {
    hash: identified,
    text: documentText,
    row: {
      id: header.id as string,
      name: header.name as string,
      updatedAt: typeof header.updatedAt === 'number' ? header.updatedAt : 0,
      hash: identified,
      bytes: Buffer.byteLength(text),
      card: typeof header.card === 'object' && header.card ? (header.card as Record<string, unknown>) : undefined,
    },
  };
}

export type HeldWorkFiles = WorkFiles & {
  identities: WorkIdentities;
  recycle: WorkRecycle;
  /** Waits for the running reads and writes, then keeps every later one waiting until the returned function is called (the data folder moves). */
  hold(): Promise<() => void>;
};

/** `trash` sends a file to the system Recycle Bin. */
export function createWorkFiles(dataDir: () => string, log: (kind: string, detail: unknown) => void, trash: (path: string) => Promise<void>): HeldWorkFiles {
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
  const area = createRecycleArea(dataDir, log, trash);
  // Identities of works that have no file yet, by kind and id: written with the file's first write.
  const pending = new Map<string, Packs>();
  let holding = false;

  const heads = new Map<string, Head>();
  /** The file's header, read again only when its size or write time changed; undefined when there is no such work file. */
  function headOf(path: string): Head | undefined {
    try {
      const s = statSync(path);
      const known = heads.get(path);
      if (known && known.mtimeMs === s.mtimeMs && known.size === s.size) return known;
      const found = readHead(path);
      if (!found) return undefined;
      const packs = found.header.packs;
      const head: Head = { mtimeMs: s.mtimeMs, size: s.size, ...found, packs: typeof packs === 'object' && packs ? (packs as Packs) : undefined };
      heads.set(path, head);
      return head;
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') log('works', `cannot read ${path}: ${(error as Error).message}`);
      return undefined;
    }
  }
  const at = (kind: unknown, id: unknown) => `${String(kind)}\n${String(id)}`;
  // Which file holds each work, per folder (a kind's works) and for the files kept in the recycle area (by kind and id): built on
  // first use, then kept by every change made here and every listing.
  const indexes = new Map<string, Map<string, string>>();
  function indexOf(folderPath: string, paths: () => string[], keyOf: (header: Header) => string): Map<string, string> {
    let index = indexes.get(folderPath);
    if (index) return index;
    index = new Map();
    // Newest last: of two files with one id the newer is the work.
    for (const [path, head] of paths()
      .flatMap((path) => {
        const head = headOf(path);
        return head ? [[path, head] as const] : [];
      })
      .sort((a, b) => a[1].mtimeMs - b[1].mtimeMs))
      index.set(keyOf(head.header), path);
    indexes.set(folderPath, index);
    return index;
  }
  const worksIndex = (kind: string) => {
    const dir = folder(kind);
    return indexOf(
      dir,
      () =>
        readdirSync(dir)
          .filter((n) => n.toLowerCase().endsWith('.json'))
          .map((n) => join(dir, n)),
      (header) => header.id as string,
    );
  };
  const keptIndex = () =>
    indexOf(
      join(dataDir(), 'recycle'),
      () => area.files(),
      (header) => at(header.kind, header.id),
    );
  /** The work's file, or the one kept in the recycle area. An index that no longer matches the folder is built again. */
  function fileOf(kind: string, id: string): { path: string; head: Head } | undefined {
    for (const rebuilt of [false, true]) {
      const path = worksIndex(kind).get(id) ?? keptIndex().get(at(kind, id));
      if (!path) return undefined;
      const head = headOf(path);
      if (head?.header.id === id) return { path, head };
      if (rebuilt) return undefined;
      indexes.clear();
    }
    return undefined;
  }
  function writePacks(path: string, head: Head, packs: Packs): void {
    const temp = `${path}.${randomUUID()}.tmp`;
    // The document's bytes are copied as they are.
    const bytes =
      head.prefix === undefined
        ? compose(head.header, packs, parse(readFileSync(path, 'utf8'), basename(path)).text!)
        : Buffer.concat([Buffer.from(prefixOf(head.header, packs)), readFileSync(path).subarray(head.prefix)]);
    writeFileSync(temp, bytes, FLUSHED);
    renameSync(temp, path);
    cache.delete(path);
    heads.delete(path);
  }
  const movable = () => {
    if (holding) throw new Error('The data folder is being moved');
  };
  const owned = (owner: { kind: string; id: string }) => IDENTITY_KINDS.includes(owner?.kind) && typeof owner.id === 'string' && ID.test(owner.id);
  const identities: WorkIdentities = {
    get(owner, key) {
      if (!owned(owner)) return null;
      return fileOf(owner.kind, owner.id)?.head.packs?.[key] ?? pending.get(at(owner.kind, owner.id))?.[key] ?? null;
    },
    set(owner, key, value) {
      movable();
      if (!owned(owner) || typeof key !== 'string' || typeof value !== 'string') throw new Error('Unknown package identity owner');
      const file = fileOf(owner.kind, owner.id);
      if (file) {
        if (file.head.packs?.[key] !== value) writePacks(file.path, file.head, { ...file.head.packs, [key]: value });
        return true;
      }
      const waiting = at(owner.kind, owner.id);
      pending.set(waiting, { ...pending.get(waiting), [key]: value });
      return false;
    },
    remove(owner, key) {
      movable();
      if (!owned(owner)) return;
      const file = fileOf(owner.kind, owner.id);
      if (file?.head.packs && Object.hasOwn(file.head.packs, key)) {
        const { [key]: _, ...rest } = file.head.packs;
        writePacks(file.path, file.head, rest);
      }
      delete pending.get(at(owner.kind, owner.id))?.[key];
    },
    // Every identity at once (a package name is one work's): from the headers already read, so it costs no file access.
    entries() {
      const all = new Map<string, string>();
      const paths = [...IDENTITY_KINDS.flatMap((kind) => [...worksIndex(kind).values()]), ...keptIndex().values()];
      for (const packs of [...paths.map((path) => (heads.get(path) ?? headOf(path))?.packs), ...pending.values()])
        for (const [key, value] of Object.entries(packs ?? {})) if (!all.has(key)) all.set(key, value);
      return [...all];
    },
  };

  async function scan(kind: string): Promise<Entry[]> {
    const dir = folder(kind);
    const entries: Entry[] = [];
    const seenPaths = new Set<string>();
    for (const name of await readdir(dir)) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      const path = join(dir, name);
      seenPaths.add(path);
      const s = await stat(path).catch(() => null);
      if (!s?.isFile()) continue;
      let entry = cache.get(path);
      if (!entry || entry.mtimeMs !== s.mtimeMs || entry.size !== s.size) {
        let rawText: string;
        try {
          rawText = await readFile(path, 'utf8');
        } catch (err) {
          if ((err as { code?: string }).code === 'ENOENT') continue;
          const msg = err instanceof Error ? err.message : String(err);
          log('works', `cannot read ${path}: ${msg}`);
          entries.push({
            file: path,
            mtimeMs: s.mtimeMs,
            size: s.size,
            hash: '',
            row: { id: 'file:' + name, name: name.replace(/\.json$/i, ''), updatedAt: 0, hash: '', bytes: s.size, error: `unreadable file: ${msg}` },
          });
          continue;
        }
        entry = { file: path, mtimeMs: s.mtimeMs, size: s.size, ...parse(rawText, name) };
        cache.set(path, entry);
      }
      entries.push(entry);
    }
    // Evict stale cache entries for deleted files in this folder.
    const prefix = dir + (dir.endsWith('\\') || dir.endsWith('/') ? '' : '\\');
    for (const cachedPath of cache.keys()) {
      if ((cachedPath.startsWith(prefix) || cachedPath.startsWith(dir + '/')) && !seenPaths.has(cachedPath)) cache.delete(cachedPath);
    }
    // Two files with one id (a copy made by hand): the newer one is the work, the other is listed as unreadable and reported once.
    // Never mutate the cached Entry in place, so deleting the newer duplicate restores the remaining file cleanly.
    const byId = new Map<string, Entry>();
    const resolved: Entry[] = [];
    for (const entry of entries.sort((a, b) => b.mtimeMs - a.mtimeMs)) {
      if (entry.row.error || !byId.has(entry.row.id)) {
        if (!entry.row.error) byId.set(entry.row.id, entry);
        resolved.push(entry);
        continue;
      }
      const winner = byId.get(entry.row.id)!;
      if (!reported.has(entry.file)) {
        reported.add(entry.file);
        log('works', `${entry.file} has the id ${entry.row.id} of ${winner.file}; listed as unreadable`);
      }
      resolved.push({
        ...entry,
        text: undefined,
        row: { ...entry.row, id: 'file:' + basename(entry.file), error: `another file (${winner.file}) holds the same work id` },
      });
    }
    indexes.set(dir, new Map([...byId].map(([id, entry]) => [id, entry.file])));
    return resolved;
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
    const staged: { temp: string; path: string; old?: Entry; waiting: string; header: Header; text: string; packs: string }[] = [];
    const removed: { kind: string; entry: Entry; trash: boolean }[] = [];
    // The identity a file is written with: what the old file holds now, over what waited for this work's first write.
    const packsOf = (waiting: string, old?: Entry): Packs => ({ ...pending.get(waiting), ...(old && headOf(old.file)?.packs) });
    const results: { hash: string; updatedAt: number }[] = [];
    const claimed = new Set<string>();
    try {
      for (const change of changes) {
        const entry = await current(change.kind, change.id);
        if ('remove' in change) {
          if (entry) removed.push({ kind: change.kind, entry, trash: change.trash !== false });
          results.push({ hash: '', updatedAt });
          continue;
        }
        const { kind, id, name, card, text } = change;
        try {
          JSON.parse(text);
        } catch (err) {
          throw new Error(`Work document for ${kind} ${id} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
        }
        const header: Header = { format: FORMAT, version: 1, kind, id, name, updatedAt, card };
        const path = entry && fileNameOf(entry.row.name) === fileNameOf(name) ? entry.file : await freeName(folder(kind), name, entry?.file, claimed);
        claimed.add(path.toLowerCase());
        const temp = `${path}.${randomUUID()}.tmp`;
        const waiting = at(kind, id),
          packs = packsOf(waiting, entry);
        staged.push({ temp, path, old: entry, waiting, header, text, packs: JSON.stringify(packs) });
        await writeFile(temp, compose(header, packs, text), FLUSHED);
        results.push({ hash: sha256(compose(header, undefined, text)), updatedAt });
      }
    } catch (error) {
      await Promise.all(staged.map((s) => unlink(s.temp).catch(() => undefined)));
      throw error;
    }
    let committed = 0;
    try {
      // Synchronous from here on: an identity written by the page cannot slip between reading the old file and replacing it.
      for (const { temp, path, old, waiting, header, text, packs } of staged) {
        const now = packsOf(waiting, old);
        if (JSON.stringify(now) !== packs) writeFileSync(temp, compose(header, now, text), FLUSHED);
        renameSync(temp, path);
        committed++;
        cache.delete(path);
        heads.delete(path);
        indexes.get(folder(header.kind as string))?.set(header.id as string, path);
        pending.delete(waiting);
        // Renamed: the new file is complete before the old one goes.
        if (old && old.file !== path) {
          try {
            unlinkSync(old.file);
          } catch (error) {
            log('works', `the renamed work's old file stays: ${(error as Error).message}`);
          }
          cache.delete(old.file);
        }
      }
    } catch (error) {
      await Promise.all(staged.slice(committed).map((s) => unlink(s.temp).catch(() => undefined)));
      throw error;
    }
    for (const { kind, entry, trash: deleted } of removed) {
      // A work the page has just put in the recycle area moves in beside that row; one deleted without a row goes to the system's
      // Recycle Bin. Either way there is one copy.
      const keep = deleted ? area.take(kind, entry.row.id) : undefined;
      if (keep) {
        const kept = join(keep, basename(entry.file));
        await rename(entry.file, kept);
        keptIndex().set(at(kind, entry.row.id), kept);
      } else if (deleted) await trash(entry.file);
      else await unlink(entry.file);
      indexes.get(folder(kind))?.delete(entry.row.id);
      cache.delete(entry.file);
    }
    return { ok: true, results };
  }

  async function replace(path: string, text: string) {
    const temp = `${path}.${randomUUID()}.tmp`;
    await writeFile(temp, text, FLUSHED);
    await rename(temp, path);
    cache.delete(path);
  }

  const one = (result: WorkCommitResult): WorkWriteResult => (result.ok ? { ok: true, ...result.results[0]! } : { ok: false, code: result.code });
  // Reads take the same queue as writes: a commit that replaces several files is never seen half done.
  const recycle: WorkRecycle = {
    list: () => serial(() => area.list()),
    put: (row: RecycleRow) => serial(() => area.put(row)),
    // The content is back in the works: the identity the deleted file kept goes to the restored one.
    remove: (trashId) =>
      serial(async () => {
        for (const path of area.files(trashId)) {
          const kept = headOf(path);
          if (!kept?.packs) continue;
          const restored = worksIndex(String(kept.header.kind)).get(String(kept.header.id)),
            head = restored ? headOf(restored) : undefined;
          if (restored && head) writePacks(restored, head, { ...kept.packs, ...head.packs });
        }
        await area.remove(trashId);
        indexes.delete(join(dataDir(), 'recycle'));
      }),
    purge: (trashId) =>
      serial(async () => {
        await area.purge(trashId);
        indexes.delete(join(dataDir(), 'recycle'));
      }),
  };
  return {
    identities,
    recycle,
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
        indexes.delete(folder(kind));
      }),
    hold: () =>
      new Promise(
        (held) =>
          void serial(
            () =>
              new Promise<void>((release) => {
                holding = true;
                held(() => {
                  holding = false;
                  release();
                });
              }),
          ),
      ),
  };
}
