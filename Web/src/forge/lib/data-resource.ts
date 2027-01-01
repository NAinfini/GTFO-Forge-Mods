import {awaitData} from './await-data.ts';
import {fetchWithRetry} from './fetch-retry.ts';
import {assertForgeJson, freezeParsedJsonInSteps, isRecord} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isRelativeFile} from './posix-path.ts';

export const dataResourceManifestPath = 'data/forge-resources.json';
export const dataResourceManifestVersion = '1.0.0';
export interface DataResourceIdentity {
    bytes: number;
    sha256: string;
}
export interface VerifiedDataResource extends DataResourceIdentity {
    value: unknown;
}
export interface DataResourceManifest {
    format: 'forge.web-resources';
    version: '1.0.0';
    resources: Record<string, DataResourceIdentity>;
    collections: Record<string, DataResourceIdentity & {path: string}>;
    /** Bundle file path to the pinned identity of each member it carries (members may live in collection shards); the bundle's own identity is in the resources list. Absent when there are none. */
    bundles?: Record<string, Record<string, DataResourceIdentity>>;
}
export interface DataResourceCollection {
    format: 'forge.web-resource-collection';
    version: '1.0.0';
    prefix: string;
    resources: Record<string, DataResourceIdentity>;
}
export const dataResourceCollectionPath = (prefix: string) => prefix + '/forge-resources.json';
export const dataResourceBundleFormat = 'forge.web-resource-bundle';
/** `no-pack`: only in the local map workshop, when neither the site nor an offline pack on this computer can give the file. */
type ResourceProblem = 'unavailable' | 'no-pack' | 'identity' | 'format' | 'not-ready';

/** The message is safe to show on a player-facing loading or export screen. */
export class DataResourceError extends Error {
    constructor(
        readonly code: ResourceProblem,
        readonly resource: string,
        cause?: unknown
    ) {
        super(t(code === 'no-pack' ? 'loading.workshopNoPack' : 'loading.dataResourceFailed'), {cause});
        this.name = 'DataResourceError';
    }
}

export function isDataResourcePath(value: string): boolean {
    // 攻略摆放是唯一的二进制数据资源；其余数据资源都是 JSON。
    return /^data\/(?:[A-Za-z0-9_./-]+\.json|level-guides\/props\/[A-Za-z0-9]+\.bin)$/.test(value) && isRelativeFile(value);
}
export function readDataResourceManifest(value: unknown): DataResourceManifest {
    assertForgeJson(value, 'resource list');
    if (
        !isRecord(value) ||
        Object.keys(value).some(key => !['format', 'version', 'resources', 'collections', 'bundles'].includes(key)) ||
        value.format !== 'forge.web-resources' ||
        value.version !== dataResourceManifestVersion ||
        !isRecord(value.resources) ||
        !isRecord(value.collections)
    )
        throw Error('Invalid resource list; regenerate it');
    if (value.bundles !== undefined) {
        if (!isRecord(value.bundles)) throw Error('Invalid resource bundles');
        for (const [name, members] of Object.entries(value.bundles)) {
            if (!isDataResourcePath(name) || !Object.hasOwn(value.resources, name) || !isRecord(members) || !Object.keys(members).length)
                throw Error('Invalid resource bundle');
            for (const [member, row] of Object.entries(members)) {
                if (!isDataResourcePath(member)) throw Error('Invalid resource bundle');
                assertResourceIdentity(row);
            }
        }
    }
    const prefixes = Object.keys(value.collections);
    for (const [prefix, row] of Object.entries(value.collections)) {
        if (
            !prefix.startsWith('data/') ||
            !isDataResourcePath(prefix + '/entry.json') ||
            prefixes.some(other => other !== prefix && prefix.startsWith(other + '/')) ||
            !isRecord(row) ||
            row.path !== dataResourceCollectionPath(prefix)
        )
            throw Error('Invalid resource collection');
        assertResourceIdentity(row, ['path', 'bytes', 'sha256']);
    }
    readResourceIdentities(value.resources, name => name !== dataResourceManifestPath && !prefixes.some(prefix => name.startsWith(prefix + '/')));
    return value as unknown as DataResourceManifest;
}
function assertResourceIdentity(row: unknown, keys: readonly string[] = ['bytes', 'sha256']): void {
    if (
        !isRecord(row) ||
        Object.keys(row).length !== keys.length ||
        Object.keys(row).some(key => !keys.includes(key)) ||
        !Number.isSafeInteger(row.bytes) ||
        (row.bytes as number) < 0 ||
        typeof row.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(row.sha256)
    )
        throw Error('Invalid resource identity');
}
function readResourceIdentities(resources: Record<string, unknown>, accept: (name: string) => boolean): void {
    for (const [name, row] of Object.entries(resources)) {
        if (!isDataResourcePath(name) || !accept(name)) throw Error('Invalid resource path');
        assertResourceIdentity(row);
    }
}
export function readDataResourceCollection(value: unknown, prefix: string): DataResourceCollection {
    assertForgeJson(value, 'resource collection');
    if (
        !isRecord(value) ||
        Object.keys(value).some(key => !['format', 'version', 'prefix', 'resources'].includes(key)) ||
        value.format !== 'forge.web-resource-collection' ||
        value.version !== dataResourceManifestVersion ||
        value.prefix !== prefix ||
        !prefix.startsWith('data/') ||
        !isDataResourcePath(prefix + '/entry.json') ||
        !isRecord(value.resources)
    )
        throw Error('Invalid resource collection; regenerate it');
    readResourceIdentities(value.resources, name => name.startsWith(prefix + '/') && name !== dataResourceCollectionPath(prefix));
    return value as unknown as DataResourceCollection;
}

