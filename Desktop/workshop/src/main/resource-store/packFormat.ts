// Single-file read-only offline resource pack (`.forgepack`). Textures and audio, which are compressed already, lie in it as published, so a
// byte range is read straight from the file. Everything else is cut into parts kept in small zstd blocks: a part several files share (the
// mesh data of related models) is stored once, and files used together lie in the same blocks. After them come a Brotli-compressed JSON
// index and a fixed 24-byte footer. Only the index is held in memory, plus the last used blocks up to BLOCK_CACHE_BYTES for all packs
// together. Written by Tools/Deployment/offline-pack-writer.ts.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, stat, type FileHandle } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliDecompressSync, zstdDecompress } from 'node:zlib';

const zstdDecompressAsync = promisify(zstdDecompress);

export const PACK_MAGIC = Buffer.from('FGPK0002', 'ascii');
export const PACK_FOOTER_SIZE = 24;
export const PACK_FORMAT = 'forge.offline-pack';
export const PACK_MANIFEST_FORMAT = 'forge.offline-packs-manifest';
const MAX_INDEX_DECOMPRESSED_BYTES = 64 * 1024 * 1024;
export const BLOCK_CACHE_BYTES = 32 * 1024 * 1024;

/** The three packs of one build. `base` holds the resource lists, so without it nothing opens offline. */
export const PACK_IDS = ['base', 'models', 'audio'] as const;
export type PackId = (typeof PACK_IDS)[number];
/** The pack a published file belongs to, by its path relative to Web/public. */
export function packOf(key: string): PackId {
  if (key.startsWith('assets/audio/')) return 'audio';
  return /^assets\/(?:models|textures|animations|poses)\//.test(key) ? 'models' : 'base';
}

/** `h` is the SHA-256 of the whole file, `u` its length. */
export type PackEntry = { h: string; u: number } & (
  | /** The file as published, at this offset. */ { o: number }
  /** Its parts in order, three numbers each: block, offset in the block, length. With `c`, the last part is stored column by column
   *  (every c-th byte, then the next column), which is how the numbers of an animation compress. */
  | { p: number[]; c?: number }
);

export interface PackIndex {
  format: typeof PACK_FORMAT;
  version: 2;
  id: string;
  /** Names what the pack holds (contentsId), so two packs can be told to be of one build. */
  contents: string;
  /** In the base pack: the `contents` of the other packs of the same build. */
  companions?: Record<string, string>;
  /** Three numbers per block: offset in the file, stored length, plain length. */
  blocks: number[];
  entries: Record<string, PackEntry>;
}

/** The identity of a pack's files. A recording is named after the published one and re-encoded for the pack: there the name decides. */
export function contentsId(files: Iterable<readonly [key: string, sha256: string]>): string {
  const lines = [...files].map(([key, sha256]) => (packOf(key) === 'audio' ? key : `${key} ${sha256}`)).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
}

/** One row of `offline-packs.json`: `file` carries the start of the pack's own hash, so a name never stands for other bytes. */
export interface OfflinePackMeta {
  id: string;
  file: string;
  bytes: number;
  entries: number;
  sha256: string;
  builtAt: string;
}

export interface OfflinePacksManifest {
  format: typeof PACK_MANIFEST_FORMAT;
  version: 1;
  builtAt: string;
  packs: OfflinePackMeta[];
}

export interface PackReader {
  readonly id: string;
  readonly filePath: string;
  readonly fileSize: number;
  readonly entryCount: number;
  readonly contents: string;
  readonly companions: Readonly<Record<string, string>>;
  /** In the order the files lie in the pack: reading them all in this order opens each block once. */
  keys(): string[];
  has(key: string): boolean;
  stat(key: string): { size: number; sha256: string; compressed: boolean } | null;
  /** The entry's bytes, null when it is absent, has another identity than expected, or its bytes no longer hash to its own SHA-256. */
  read(key: string, expectedSha256Prefix?: string): Promise<Uint8Array<ArrayBuffer> | null>;
  readRange(key: string, start: number, endInclusive: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; total: number } | null>;
  close(): Promise<void>;
}

