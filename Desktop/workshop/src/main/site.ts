// The pages come from a fixed scheme (FORGE-FRAMEWORK §3.7 「页面来源」): forge-app://site/<path> serves the website build (dist/site)
// with the server's page routes and a single-page fallback; /api goes to the online site with the site's cookies (the site session is
// the workshop's sign-in, §3.7 「登录」), /assets and /data too. What the site publishes under a content identity (Low models, textures, the asset assembly's
// files, the data resources the resource list pins) is downloaded once into the store in the data folder (resource-store/resourceStore.ts)
// and read from there afterwards; nothing deletes it on its own (the settings window shows it and clears it). The page's own Cache
// Storage cannot help here: Chromium refuses Cache.put for a forge-app:// request.
import { net, protocol } from 'electron';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ResourceIdentity, ResourceStore } from './resource-store/resourceStore';
import { assetAssemblyMissing, assetAssemblyName, assetAssemblyPath, assetStreamType, readAssetSegments, segmentHeader } from '../../../../Web/src/forge/asset-assembly';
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
  '.ktx2': 'image/ktx2',
  '.bin': 'application/octet-stream',
};

export interface SiteOptions {
  /** The website build folder (dist/site). */
  root: () => string;
  /** The online site, e.g. https://gtfo-forge.ca. */
  site: () => string;
  /** Downloaded resources on disk, by content identity. */
  store: ResourceStore;
  log: (kind: string, detail: unknown) => void;
}

/** The response of the online site, passed on (the body is already decoded, so its encoding headers go). Chromium keeps no cookie for
 *  forge-app://site (not a cookie scheme), so the site's cookies are the window session's own for the online site's address: this
 *  request sends and stores them there (`credentials: 'include'`), the same jar the window uses when the sign-in provider sends it to
 *  the site's callback. The page gets no Set-Cookie it could not keep anyway. */
async function forward(req: Request, url: URL, options: SiteOptions, body?: ArrayBuffer | string): Promise<Response> {
  const headers = new Headers(req.headers);
  headers.delete('origin');
  headers.delete('referer');
  // The pages are the site's own build: a write (and a read that travels as POST, the Low preview's asset assembly) carries the site's
  // origin, which the server requires of its pages beside the session cookie.
  headers.set('origin', new URL(options.site()).origin);
  body ??= req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  if (typeof body === 'string') headers.delete('content-length');
  headers.delete('cookie');
  const r = await net.fetch(new URL(url.pathname + url.search, options.site()).href, { method: req.method, headers, body, redirect: 'manual', credentials: 'include' });
  const out = new Headers(r.headers);
  out.delete('content-encoding');
  out.delete('content-length');
  out.delete('set-cookie');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: out });
}

type Stored = ResourceIdentity & { key: string };
/** The content identity a published address carries and its key in the store; null for an address that can change under its name.
 *  A Low model's `?v=` is its revision (the start of the file's SHA-256), a texture is named by its SHA-256, and a data resource's
 *  `?v=` is the SHA-256 the site's resource list pins (`data/forge-resources.json`). */
function identityOf(path: string, search: URLSearchParams): Stored | null {
  const v = search.get('v');
  const model = /^\/(assets\/models\/[a-zA-Z0-9_-]+\/low\.glb)$/.exec(path);
  if (model && v && /^[a-f0-9]+$/.test(v)) return { key: `${model[1]}@${v}`, sha256: v };
  const texture = /^\/(assets\/textures\/([a-f0-9]{64})\.ktx2)$/.exec(path);
  if (texture) return { key: texture[1]!, sha256: texture[2]! };
  const data = /^\/(data\/[A-Za-z0-9_./-]+)$/.exec(path);
  if (data && !path.includes('..') && v && /^[a-f0-9]{64}$/.test(v)) return { key: `${data[1]}@${v}`, sha256: v };
  return null;
}
/** A name of the asset assembly (`<folder>@<revision>` or a texture's SHA-256) as the address it stands for. */
const assemblyIdentity = (name: string): Stored => {
  const at = name.indexOf('@');
  return at < 0 ? identityOf(`/assets/textures/${name}.ktx2`, new URLSearchParams())! : identityOf(`/assets/models/${name.slice(0, at)}/low.glb`, new URLSearchParams({ v: name.slice(at + 1) }))!;
};

/** A published resource: from the store when it holds it, else downloaded once and stored. */
async function stored(req: Request, url: URL, path: string, options: SiteOptions): Promise<Response> {
  const id = req.method === 'GET' && !req.headers.has('range') ? identityOf(path, url.searchParams) : null;
  if (!id) return forward(req, url, options);
  const held = await options.store.read(id.key, id);
  if (held) return new Response(held, { headers: { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' } });
  const r = await forward(req, url, options);
  if (r.status !== 200) return r;
  const bytes = new Uint8Array(await r.arrayBuffer());
  await options.store.write(id.key, id, bytes);
  return new Response(bytes, { status: 200, headers: r.headers });
}

/** The asset assembly answered from the store: only the names it lacks are asked of the site, and the reply keeps the order the page
 *  asked for, held files and downloaded ones interleaved, each downloaded file stored as soon as it has arrived. A stream that breaks
 *  keeps what was stored, so the page's next request downloads only the rest. */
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
  if (!names) return forward(req, url, options, body);
  const all = names;
  const ids = all.map(assemblyIdentity);
  const held = await Promise.all(ids.map((id) => options.store.read(id.key, id)));
  const missing = all.filter((_, i) => !held[i]);
  const upstream = missing.length ? await forward(req, url, options, JSON.stringify({ assets: missing })) : null;
  if (upstream && (upstream.status !== 200 || !upstream.body)) return upstream;
  // The page can leave before the batch is through (it navigated away): the download stops there, what arrived is stored.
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
        if (upstream?.body)
          await readAssetSegments(
            upstream.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal: left.signal }),
            missing,
            (_, buffer) => {
              const bytes = new Uint8Array(buffer);
              const id = ids[next]!;
              void options.store.write(id.key, id, bytes);
              emit(bytes);
              emitHeld();
            },
            () => {
              emit(null);
              emitHeld();
            },
          );
        if (!left.signal.aborted) controller.close();
      } catch (e) {
        if (left.signal.aborted) return options.log('site store', `page left the asset assembly after ${next} of ${all.length}; the rest downloads when next asked`);
        options.log('site store', `asset assembly broke after ${next} of ${all.length}: ${(e as Error).message}`);
        controller.error(e);
      }
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': assetStreamType } });
}

export function handleSite(options: SiteOptions): void {
  protocol.handle(SITE_SCHEME, async (req) => {
    const url = new URL(req.url);
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return new Response(null, { status: 404 });
    }
    try {
      if (path === assetAssemblyPath && req.method === 'POST') return await assembly(req, url, options);
      if (path.startsWith('/api/')) return await forward(req, url, options);
      if (/^\/(?:assets|data)\//.test(path)) return await stored(req, url, path, options);
    } catch (e) {
      options.log('site forward', `${req.method} ${url.pathname}: ${(e as Error).message}`);
      return new Response(JSON.stringify({ error: { code: 'WORKSHOP_OFFLINE' } }), { status: 502, headers: { 'Content-Type': 'application/json' } });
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
