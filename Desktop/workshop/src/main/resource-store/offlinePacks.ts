// Manages the three offline resource packs (`.forgepack`: base data and pictures, models, audio) stored under `<dataDir>/offline-packs/`.
// Each is optional and downloaded on its own; every file is served by its own hash or by a name that carries it, so packs of two builds
// may lie side by side: what changed between them is then missing, never wrong, and the status names the pack to update.
// Supports lazy mounting, content-hash verified reads, zero-copy Range reads (for audio), resumable downloads with strict Content-Range
// and SHA-256 verification, local `.forgepack` import, deletion and clean handle shutdown/suspension before moving the data folder.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { downloadOrigin } from '../../../../../Web/src/forge/download-host.ts';
import {
  hashFileSha256,
  isValidPackId,
  openPackFile,
  PACK_IDS,
  packOf,
  parseOfflinePacksManifest,
  type OfflinePackMeta,
  type OfflinePacksManifest,
  type PackId,
  type PackReader,
} from './packFormat.ts';
import type { Word } from '../words';

/** The download host answers here only requests that carry the workshop's header (main.ts, gtfo-forge-downloads.nginx.conf). */
export const DEFAULT_OFFLINE_FEED = downloadOrigin + '/workshop-packs';

export interface InstalledPackMeta {
  id: string;
  file: string;
  bytes: number;
  entries: number;
  sha256: string;
  installedAt: string;
}

export type DownloadPackResult = { status: 'installed'; meta: InstalledPackMeta } | { status: 'cancelled' };

export type OfflinePackPhase = 'idle' | 'downloading' | 'verifying' | 'importing';

export interface OfflinePackProgress {
  id: string;
  phase: OfflinePackPhase;
  received: number;
  total: number;
  speedBytesPerSec?: number;
}

export interface OfflinePackView {
  id: string;
  file: string;
  installed: boolean;
  installedBytes: number;
  installedEntries: number;
  installedSha256: string | null;
  remoteBytes: number | null;
  remoteEntries: number | null;
  remoteSha256: string | null;
  updateAvailable: boolean;
  /** Not of the build the installed base pack belongs to: files that changed between the two are missing offline. */
  otherBuild: boolean;
  partialBytes: number;
  active: OfflinePackProgress | null;
}

export interface OfflinePacksStatus {
  dir: string;
  feed: string;
  remoteError: string | null;
  packs: OfflinePackView[];
}

interface PartState {
  id: string;
  file: string;
  bytes: number;
  sha256: string;
  url: string;
}

export interface OfflinePacksOptions {
  dir: () => string;
  feed?: () => string;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  log: (kind: string, detail: unknown) => void;
  /** Why a download or an import did not finish, in the page's language. */
  say: (word: Word, params?: Record<string, string | number>) => string;
  onProgress?: (event: OfflinePackProgress | { id: string; phase: 'done' | 'cancelled' | 'error'; message?: string }) => void;
}

const IMPORT_TEMP = '.import.tmp';
const gigabytes = (bytes: number) => `${(bytes / 2 ** 30).toFixed(2)} GB`;

function closeWriteStream(out: ReturnType<typeof createWriteStream>, destroy: boolean): Promise<void> {
  if (out.closed) return Promise.resolve();
  return new Promise<void>((resolve) => {
    out.once('close', () => resolve());
    if (destroy) out.destroy();
    else out.end();
  });
}

function verifyContentRange(header: string | null, expectedStart: number, expectedTotal: number): boolean {
  if (!header) return false;
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(header.trim());
  if (!m) return false;
  const start = Number(m[1]);
  const end = Number(m[2]);
  const total = Number(m[3]);
  return start === expectedStart && total === expectedTotal && end >= start && end < total;
}