const VALID_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const VALID_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.forgepack$/;
const VALID_SHA256 = /^[a-f0-9]{64}$/;

export function isValidPackId(value: string): boolean {
  return VALID_ID.test(value);
}

/** Validates an `offline-packs.json` manifest fetched from the release feed or disk. */
export function parseOfflinePacksManifest(value: unknown): OfflinePacksManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid offline packs manifest');
  const root = value as Record<string, unknown>;
  if (root.format !== PACK_MANIFEST_FORMAT || root.version !== 1 || typeof root.builtAt !== 'string' || !Array.isArray(root.packs)) {
    throw new Error('Unsupported offline packs manifest format or version');
  }
  const seen = new Set<string>();
  const packs: OfflinePackMeta[] = [];
  for (const raw of root.packs) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid offline pack row');
    const row = raw as Record<string, unknown>;
    const id = typeof row.id === 'string' ? row.id : '';
    const file = typeof row.file === 'string' ? row.file : '';
    const bytes = typeof row.bytes === 'number' ? row.bytes : -1;
    const entries = typeof row.entries === 'number' ? row.entries : -1;
    const sha256 = typeof row.sha256 === 'string' ? row.sha256.toLowerCase() : '';
    const builtAt = typeof row.builtAt === 'string' ? row.builtAt : '';
    if (!VALID_ID.test(id) || seen.has(id)) throw new Error(`Invalid or duplicate offline pack id: ${id}`);
    if (!VALID_FILE.test(file)) throw new Error(`Offline pack ${id} has an unsafe file name: ${file}`);
    if (!Number.isSafeInteger(bytes) || bytes <= PACK_FOOTER_SIZE) throw new Error(`Offline pack ${id} has invalid bytes`);
    if (!Number.isSafeInteger(entries) || entries < 0) throw new Error(`Offline pack ${id} has invalid entries count`);
    if (!VALID_SHA256.test(sha256)) throw new Error(`Offline pack ${id} has invalid sha256`);
    seen.add(id);
    packs.push({ id, file, bytes, entries, sha256, builtAt });
  }
  return { format: PACK_MANIFEST_FORMAT, version: 1, builtAt: root.builtAt, packs };
}

/** Streams a file to compute its lowercase hex SHA-256 without loading the whole archive into memory; supports cancellation via `signal`. */
export function hashFileSha256(filePath: string, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Hash aborted'));
    const hash = createHash('sha256');
    const stream = createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    const onAbort = () => {
      stream.destroy(new Error('Hash aborted'));
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', (err) => {
      cleanup();
      reject(err);
    });
    stream.on('end', () => {
      cleanup();
      resolve(hash.digest('hex'));
    });
  });
}

