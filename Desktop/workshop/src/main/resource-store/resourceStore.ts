// Downloaded resources kept on disk by their content identity: a file is written once (to a temporary name, then renamed), read back
// only when it still matches its identity, and kept until the user clears the store. The app decides the keys and the identities.
// Self-contained (Node only, nothing of the workshop): it moves down to Desktop/shell whole once a second program needs it.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** What a stored file must be: the full SHA-256 of its bytes, or its start (a published revision). */
export interface ResourceIdentity {
  sha256: string;
}

export const sha256Hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const matches = (bytes: Uint8Array, identity: ResourceIdentity) => sha256Hex(bytes).startsWith(identity.sha256);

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
    /** Stores downloaded bytes that match the identity; bytes that do not are logged once and not stored. */
    async write(key: string, identity: ResourceIdentity, bytes: Uint8Array): Promise<boolean> {
      const file = fileOf(key);
      if (!file) return false;
      if (!matches(bytes, identity)) {
        once(key, `downloaded bytes do not match ${identity.sha256}; not stored`);
        return false;
      }
      const temp = `${file}.${randomUUID()}.tmp`;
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
    },
    /** Bytes and files in the store. */
    async size(): Promise<{ bytes: number; files: number }> {
      let bytes = 0;
      let files = 0;
      const entries = await readdir(dir(), { recursive: true, withFileTypes: true }).catch(() => []);
      for (const e of entries)
        if (e.isFile()) {
          bytes += (await stat(join(e.parentPath, e.name))).size;
          files++;
        }
      return { bytes, files };
    },
    /** Empties the store; what is deleted is downloaded again when it is next used. */
    async clear(): Promise<void> {
      named.clear();
      await rm(dir(), { recursive: true, force: true });
    },
  };
}

export type ResourceStore = ReturnType<typeof createResourceStore>;
