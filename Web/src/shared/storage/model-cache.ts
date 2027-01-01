import {responseError} from '../api/response-error.ts';
import {assetPaths} from '../../forge/asset-paths.ts';
import {endpoints} from '../../forge/api-contract.ts';
import {assetAssemblyOffline, AssetStreamIncomplete, readAssetSegments} from '../../forge/asset-assembly.ts';
import {fetchResource} from '../host-ports.ts';
import {desktopHost} from '../desktop-host.ts';
import {awaitData} from '../../forge/lib/await-data.ts';
import {t} from '../i18n/i18n.ts';
import {trackLoadResponse, type SceneLoadProgress} from '../render/load-progress.ts';
import {notify} from '../ui/toast.tsx';
import {serialQueue, settled} from '../../forge/storage/transaction-settle.ts';
const modelCacheName = 'gtfo-forge-models';
/** 缓存上限：1 GiB、浏览器给本站配额的一半、以及配额剩余空间的一半（另加缓存现有大小）三者中最小的；满了先删最早写入的。 */
const modelCacheCeiling = 1024 * 1024 * 1024;
const entryLimit = 32 * 1024 * 1024;
/** 一次请求取回的文件字节上限（服务器上限 96 MiB，留出分段头的余量）。 */
const packBytes = 90 * 1024 * 1024;
/** 收到这么多字节就写一次缓存（一次加锁、一次淘汰扫描）。 */
const storeBytes = 8 * 1024 * 1024;
const modelPath = new RegExp(`^/${assetPaths.models}/([a-zA-Z0-9_-]+)/low\\.glb$`),
    texturePath = new RegExp(`^/${assetPaths.textures}/([a-f0-9]{64})\\.ktx2$`);
/** 服务器拼包接口认得的名字：已发布 Low 模型 `<目录>@<版本>`，贴图 `<sha256>`；其他地址（私有、社区、其他档位）不走拼包。 */
function batchName(address: string): string | null {
    const value = new URL(address, location.href);
    if (value.origin !== location.origin) return null;
    const model = modelPath.exec(value.pathname),
        revision = value.searchParams.get('v');
    if (model && revision && /^[a-f0-9]+$/.test(revision)) return `${model[1]}@${revision}`;
    return texturePath.exec(value.pathname)?.[1] ?? null;
}
type CacheRow = readonly [url: string, bytes: number];
/** 缓存里的一份小索引（地址、字节数，按写入先后）：和条目放在同一个缓存里，只在持有同一把锁时读写，所以写入不必逐条读缓存。 */
const indexUrl = () => new URL('/__model-cache-index__', location.href).href;
/** 本页已核对过索引与缓存一致：之后的写入都经这把锁更新它，不再核对。 */
let indexTrusted = false;
async function scanRows(cache: Cache): Promise<CacheRow[]> {
    const rows = await Promise.all(
        (await cache.keys())
            .filter(key => key.url !== indexUrl())
            .map(async key => {
                const response = await cache.match(key);
                return [key.url, Number(response?.headers.get('x-forge-bytes')) || 0] as CacheRow;
            })
    );
    return rows;
}
/** 索引缺失、损坏，或条目数与缓存对不上（别的版本写过）时才重扫全部条目。 */
async function cacheRows(cache: Cache): Promise<CacheRow[]> {
    try {
        const stored = await cache.match(indexUrl());
        if (stored) {
            const rows = (await stored.json()) as CacheRow[];
            if (
                Array.isArray(rows) &&
                rows.every(row => Array.isArray(row) && typeof row[0] === 'string' && Number.isFinite(row[1])) &&
                (indexTrusted || (await cache.keys()).length === rows.length + 1)
            ) {
                indexTrusted = true;
                return rows;
            }
        }
    } catch {
        /* 索引读不出来：重扫 */
    }
    const rows = await scanRows(cache);
    indexTrusted = true;
    return rows;
}
const putIndex = (cache: Cache, rows: readonly CacheRow[]) => cache.put(indexUrl(), new Response(JSON.stringify(rows)));
/** What the cache may hold: at most half the quota, and beyond what it holds now only half the space still free, so works saved later keep room. */
async function cacheLimit(held: number) {
    try {
        const {quota, usage = 0} = (await navigator.storage?.estimate?.()) ?? {};
        if (quota) return Math.min(modelCacheCeiling, quota / 2, held + Math.max(0, quota - usage) / 2);
    } catch {
        /* 配额读不出来：用固定上限 */
    }
    return modelCacheCeiling;
}
/** Cache Storage keeps only http(s) requests: the local map workshop's pages (forge-app://) have its main process store the files instead. */
const storageAvailable = () => !!globalThis.caches && !!navigator.locks && /^https?:$/.test(location.protocol);
/** 已收到、还没写进缓存的文件（缓存写入时复制了一份，别处同时要它时从这份读）。 */
const pendingAssets = new Map<string, Response>(),
    writes = new Set<Promise<unknown>>();