// /data is served from the same assetsRoot as every other published resource, both in dev and production. The version in the
// query is the content hash the manifest pins, so the server sends these with an immutable cache header; the manifest itself is revalidated.
/** No site and no offline pack: a page that cannot start without the file leaves it to the recovery page, which offers the pack. */
export const isMissingPack = (error: unknown) => error instanceof DataResourceError && error.code === 'no-pack';

async function fetchBytes(path: string, version: string): Promise<Uint8Array<ArrayBuffer>> {
    const response = await fetchWithRetry('/' + path + '?v=' + encodeURIComponent(version), {
        cache: path === dataResourceManifestPath ? 'no-cache' : 'default'
    });
    if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const noPack = isRecord(body) && isRecord(body.error) && body.error.code === 'WORKSHOP_NO_PACK';
        throw new DataResourceError(noPack ? 'no-pack' : 'unavailable', path);
    }
    return new Uint8Array(await response.arrayBuffer());
}
/** Cancelling a page's wait must not cancel a shared request used by another page or export. */
const waitFor = <T>(request: Promise<T>, signal?: AbortSignal): Promise<T> => (signal ? awaitData(request, signal) : request);
export type DataResourceReader = (path: string, version: string) => Promise<Uint8Array<ArrayBuffer>>;
const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', {fatal: true}).decode(bytes);

/** Bytes of documents that are only ever awaited (load/document) the cache keeps; past it the least recently used are dropped. */
const awaitedDocumentBudget = 64 * 1024 * 1024;

/** A browser or a Node asset root owns one immutable cache. Each document is read, parsed and frozen once. Its bytes are not
 *  hashed here: the versioned address names one content, the synchronization uploads every file before the manifest that pins
 *  it, and the publication tool has already checked each document's JSON (Tools/Forge/build-editor-catalogs.ts).
 *  A document that is preloaded or read synchronously (get, defineDataResource) stays for the cache's lifetime; one only ever
 *  awaited is kept by its readers' own parsed copies, so it may be dropped and is fetched again (an immutable address) if asked. */
