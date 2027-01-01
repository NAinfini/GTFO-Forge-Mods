import {awaitData} from '../../forge/lib/await-data.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {t} from '../i18n/i18n.ts';
import {DataResourceError, getCurrentDataResourceLoader, loadVerifiedDataResource} from '../../forge/lib/data-resource.ts';

export class SceneAssetLoadError extends Error {
    constructor(
        readonly assetId: string,
        readonly reason: 'unavailable' | 'placement' | 'model' | 'decode' | 'material',
        cause?: unknown
    ) {
        super(`Scene asset ${assetId}: ${reason}`, {cause});
        this.name = 'SceneAssetLoadError';
    }
}
const loggedFailures = new WeakSet<object>();
export function logSceneAssetFailure(assetId: string, error: unknown): void {
    const identity = error instanceof SceneAssetLoadError && error.cause instanceof Error ? error.cause : error;
    if (identity && typeof identity === 'object') {
        if (loggedFailures.has(identity)) return;
        loggedFailures.add(identity);
    }
    console.error('Scene component load failed', {assetId, error});
}
/** 给作者看的一句原因；资源编号和原始错误只进日志（`logSceneAssetFailure`）。 */
export function sceneAssetFailureReason(error: unknown): string {
    const cause = error instanceof SceneAssetLoadError ? error.cause : error;
    const keys = {unavailable: 'sceneModelUnavailable', placement: 'scenePlacementFailed', decode: 'sceneDecodeFailed', material: 'sceneMaterialFailed'};
    return error instanceof SceneAssetLoadError && error.reason !== 'model'
        ? t('loading.' + keys[error.reason])
        : cause instanceof Error && cause.name === 'TextureLoadError'
          ? t('loading.sceneTextureFailed')
          : cause instanceof Error && 'status' in cause
            ? t('loading.sceneRequestFailed', {status: cause.status})
            : t('loading.sceneModelFailed');
}
export function reportSceneAssetFailure(progress: SceneLoadProgress | undefined, name: string, assetId: string, error: unknown): string {
    logSceneAssetFailure(assetId, error);
    const message = t('loading.sceneComponentFailed', {name, reason: sceneAssetFailureReason(error)});
    progress?.reportFailure(message);
    return message;
}

