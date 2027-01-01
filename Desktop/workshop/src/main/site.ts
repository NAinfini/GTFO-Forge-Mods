// The pages come from a fixed scheme (FORGE-FRAMEWORK §3.7 「页面来源」): forge-app://site/<path> serves the website build (dist/site)
// with the server's page routes and a single-page fallback; /assets/vendor is bundled locally; /assets and /data are served from
// installed single-file offline packs (.forgepack) and the local on-demand cache (resourceStore), falling back to the online site only when missing
// and not in offline mode. The data resource root manifest (`data/forge-resources.json`) caches locally and falls back seamlessly offline.
import { net, protocol } from 'electron';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { OfflinePacks } from './resource-store/offlinePacks';
import { matches, type ResourceIdentity, type ResourceStore } from './resource-store/resourceStore';
import { endpoints } from '../../../../Web/src/forge/api-contract';
import { assetAssemblyMissing, assetAssemblyName, assetAssemblyOffline, assetAssemblyPath, assetStreamType, readAssetSegments, segmentHeader } from '../../../../Web/src/forge/asset-assembly';
import { isRecord } from '../../../../Web/src/forge/lib/is-record';
import { resolvePage } from '../../../../Web/src/forge/page-routes';

export const SITE_SCHEME = 'forge-app';
export const SITE_ORIGIN = `${SITE_SCHEME}://site`;

/** Has to run before the app is ready (one call for every scheme the app serves). */
export const sitePrivileges = { scheme: SITE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, codeCache: true } };

const TYPES: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ktx2': 'image/ktx2',
  '.bin': 'application/octet-stream',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const MANIFEST_PATH = '/data/forge-resources.json';
const MANIFEST_KEY = 'data/forge-resources.json';
const MANIFEST_CACHE_KEY = '__manifest__/forge-resources.json';
const MANIFEST_ONLINE_TIMEOUT_MS = 3000;
const MAX_CACHED_UNVERIFIED_BYTES = 32 * 1024 * 1024;
const SESSION_PATH = endpoints.session;
const CLIENT_ERROR_PATH = '/api/v1/diagnostics/client-error';

export interface SiteOptions {
  /** The website build folder (dist/site). */
  root: () => string;
  /** Optional local folder holding `assets/vendor` decoders (e.g. Web/public/assets/vendor in dev when dist/site lacks it). */
  vendorFallback?: () => string | null;
  /** The online site, e.g. https://gtfo-forge.ca. */
  site: () => string;
  /** Downloaded resources on disk, by content identity. */
  store: ResourceStore;
  /** Optional installed single-file offline packs (`.forgepack`). */
  packs?: OfflinePacks;
  /** When true, never send network requests to the online site. */
  offlineMode?: () => boolean;
  log: (kind: string, detail: unknown) => void;
}

const errorResponse = (code: string, status: number) => new Response(JSON.stringify({ error: { code } }), { status, headers: { 'Content-Type': 'application/json' } });
const offlineResponse = (status = 503) => errorResponse('WORKSHOP_OFFLINE', status);
/** A published file neither the site nor this computer can give: without the pack it belongs to, the page offers the download. */
const unavailableResponse = async (options: SiteOptions, path: string, status = 503) => {
  const installed = await options.packs?.holdsPackOf(path.replace(/^\//, ''));
  // A file its own pack lacks was left out as never asked for, or the packs are of two builds (offlinePacks.ts).
  if (installed) options.log('offline packs', `${path} is in no installed pack`);
  return errorResponse(installed ? 'WORKSHOP_OFFLINE' : 'WORKSHOP_NO_PACK', status);
};

const anonymousSessionResponse = () => new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } });

/** The response of the online site, passed on (the body is already decoded, so its encoding headers go). */
async function forward(req: Request, url: URL, options: SiteOptions, body?: ArrayBuffer | string, timeoutMs?: number): Promise<Response> {
  const headers = new Headers(req.headers);
  headers.delete('origin');
  headers.delete('referer');
  headers.set('origin', new URL(options.site()).origin);
  body ??= req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  if (typeof body === 'string') headers.delete('content-length');
  headers.delete('cookie');
  const left = new AbortController();
  const r = await net.fetch(new URL(url.pathname + url.search, options.site()).href, {
    method: req.method,
    headers,
    body,
    redirect: 'manual',
    credentials: 'include',
    signal: timeoutMs ? AbortSignal.any([left.signal, AbortSignal.timeout(timeoutMs)]) : left.signal,
  });
  const out = new Headers(r.headers);
  out.delete('content-encoding');
  out.delete('content-length');
  out.delete('set-cookie');
  // Cancelling the body of net.fetch leaves its request open: what nobody reads then fills the connection's window, and after a few of them
  // every later request to the site waits for ever. A reader that leaves has to end the request itself.
  const reader = r.body?.getReader();
  const passed =
    reader &&
    new ReadableStream<Uint8Array<ArrayBuffer>>({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: () => left.abort(),
    });
  return new Response(passed, { status: r.status, statusText: r.statusText, headers: out });
}