export function createDataResourceLoader(readBytes: DataResourceReader = fetchBytes) {
    let manifestRequest: Promise<DataResourceManifest> | undefined;
    const collectionRequests = new Map<string, Promise<DataResourceCollection>>();
    const requests = new Map<string, Promise<VerifiedDataResource>>(),
        verified = new Map<string, VerifiedDataResource>();
    const kept = new Set<string>(),
        awaited = new Map<string, number>();
    let awaitedBytes = 0;
    function keep(path: string): void {
        kept.add(path);
        awaitedBytes -= awaited.get(path) ?? 0;
        awaited.delete(path);
    }
    /** Mark an awaited document as just used, then drop the least recently used ones over the budget. */
    function touch(path: string): void {
        const document = verified.get(path);
        if (kept.has(path) || !document) return;
        awaitedBytes -= awaited.get(path) ?? 0;
        awaited.delete(path);
        awaited.set(path, document.bytes);
        awaitedBytes += document.bytes;
        for (const [oldest, bytes] of awaited) {
            if (awaitedBytes <= awaitedDocumentBudget || oldest === path) break;
            awaited.delete(oldest);
            awaitedBytes -= bytes;
            verified.delete(oldest);
            requests.delete(oldest);
        }
    }
    async function readJson(path: string, version: string): Promise<unknown> {
        const bytes = await readBytes(path, version);
        try {
            return await freezeParsedJsonInSteps(JSON.parse(decode(bytes)), path);
        } catch (cause) {
            throw new DataResourceError('format', path, cause);
        }
    }
    function manifest(): Promise<DataResourceManifest> {
        return (manifestRequest ??= readJson(dataResourceManifestPath, dataResourceManifestVersion)
            .then(readDataResourceManifest)
            .catch(cause => {
                manifestRequest = undefined;
                throw cause instanceof DataResourceError ? cause : new DataResourceError('format', dataResourceManifestPath, cause);
            }));
    }
    async function resourceIdentity(path: string): Promise<DataResourceIdentity> {
        const index = await manifest();
        if (Object.hasOwn(index.resources, path)) return index.resources[path]!;
        const prefix = Object.keys(index.collections).find(prefix => path.startsWith(prefix + '/'));
        if (prefix === undefined) throw new DataResourceError('identity', path);
        let request = collectionRequests.get(prefix);
        if (!request) {
            const {path: indexPath, sha256} = index.collections[prefix]!;
            request = readJson(indexPath, sha256)
                .then(value => {
                    try {
                        return readDataResourceCollection(value, prefix);
                    } catch (cause) {
                        throw new DataResourceError('format', indexPath, cause);
                    }
                })
                .catch(cause => {
                    collectionRequests.delete(prefix);
                    throw cause;
                });
            collectionRequests.set(prefix, request);
        }
        const collection = await request;
        if (!Object.hasOwn(collection.resources, path)) throw new DataResourceError('identity', path);
        return collection.resources[path]!;
    }
    /** A bundle carries the JSON value of each member, read and frozen with the bundle; its pins come from the manifest, so members
     *  that live in collection shards need no shard index. */
    function loadBundle(name: string, identity: DataResourceIdentity, pins: Record<string, DataResourceIdentity>): Promise<void> {
        const request = (async () => {
            const bundle = await readJson(name, identity.sha256);
            if (!isRecord(bundle) || bundle.format !== dataResourceBundleFormat || !isRecord(bundle.members)) throw new DataResourceError('format', name);
            for (const [path, pin] of Object.entries(pins)) {
                if (!Object.hasOwn(bundle.members, path)) throw new DataResourceError('identity', name);
                const document = Object.freeze({...pin, value: bundle.members[path]});
                requests.set(path, Promise.resolve(document));
                verified.set(path, document);
                touch(path);
            }
        })();
        for (const path of Object.keys(pins))
            if (!requests.has(path)) {
                const member = request.then(() => verified.get(path)!);
                member.catch(() => undefined /* 失败随 member 返回给读取它的调用方；没人读时不算未处理 */);
                requests.set(path, member);
            }
        return request.catch(cause => {
            for (const path of Object.keys(pins)) if (!verified.has(path)) requests.delete(path);
            throw cause instanceof DataResourceError ? cause : new DataResourceError('format', name, cause);
        });
    }
    /** Fetch every bundle whose members the caller asked for in full and that is not already loaded. */
    async function loadBundles(paths: readonly string[], signal?: AbortSignal): Promise<void> {
        const index = await manifest(),
            wanted = new Set(paths),
            loads: Promise<void>[] = [];
        for (const [name, pins] of Object.entries(index.bundles ?? {})) {
            const members = Object.keys(pins);
            if (members.every(member => wanted.has(member)) && members.some(member => !requests.has(member)))
                loads.push(waitFor(loadBundle(name, index.resources[name]!, pins), signal));
        }
        await Promise.all(loads);
    }
    function loadDocument(path: string, signal?: AbortSignal): Promise<VerifiedDataResource> {
        if (!isDataResourcePath(path)) return Promise.reject(new DataResourceError('identity', path));
        signal?.throwIfAborted();
        let request = requests.get(path);
        if (request) touch(path);
        else {
            request = (async () => {
                const identity = await resourceIdentity(path);
                const document = Object.freeze({...identity, value: await readJson(path, identity.sha256)});
                verified.set(path, document);
                touch(path);
                return document;
            })().catch(cause => {
                requests.delete(path);
                throw cause instanceof DataResourceError ? cause : new DataResourceError('unavailable', path, cause);
            });
            requests.set(path, request);
        }
        return waitFor(request, signal);
    }
    const binaries = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
    /** A binary resource (`.bin`): fetched at its pinned identity like a document, so the URL is content-addressed; it is not parsed. */
    function loadBytes(path: string, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
        if (!isDataResourcePath(path) || !path.endsWith('.bin')) return Promise.reject(new DataResourceError('identity', path));
        signal?.throwIfAborted();
        let request = binaries.get(path);
        if (!request) {
            request = resourceIdentity(path)
                .then(identity => readBytes(path, identity.sha256))
                .catch(cause => {
                    binaries.delete(path);
                    throw cause instanceof DataResourceError ? cause : new DataResourceError('unavailable', path, cause);
                });
            binaries.set(path, request);
        }
        return waitFor(request, signal);
    }
    return {
        load: async (path: string, signal?: AbortSignal) => (await loadDocument(path, signal)).value,
        bytes: loadBytes,
        async has(path: string): Promise<boolean> {
            try {
                await resourceIdentity(path);
                return true;
            } catch (cause) {
                if (cause instanceof DataResourceError && cause.code === 'identity') return false;
                throw cause;
            }
        },
        document: loadDocument,
        async preload(paths: readonly string[], signal?: AbortSignal): Promise<void> {
            if (!paths.length) return;
            paths.forEach(keep);
            await loadBundles(paths, signal);
            await Promise.all(paths.map(path => loadDocument(path, signal)));
        },
        get(path: string): unknown {
            if (!verified.has(path)) throw new DataResourceError('not-ready', path);
            keep(path);
            return verified.get(path)!.value;
        }
    };
}
export type DataResourceLoader = ReturnType<typeof createDataResourceLoader>;
const browserLoader = createDataResourceLoader();
let currentLoader = () => browserLoader;
export function getCurrentDataResourceLoader(): DataResourceLoader {
    return currentLoader();
}
/** Node supplies its async request scope; browser and dedicated workers use their own default cache. */
export function configureDataResourceContext(resolve: () => DataResourceLoader): () => void {
    const previous = currentLoader;
    currentLoader = resolve;
    return () => {
        currentLoader = previous;
    };
}

