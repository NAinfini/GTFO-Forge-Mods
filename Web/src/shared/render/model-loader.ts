import type {Texture, WebGLRenderer} from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {TextureLoader, TextureLoadError} from './texture-loader.ts';
import {MeshoptDecoder} from 'meshoptimizer/decoder';
import {assetsMissingText, fetchPreviewModel, streamPreviewAssets} from '../storage/model-cache.ts';
import {responseError} from '../api/response-error.ts';
import {LoadingManager} from 'three';
import {assetPaths} from '../../forge/asset-paths.ts';
import {applyNativeBarkMaterials} from './native-bark-loader.ts';
import {applyNativeMlsMaterials} from './native-mls-loader.ts';
import type {RenderNode} from './render-types.ts';
import {dispose} from './review-render.ts';
import {SceneLoadProgress, fetchSceneJson, logSceneAssetFailure, SceneAssetLoadError} from './load-progress.ts';
import {loadLowModelCatalog} from './low-model-catalog.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import {t} from '../i18n/i18n.ts';
import {awaitData} from '../../forge/lib/await-data.ts';
import {importedModelPreviewReference, loadImportedGltf} from './imported-model-scene.ts';

/** A Low file's size and textures by site path; a caller that already has its model's row passes it instead of the catalogues. */
export interface PreviewFile {
    bytes: number | null;
    textures: readonly string[];
}
/** Models parsed at once while a stream is still arriving: decoding runs in workers, so a few overlap. */
const PARSE_LIMIT = 3;
// Page-owned pending metadata is shared too; each viewport cancels only its wait.
let previewFiles: Promise<Map<string, PreviewFile>> | undefined;
async function loadPreviewFiles(progress: SceneLoadProgress, signal: AbortSignal) {
    const paths = [`/${assetPaths.catalogs}/low-models.json`, `/${assetPaths.maps}/room-assets.json`];
    const shared = !!previewFiles;
    previewFiles ??= (async () => {
        const files = new Map<string, PreviewFile>();
        const catalogs = await Promise.all([loadLowModelCatalog(undefined, progress), fetchSceneJson(paths[1], undefined, progress)]);
        for (const catalog of catalogs) {
            if (!catalog || typeof catalog !== 'object') continue;
            const record = catalog as {models?: unknown[]; resources?: unknown[]};
            for (const input of Array.isArray(catalog) ? catalog : (record.models ?? [])) {
                if (!input || typeof input !== 'object') continue;
                const row = input as {id?: string; previewBytes?: number; textures?: string[]};
                if (typeof row.id !== 'string') continue;
                const path = '/' + modelFile(row.id),
                    existing = files.get(path);
                files.set(path, {
                    bytes: Number.isSafeInteger(row.previewBytes) && row.previewBytes! >= 0 ? row.previewBytes! : null,
                    textures: row.textures ?? existing?.textures ?? []
                });
            }
            for (const input of record.resources ?? []) {
                if (!input || typeof input !== 'object') continue;
                const row = input as {file?: string; bytes?: number};
                if (typeof row.file === 'string' && Number.isSafeInteger(row.bytes) && row.bytes! >= 0)
                    files.set('/assets/' + row.file, {bytes: row.bytes!, textures: []});
            }
        }
        return files;
    })().catch(error => {
        previewFiles = undefined;
        throw error;
    });
    const files = await awaitData(previewFiles, signal);
    if (shared) for (const path of paths) progress.cached(path);
    return files;
}

const disposeRejectedModel = (gltf: GLTF): void => dispose(gltf.scenes);
// 网格解压放进工作线程，不占主线程（CSP 允许 blob: 工作线程）。The decoder is one module-wide object: its workers are set up once for the page.
let meshDecoderWorkers = false;