export function createOfflinePacks(options: OfflinePacksOptions) {
  const { say } = options;
  const fetchFn = options.fetchImpl ?? ((url: string, init?: RequestInit) => fetch(url, init));
  const feedUrl = () => (options.feed?.() || process.env.FORGE_WORKSHOP_OFFLINE_FEED || DEFAULT_OFFLINE_FEED).replace(/\/+$/, '');
  const packDir = () => resolve(options.dir());
  const packFile = (id: string) => join(packDir(), `${id}.forgepack`);
  const metaFile = (id: string) => join(packDir(), `${id}.meta.json`);
  const partFile = (id: string) => join(packDir(), `${id}.forgepack.part`);
  const partMetaFile = (id: string) => join(packDir(), `${id}.forgepack.part.json`);

  let suspended = false;
  let mountedDir: string | null = null;
  let mountPromise: Promise<void> | null = null;
  const readers = new Map<string, PackReader>();
  const installedMeta = new Map<string, InstalledPackMeta>();
  // Track every extra file in `offline-packs/` that held the same pack id (e.g. a copied `forge-workshop-base-….forgepack`).
  const extraFilesById = new Map<string, Set<string>>();
  const activeJobs = new Map<string, { abort: AbortController; progress: OfflinePackProgress; done: Promise<void> }>();
  let cachedManifest: OfflinePacksManifest | null = null;
  // An entry whose bytes no longer match its hash is named once per run; the caller then takes it from the site.
  const damaged = new Set<string>();
  const failedReads = new Set<string>();
  const readFailed = (key: string, error: unknown) => {
    if (failedReads.has(key)) return;
    failedReads.add(key);
    options.log('offline packs', `${key}: read failed: ${(error as Error).message}`);
  };

  async function closeReaders(): Promise<void> {
    const list = [...readers.values()];
    readers.clear();
    installedMeta.clear();
    extraFilesById.clear();
    mountedDir = null;
    await Promise.all(list.map((r) => r.close()));
  }

  function otherBuild(id: string): boolean {
    const expected = readers.get('base' satisfies PackId)?.companions[id];
    return expected !== undefined && readers.has(id) && readers.get(id)!.contents !== expected;
  }

  async function readStoredMeta(id: string): Promise<InstalledPackMeta | null> {
    try {
      const raw = JSON.parse(await readFile(metaFile(id), 'utf8')) as Partial<InstalledPackMeta>;
      if (raw && typeof raw.id === 'string' && typeof raw.sha256 === 'string') return raw as InstalledPackMeta;
    } catch {
      /* optional sidecar; reader itself holds the authoritative index */
    }
    return null;
  }

  async function mountOne(filePath: string): Promise<PackReader | null> {
    try {
      const reader = await openPackFile(filePath, readFailed);
      const canonical = packFile(reader.id);
      const prev = readers.get(reader.id);
      // Prefer canonical `<id>.forgepack` over any manually dropped duplicate like `forge-workshop-<id>.forgepack`.
      if (prev && prev !== reader) {
        if (prev.filePath.toLowerCase() === canonical.toLowerCase() && filePath.toLowerCase() !== canonical.toLowerCase()) {
          let extras = extraFilesById.get(reader.id);
          if (!extras) extraFilesById.set(reader.id, (extras = new Set()));
          extras.add(filePath);
          await reader.close();
          return prev;
        }
        let extras = extraFilesById.get(reader.id);
        if (!extras) extraFilesById.set(reader.id, (extras = new Set()));
        extras.add(prev.filePath);
        await prev.close();
      }
      readers.set(reader.id, reader);
      const stored = await readStoredMeta(reader.id);
      installedMeta.set(reader.id, {
        id: reader.id,
        file: stored?.file ?? `${reader.id}.forgepack`,
        bytes: reader.fileSize,
        entries: reader.entryCount,
        sha256: stored?.sha256 ?? '',
        installedAt: stored?.installedAt ?? '',
      });
      return reader;
    } catch (e) {
      options.log('offline packs', `failed to open ${filePath}: ${(e as Error).message}`);
      return null;
    }
  }

  async function ensureMounted(): Promise<void> {
    if (suspended) return;
    if (mountPromise) return mountPromise;
    const dir = packDir();
    if (mountedDir === dir) return;
    mountPromise = (async () => {
      await closeReaders();
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      // Left by a copy the program did not live to finish; an import running now starts only after this mount.
      for (const e of entries) if (e.isFile() && e.name.endsWith(IMPORT_TEMP)) await rm(join(dir, e.name), { force: true }).catch(() => {});
      const files = entries
        .filter((e) => e.isFile() && e.name.endsWith('.forgepack'))
        .map((e) => join(dir, e.name))
        .sort();
      for (const file of files) {
        if (suspended) return;
        await mountOne(file);
      }
      mountedDir = dir;
      if (readers.size) {
        options.log('offline packs', `mounted ${readers.size} pack(s): ${[...readers.values()].map((r) => `${r.id} (${r.entryCount} entries)`).join(', ')}`);
        for (const id of readers.keys()) if (otherBuild(id)) options.log('offline packs', `${id} is not of the same build as the base pack; what changed between them is missing offline`);
      }
    })().finally(() => {
      mountPromise = null;
    });
    return mountPromise;
  }

  async function removeRedundantFiles(id: string, keepPath?: string): Promise<void> {
    const keepLower = keepPath?.toLowerCase();
    const extras = extraFilesById.get(id);
    if (extras) {
      for (const p of extras) {
        if (p.toLowerCase() !== keepLower) await rm(p, { force: true }).catch(() => {});
      }
      extraFilesById.delete(id);
    }
  }

  async function fetchRemoteManifest(): Promise<{ manifest: OfflinePacksManifest | null; error: string | null }> {
    const url = `${feedUrl()}/offline-packs.json`;
    try {
      const res = await fetchFn(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = parseOfflinePacksManifest(await res.json());
      cachedManifest = parsed;
      return { manifest: parsed, error: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      options.log('offline packs', `manifest fetch failed (${url}): ${msg}`);
      return { manifest: cachedManifest, error: msg };
    }
  }

  async function partialSize(id: string): Promise<number> {
    try {
      const info = await stat(partFile(id));
      return info.isFile() ? info.size : 0;
    } catch {
      return 0;
    }
  }

  async function readPartState(id: string): Promise<PartState | null> {
    try {
      const raw = JSON.parse(await readFile(partMetaFile(id), 'utf8')) as Partial<PartState>;
      if (raw && raw.id === id && typeof raw.sha256 === 'string' && typeof raw.bytes === 'number' && typeof raw.file === 'string') {
        return raw as PartState;
      }
    } catch {
      /* no part metadata */
    }
    return null;
  }

  /** Refuses before the first byte when the drive cannot take `bytes` more on top of what the other running jobs still write. */
  async function requireSpace(id: string, bytes: number): Promise<void> {
    const { bavail, bsize } = await statfs(packDir());
    for (const [other, { progress }] of activeJobs) if (other !== id) bytes += progress.total - progress.received;
    if (bavail * bsize < bytes) throw new Error(say('host.pack.space', { need: gigabytes(bytes), free: gigabytes(bavail * bsize) }));
  }

  function reason(e: unknown): string {
    if ((e as { code?: string }).code === 'ENOSPC') return say('host.pack.diskFull');
    const message = e instanceof Error ? e.message : String(e);
    // Chromium's own name for a connection that broke (net::ERR_…); the log keeps it.
    return message.startsWith('net::') ? say('host.pack.cut') : message;
  }

  function emitProgress(p: OfflinePackProgress) {
    const job = activeJobs.get(p.id);
    if (job) job.progress = p;
    options.onProgress?.(p);
  }

  /** Atomically replaces any mounted pack for `id` with `stagedPath`; restores the previous mount if `rename` fails. */
  async function swapMountedPack(id: string, stagedPath: string): Promise<string> {
    const dest = packFile(id);
    const prev = readers.get(id);
    const prevPath = prev?.filePath;
    if (prev) {
      readers.delete(id);
      await prev.close();
    }
    try {
      await rename(stagedPath, dest);
    } catch (err) {
      if (prevPath) await mountOne(prevPath);
      throw err;
    }
    if (prevPath && prevPath.toLowerCase() !== dest.toLowerCase()) {
      await rm(prevPath, { force: true }).catch(() => {});
    }
    await removeRedundantFiles(id, dest);
    await mountOne(dest);
    return dest;
  }

  return {
    dir: packDir,
    feed: feedUrl,

    async ensureReady(): Promise<void> {
      await ensureMounted();
    },

    async hasKey(relPath: string): Promise<boolean> {
      await ensureMounted();
      for (const reader of readers.values()) if (reader.has(relPath)) return true;
      return false;
    },

    /** Whether the pack this file belongs to is installed. */
    async holdsPackOf(relPath: string): Promise<boolean> {
      await ensureMounted();
      return readers.has(packOf(relPath));
    },

    async stat(relPath: string): Promise<{ size: number; sha256: string; compressed: boolean } | null> {
      await ensureMounted();
      for (const reader of readers.values()) {
        const hit = reader.stat(relPath);
        if (hit) return hit;
      }
      return null;
    },

    async read(relPath: string, expectedSha256Prefix?: string): Promise<Uint8Array<ArrayBuffer> | null> {
      await ensureMounted();
      for (const reader of readers.values()) {
        if (!reader.has(relPath)) continue;
        const bytes = await reader.read(relPath, expectedSha256Prefix);
        if (bytes) return bytes;
        if (reader.stat(relPath)!.sha256.startsWith(expectedSha256Prefix ?? '') && !damaged.has(relPath)) {
          damaged.add(relPath);
          options.log('offline packs', `${reader.id}: ${relPath} is unreadable or does not match its hash; delete and download the pack again`);
        }
      }
      return null;
    },

    async readRange(relPath: string, start: number, endInclusive: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; total: number } | null> {
      await ensureMounted();
      for (const reader of readers.values()) {
        if (!reader.has(relPath)) continue;
        const hit = await reader.readRange(relPath, start, endInclusive);
        if (hit) return hit;
      }
      return null;
    },

    async status(opts?: { fetchRemote?: boolean }): Promise<OfflinePacksStatus> {
      await ensureMounted();
      let remoteError: string | null = null;
      let manifest = cachedManifest;
      if (opts?.fetchRemote !== false) {
        const fetched = await fetchRemoteManifest();
        manifest = fetched.manifest;
        remoteError = fetched.error;
      }
      const order: string[] = [];
      const remoteById = new Map<string, OfflinePackMeta>();
      for (const row of manifest?.packs ?? []) {
        remoteById.set(row.id, row);
        order.push(row.id);
      }
      for (const id of readers.keys()) if (!remoteById.has(id)) order.push(id);
      for (const id of PACK_IDS) if (!order.includes(id)) order.push(id);

      const packs: OfflinePackView[] = await Promise.all(
        order.map(async (id) => {
          const remote = remoteById.get(id) ?? null;
          const local = installedMeta.get(id) ?? null;
          const reader = readers.get(id) ?? null;
          const partial = await partialSize(id);
          const active = activeJobs.get(id)?.progress ?? null;
          const installed = reader !== null;
          const updateAvailable = Boolean(installed && remote && ((local?.sha256 && local.sha256 !== remote.sha256) || (!local?.sha256 && reader.fileSize !== remote.bytes)));
          return {
            id,
            file: remote?.file ?? local?.file ?? `${id}.forgepack`,
            installed,
            installedBytes: reader?.fileSize ?? 0,
            installedEntries: reader?.entryCount ?? 0,
            installedSha256: local?.sha256 || null,
            remoteBytes: remote?.bytes ?? null,
            remoteEntries: remote?.entries ?? null,
            remoteSha256: remote?.sha256 ?? null,
            updateAvailable,
            otherBuild: otherBuild(id),
            partialBytes: partial,
            active,
          };
        }),
      );
      return { dir: packDir(), feed: feedUrl(), remoteError, packs };
    },

    async download(packId: string): Promise<DownloadPackResult> {
      if (!isValidPackId(packId)) throw new Error(say('host.unknownPack', { id: packId }));
      if (suspended) throw new Error(say('host.pack.moving'));
      if (activeJobs.has(packId)) throw new Error(say('host.pack.busy'));

      // Claim the job slot synchronously before any await so concurrent clicks cannot race.
      const abort = new AbortController();
      let resolveDone!: () => void;
      const done = new Promise<void>((r) => (resolveDone = r));
      const placeholder: OfflinePackProgress = { id: packId, phase: 'downloading', received: 0, total: 0, speedBytesPerSec: 0 };
      activeJobs.set(packId, { abort, progress: placeholder, done });

      try {
        await ensureMounted();
        if (abort.signal.aborted) return { status: 'cancelled' };
        const { manifest, error } = await fetchRemoteManifest();
        if (abort.signal.aborted) return { status: 'cancelled' };
        const meta = manifest?.packs.find((p) => p.id === packId);
        if (!meta) throw new Error(error ? say('host.pack.noList', { reason: error }) : say('host.unknownPack', { id: packId }));

        await mkdir(packDir(), { recursive: true });
        const part = partFile(packId);
        const partMeta = partMetaFile(packId);
        const url = `${feedUrl()}/${encodeURIComponent(meta.file)}`;

        let resumeFrom = 0;
        const savedPart = await readPartState(packId);
        const currentPartBytes = await partialSize(packId);
        if (savedPart && savedPart.sha256 === meta.sha256 && savedPart.bytes === meta.bytes && currentPartBytes > 0 && currentPartBytes <= meta.bytes) {
          resumeFrom = currentPartBytes;
        } else if (currentPartBytes > 0) {
          await rm(part, { force: true });
          await rm(partMeta, { force: true });
        }
        // Known to the other downloads started with this one before any of them asks for space.
        activeJobs.get(packId)!.progress = { ...placeholder, received: resumeFrom, total: meta.bytes };
        await requireSpace(packId, meta.bytes - resumeFrom);
        await writeFile(partMeta, JSON.stringify({ id: packId, file: meta.file, bytes: meta.bytes, sha256: meta.sha256, url } satisfies PartState, null, 2));
        emitProgress({ id: packId, phase: 'downloading', received: resumeFrom, total: meta.bytes, speedBytesPerSec: 0 });

        if (resumeFrom < meta.bytes) {
          const headers: Record<string, string> = {};
          if (resumeFrom > 0) headers.Range = `bytes=${resumeFrom}-`;
          let response = await fetchFn(url, { headers, cache: 'no-store', signal: abort.signal });
          if (response.status === 416) {
            const nowSize = await partialSize(packId);
            if (nowSize === meta.bytes) {
              resumeFrom = meta.bytes;
            } else {
              await rm(part, { force: true });
              resumeFrom = 0;
              response = await fetchFn(url, { cache: 'no-store', signal: abort.signal });
            }
          }
          if (resumeFrom < meta.bytes) {
            if (response.status !== 200 && response.status !== 206) {
              throw new Error(say('host.pack.download', { reason: `HTTP ${response.status}` }));
            }
            if (!response.body) throw new Error(say('host.pack.download', { reason: 'empty response' }));
            let append = false;
            if (response.status === 206 && resumeFrom > 0) {
              if (verifyContentRange(response.headers.get('content-range'), resumeFrom, meta.bytes)) {
                append = true;
              } else {
                // Server returned an unexpected range: cancel and restart cleanly from byte 0.
                await response.body.cancel().catch(() => {});
                await rm(part, { force: true });
                resumeFrom = 0;
                response = await fetchFn(url, { cache: 'no-store', signal: abort.signal });
                if (response.status !== 200 || !response.body) throw new Error(say('host.pack.download', { reason: `HTTP ${response.status}` }));
              }
            }
            if (!append) {
              // The feed is changing to another build: refused here, not after the whole pack has come down.
              const length = response.headers.get('content-length');
              if (length !== null && Number(length) !== meta.bytes) {
                await response.body.cancel().catch(() => {});
                throw new Error(say('host.pack.changing'));
              }
              resumeFrom = 0;
            }

            const out = createWriteStream(part, { flags: append ? 'a' : 'w', highWaterMark: 1024 * 1024 });
            let writeErr: Error | null = null;
            out.on('error', (err) => {
              writeErr ??= err;
            });
            const reader = response.body.getReader();
            let received = resumeFrom;
            let lastEmit = Date.now();
            let windowBytes = 0;

            try {
              for (;;) {
                if (writeErr) throw writeErr;
                const { done: streamDone, value } = await reader.read();
                if (streamDone) break;
                const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
                received += buf.byteLength;
                windowBytes += buf.byteLength;
                if (!out.write(buf)) {
                  await new Promise<void>((resolveDrain, rejectDrain) => {
                    if (writeErr) return rejectDrain(writeErr);
                    const onDrain = () => {
                      out.off('error', onErr);
                      resolveDrain();
                    };
                    const onErr = (err: Error) => {
                      out.off('drain', onDrain);
                      rejectDrain(err);
                    };
                    out.once('drain', onDrain);
                    out.once('error', onErr);
                  });
                }
                const now = Date.now();
                if (now - lastEmit >= 150) {
                  const elapsed = Math.max(1, now - lastEmit);
                  emitProgress({
                    id: packId,
                    phase: 'downloading',
                    received,
                    total: meta.bytes,
                    speedBytesPerSec: Math.round((windowBytes * 1000) / elapsed),
                  });
                  lastEmit = now;
                  windowBytes = 0;
                }
              }
              await closeWriteStream(out, false);
              if (writeErr) throw writeErr;
            } catch (e) {
              await reader.cancel().catch(() => {});
              await closeWriteStream(out, true);
              throw e;
            }
          }
        }

        if (abort.signal.aborted) {
          options.log('offline packs', `download paused for ${packId}; partial file kept for resume`);
          options.onProgress?.({ id: packId, phase: 'cancelled' });
          return { status: 'cancelled' };
        }

        const actualSize = (await stat(part)).size;
        if (actualSize < meta.bytes) {
          // Connection ended early cleanly: keep `.part` intact so the user can resume without losing progress.
          throw new Error(say('host.pack.cut'));
        }
        if (actualSize > meta.bytes) {
          await rm(part, { force: true });
          await rm(partMeta, { force: true });
          throw new Error(say('host.pack.corrupt'));
        }

        emitProgress({ id: packId, phase: 'verifying', received: meta.bytes, total: meta.bytes });
        const actualSha = await hashFileSha256(part, abort.signal);
        if (abort.signal.aborted) {
          options.onProgress?.({ id: packId, phase: 'cancelled' });
          return { status: 'cancelled' };
        }
        if (actualSha !== meta.sha256) {
          await rm(part, { force: true });
          await rm(partMeta, { force: true });
          throw new Error(say('host.pack.corrupt'));
        }
        const probe = await openPackFile(part);
        const probeId = probe.id;
        await probe.close();
        if (probeId !== packId) {
          await rm(part, { force: true });
          await rm(partMeta, { force: true });
          throw new Error(say('host.pack.corrupt'));
        }
        if (abort.signal.aborted || suspended) {
          options.onProgress?.({ id: packId, phase: 'cancelled' });
          return { status: 'cancelled' };
        }

        await swapMountedPack(packId, part);
        await rm(partMeta, { force: true });

        const { builtAt: _, ...named } = meta;
        const installed: InstalledPackMeta = { ...named, installedAt: new Date().toISOString() };
        await writeFile(metaFile(packId), JSON.stringify(installed, null, 2));
        installedMeta.set(packId, installed);
        options.log('offline packs', `installed ${packId} (${meta.entries} entries, ${meta.bytes} bytes)`);
        options.onProgress?.({ id: packId, phase: 'done' });
        return { status: 'installed', meta: installed };
      } catch (e) {
        if (abort.signal.aborted) {
          options.log('offline packs', `download paused/cancelled for ${packId}; partial file kept for resume`);
          options.onProgress?.({ id: packId, phase: 'cancelled' });
          return { status: 'cancelled' };
        }
        const msg = reason(e);
        options.log('offline packs', `download failed for ${packId}: ${e instanceof Error ? e.message : String(e)}`);
        options.onProgress?.({ id: packId, phase: 'error', message: msg });
        throw new Error(msg);
      } finally {
        activeJobs.delete(packId);
        resolveDone();
      }
    },

    cancel(packId: string): boolean {
      const job = activeJobs.get(packId);
      if (!job) return false;
      job.abort.abort();
      return true;
    },

    async importLocal(sourcePath: string): Promise<InstalledPackMeta> {
      if (suspended) throw new Error(say('host.pack.moving'));
      await ensureMounted();
      const probe = await openPackFile(sourcePath);
      const { id, entryCount, fileSize } = probe;
      await probe.close();
      if (activeJobs.has(id)) throw new Error(say('host.pack.busy'));

      const abort = new AbortController();
      let resolveDone!: () => void;
      const done = new Promise<void>((r) => (resolveDone = r));
      const initial: OfflinePackProgress = { id, phase: 'importing', received: 0, total: fileSize };
      activeJobs.set(id, { abort, progress: initial, done });
      emitProgress(initial);

      const temp = join(packDir(), `${id}.${randomUUID()}${IMPORT_TEMP}`);
      try {
        await mkdir(packDir(), { recursive: true });
        await requireSpace(id, fileSize);
        const hash = createHash('sha256');
        const src = createReadStream(sourcePath, { highWaterMark: 1024 * 1024 });
        const out = createWriteStream(temp, { highWaterMark: 1024 * 1024 });
        let received = 0;
        let lastEmit = Date.now();
        await new Promise<void>((resolveCopy, rejectCopy) => {
          let finished = false;
          const fail = (err: unknown) => {
            if (finished) return;
            finished = true;
            src.destroy();
            void closeWriteStream(out, true).finally(() => rejectCopy(err));
          };
          abort.signal.addEventListener('abort', () => fail(new Error(say('host.pack.importCancelled'))), { once: true });
          src.on('error', fail);
          out.on('error', fail);
          src.on('data', (chunk: Buffer | string) => {
            const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
            hash.update(buf);
            received += buf.byteLength;
            if (!out.write(buf)) {
              src.pause();
              out.once('drain', () => {
                if (!finished) src.resume();
              });
            }
            const now = Date.now();
            if (now - lastEmit >= 150) {
              emitProgress({ id, phase: 'importing', received, total: fileSize });
              lastEmit = now;
            }
          });
          src.on('end', () => {
            if (finished) return;
            finished = true;
            void closeWriteStream(out, false).then(() => resolveCopy(), rejectCopy);
          });
        });
        if (abort.signal.aborted || suspended) throw new Error(say('host.pack.importCancelled'));
        const sha256 = hash.digest('hex');
        // No manifest vouches for a copied file: every entry is read once against its own hash before it replaces anything.
        emitProgress({ id, phase: 'verifying', received: fileSize, total: fileSize });
        const copy = await openPackFile(temp, readFailed);
        try {
          for (const key of copy.keys()) {
            if (abort.signal.aborted) throw new Error(say('host.pack.importCancelled'));
            if (!(await copy.read(key))) throw new Error(say('host.pack.importDamaged'));
          }
        } finally {
          await copy.close();
        }

        await swapMountedPack(id, temp);
        await rm(partFile(id), { force: true });
        await rm(partMetaFile(id), { force: true });

        const installed: InstalledPackMeta = {
          id,
          file: basename(sourcePath),
          bytes: fileSize,
          entries: entryCount,
          sha256,
          installedAt: new Date().toISOString(),
        };
        await writeFile(metaFile(id), JSON.stringify(installed, null, 2));
        installedMeta.set(id, installed);
        options.log('offline packs', `imported local pack ${id} from ${sourcePath} (${entryCount} entries, ${fileSize} bytes)`);
        options.onProgress?.({ id, phase: 'done' });
        return installed;
      } catch (e) {
        await rm(temp, { force: true }).catch(() => {});
        const msg = reason(e);
        options.log('offline packs', `import failed for ${sourcePath}: ${e instanceof Error ? e.message : String(e)}`);
        options.onProgress?.({ id, phase: 'error', message: msg });
        throw new Error(msg);
      } finally {
        activeJobs.delete(id);
        resolveDone();
      }
    },

    /** Drops an unfinished download; an installed pack of the same id stays. */
    async discardPart(packId: string): Promise<void> {
      if (!isValidPackId(packId) || activeJobs.has(packId)) return;
      await rm(partFile(packId), { force: true });
      await rm(partMetaFile(packId), { force: true });
    },

    async remove(packId: string): Promise<void> {
      if (!isValidPackId(packId)) return;
      const job = activeJobs.get(packId);
      if (job) {
        job.abort.abort();
        await job.done;
      }
      if (mountPromise) await mountPromise;
      const existing = readers.get(packId);
      const existingPath = existing?.filePath;
      if (existing) {
        readers.delete(packId);
        await existing.close();
      }
      installedMeta.delete(packId);
      if (existingPath) await rm(existingPath, { force: true }).catch(() => {});
      await removeRedundantFiles(packId);
      await rm(packFile(packId), { force: true });
      await rm(metaFile(packId), { force: true });
      await rm(partFile(packId), { force: true });
      await rm(partMetaFile(packId), { force: true });
      options.log('offline packs', `removed ${packId}`);
    },

    /** Cancels all active jobs, waits for file handles to close, and optionally suspends mounting (for moving the data folder). */
    async closeAll(suspend = false): Promise<void> {
      if (suspend) suspended = true;
      const pending = [...activeJobs.values()];
      for (const job of pending) job.abort.abort();
      await Promise.all(pending.map((j) => j.done));
      if (mountPromise) await mountPromise;
      await closeReaders();
    },

    resume(): void {
      suspended = false;
    },
  };
}

export type OfflinePacks = ReturnType<typeof createOfflinePacks>;