type Stored = ResourceIdentity & { key: string; relPath: string };
/** The content identity a published address carries and its key in the store; null for an address without an explicit sha256 identity. */
function identityOf(path: string, search: URLSearchParams): Stored | null {
  const v = search.get('v');
  const model = /^\/(assets\/models\/[a-zA-Z0-9_-]+\/low\.glb)$/.exec(path);
  if (model && v && /^[a-f0-9]+$/.test(v)) return { key: `${model[1]}@${v}`, relPath: model[1]!, sha256: v };
  const texture = /^\/(assets\/textures\/([a-f0-9]{64})\.ktx2)$/.exec(path);
  if (texture) return { key: texture[1]!, relPath: texture[1]!, sha256: texture[2]! };
  const data = /^\/(data\/[A-Za-z0-9_./-]+)$/.exec(path);
  if (data && !path.includes('..') && v && /^[a-f0-9]{64}$/.test(v)) return { key: `${data[1]}@${v}`, relPath: data[1]!, sha256: v };
  return null;
}

/** Set when the site answered an address of the held resource list with other bytes: that list is out of date, so the next one is waited for. */
let listOutdated = false;

/** Published asset paths that are immutable by filename (content-hashed audio, animations, poses, thumbnails and small static icons). */
function isCacheableStaticPath(relPath: string): boolean {
  if (!relPath || relPath.includes('..')) return false;
  return (
    /^assets\/audio\/content\/[a-f0-9]+\.ogg$/.test(relPath) ||
    /^assets\/(?:animations|poses|thumbnails|install|map-icons|level-guides)\/[A-Za-z0-9_./-]+$/.test(relPath) ||
    /^data\/maps\/rooms\/[a-f0-9]{64}\.webp$/.test(relPath)
  );
}

/** A name of the asset assembly (`<folder>@<revision>` or a texture's SHA-256) as the address it stands for. */
const assemblyIdentity = (name: string): Stored => {
  const at = name.indexOf('@');
  return at < 0 ? identityOf(`/assets/textures/${name}.ktx2`, new URLSearchParams())! : identityOf(`/assets/models/${name.slice(0, at)}/low.glb`, new URLSearchParams({ v: name.slice(at + 1) }))!;
};

function mimeOf(path: string): string {
  return TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

function parseRangeHeader(header: string | null, total: number): { start: number; end: number } | 'unsatisfiable' | null {
  if (!header) return null;
  if (total <= 0) return 'unsatisfiable';
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!m) return null;
  const [, rawStart, rawEnd] = m;
  if (!rawStart && !rawEnd) return 'unsatisfiable';
  let start: number;
  let end: number;
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'unsatisfiable';
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : total - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= total || end < start) return 'unsatisfiable';
    end = Math.min(end, total - 1);
  }
  return { start, end };
}