export type LoadPhase = 'catalog' | 'rooms' | 'components' | 'models' | 'textures' | 'build' | 'ready';
export interface LoadSnapshot {
    active: boolean;
    finished: boolean;
    phase: LoadPhase;
    completed: number;
    total: number;
    failed: number;
    downloadedBytes: number;
    totalBytes: number | null;
    percentage: number | null;
    errors: readonly string[];
}
interface Resource {
    settled: boolean;
    failed: boolean;
    cached: boolean;
    bytes: number | null;
    transfer?: number;
}
interface Transfer {
    downloaded: number;
    total: number | null;
}
interface ResourceTiming extends PerformanceResourceTiming {
    deliveryType?: string;
}
const address = (url: string) => new URL(url, location.href).href;
const validBytes = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** One operation per viewport. Resources are unique URLs; scene counts are actual attached parts. */
export class SceneLoadProgress {
    private resources = new Map<string, Resource>();
    private transfers: Transfer[] = [];
    private scenes = new Map<string, {total: number; completed: number; failed: number}>();
    private listeners = createListeners();
    private sealed = false;
    private phase: LoadPhase = 'catalog';
    private active = false;
    private finished = false;
    generation = 0;
    private frame: number | undefined;
    private timingObserver: PerformanceObserver | undefined;
    private timings = new Map<string, ResourceTiming>();
    private errors = new Set<string>();
    private snapshot: LoadSnapshot = {
        active: false,
        finished: false,
        phase: 'catalog',
        completed: 0,
        total: 0,
        failed: 0,
        downloadedBytes: 0,
        totalBytes: null,
        percentage: null,
        errors: []
    };
    subscribe = this.listeners.subscribe;
    getSnapshot = () => this.snapshot;
    /** Operation decisions cannot wait for the animation-frame snapshot delivered to React. */
    isActive = () => this.active;
    getTiming = (url: string) => this.timings.get(url);
    /** Async resources receive a reporter owned by this operation. In particular,
     * cache/assembly APIs may finish after abort; they cannot add failures or bytes
     * to a later scene, even when that scene reuses the same viewport and URLs. */
    operation(signal?: AbortSignal, parent?: () => boolean): SceneLoadProgress {
        const generation = this.generation;
        const current = () => generation === this.generation && !signal?.aborted && (parent?.() ?? true);
        const mutations = new Set<keyof SceneLoadProgress>([
            'begin',
            'setPhase',
            'reportFailure',
            'plan',
            'cached',
            'settle',
            'startTransfer',
            'transfer',
            'scene',
            'seal',
            'finish',
            'cancel',
            'recordTiming'
        ]);
        return new Proxy(this, {
            get: (target, key) => {
                if (key === 'operation') return (childSignal?: AbortSignal) => target.operation(childSignal, current);
                const value = Reflect.get(target, key, target);
                if (typeof value !== 'function') return value;
                return (...args: unknown[]) => {
                    if (mutations.has(key as keyof SceneLoadProgress) && !current()) return key === 'startTransfer' ? -1 : undefined;
                    return value.apply(target, args);
                };
            }
        });
    }
    begin() {
        this.timingObserver?.disconnect();
        this.timings.clear();
        if (typeof PerformanceObserver === 'function') {
            this.timingObserver = new PerformanceObserver(list => {
                for (const entry of list.getEntries()) {
                    this.timings.set(entry.name, entry as ResourceTiming);
                    const resource = this.resources.get(entry.name);
                    if (resource && !resource.cached && resource.transfer === undefined && new URL(entry.name).pathname.startsWith('/assets/'))
                        this.recordTiming(entry as ResourceTiming);
                }
            });
            this.timingObserver.observe({type: 'resource'});
        }
        this.resources.clear();
        this.transfers = [];
        this.scenes.clear();
        this.errors.clear();
        this.sealed = false;
        this.generation++;
        this.active = true;
        this.finished = false;
        this.phase = 'catalog';
        this.publish();
    }
    setPhase(phase: LoadPhase) {
        if (this.phase === phase) return;
        this.phase = phase;
        this.publish();
    }
    reportFailure(message: string) {
        this.errors.add(message);
        this.publish();
    }
    plan(url: string, bytes?: number | null) {
        const key = address(url),
            existing = this.resources.get(key);
        if (!existing) this.resources.set(key, {settled: false, failed: false, cached: false, bytes: validBytes(bytes) ? bytes : null});
        else if (validBytes(bytes)) existing.bytes = bytes;
        this.publish();
    }
    cached(url: string) {
        this.plan(url);
        const resource = this.resources.get(address(url))!;
        resource.settled = true;
        resource.failed = false;
        resource.cached = true;
        this.publish();
    }
    settle(url: string, failed = false) {
        this.plan(url);
        const resource = this.resources.get(address(url))!;
        resource.settled = true;
        resource.failed = resource.failed || failed;
        this.publish();
    }
    startTransfer(urls: readonly string[], total?: number | null) {
        for (const url of urls) this.plan(url);
        const resources = urls.map(url => this.resources.get(address(url))!);
        const bytes = validBytes(total)
            ? total
            : resources.every(resource => resource.bytes !== null)
              ? resources.reduce((sum, resource) => sum + resource.bytes!, 0)
              : null;
        const index = this.transfers.push({downloaded: 0, total: bytes}) - 1;
        for (const resource of resources) {
            resource.cached = false;
            resource.transfer = index;
        }
        this.publish();
        return index;
    }
    transfer(index: number, downloaded: number, total?: number | null) {
        const value = this.transfers[index];
        if (!value) return;
        value.downloaded = downloaded;
        if (validBytes(total)) value.total = total;
        this.publish();
    }
    scene(total: number, completed: number, failed: number, key = 'scene') {
        const previous = this.scenes.get(key);
        if (previous?.total === total && previous.completed === completed && previous.failed === failed) return;
        this.scenes.set(key, {total, completed, failed});
        this.publish();
    }
    seal() {
        this.sealed = true;
        this.publish();
    }
    finish(failed = false) {
        this.timingObserver?.disconnect();
        if (failed) {
            for (const resource of this.resources.values())
                if (!resource.settled) {
                    resource.settled = true;
                    resource.failed = true;
                }
            for (const scene of this.scenes.values()) {
                scene.failed += scene.total - scene.completed;
                scene.completed = scene.total;
            }
        }
        this.active = false;
        this.finished = true;
        this.sealed = true;
        this.phase = 'ready';
        this.publish();
    }
    cancel() {
        this.timingObserver?.disconnect();
        this.timings.clear();
        this.generation++;
        this.active = false;
        this.finished = false;
        this.publish();
    }
    /** Details requested by the existing authoring store use the same browser transfer evidence. */
    recordTiming(entry: ResourceTiming, url = entry.name) {
        const resource = this.resources.get(address(url));
        if (resource?.cached || resource?.transfer !== undefined) return;
        this.plan(url);
        if (entry.deliveryType === 'cache' || (entry.transferSize === 0 && entry.encodedBodySize > 0)) this.cached(url);
        else {
            const index = this.startTransfer([url], entry.encodedBodySize || null);
            this.transfer(index, entry.encodedBodySize);
            this.settle(url, entry.responseStatus >= 400);
        }
    }
    private publish() {
        // Body streams can deliver thousands of chunks; React receives at most one update per frame.
        if (this.frame !== undefined) return;
        if (typeof requestAnimationFrame === 'function')
            this.frame = requestAnimationFrame(() => {
                this.frame = undefined;
                this.flush();
            });
        else this.flush();
    }
    private flush() {
        let total = 0,
            completed = 0,
            failed = 0,
            totalBytes: number | null = 0;
        for (const resource of this.resources.values()) {
            total++;
            if (resource.settled) completed++;
            if (resource.failed) failed++;
            if (!resource.cached && resource.transfer === undefined) {
                if (resource.bytes === null) totalBytes = null;
                else if (totalBytes !== null) totalBytes += resource.bytes;
            }
        }
        for (const scene of this.scenes.values()) {
            total += scene.total;
            completed += scene.completed;
            failed += scene.failed;
        }
        for (const transfer of this.transfers) {
            if (transfer.total === null) totalBytes = null;
            else if (totalBytes !== null) totalBytes += transfer.total;
        }
        if (!this.sealed) totalBytes = null;
        this.snapshot = {
            active: this.active,
            finished: this.finished,
            phase: this.phase,
            total,
            completed,
            failed,
            totalBytes,
            errors: [...this.errors],
            downloadedBytes: this.transfers.reduce((sum, transfer) => sum + transfer.downloaded, 0),
            // Attached components do not prove the viewport has drawn its first
            // frame: entry placement and GPU submission still belong to this load.
            percentage:
                this.sealed && totalBytes !== null
                    ? Math.min(this.active ? 99 : 100, total ? Math.floor((completed / total) * 100) : this.finished ? 100 : 0)
                    : null
        };
        this.listeners.emit();
    }
}