/** Page/editor loading boundaries fetch their whole input set before synchronous calculations start. */
export async function preloadDataResources(paths: readonly string[], signal?: AbortSignal): Promise<void> {
    await currentLoader().preload(paths, signal);
}
export async function loadDataResource<T>(path: string, read: (value: unknown) => T, signal?: AbortSignal): Promise<T> {
    const value = await currentLoader().load(path, signal);
    try {
        return read(value);
    } catch (cause) {
        throw new DataResourceError('format', path, cause);
    }
}
/** Source locks compare the pinned identity of the very document loaded above. */
export function loadVerifiedDataResource(path: string, signal?: AbortSignal): Promise<VerifiedDataResource> {
    return currentLoader().document(path, signal);
}
/** A typed, synchronous view of already loaded input. It never starts I/O during a render or calculation. */
export function defineDataResource<T>(path: string, read: (value: unknown) => T) {
    const parsed = new WeakMap<DataResourceLoader, {value: T}>();
    const get = (): T => {
        const loader = currentLoader(),
            cached = parsed.get(loader);
        if (cached) return cached.value;
        const raw = loader.get(path);
        try {
            const value = read(raw);
            parsed.set(loader, {value});
            return value;
        } catch (cause) {
            throw new DataResourceError('format', path, cause);
        }
    };
    return {
        get,
        async load(signal?: AbortSignal): Promise<T> {
            await currentLoader().load(path, signal);
            return get();
        }
    };
}