/** `total` bytes of `path` of which `body` is `start`–`end`. */
const partialResponse = (body: Uint8Array<ArrayBuffer> | null, path: string, start: number, end: number, total: number) =>
  new Response(body, {
    status: 206,
    headers: { 'Content-Type': mimeOf(path), 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': String(end - start + 1) },
  });
const unsatisfiable = (total: number) => new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}`, 'Accept-Ranges': 'bytes' } });

function bytesResponse(bytes: Uint8Array<ArrayBuffer>, path: string, rangeHeader: string | null, headOnly: boolean): Response {
  const total = bytes.byteLength;
  const range = parseRangeHeader(rangeHeader, total);
  if (range === 'unsatisfiable') return unsatisfiable(total);
  if (range) return partialResponse(headOnly ? null : bytes.subarray(range.start, range.end + 1), path, range.start, range.end, total);
  return new Response(headOnly ? null : bytes, {
    status: 200,
    headers: { 'Content-Type': mimeOf(path), 'Accept-Ranges': 'bytes', 'Content-Length': String(total) },
  });
}

async function readLocalByIdentity(id: Stored, options: SiteOptions): Promise<Uint8Array<ArrayBuffer> | null> {
  // The packs first: what they hold is not kept a second time in the store (heldByPacks).
  return (await options.packs?.read(id.relPath, id.sha256)) ?? options.store.read(id.key, id);
}

/** Whether the packs answer for a stored file, by the store's key: read whole against its hash, so a good copy never goes for a damaged one. */
export async function heldByPacks(key: string, packs: OfflinePacks): Promise<boolean> {
  const [, relPath, version] = /^(.+?)(?:@([a-f0-9]+))?$/.exec(key)!;
  return (await packs.read(relPath!, version)) !== null;
}

/** Serves `data/forge-resources.json`: in offline mode or when upstream is unreachable, prefers the installed offline pack's own manifest
 *  so every hash pinned in it matches the pack's entries 100%, falling back to the cached manifest only when no base pack is installed. */
async function handleRootManifest(req: Request, url: URL, options: SiteOptions): Promise<Response> {
  const headOnly = req.method === 'HEAD';
  const offlineFallback = async (): Promise<Uint8Array<ArrayBuffer> | null> => {
    const fromPack = await options.packs?.read(MANIFEST_KEY);
    if (fromPack) return fromPack;
    return await options.store.readUnverified(MANIFEST_CACHE_KEY);
  };
  const local = await offlineFallback();
  if (options.offlineMode?.()) {
    return local ? bytesResponse(local, MANIFEST_PATH, null, headOnly) : unavailableResponse(options, MANIFEST_PATH);
  }
  try {
    const r = await forward(req, url, options, undefined, local && !listOutdated ? MANIFEST_ONLINE_TIMEOUT_MS : undefined);
    if (r.status === 200 && !headOnly) {
      const bytes = new Uint8Array(await r.arrayBuffer());
      listOutdated = false;
      void options.store.write(MANIFEST_CACHE_KEY, bytes);
      return bytesResponse(bytes, MANIFEST_PATH, null, false);
    }
    if (r.status === 200) return r;
    if (local) {
      options.log('site store', `manifest upstream HTTP ${r.status}; using local snapshot`);
      return bytesResponse(local, MANIFEST_PATH, null, headOnly);
    }
    return r;
  } catch (e) {
    if (local) {
      options.log('site store', `manifest offline (${(e as Error).message}); using local snapshot`);
      return bytesResponse(local, MANIFEST_PATH, null, headOnly);
    }
    throw e;
  }
}

/** Serves bundled local `/assets/vendor/*` decoders (Three.js, Meshopt, Basis) from the app's site folder or repo fallback. */
async function handleVendor(path: string, options: SiteOptions): Promise<Response | null> {
  const sub = path.slice('/assets/vendor/'.length);
  if (!sub || sub.includes('..')) return null;
  const candidates = [join(resolve(options.root()), 'assets', 'vendor')];
  const extra = options.vendorFallback?.();
  if (extra) candidates.push(resolve(extra));
  for (const base of candidates) {
    const file = resolve(base, sub);
    if (!file.startsWith(base + sep)) continue;
    if ((await stat(file).catch(() => null))?.isFile()) {
      const r = await net.fetch(pathToFileURL(file).href);
      const headers = new Headers(r.headers);
      headers.set('Content-Type', mimeOf(file));
      headers.set('Cache-Control', 'no-store');
      return new Response(r.body, { status: r.status, headers });
    }
  }
  return null;
}