/** 正在下载的文件：别处同时要同一个文件时等它，不重复下载。等的人在决定等的同一刻登记（waiters），下载方收到字节时就给它留一份；
 *  null 只表示服务器不发布这个文件，失败或取消时拒绝，等的人再自己去要。一个文件落定（收到或服务器说没有）的同一步就从表里删掉，
 *  之后再要它的调用自己下载，不会等到一个已经落定的条目。 */
type Download = {waiters: number; promise: Promise<Blob | null>; resolve: (blob: Blob | null) => void; reject: (error: unknown) => void};
const downloading = new Map<string, Download>();
type CacheEntry = readonly [url: string, response: Response, bytes: number];
/** 字节交给调用方之前必须先调用：同步复制一份等写缓存（解码贴图会把字节转交工作线程，原数组随即不可再读）。 */
function cacheCopy(url: string, bytes: ArrayBuffer): CacheEntry | null {
    if (!storageAvailable() || bytes.byteLength > entryLimit) return null;
    const response = new Response(bytes, {headers: {'x-forge-bytes': String(bytes.byteLength), 'content-length': String(bytes.byteLength)}});
    pendingAssets.set(url, response);
    return [url, response, bytes.byteLength];
}
function storeAssets(entries: readonly CacheEntry[]) {
    if (!entries.length) return;
    const urls = new Set(entries.map(([url]) => url)),
        incoming = entries.reduce((sum, [, , bytes]) => sum + bytes, 0);
    const write = navigator.locks
        .request(modelCacheName, async () => {
            const cache = await caches.open(modelCacheName),
                rows = await cacheRows(cache);
            let used = rows.reduce((sum, row) => sum + row[1], 0);
            const limit = await cacheLimit(used);
            const kept: CacheRow[] = [];
            for (const row of rows) {
                if (urls.has(row[0]) || used + incoming > limit) {
                    await cache.delete(row[0]);
                    used -= row[1];
                } else kept.push(row);
            }
            for (const [url, response, bytes] of entries) {
                await cache.put(url, response.clone());
                kept.push([url, bytes]);
            }
            await putIndex(cache, kept);
        })
        .catch(() => {
            /* Storage failure must not discard resources already received. */
        })
        .finally(() => {
            writes.delete(write);
            for (const [url, response] of entries) if (pendingAssets.get(url) === response) pendingAssets.delete(url);
        });
    writes.add(write);
}
/** 把还没缓存的文件按调用方给的顺序切成每包不超过 packBytes 的几包；不知道大小的算 0，由服务器的 413 兜底再对半分。 */
function packs(addresses: readonly string[], sizes: ReadonlyMap<string, number> | undefined) {
    const result: string[][] = [];
    let group: string[] = [],
        bytes = 0;
    for (const url of addresses) {
        const size = sizes?.get(url) ?? 0;
        if (group.length && (group.length >= 4096 || bytes + size > packBytes)) {
            result.push(group);
            group = [];
            bytes = 0;
        }
        group.push(url);
        bytes += size;
    }
    if (group.length) result.push(group);
    return result;
}
export interface PreviewAssetStream {
    signal?: AbortSignal;
    progress?: SceneLoadProgress;
    sizes?: ReadonlyMap<string, number>;
}
/** The server reads one request body per account and two per network at a time and refuses the rest (`readBody`), and scene loads and thumbnails ask at the same moment.
 * A response starts only after its body was read, so each request goes out once the one before it has answered; the downloads themselves still run side by side. */