/** Identity bodies (including the asset assembly) are counted as they arrive. Compressed
 * fetch bodies are decoded by the browser: only encodedBodySize/Content-Length is valid. */
export function trackLoadResponse(
    response: Response,
    urls: readonly string[],
    progress: SceneLoadProgress | undefined,
    {stream = false}: {stream?: boolean} = {}
) {
    if (!progress) return response;
    const generation = progress.generation;
    const length = response.headers.get('content-length'),
        expected = length === null ? null : Number(length);
    const index = progress.startTransfer(urls, expected),
        compressed = !!response.headers.get('content-encoding');
    let received = 0;
    const finish = async () => {
        // ResourceTiming's global buffer may already be full of application modules.
        // Let the operation's live observer receive the body-complete timing record.
        if (typeof PerformanceObserver === 'function') await new Promise(resolve => setTimeout(resolve, 0));
        if (generation !== progress.generation) return;
        const timing = progress.getTiming(response.url);
        const cached = timing?.deliveryType === 'cache' || (timing?.transferSize === 0 && timing.encodedBodySize > 0);
        const encoded = cached ? 0 : timing?.encodedBodySize || (!compressed ? received : validBytes(expected) ? expected : 0);
        progress.transfer(index, encoded, cached ? 0 : timing?.encodedBodySize || (!compressed ? received : expected));
        for (const url of urls) {
            if (cached) progress.cached(url);
            else progress.settle(url, !response.ok);
        }
    };
    if (!response.body) {
        progress.transfer(index, 0, expected);
        for (const url of urls) progress.settle(url, !response.ok);
        return response;
    }
    const reader = response.body.getReader();
    return new Response(
        new ReadableStream<Uint8Array>({
            async pull(controller) {
                try {
                    const {done, value} = await reader.read();
                    if (done) {
                        await finish();
                        controller.close();
                        return;
                    }
                    received += value.byteLength;
                    // no-store assembly responses cannot be HTTP-cache hits.
                    if (stream && !compressed && generation === progress.generation) progress.transfer(index, received);
                    controller.enqueue(value);
                } catch (error) {
                    if (generation === progress.generation) for (const url of urls) progress.settle(url, true);
                    controller.error(error);
                }
            },
            cancel(reason) {
                return reader.cancel(reason);
            }
        }),
        {status: response.status, statusText: response.statusText, headers: response.headers}
    );
}