/** A published resource: served from offline packs / local cache when present, else fetched once from the site and cached. */
async function stored(req: Request, url: URL, path: string, options: SiteOptions): Promise<Response> {
  const headOnly = req.method === 'HEAD';
  const readable = req.method === 'GET' || headOnly;
  const rangeHeader = req.headers.get('range');
  const offline = Boolean(options.offlineMode?.());

  if (readable && path === MANIFEST_PATH) return handleRootManifest(req, url, options);

  const id = readable ? identityOf(path, url.searchParams) : null;
  if (id) {
    const held = await readLocalByIdentity(id, options);
    if (held) return bytesResponse(held, path, rangeHeader, headOnly);
    if (offline) return unavailableResponse(options, path);
    if (rangeHeader || headOnly) return forward(req, url, options);
    const r = await forward(req, url, options);
    if (r.status !== 200) return r;
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (!matches(bytes, id)) {
      // The site has moved on since the page read its resource list; the new bytes under the old address would mix two versions.
      listOutdated = true;
      options.log('site store', `${path}: the site no longer has version ${id.sha256.slice(0, 12)}; the page has to load the new resource list`);
      return errorResponse('WORKSHOP_RESOURCE_CHANGED', 409);
    }
    await options.store.write(id.key, bytes);
    return new Response(bytes, { status: 200, headers: r.headers });
  }

  const relPath = path.startsWith('/') ? path.slice(1) : path;
  if (readable && !relPath.includes('..')) {
    // 1. Offline pack fast path (with O(1) zero-copy Range slicing for audio and zero-read HEAD). An address that names no version is only
    //    answered from a pack when its name stands for one content, or with no site to ask: a pack can be older than the site.
    if (options.packs && (offline || isCacheableStaticPath(relPath))) {
      const info = await options.packs.stat(relPath);
      if (info) {
        if (rangeHeader) {
          const range = parseRangeHeader(rangeHeader, info.size);
          if (range === 'unsatisfiable') return unsatisfiable(info.size);
          if (range) {
            if (headOnly) return partialResponse(null, path, range.start, range.end, info.size);
            const slice = await options.packs.readRange(relPath, range.start, range.end);
            if (slice) return partialResponse(slice.bytes, path, range.start, range.end, slice.total);
          }
        }
        if (headOnly) {
          return new Response(null, {
            status: 200,
            headers: { 'Content-Type': mimeOf(path), 'Accept-Ranges': 'bytes', 'Content-Length': String(info.size) },
          });
        }
        const bytes = await options.packs.read(relPath);
        if (bytes) return bytesResponse(bytes, path, null, false);
      }
    }

    // 2. Unverified on-demand cache for immutable-named media (audio clips, thumbnails, animations, poses).
    if (isCacheableStaticPath(relPath)) {
      if (rangeHeader) {
        // Prefer byte-range read without loading the entire cached file into memory when explicit byte bounds are given.
        const explicit = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
        if (explicit) {
          const start = Number(explicit[1]);
          const end = explicit[2] ? Number(explicit[2]) : Number.MAX_SAFE_INTEGER;
          const slice = await options.store.readRangeUnverified(relPath, start, end);
          if (slice) return partialResponse(headOnly ? null : slice.bytes, path, start, start + slice.bytes.byteLength - 1, slice.total);
        }
        const cached = await options.store.readUnverified(relPath);
        if (cached) return bytesResponse(cached, path, rangeHeader, headOnly);
      } else {
        const cached = await options.store.readUnverified(relPath);
        if (cached) return bytesResponse(cached, path, null, headOnly);
      }
      if (offline) return unavailableResponse(options, path);
      if (headOnly) return forward(req, url, options);
      // Fetch full immutable asset once (strip conditional headers so upstream never answers 304 for a 206 audio seek).
      const fullHeaders = new Headers(req.headers);
      fullHeaders.delete('range');
      fullHeaders.delete('if-range');
      fullHeaders.delete('if-none-match');
      fullHeaders.delete('if-modified-since');
      const fullReq = new Request(req.url, { method: 'GET', headers: fullHeaders });
      const r = await forward(fullReq, url, options);
      if (r.status !== 200) return r;
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.byteLength <= MAX_CACHED_UNVERIFIED_BYTES) {
        void options.store.write(relPath, bytes);
      }
      return bytesResponse(bytes, path, rangeHeader, false);
    }
  }

  if (offline) return unavailableResponse(options, path);
  try {
    return await forward(req, url, options);
  } catch (e) {
    const held = readable ? await options.packs?.read(relPath) : null;
    if (held) return bytesResponse(held, path, rangeHeader, headOnly);
    throw e;
  }
}

/** The asset assembly answered from offline packs and local cache first: only the names missing locally are asked of the site, and the reply
 *  keeps the order the page asked for, held files and downloaded ones interleaved. */