const inAssemblyTurn = serialQueue();
/** The last files left out were lacking on this computer while the workshop was offline, not on the server. */
let lackedOffline = false;
export const assetsMissingText = () => t(lackedOffline ? 'review.error.assetsOffline' : 'review.error.assetsMissing');
/**
 * 一组已发布 Low 模型与贴图，按 `urls` 的先后交给 `onAsset`（调用方拿到的字节归它自己）：先读浏览器缓存（地图工坊、房间编辑器、攻略共用），
 * 同一文件正在别处下载就等它，其余的按同一顺序一次请求取回——服务器把它们拼成一个分段流（传输时 Brotli，浏览器自己解压），
 * 这里边收边拆，收完一段就交出一段并写进缓存。
 */
export async function streamPreviewAssets(
    urls: readonly string[],
    onAsset: (url: string, bytes: ArrayBuffer) => void,
    {signal, progress, sizes}: PreviewAssetStream = {}
): Promise<string[]> {
    signal?.throwIfAborted();
    const unavailable: string[] = [];
    const addresses = [...new Set(urls.map(url => new URL(url, location.href).href))];
    if (addresses.some(url => !batchName(url))) throw Error(t('authoringMessages.englisherrors.previewAsset'));
    let cache: Cache | undefined;
    try {
        if (storageAvailable()) cache = await caches.open(modelCacheName);
    } catch {
        /* Network loading works with browser storage disabled. */
    }
    const delivered = new Set<string>();
    const deliver = (url: string, bytes: ArrayBuffer) => {
        if (delivered.has(url) || signal?.aborted) return;
        delivered.add(url);
        onAsset(url, bytes);
    };
    await Promise.all(
        addresses.map(async url => {
            let response: Response | undefined = pendingAssets.get(url)?.clone();
            if (!response)
                try {
                    response = await cache?.match(url);
                } catch {
                    /* 缓存读不了按未命中，改走网络 */
                }
            if (!response) return;
            const bytes = await response.arrayBuffer();
            if (!delivered.has(url)) {
                progress?.cached(url);
                deliver(url, bytes);
            }
        })
    );
    signal?.throwIfAborted();
    const missing = addresses.filter(url => !delivered.has(url));
    progress?.seal();
    // 别处正在下载的文件等它（现在就登记，那边收到时给这里留一份）；那边失败或被取消时回来自己下载。
    const owned: string[] = [],
        shared: [string, Download][] = [];
    for (const url of missing) {
        const entry = downloading.get(url);
        if (!entry) owned.push(url);
        else {
            entry.waiters++;
            shared.push([url, entry]);
        }
    }
    const mine = new Map<string, Download>();
    for (const url of owned) {
        let resolve!: (blob: Blob | null) => void, reject!: (error: unknown) => void;
        const promise = new Promise<Blob | null>((done, fail) => {
            resolve = done;
            reject = fail;
        });
        void settled(promise); // 没人等它时的拒绝不算未处理
        const entry = {waiters: 0, promise, resolve, reject};
        mine.set(url, entry);
        downloading.set(url, entry);
    }
    /** This call's entry for `url` leaves the table (only while it is still this call's: a later owner may have its own). */
    const release = (url: string) => {
        if (downloading.get(url) === mine.get(url)) downloading.delete(url);
    };
    async function receive(batch: readonly string[]): Promise<void> {
        signal?.throwIfAborted();
        const names = batch.map(url => batchName(url)!);
        const raw = await inAssemblyTurn(() =>
            fetchResource(
                endpoints.assetAssembly,
                {
                    method: 'POST',
                    headers: {'content-type': 'application/json'},
                    body: JSON.stringify({assets: names}),
                    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(300000)]) : AbortSignal.timeout(300000),
                    cache: 'no-store'
                },
                {retry: true}
            )
        );
        // The server owns the byte limit; divide only an explicitly oversized batch.
        if (raw.status === 413 && batch.length > 1) {
            await raw.body?.cancel();
            const middle = Math.ceil(batch.length / 2);
            await receive(batch.slice(0, middle));
            await receive(batch.slice(middle));
            return;
        }
        const response = trackLoadResponse(raw, [...batch], progress, {stream: true});
        if (!response.ok || !response.body) throw await responseError(response);
        let store: CacheEntry[] = [],
            stored = 0;
        try {
            await readAssetSegments(
                response.body,
                names,
                (index, bytes) => {
                    const url = batch[index]!,
                        entry = mine.get(url)!,
                        copy = cacheCopy(url, bytes);
                    if (copy) {
                        store.push(copy);
                        stored += copy[2];
                    }
                    if (stored >= storeBytes) {
                        storeAssets(store);
                        store = [];
                        stored = 0;
                    }
                    release(url);
                    // Only the registered waiters read the value; with none there is nothing to copy.
                    entry.resolve(entry.waiters ? new Blob([bytes]) : null);
                    deliver(url, bytes);
                    progress?.settle(url);
                },
                index => {
                    const url = batch[index]!;
                    lackedOffline = response.headers.has(assetAssemblyOffline);
                    unavailable.push(url);
                    release(url);
                    mine.get(url)!.resolve(null);
                    progress?.settle(url, true);
                }
            );
        } catch (error) {
            throw error instanceof AssetStreamIncomplete ? Error(t('review.error.incompleteBatch'), {cause: error}) : error;
        } finally {
            // What arrived before a failure is still stored, so it never waits in the pending list until the page closes.
            storeAssets(store);
        }
    }
    try {
        for (const batch of packs(owned, sizes)) await receive(batch);
    } catch (error) {
        for (const url of owned)
            if (!delivered.has(url)) {
                progress?.settle(url, true);
                mine.get(url)!.reject(error);
            }
        throw error;
    } finally {
        for (const url of owned) release(url);
    }
    const retry: string[] = [];
    await Promise.all(
        shared.map(async ([url, entry]) => {
            try {
                // Only a failed or cancelled download is asked again: asking again for a file still in another call's `downloading`
                // would wait on that same entry, in microtasks only when nothing is cached (the local map workshop), forever.
                const blob = await (signal ? awaitData(entry.promise, signal) : entry.promise);
                if (!blob) {
                    unavailable.push(url);
                    progress?.settle(url, true);
                    return;
                }
                const bytes = await blob.arrayBuffer();
                if (!delivered.has(url)) {
                    progress?.cached(url);
                    deliver(url, bytes);
                }
            } catch {
                signal?.throwIfAborted();
                retry.push(url);
            }
        })
    );
    if (retry.length) unavailable.push(...(await streamPreviewAssets(retry, deliver, {signal, progress, sizes})));
    // The rest of the batch arrived; the files the server no longer has are named once, in one line the reader can act on.
    if (unavailable.length)
        notify(assetsMissingText(), {
            type: 'warning',
            id: 'assets-missing',
            ...(lackedOffline ? {action: {label: t('status.client.getPack'), onClick: () => window.location.assign('/settings#settings-offline')}} : {})
        });
    return unavailable;
}
/** 整组取回后一次交出（敌人工坊这类先要全部字节再核对的调用方）。 */
export async function fetchPreviewAssets(
    urls: readonly string[],
    signal?: AbortSignal,
    progress?: SceneLoadProgress,
    sizes?: ReadonlyMap<string, number>
): Promise<Map<string, ArrayBuffer>> {
    const assets = new Map<string, ArrayBuffer>();
    await streamPreviewAssets(urls, (url, bytes) => assets.set(url, bytes), {signal, progress, sizes});
    return assets;
}
export async function modelCacheUsage() {
    await Promise.all(writes);
    if (!storageAvailable()) return {available: false, bytes: null, count: null};
    return navigator.locks.request(modelCacheName, async () => {
        const rows = await cacheRows(await caches.open(modelCacheName));
        return {available: true, bytes: rows.reduce((sum, row) => sum + row[1], 0), count: rows.length};
    });
}
export async function clearModelCache() {
    if (!storageAvailable()) throw Error('CACHE_UNAVAILABLE');
    await Promise.all(writes);
    await navigator.locks.request(modelCacheName, () => {
        indexTrusted = false;
        return caches.delete(modelCacheName);
    });
}
/** 单个模型也是只有一项的拼包；其他地址（私有、社区、非 Low 档位）要过权限或没有拼包名，直接请求。 */
export async function fetchPreviewModel(url: string, {signal}: RequestInit = {}, progress?: SceneLoadProgress) {
    const address = new URL(url, location.href).href;
    signal?.throwIfAborted();
    if (batchName(address)) {
        const bytes = (await fetchPreviewAssets([address], signal ?? undefined, progress)).get(address);
        if (!bytes) throw Error(t('authoringMessages.englisherrors.modelExpired'));
        return new Response(bytes);
    }
    progress?.plan(address);
    return trackLoadResponse(await fetchResource(address, {signal}, {retry: false}), [address], progress, {stream: true});
}