async function readExact(fh: FileHandle, offset: number, length: number): Promise<Buffer<ArrayBuffer>> {
  const buf = Buffer.from(new ArrayBuffer(length));
  let done = 0;
  while (done < length) {
    const { bytesRead } = await fh.read(buf, done, length - done, offset + done);
    if (bytesRead <= 0) throw new Error('Unexpected EOF reading offline pack');
    done += bytesRead;
  }
  return buf;
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function validateIndex(raw: unknown, payloadLimit: number): PackIndex {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Corrupt pack index');
  const index = raw as PackIndex;
  if (index.format !== PACK_FORMAT || index.version !== 2 || typeof index.id !== 'string' || !VALID_ID.test(index.id) || typeof index.contents !== 'string') {
    throw new Error('Unsupported or corrupt pack index header');
  }
  const { blocks, entries } = index;
  if (!Array.isArray(blocks) || blocks.length % 3 || !blocks.every(isCount)) throw new Error('Corrupt pack blocks');
  for (let at = 0; at < blocks.length; at += 3) if (blocks[at]! + blocks[at + 1]! > payloadLimit) throw new Error('Corrupt pack blocks');
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('Missing pack entries');
  for (const [key, entry] of Object.entries(entries)) {
    if (!key || key.startsWith('/') || key.includes('..')) throw new Error(`Invalid entry key in pack: ${key}`);
    let valid = Boolean(entry) && isCount(entry.u) && typeof entry.h === 'string' && VALID_SHA256.test(entry.h);
    if (valid && 'o' in entry) valid = isCount(entry.o) && entry.o + entry.u <= payloadLimit;
    else if (valid && 'p' in entry) {
      const { p } = entry;
      valid = Array.isArray(p) && p.length % 3 === 0 && p.every(isCount) && (entry.c === undefined || (isCount(entry.c) && entry.c > 0));
      let total = 0;
      for (let at = 0; valid && at < p.length; at += 3) {
        valid = p[at + 1]! + p[at + 2]! <= (blocks[p[at]! * 3 + 2] ?? -1);
        total += p[at + 2]!;
      }
      valid &&= total === entry.u;
    } else valid = false;
    if (!valid) throw new Error(`Invalid entry metadata for ${key}`);
  }
  return index;
}

/** The plain bytes of the blocks used last, over every open pack; the least recently used go first. */
const blockCache = new Map<string, { bytes: number; data: Promise<Buffer> }>();
let blockCacheBytes = 0;
function dropBlock(name: string): void {
  const held = blockCache.get(name);
  if (!held) return;
  blockCache.delete(name);
  blockCacheBytes -= held.bytes;
}
function cachedBlock(name: string, bytes: number, load: () => Promise<Buffer>): Promise<Buffer> {
  const held = blockCache.get(name);
  if (held) {
    blockCache.delete(name);
    blockCache.set(name, held);
    return held.data;
  }
  const data = load();
  // A document larger than a quarter of the cache is alone in its block and read once: keeping it would only push the others out.
  if (bytes > BLOCK_CACHE_BYTES / 4) return data;
  blockCache.set(name, { bytes, data });
  blockCacheBytes += bytes;
  data.catch(() => dropBlock(name));
  for (const oldest of blockCache.keys()) {
    if (blockCacheBytes <= BLOCK_CACHE_BYTES) break;
    dropBlock(oldest);
  }
  return data;
}

/** Undoes the column order: `source` holds byte 0 of every `width`-byte row, then byte 1 of every row…; a rest shorter than a row follows. */
function joinColumns(source: Buffer, target: Uint8Array, width: number): void {
  const rows = Math.floor(source.length / width);
  let from = 0;
  for (let column = 0; column < width; column++) for (let row = 0, to = column; row < rows; row++, to += width) target[to] = source[from++]!;
  target.set(source.subarray(from), from);
}

let opened = 0;

/** Opens a `.forgepack` file and loads only its footer and index into memory. Caller must call `close()` before deleting or moving the file.
 *  A read that breaks (the drive, memory, a damaged block) returns null and gives its reason to `failed`. */
export async function openPackFile(filePath: string, failed?: (key: string, error: unknown) => void): Promise<PackReader> {
  const info = await stat(filePath);
  if (!info.isFile() || info.size < PACK_FOOTER_SIZE) throw new Error('File is too small to be a .forgepack');
  const fh = await open(filePath, 'r');
  let index: PackIndex;
  try {
    const footer = await readExact(fh, info.size - PACK_FOOTER_SIZE, PACK_FOOTER_SIZE);
    if (!footer.subarray(0, 8).equals(PACK_MAGIC)) throw new Error('Invalid .forgepack magic header');
    const indexOffset = Number(footer.readBigUInt64LE(8));
    const indexBytes = footer.readUInt32LE(16);
    if (!Number.isSafeInteger(indexOffset) || indexOffset < 0 || indexOffset + indexBytes + PACK_FOOTER_SIZE !== info.size) {
      throw new Error('Corrupt .forgepack footer offsets');
    }
    const jsonBytes = brotliDecompressSync(await readExact(fh, indexOffset, indexBytes), { maxOutputLength: MAX_INDEX_DECOMPRESSED_BYTES });
    index = validateIndex(JSON.parse(jsonBytes.toString('utf8')), indexOffset);
  } catch (e) {
    await fh.close().catch(() => {});
    throw e;
  }

  let closed = false;
  let inFlight = 0;
  let closePromise: Promise<void> | null = null;
  const drainWaiters: (() => void)[] = [];
  const { blocks, entries } = index;
  const cachePrefix = `${++opened}:`;
  const entryCount = Object.keys(entries).length;
  const lookup = (key: string): PackEntry | null => (Object.hasOwn(entries, key) ? entries[key]! : null);
  const leaveFlight = () => {
    inFlight--;
    if (inFlight === 0 && drainWaiters.length) {
      const list = drainWaiters.splice(0, drainWaiters.length);
      for (const resolve of list) resolve();
    }
  };
  const block = (number: number): Promise<Buffer> => {
    const [offset, stored, plain] = blocks.slice(number * 3, number * 3 + 3) as [number, number, number];
    return cachedBlock(cachePrefix + number, plain, async () => {
      const bytes = await zstdDecompressAsync(await readExact(fh, offset, stored), { maxOutputLength: Math.max(1, plain) });
      if (bytes.byteLength !== plain) throw new Error('Corrupt pack block');
      return bytes;
    });
  };
  const assemble = async (e: PackEntry): Promise<Uint8Array<ArrayBuffer>> => {
    if ('o' in e) return readExact(fh, e.o, e.u);
    const { p } = e;
    const parts = await Promise.all(Array.from({ length: p.length / 3 }, (_, i) => block(p[i * 3]!)));
    const out = new Uint8Array(e.u);
    let to = 0;
    parts.forEach((bytes, i) => {
      const part = bytes.subarray(p[i * 3 + 1]!, p[i * 3 + 1]! + p[i * 3 + 2]!);
      if (e.c && i === parts.length - 1) joinColumns(part, out.subarray(to), e.c);
      else out.set(part, to);
      to += part.length;
    });
    return out;
  };

  return {
    id: index.id,
    filePath,
    fileSize: info.size,
    entryCount,
    contents: index.contents,
    companions: index.companions ?? {},
    keys: () => Object.keys(entries),
    has: (key) => lookup(key) !== null,
    stat: (key) => {
      const e = lookup(key);
      return e ? { size: e.u, sha256: e.h, compressed: !('o' in e) } : null;
    },
    async read(key, expectedSha256Prefix) {
      if (closed) return null;
      const e = lookup(key);
      if (!e) return null;
      if (expectedSha256Prefix && !e.h.startsWith(expectedSha256Prefix)) return null;
      inFlight++;
      try {
        const plain = await assemble(e);
        if (closed || createHash('sha256').update(plain).digest('hex') !== e.h) return null;
        return plain;
      } catch (e) {
        failed?.(key, e);
        return null;
      } finally {
        leaveFlight();
      }
    },
    async readRange(key, start, endInclusive) {
      if (closed) return null;
      const e = lookup(key);
      if (!e || e.u === 0) return null;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(endInclusive) || start < 0 || start >= e.u || endInclusive < start) return null;
      const end = Math.min(endInclusive, e.u - 1);
      inFlight++;
      try {
        const bytes = 'o' in e ? await readExact(fh, e.o + start, end - start + 1) : (await assemble(e)).slice(start, end + 1);
        return closed ? null : { bytes, total: e.u };
      } catch (e) {
        failed?.(key, e);
        return null;
      } finally {
        leaveFlight();
      }
    },
    async close() {
      closed = true;
      return (closePromise ??= (async () => {
        if (inFlight > 0) {
          await new Promise<void>((resolve) => drainWaiters.push(resolve));
        }
        for (const name of [...blockCache.keys()]) if (name.startsWith(cachePrefix)) dropBlock(name);
        await fh.close().catch(() => {});
      })());
    },
  };
}