export type ModelLoader = ReturnType<typeof modelLoader>;
export function modelLoader(renderer: WebGLRenderer, progress?: SceneLoadProgress) {
    const base = `/${assetPaths.vendor}/addons/libs/`;
    const manager = new LoadingManager(),
        loader = new GLTFLoader(manager);
    const lifetime = new AbortController();
    const loadSignal = (signal?: AbortSignal) => (signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal);
    /** Received Low model files by address (several viewports may prepare the same one); textures go straight to the texture loader. */
    const resources = new Map<string, {bytes: ArrayBuffer; refs: number}>();
    const pendingModels = new Map<number, {resource: string; stage: string; started: number; generation: number | undefined}>();
    let nextLoad = 0;
    const managerReports = new Map<string, {generation: number; progress: SceneLoadProgress | undefined; complete: boolean; ambiguous: boolean}>();
    const external = (url: string) => {
        const value = new URL(url, location.href);
        return (
            value.origin === location.origin &&
            (value.pathname.startsWith('/' + assetPaths.models + '/') || value.pathname.startsWith('/' + assetPaths.textures + '/'))
        );
    };
    manager.setURLModifier(url => {
        const key = new URL(url, location.href).href;
        if (progress && external(url) && !resources.has(key) && !textureLoader.has(key)) {
            // Three reports only a URL, not the parser that requested it. Capture
            // ownership now; an old callback cannot acquire a new generation later.
            const generation = progress.generation,
                previous = managerReports.get(key);
            const ambiguous = !!previous && (previous.ambiguous || (!previous.complete && previous.generation !== generation));
            const owned = !ambiguous && [...pendingModels.values()].every(task => task.generation === generation);
            const report = owned ? progress.operation(lifetime.signal) : undefined;
            managerReports.set(key, {generation, progress: report, complete: false, ambiguous});
            report?.plan(url);
            report?.setPhase(new URL(url, location.href).pathname.endsWith('.ktx2') ? 'textures' : 'models');
        }
        return url;
    });
    if (progress) {
        manager.onError = url => managerReports.get(new URL(url, location.href).href)?.progress?.settle(url, true);
        manager.onProgress = url => {
            const record = managerReports.get(new URL(url, location.href).href),
                report = record?.progress;
            if (record) record.complete = true;
            if (report) {
                const timing = report.getTiming(new URL(url, location.href).href);
                if (timing) report.recordTiming(timing);
                report.settle(url);
            }
        };
    }
    if (!meshDecoderWorkers && typeof Worker === 'function') {
        meshDecoderWorkers = true;
        MeshoptDecoder.useWorkers(Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 4) >> 1)));
    }
    loader.setMeshoptDecoder(MeshoptDecoder);
    const textureLoader = new TextureLoader(manager).setTranscoderPath(base + 'basis/').detectSupport(renderer);
    loader.setKTX2Loader(textureLoader);
    loader.register(parser => ({
        name: 'FORGE_required_textures',
        async afterRoot(gltf) {
            // GLTFLoader turns failed image loads into null textures. Forge must not
            // accept that as a successfully loaded model with its materials removed.
            const sources = parser as typeof parser & {sourceCache: Record<string, Promise<Texture>>};
            try {
                await Promise.all(Object.values(sources.sourceCache));
            } catch (error) {
                disposeRejectedModel(gltf);
                throw error instanceof TextureLoadError ? error : new TextureLoadError(error);
            }
        }
    }));
    // The game draws a mesh decal with a depth offset over the surface it lies on; the preview does the same so it does not z-fight.
    loader.register(() => ({
        name: 'FORGE_mesh_decals',
        async afterRoot(gltf) {
            for (const scene of gltf.scenes)
                scene.traverse((object: RenderNode) => {
                    for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : [])
                        if (material.userData.shader === 'GTFO/MeshDecal')
                            Object.assign(material, {polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1});
                });
        }
    }));
    const getPendingLoads = () => ({
        models: [...pendingModels.values()],
        textures: textureLoader.getPendingTasks(),
        decoder: textureLoader.getPendingDecoder()
    });
    const decodeNativeTexture = (bytes: ArrayBuffer, resource?: string) =>
        new Promise<Texture>((resolve, reject) => {
            if (resource) textureLoader.setResource(bytes, resource);
            textureLoader.parse(bytes, resolve, reject);
        });
    const loadAsync = async (url: string, {signal}: {signal?: AbortSignal} = {}) => {
        signal = loadSignal(signal);
        // A model the player imported lives in the device library, not on the asset server: build it from its own package.
        const imported = importedModelPreviewReference(url);
        if (imported) return loadImportedGltf(imported, signal);
        const operationProgress = progress?.operation(signal);
        signal?.throwIfAborted();
        const generation = operationProgress?.generation;
        const id = nextLoad++,
            task = {resource: new URL(url, location.href).href, stage: 'download', started: performance.now(), generation};
        pendingModels.set(id, task);
        const timer = setTimeout(
            () => console.warn('Scene model is still waiting', {...task, elapsedMs: performance.now() - task.started, pending: getPendingLoads()}),
            30000
        );
        let release: (() => void) | undefined, parsing: Promise<GLTF> | undefined;
        try {
            // The asset assembly publishes only the Low files; every other level is fetched (and counted) directly below.
            if (
                operationProgress &&
                !resources.has(new URL(url, location.href).href) &&
                new URL(url, location.href).pathname.startsWith('/' + assetPaths.models + '/') &&
                new URL(url, location.href).pathname.endsWith('/low.glb')
            )
                release = await prepareAssets([url], signal);
            let bytes = resources.get(new URL(url, location.href).href)?.bytes;
            if (!bytes) {
                const response = await fetchPreviewModel(url, {signal}, operationProgress);
                if (!response.ok) throw await responseError(response);
                bytes = await response.arrayBuffer();
            }
            signal?.throwIfAborted();
            operationProgress?.setPhase('build');
            task.stage = 'model';
            parsing = loader.parseAsync(bytes, new URL('.', new URL(url, location.href)).href);
            const gltf = await awaitData(parsing, signal, disposeRejectedModel);
            operationProgress?.setPhase('build');
            task.stage = 'native-material';
            try {
                signal?.throwIfAborted();
                await applyNativeBarkMaterials(gltf, url, decodeNativeTexture, signal, operationProgress);
                await applyNativeMlsMaterials(gltf, url, decodeNativeTexture, signal, operationProgress);
                signal?.throwIfAborted();
                return gltf;
            } catch (error) {
                disposeRejectedModel(gltf);
                throw error;
            }
        } catch (error) {
            if (!signal?.aborted) {
                const assetId = new URL(url, location.href).pathname.split('/').at(-2) ?? url;
                if (!(error instanceof TextureLoadError) && !(error instanceof SceneAssetLoadError) && ['model', 'native-material'].includes(task.stage))
                    error = new SceneAssetLoadError(assetId, task.stage === 'model' ? 'decode' : 'material', error);
                logSceneAssetFailure(assetId, error);
                if (operationProgress?.generation === generation) {
                    operationProgress?.settle(url, true);
                    operationProgress?.reportFailure(t(error instanceof TextureLoadError ? 'loading.sceneTextureFailed' : 'loading.sceneModelFailed'));
                }
            }
            throw error;
        } finally {
            clearTimeout(timer);
            pendingModels.delete(id);
            // An abandoned parse keeps reading its textures; revoke its inputs only once it settles.
            if (release) {
                if (parsing) void parsing.then(release, release);
                else release();
            }
        }
    };
    /** Plan the files (with each model's textures) for progress and pack sizes; returns the full ordered list and its known sizes. */
    async function planAssets(
        urls: readonly string[],
        signal: AbortSignal,
        operationProgress: SceneLoadProgress | undefined,
        known?: ReadonlyMap<string, PreviewFile>
    ) {
        const sizes = new Map<string, number>();
        if (!operationProgress) return {urls: [...new Set(urls)], sizes};
        const files = known ?? (await loadPreviewFiles(operationProgress, signal));
        signal.throwIfAborted();
        const all = [...new Set(urls.flatMap(url => [url, ...(files.get(new URL(url, location.href).pathname)?.textures ?? []).map(path => '/' + path)]))];
        for (const url of all) {
            const bytes = files.get(new URL(url, location.href).pathname)?.bytes;
            operationProgress.plan(url, bytes);
            if (bytes) sizes.set(new URL(url, location.href).href, bytes);
        }
        operationProgress.setPhase('components');
        return {urls: all, sizes};
    }
    const keep = (url: string, bytes: ArrayBuffer) => {
        if (new URL(url).pathname.endsWith('.ktx2')) {
            textureLoader.supply(url, bytes);
            return;
        }
        const existing = resources.get(url);
        if (existing) existing.refs++;
        else resources.set(url, {bytes, refs: 1});
    };
    /** Received bytes stay until the parse that needs them settles; a texture nothing decoded is dropped too. */
    const releaser = (urls: Iterable<string>) => {
        let released = false;
        const owned = [...urls];
        return () => {
            if (released) return;
            released = true;
            for (const url of owned) {
                if (new URL(url).pathname.endsWith('.ktx2')) {
                    textureLoader.unsupply(url);
                    continue;
                }
                const resource = resources.get(url);
                if (!resource) continue;
                resource.refs--;
                if (resource.refs === 0) resources.delete(url);
            }
        };
    };
    /** Receive a set of published Low files (one assembly request for what the cache lacks) before parsing them. */
    async function prepareAssets(urls: string[], signal?: AbortSignal, known?: ReadonlyMap<string, PreviewFile>) {
        urls = urls.filter(url => !importedModelPreviewReference(url));
        signal = loadSignal(signal);
        const operationProgress = progress?.operation(signal);
        signal.throwIfAborted();
        if (!urls.length) return () => {};
        const plan = await planAssets(urls, signal, operationProgress, known),
            received: string[] = [];
        try {
            await awaitData(
                Promise.all([
                    textureLoader.init(),
                    streamPreviewAssets(
                        plan.urls,
                        (url, bytes) => {
                            keep(url, bytes);
                            received.push(url);
                        },
                        {signal, progress: operationProgress, sizes: plan.sizes}
                    )
                ]),
                signal
            );
        } catch (error) {
            releaser(received)();
            throw error;
        }
        return releaser(received);
    }
    /**
     * A whole scene's Low models in one stream, in the given order (each model followed by its textures): a model is
     * parsed as soon as it and its textures have arrived, while the rest is still downloading, and handed to `onModel`.
     * A model that fails goes to `onError`; the others continue.
     */
    async function streamModels(
        urls: readonly string[],
        {
            signal,
            onModel,
            onError
        }: {signal?: AbortSignal; onModel: (url: string, gltf: GLTF) => Promise<void> | void; onError: (url: string, error: unknown) => void}
    ) {
        signal = loadSignal(signal);
        const operationProgress = progress?.operation(signal);
        signal.throwIfAborted();
        if (!urls.length) return;
        const files = operationProgress ? await loadPreviewFiles(operationProgress, signal) : new Map<string, PreviewFile>();
        const models = urls.map(url => new URL(url, location.href).href),
            waiting = new Map<string, Set<string>>(),
            needs = new Map<string, string[]>(),
            order: string[] = [];
        for (const model of models) {
            const textures = (files.get(new URL(model).pathname)?.textures ?? []).map(path => new URL('/' + path, location.href).href);
            needs.set(model, textures);
            for (const url of [model, ...textures]) {
                if (!waiting.has(url)) {
                    waiting.set(url, new Set());
                    order.push(url);
                }
                waiting.get(url)!.add(model);
            }
        }
        const plan = await planAssets(order, signal, operationProgress),
            arrived = new Set<string>(),
            parsing: Promise<void>[] = [],
            queued = new Set<string>(),
            queue: string[] = [];
        let active = 0;
        const pump = () => {
            while (active < PARSE_LIMIT && queue.length && !signal!.aborted) {
                const model = queue.shift()!;
                active++;
                parsing.push(
                    loadAsync(model, {signal})
                        .then(gltf => onModel(model, gltf))
                        .catch(error => {
                            if (!signal!.aborted) onError(model, error);
                        })
                        .finally(() => {
                            active--;
                            resources.delete(model);
                            for (const url of needs.get(model)!) textureLoader.unsupply(url);
                            pump();
                        })
                );
            }
        };
        const ready = (model: string) => arrived.has(model) && needs.get(model)!.every(url => arrived.has(url));
        await textureLoader.init();
        // 取消时也要等正在解析的收尾、再放掉收到的字节，然后才把取消交出去。
        let cancelled = undefined as {error: unknown} | undefined;
        await streamPreviewAssets(
            plan.urls,
            (url, bytes) => {
                keep(url, bytes);
                arrived.add(url);
                for (const model of waiting.get(url) ?? [])
                    if (!queued.has(model) && ready(model)) {
                        queued.add(model);
                        queue.push(model);
                    }
                pump();
            },
            {signal, progress: operationProgress, sizes: plan.sizes}
        )
            .then(() => {
                // Files the server no longer has leave their models unready; they fail alone, the rest were parsed as they arrived.
                for (const model of models) if (!ready(model)) onError(model, Error(assetsMissingText()));
            })
            .catch(error => {
                // Models whose files did not all arrive fail; those already parsing finish.
                for (const model of models) if (!ready(model)) onError(model, error);
                if (signal!.aborted) cancelled = {error};
            });
        // 取消后 pump 不再取队列，排着的模型不会再解析：不等它们。
        for (;;) {
            const count = parsing.length;
            await Promise.all(parsing);
            if (parsing.length === count && !active && (!queue.length || signal.aborted)) break;
        }
        for (const url of order)
            if (new URL(url).pathname.endsWith('.ktx2')) textureLoader.unsupply(url);
            else resources.delete(url);
        if (cancelled) throw cancelled.error;
    }
    const dispose = () => {
        if (lifetime.signal.aborted) return;
        lifetime.abort();
        textureLoader.dispose();
        resources.clear();
        managerReports.clear();
    };
    return Object.assign(loader, {loadAsync, prepareAssets, streamModels, getPendingLoads, dispose});
}
