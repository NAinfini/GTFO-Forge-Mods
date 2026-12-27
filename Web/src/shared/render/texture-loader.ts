import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
import {FileLoader, type CompressedTexture} from 'three';
import {TextureWorkerPool} from './texture-worker-pool.ts';
import {t} from '../i18n/i18n.ts';
export class TextureLoadError extends Error {
    constructor(cause: unknown) {
        super(t('loading.sceneTextureFailed'), {cause});
        this.name = 'TextureLoadError';
    }
}
// The decoder needs Emscripten's Function constructor. A separate worker URL
// keeps that permission out of the document's CSP and cannot access the DOM.
// One decoder serves the page: every loader shares the transcoder download and one worker pool (three warns that each
// KTX2Loader otherwise starts its own). A pool that failed (a crashed or silent worker) is replaced on the next request.
let decoder: {pool: TextureWorkerPool; ready: Promise<void>} | undefined;
const textureSources = new WeakMap<ArrayBuffer, string>();
function sharedDecoder(resource: string, config: TextureLoader['workerConfig']) {
    if (decoder && !decoder.pool.failed) return decoder;
    const pool = new TextureWorkerPool(buffer => textureSources.get(buffer));
    const ready = fetch(resource, {signal: AbortSignal.timeout(30000)})
        .then(response => {
            if (!response.ok) throw Error(`HTTP ${response.status}`);
            return response.arrayBuffer();
        })
        .then(binary =>
            pool.setWorkerCreator(() => {
                const worker = new Worker('/texture-worker.js'),
                    transcoderBinary = binary.slice(0);
                worker.postMessage({type: 'init', config, transcoderBinary}, [transcoderBinary]);
                return worker;
            })
        )
        .catch(error => {
            if (decoder?.pool === pool) decoder = undefined;
            throw new TextureLoadError(new Error('Texture decoder unavailable', {cause: {resource, error}}));
        });
    return (decoder = {pool, ready});
}
export class TextureLoader extends KTX2Loader {
    declare transcoderPath: string;
    declare transcoderPending: Promise<void>;
    private decoded = new Map<string, Promise<CompressedTexture>>();
    /** Bytes already received (from the asset assembly), decoded by `load` instead of fetching the file. */
    private supplied = new Map<string, ArrayBuffer>();
    private lifetime = new AbortController();
    private decoderTask: {resource: string; started: number} | undefined;
    declare workerSourceURL: string;
    declare workerConfig: import('three/addons/loaders/KTX2Loader.js').KTX2LoaderWorkerConfig;
    declare crossOrigin: string;
    declare withCredentials: boolean;
    declare path: string;
    declare resourcePath: string;
    declare manager: import('three').LoadingManager;
    declare requestHeader: {[header: string]: string};

    // A disposed loader belongs to an abandoned viewport: its parses were already cancelled for
    // their owner, so their texture requests get no callback at all. Reporting the cancellation as
    // an error would make GLTFLoader log "Couldn't load texture" for files that are not broken.
    override load(url: string, onLoad: (texture: CompressedTexture) => void, onProgress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void) {
        const live = () => !this.lifetime.signal.aborted;
        if (!live()) return;
        const key = new URL(url, location.href).href;
        let pending = this.decoded.get(key);
        if (!pending) {
            pending = new Promise<CompressedTexture>((resolve, reject) => {
                const bytes = this.supplied.get(key);
                if (bytes) {
                    this.supplied.delete(key);
                    this.setResource(bytes, url);
                    this.parse(bytes, resolve, reject);
                    return;
                }
                const loader = new FileLoader(this.manager).setResponseType('arraybuffer').setWithCredentials(this.withCredentials);
                loader.load(
                    url,
                    bytes => {
                        const buffer = bytes as ArrayBuffer;
                        this.setResource(buffer, url);
                        this.parse(buffer, resolve, reject);
                    },
                    onProgress,
                    reject
                );
            }).catch(error => {
                this.decoded.delete(key);
                throw error;
            });
            this.decoded.set(key, pending);
        }
        // GLTFParser changes sampler, color space, UV transform and userData. Each model
        // gets its own texture settings, while the decoded Source/mipmaps are shared.
        pending
            .then(texture => {
                if (live()) onLoad(texture.clone());
            })
            .catch(error => {
                if (live()) onError?.(error);
            });
    }
    setResource(buffer: ArrayBuffer, url: string) {
        textureSources.set(buffer, new URL(url, location.href).href);
    }
    /** Hand over a received file; the loader owns the bytes (decoding transfers them to a worker). A decoded texture needs none. */
    supply(url: string, bytes: ArrayBuffer) {
        const key = new URL(url, location.href).href;
        if (!this.decoded.has(key)) this.supplied.set(key, bytes);
    }
    /** Whether `load` can decode this file without a request. */
    has(url: string) {
        const key = new URL(url, location.href).href;
        return this.decoded.has(key) || this.supplied.has(key);
    }
    unsupply(url: string) {
        this.supplied.delete(new URL(url, location.href).href);
    }
    /** The shared pool's tasks: every loader's decodes on this page. */
    getPendingTasks() {
        return decoder?.pool.getPendingTasks() ?? [];
    }
    getPendingDecoder() {
        return this.decoderTask && {...this.decoderTask};
    }
    override parse(buffer: ArrayBuffer, onLoad?: (texture: CompressedTexture) => void, onError?: (error: unknown) => void) {
        const fail = (cause: unknown) => {
            const error = new TextureLoadError(cause);
            if (onError) onError(error);
            else throw error;
        };
        try {
            super.parse(buffer, onLoad, fail);
        } catch (error) {
            fail(error);
        }
    }

    init() {
        if (this.lifetime.signal.aborted) return Promise.reject(this.lifetime.signal.reason);
        const resource = this.transcoderPath + 'basis_transcoder.wasm',
            shared = sharedDecoder(resource, this.workerConfig);
        if (this.workerPool !== shared.pool) {
            this.workerPool = shared.pool;
            this.decoderTask = {resource, started: performance.now()};
            this.transcoderPending = shared.ready.finally(() => {
                this.decoderTask = undefined;
            });
        }
        return this.transcoderPending;
    }
    /** Ends this loader only: the shared decoder keeps serving the other loaders, and this one's results are dropped. */
    dispose() {
        this.lifetime.abort();
        for (const pending of this.decoded.values())
            pending.then(
                texture => texture.dispose(),
                () => {}
            );
        this.decoded.clear();
        this.supplied.clear();
        return this;
    }
}