async function assembly(req: Request, url: URL, options: SiteOptions): Promise<Response> {
  const body = await req.arrayBuffer();
  let names: string[] | null = null;
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(body));
    const assets = isRecord(value) ? value.assets : undefined;
    if (Array.isArray(assets) && assets.length && assets.every((n) => typeof n === 'string' && assetAssemblyName.test(n)) && new Set(assets).size === assets.length) names = assets;
  } catch {
    /* not a batch this program reads: the site answers it */
  }
  if (!names) return options.offlineMode?.() ? offlineResponse(503) : forward(req, url, options, body);
  const all = names;
  const ids = all.map(assemblyIdentity);
  const held = await Promise.all(ids.map((id) => readLocalByIdentity(id, options)));
  const missing = all.filter((_, i) => !held[i]);
  const offline = Boolean(options.offlineMode?.());
  let upstream: Response | null = null;
  if (missing.length && offline) options.log('offline packs', `${missing.length} of ${all.length} assets are in no installed pack: ${missing.slice(0, 5).join(', ')}`);
  if (missing.length && !offline) {
    try {
      for (let tries = 1; ; tries++) {
        upstream = await forward(req, url, options, JSON.stringify({ assets: missing }));
        if (upstream.status < 500 || missing.length === all.length) break;
        void upstream.body?.cancel();
        if (tries === 3) throw new Error(`HTTP ${upstream.status}`);
        await new Promise((r) => setTimeout(r, 500 * tries));
      }
    } catch (e) {
      if (held.some(Boolean)) {
        options.log('site store', `asset assembly offline (${(e as Error).message}); returning ${all.length - missing.length} of ${all.length} held locally`);
        upstream = null;
      } else {
        throw e;
      }
    }
  }
  if (upstream && (upstream.status !== 200 || !upstream.body)) return upstream;
  const left = new AbortController();
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      left.abort();
    },
    async start(controller) {
      let next = 0;
      const emit = (bytes: Uint8Array | null) => {
        const name = all[next++]!;
        if (left.signal.aborted) return;
        controller.enqueue(segmentHeader(name, bytes ? bytes.byteLength : assetAssemblyMissing));
        if (bytes?.byteLength) controller.enqueue(bytes);
      };
      const emitHeld = () => {
        while (next < all.length && held[next]) emit(held[next]!);
      };
      try {
        emitHeld();
        if (upstream?.body) {
          await readAssetSegments(
            upstream.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal: left.signal }),
            missing,
            (_, buffer) => {
              const bytes = new Uint8Array(buffer);
              const id = ids[next]!;
              if (matches(bytes, id)) {
                void options.store.write(id.key, bytes);
                emit(bytes);
              } else {
                options.log('site store', `${id.key}: the site sent another version; left out`);
                emit(null);
              }
              emitHeld();
            },
            () => {
              emit(null);
              emitHeld();
            },
          );
        } else {
          while (next < all.length) {
            emit(held[next] ?? null);
          }
        }
        if (!left.signal.aborted) controller.close();
      } catch (e) {
        if (left.signal.aborted) return options.log('site store', `page left the asset assembly after ${next} of ${all.length}; the rest downloads when next asked`);
        options.log('site store', `asset assembly broke after ${next} of ${all.length}: ${(e as Error).message}`);
        controller.error(e);
      }
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': assetStreamType, ...(missing.length && !upstream ? { [assetAssemblyOffline]: '1' } : {}) } });
}

export function handleSite(options: SiteOptions): void {
  protocol.handle(SITE_SCHEME, async (req) => {
    const url = new URL(req.url);
    if (url.hostname !== 'site') return new Response(null, { status: 404 });
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return new Response(null, { status: 404 });
    }
    try {
      if (path.startsWith('/assets/vendor/')) {
        const localVendor = await handleVendor(path, options);
        if (localVendor) return localVendor;
      }
      if (path === assetAssemblyPath && req.method === 'POST') return await assembly(req, url, options);
      if (path.startsWith('/api/')) {
        if (options.offlineMode?.()) {
          // In offline mode, let session checks settle cleanly as signed-out so local export uses the local content-ID band without ApiError.
          if (path === SESSION_PATH && req.method === 'GET') return anonymousSessionResponse();
          if (path === CLIENT_ERROR_PATH && req.method === 'POST') return new Response(null, { status: 204 });
          return offlineResponse(503);
        }
        try {
          return await forward(req, url, options);
        } catch (e) {
          if (path === SESSION_PATH && req.method === 'GET') {
            options.log('site forward', `session offline (${(e as Error).message}); continuing signed out`);
            return anonymousSessionResponse();
          }
          if (path === CLIENT_ERROR_PATH && req.method === 'POST') return new Response(null, { status: 204 });
          throw e;
        }
      }
      if (/^\/(?:assets|data)\//.test(path)) return await stored(req, url, path, options);
    } catch (e) {
      options.log('site forward', `${req.method} ${url.pathname}: ${(e as Error).message}`);
      return path.startsWith('/api/') ? offlineResponse(502) : unavailableResponse(options, path, 502);
    }
    const root = resolve(options.root());
    const page = resolvePage(path);
    let file = resolve(root, '.' + (page ? '/' + page.file : path));
    if (!file.startsWith(root + sep)) return new Response(null, { status: 403 });
    // The single-page fallback: any other address without a file extension is the app's page, whose router shows it (or its 404).
    if (!(await stat(file).catch(() => null))?.isFile()) {
      if (extname(path)) return new Response(null, { status: 404 });
      file = join(root, 'app.html');
    }
    const r = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(r.headers);
    headers.set('Cache-Control', 'no-store');
    return new Response(r.body, { status: r.status, headers });
  });
}
