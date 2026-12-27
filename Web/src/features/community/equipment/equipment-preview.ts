import type {EquipmentProject, WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import type {BufferGeometry, Material, Object3D, Skeleton, Source, Texture} from 'three';
import {isTexture, type RenderNode} from '../../../shared/render/render-types.ts';
import {awaitData} from '../../../forge/lib/await-data.ts';
import {settled} from '../../../forge/storage/transaction-settle.ts';

/** The published project also supplies the card's numbers. A missing blob means no preview. */
export interface GalleryPreviewResult {
    project?: EquipmentProject;
    catalog?: WorkshopCatalog;
    blob?: Blob;
}

interface GalleryPreviewQueue {
    request(id: string, signal?: AbortSignal): Promise<GalleryPreviewResult>;
    dispose(): void;
}

interface Consumer {
    resolve(value: GalleryPreviewResult): void;
    reject(reason: unknown): void;
    cleanup(): void;
}
interface PreviewRequest {
    id: string;
    controller: AbortController;
    consumers: Set<Consumer>;
    started: boolean;
}

const MAX_WAITING = 64,
    MAX_RESULTS = 24,
    MAX_JOB_MS = 120000;
const aborted = () => new DOMException('Aborted', 'AbortError');

/** One page owns one queue. Request only intersecting cards and abort when they leave the viewport.
 * Downloads and captures are serial; cancellation keeps the slot until its resources are released.
 * The small result cache lives only for this page. Image object URLs belong to the calling card. */
export function createGalleryPreviewQueue(): GalleryPreviewQueue {
    const requests = new Map<string, PreviewRequest>(),
        waiting: PreviewRequest[] = [];
    const results = new Map<string, GalleryPreviewResult>();
    let active: PreviewRequest | undefined,
        catalog: WorkshopCatalog | undefined,
        closed = false;
    // The capture stage lives as long as the queue; it is closed once the job using it has settled.
    const life = new AbortController();
    let stage: ReturnType<typeof openCaptureStage> | undefined,
        running: Promise<unknown> = Promise.resolve();
    const closeStage = () => {
        const closing = stage;
        stage = undefined;
        void running.finally(() =>
            closing?.then(
                open => open.close(),
                () => undefined
            )
        );
    };

    const finish = (request: PreviewRequest, value?: GalleryPreviewResult, error?: unknown) => {
        for (const consumer of request.consumers) {
            consumer.cleanup();
            if (error !== undefined) consumer.reject(error);
            else consumer.resolve(value ?? {});
        }
        request.consumers.clear();
    };
    const load = async (request: PreviewRequest): Promise<GalleryPreviewResult> => {
        const timeout = new AbortController();
        const timer = setTimeout(() => timeout.abort(new DOMException('Preview timed out', 'TimeoutError')), MAX_JOB_MS);
        const signal = AbortSignal.any([request.controller.signal, timeout.signal]);
        let result: GalleryPreviewResult = {};
        try {
            signal.throwIfAborted();
            const [{communityProject}, {loadEquipmentCatalog}, {equipmentProjectSchema, validateState}] = await awaitData(
                Promise.all([
                    import('../../../shared/storage/project-library.ts'),
                    import('../../../shared/storage/document-library.ts'),
                    import('../../../forge/equipment/workshop-data.ts')
                ]),
                signal
            );
            signal.throwIfAborted();
            const [item, loadedCatalog] = await awaitData(
                Promise.all([communityProject(request.id, 'weapon', signal), catalog ?? loadEquipmentCatalog(signal)]),
                signal
            );
            signal.throwIfAborted();
            catalog = loadedCatalog;
            const project = equipmentProjectSchema.parse(item.project);
            if (!validateState(loadedCatalog, project).valid) return result;
            result = {project, catalog: loadedCatalog};
            const opening = (stage ??= openCaptureStage(life.signal));
            let blob: Blob | null;
            try {
                blob = await (await awaitData(opening, signal)).capture(project, loadedCatalog, signal);
            } catch (error) {
                // A stage that failed to open or broke (not a cancelled capture) is replaced for the next card.
                if (!signal.aborted && stage === opening) closeStage();
                throw error;
            }
            signal.throwIfAborted();
            if (blob) result.blob = blob;
        } catch (error) {
            if (request.controller.signal.aborted) throw request.controller.signal.reason ?? aborted();
            // A revoked project, missing model, unavailable WebGL or failed capture is an honest
            // empty image. Keep a validated project available for stats if only rendering failed.
        } finally {
            clearTimeout(timer);
            timeout.abort();
        }
        return result;
    };
    const pump = () => {
        if (closed || active) return;
        const request = waiting.shift();
        if (!request) return;
        if (!request.consumers.size) {
            pump();
            return;
        }
        active = request;
        request.started = true;
        const job = load(request);
        running = settled(job); // 失败由下面的 then 交给请求方
        void job
            .then(
                result => {
                    if (closed || request.controller.signal.aborted || !request.consumers.size) return;
                    results.delete(request.id);
                    results.set(request.id, result);
                    while (results.size > MAX_RESULTS) {
                        const oldest = results.keys().next().value;
                        if (oldest !== undefined) results.delete(oldest);
                    }
                    finish(request, result);
                },
                error => finish(request, undefined, error)
            )
            .finally(() => {
                // A parallel catalog/project fetch may still be pending if its sibling failed.
                request.controller.abort();
                if (requests.get(request.id) === request) requests.delete(request.id);
                active = undefined;
                pump();
            });
    };

    return {
        request(id, signal) {
            if (closed || signal?.aborted) return Promise.reject(aborted());
            const cached = results.get(id);
            if (cached) {
                results.delete(id);
                results.set(id, cached);
                return Promise.resolve(cached);
            }
            let request = requests.get(id);
            if (!request) {
                if (waiting.length >= MAX_WAITING) return Promise.resolve({});
                request = {id, controller: new AbortController(), consumers: new Set(), started: false};
                requests.set(id, request);
                waiting.push(request);
            }
            const pending = request;
            const promise = new Promise<GalleryPreviewResult>((resolve, reject) => {
                const consumer: Consumer = {resolve, reject, cleanup: () => signal?.removeEventListener('abort', cancel)};
                const cancel = () => {
                    consumer.cleanup();
                    pending.consumers.delete(consumer);
                    reject(aborted());
                    if (pending.consumers.size) return;
                    pending.controller.abort();
                    if (requests.get(id) === pending) requests.delete(id);
                    if (!pending.started) {
                        const index = waiting.indexOf(pending);
                        if (index >= 0) waiting.splice(index, 1);
                    }
                };
                pending.consumers.add(consumer);
                signal?.addEventListener('abort', cancel, {once: true});
            });
            pump();
            return promise;
        },
        dispose() {
            if (closed) return;
            closed = true;
            active?.controller.abort();
            for (const request of requests.values()) {
                request.controller.abort();
                finish(request, undefined, aborted());
            }
            requests.clear();
            waiting.length = 0;
            results.clear();
            catalog = undefined;
            life.abort();
            closeStage();
        }
    };
}

/** One WebGL view and one model loader for all of a queue's captures: a card no longer creates and loses a
 * context of its own, and parts shared between works stay decoded in the loader's assembly lease cache (its own limit).
 * No render module or equipment catalog is loaded until a visible card requests a preview. */
async function openCaptureStage(signal: AbortSignal) {
    const [{assemble, disposeAssembly}, {makeView}, {modelLoader}, {captureWorkShot, orbitDirection, WORK_CAPTURE_WIDTH, WORK_CAPTURE_HEIGHT}, {Box3}] =
        await awaitData(
            Promise.all([
                import('../../workshop/workshop-model.ts'),
                import('../../../shared/render/review-render.ts'),
                import('../../../shared/render/model-loader.ts'),
                import('../../../shared/render/work-capture.ts'),
                import('three')
            ]),
            signal
        );
    const view = makeView(WORK_CAPTURE_WIDTH, WORK_CAPTURE_HEIGHT),
        originals = ownedModelResources();
    let loader: ReturnType<typeof modelLoader>;
    try {
        loader = modelLoader(view.renderer);
    } catch (error) {
        view.renderer.dispose();
        view.renderer.forceContextLoss();
        throw error;
    }
    // The assembly lease cache is private to this loader. Track its originals so they can be released
    // when the queue closes, without touching any workshop/detail view's models; evicted ones untrack themselves.
    const load = loader.loadAsync.bind(loader);
    loader.loadAsync = async (url, options) => {
        const model = await load(url, typeof options === 'function' ? undefined : options);
        for (const scene of model.scenes) originals.track(scene);
        return model;
    };
    return {
        /** Reuse the editor's assembly and work-shot path, including authored part and child transforms. */
        async capture(project: EquipmentProject, catalog: WorkshopCatalog, signal: AbortSignal): Promise<Blob | null> {
            let assembly: Awaited<ReturnType<typeof assemble>> | undefined;
            try {
                assembly = await assemble(catalog, project, loader, signal);
                signal.throwIfAborted();
                if (!assembly.ready || assembly.warnings.length || assembly.poseWarnings.length) return null;
                view.scene.add(assembly.group);
                assembly.group.updateMatrixWorld(true);
                const blob = await awaitData(
                    captureWorkShot({
                        ...view,
                        subject: new Box3().setFromObject(assembly.group),
                        direction: orbitDirection(Math.PI / 2, 0.12)
                    }),
                    signal
                );
                signal.throwIfAborted();
                return blob;
            } finally {
                if (assembly) {
                    assembly.group.removeFromParent();
                    disposeAssembly(assembly.group);
                }
            }
        },
        close() {
            loader.dispose();
            originals.dispose();
            view.scene.clear();
            view.renderer.dispose();
            view.renderer.forceContextLoss();
            view.renderer.domElement.remove();
        }
    };
}

/** The assembly cache can evict an original before the screenshot finishes. Dispose events remove
 * those resources from our ownership, so the private loader's remaining cache is released once. */
function ownedModelResources() {
    type Resource = BufferGeometry | Material | Texture;
    const resources = new Map<Resource, () => void>(),
        sources = new Set<Source>(),
        skeletons = new Set<Skeleton>();
    const trackResource = (resource: Resource) => {
        if (resources.has(resource)) return;
        const released = () => {
            resource.removeEventListener('dispose', released);
            resources.delete(resource);
            // The lease cache's disposer closes the image source after disposing its textures.
            if (isTexture(resource)) sources.delete(resource.source);
        };
        resources.set(resource, released);
        resource.addEventListener('dispose', released);
        if (isTexture(resource)) sources.add(resource.source);
    };
    return {
        track(root: Object3D) {
            root.traverse((node: RenderNode) => {
                if (node.geometry) trackResource(node.geometry);
                if (node.skeleton) skeletons.add(node.skeleton);
                for (const material of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) {
                    trackResource(material);
                    for (const value of Object.values(material)) if (isTexture(value)) trackResource(value);
                }
            });
        },
        dispose() {
            const remainingSources = [...sources];
            for (const resource of resources.keys()) resource.dispose();
            for (const source of remainingSources) source.data?.close?.();
            for (const skeleton of skeletons) if (skeleton.boneTexture) skeleton.dispose();
            resources.clear();
            sources.clear();
            skeletons.clear();
        }
    };
}