export async function fetchSceneJson(url: string, signal?: AbortSignal, progress?: SceneLoadProgress): Promise<unknown> {
    const operation = progress?.operation(signal);
    operation?.plan(url);
    try {
        const path = url.startsWith('/') ? url.slice(1) : url;
        let cached = false;
        try {
            getCurrentDataResourceLoader().get(path);
            cached = true;
        } catch (error) {
            if (!(error instanceof DataResourceError) || error.code !== 'not-ready') throw error;
        }
        const document = await loadVerifiedDataResource(path, signal);
        operation?.plan(url, document.bytes);
        if (cached) operation?.cached(url);
        else if (operation) {
            const requestUrl = new URL('/' + path + '?v=' + document.sha256, location.href).href;
            const timings = performance.getEntriesByName(requestUrl, 'resource'),
                timing = timings[timings.length - 1];
            if (timing) operation.recordTiming(timing as PerformanceResourceTiming, url);
            operation.settle(url);
        }
        return document.value;
    } catch (error) {
        operation?.settle(url, true);
        throw error;
    }
}

/** A binary scene input at its pinned identity (`.bin` data resource): content-addressed URL, verified bytes. */
export async function fetchSceneBytes(url: string, signal: AbortSignal | undefined, progress: SceneLoadProgress): Promise<Uint8Array<ArrayBuffer>> {
    const operation = progress.operation(signal);
    operation.plan(url);
    try {
        const bytes = await getCurrentDataResourceLoader().bytes(url.startsWith('/') ? url.slice(1) : url, signal);
        operation.plan(url, bytes.byteLength);
        operation.settle(url);
        return bytes;
    } catch (error) {
        operation.settle(url, true);
        throw error;
    }
}

export async function trackRoomDetails<T>(progress: SceneLoadProgress, read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    progress.setPhase('rooms');
    signal?.throwIfAborted();
    const generation = progress.generation,
        start = performance.now();
    const record = (entry: PerformanceEntry) => {
        if (
            generation === progress.generation &&
            !signal?.aborted &&
            entry.entryType === 'resource' &&
            entry.startTime >= start &&
            /\/data\/maps\/(?:rooms\/[^/]+\.json|rooms\.json)(?:\?|$)/.test(entry.name)
        )
            progress.recordTiming(entry as PerformanceResourceTiming);
    };
    const observer = new PerformanceObserver(list => list.getEntries().forEach(record));
    observer.observe({type: 'resource'});
    try {
        const pending = read();
        return await (signal ? awaitData(pending, signal) : pending);
    } finally {
        observer.takeRecords().forEach(record);
        observer.disconnect();
        performance.getEntriesByType('resource').forEach(record);
    }
}
