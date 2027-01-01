// Downloaded resources kept on disk by their content identity: a file is written once (to a temporary name, then renamed), read back
// only when it still matches its identity, and kept until the user clears the store. The app decides the keys and the identities.
// Self-contained (Node only, nothing of the workshop): it moves down to Desktop/shell whole once a second program needs it.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** What a stored file must be: the full SHA-256 of its bytes, or its start (a published revision). */
export interface ResourceIdentity {
  sha256: string;
}

export const sha256Hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export const matches = (bytes: Uint8Array, identity: ResourceIdentity) => sha256Hex(bytes).startsWith(identity.sha256);

/** Files deleted by `drop` between two calls of its `dropped`. */
const DROP_BATCH = 500;

export function createResourceStore(dir: () => string, log: (kind: string, detail: unknown) => void) {
  // A file that did not match is named once per run; it is deleted and downloaded again.
  const named = new Set<string>();
  const once = (key: string, detail: string) => {
    if (named.has(key)) return;
    named.add(key);
    log('resource store', `${key}: ${detail}`);
  };
  /** The file of a key (a relative path), or null for a key that would leave the store. */
  const fileOf = (key: string) => {
    const base = resolve(dir());
    const file = resolve(base, key);
    const rel = relative(base, file);
    return rel && !rel.startsWith('..') && !isAbsolute(rel) ? file : null;
  };
  let paused = false;
  const saving = new Set<Promise<boolean>>();
  /** Writes a whole file under a temporary name, then renames it into place. */
  async function save(key: string, bytes: Uint8Array): Promise<boolean> {
    const file = fileOf(key);
    if (!file || paused) return false;
    const temp = `${file}.${randomUUID()}.tmp`;
    const job = (async () => {
      try {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(temp, bytes);
        await rename(temp, file);
        return true;
      } catch (e) {
        await rm(temp, { force: true });
        once(key, `not stored: ${(e as Error).message}`);
        return false;
      }
    })();
    saving.add(job);
    return job.finally(() => saving.delete(job));
  }

  let dropping = Promise.resolve();
  async function dropHeld(held: (key: string) => Promise<boolean>, dropped: () => void): Promise<void> {
    const base = dir();
    let files = 0;
    // One after the other, so a page's own reads come in between.
    for (const e of await readdir(base, { recursive: true, withFileTypes: true }).catch(() => [])) {
      if (paused) break;
      if (!e.isFile() || e.name.endsWith('.tmp')) continue;
      const file = join(e.parentPath, e.name);
      if (!(await held(relative(base, file).replaceAll(sep, '/')))) continue;
      try {
        await rm(file, { force: true });
      } catch (error) {
        once(file, `not deleted: ${(error as Error).message}`);
        continue;
      }
      if (++files % DROP_BATCH === 0) dropped();
    }
    if (!files) return;
    log('resource store', `deleted ${files} files that are held elsewhere on this computer`);
    dropped();
  }

  return {
    /** The stored bytes when they match the identity; a file that does not is deleted (logged once) and null returned. */
    async read(key: string, identity: ResourceIdentity): Promise<Uint8Array<ArrayBuffer> | null> {
      const file = fileOf(key);
      if (!file) return null;
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = await readFile(file);
      } catch {
        return null;
      }
      if (matches(bytes, identity)) return bytes;
      once(key, 'stored file does not match its identity; deleted, downloading again');
      await rm(file, { force: true });
      return null;
    },
    /** Reads a stored file without content-hash checking (used for content-hashed media filenames and cached manifest snapshots). */
    async readUnverified(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
      const file = fileOf(key);
      if (!file) return null;
      try {
        return await readFile(file);
      } catch {
        return null;
      }
    },
    /** Reads a byte range from a stored file without loading the whole file (supports HTTP Range playback for cached audio). */
    async readRangeUnverified(key: string, start: number, endInclusive: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; total: number } | null> {
      const file = fileOf(key);
      if (!file) return null;
      let fh;
      try {
        fh = await open(file, 'r');
        const total = (await fh.stat()).size;
        if (!total || start < 0 || start >= total || endInclusive < start) return null;
        const end = Math.min(endInclusive, total - 1);
        const len = end - start + 1;
        const buf = Buffer.allocUnsafe(len);
        let done = 0;
        while (done < len) {
          const { bytesRead } = await fh.read(buf, done, len - done, start + done);
          if (bytesRead <= 0) return null;
          done += bytesRead;
        }
        const out = new Uint8Array(new ArrayBuffer(len));
        out.set(buf);
        return { bytes: out, total };
      } catch {
        return null;
      } finally {
        await fh?.close().catch(() => {});
      }
    },
    /** Stores a whole file; the caller has checked bytes that carry an identity (`matches`). */
    write: save,
    /** While the data folder moves nothing is stored (what is downloaded then is downloaded again); running writes finish first. */
    async pause(): Promise<void> {
      paused = true;
      await Promise.all([...saving, dropping]);
    },
    resume(): void {
      paused = false;
    },
    /** Bytes and files in the store. */
    async size(): Promise<{ bytes: number; files: number }> {
      let bytes = 0;
      let files = 0;
      const entries = await readdir(dir(), { recursive: true, withFileTypes: true }).catch(() => []);
      for (const e of entries)
        if (e.isFile() && !e.name.endsWith('.tmp')) {
          const s = await stat(join(e.parentPath, e.name)).catch(() => null);
          if (!s) continue;
          bytes += s.size;
          files++;
        }
      return { bytes, files };
    },
    /** Deletes, in the background, every stored file `held` says this computer has elsewhere; `dropped` is told now and then and at the end.
     *  A second call waits for the first, then looks again. */
    drop(held: (key: string) => Promise<boolean>, dropped: () => void): Promise<void> {
      return (dropping = dropping.then(() => dropHeld(held, dropped)));
    },
    /** Empties the store; what is deleted is downloaded again when it is next used. */
    async clear(): Promise<void> {
      named.clear();
      await rm(dir(), { recursive: true, force: true });
    },
  };
}

export type ResourceStore = ReturnType<typeof createResourceStore>;
