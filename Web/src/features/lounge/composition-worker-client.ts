import type {SpriteRuntimeSet} from '../../forge/pixel/sprite-manifest.ts';
import {OutfitComposer, type CompositionRequest, type CompositionReply} from './composition-runtime.ts';

/** Two preparation slots plus a reserved slot for the reader's next visible page. */
export class CompositionQueue {
    private readonly waiting = new Map<string, {priority: number; run: () => Promise<void>}>();
    private running = 0;
    private stopped = false;
    get size() {
        return this.waiting.size + this.running;
    }
    enqueue(key: string, priority: number, run: () => Promise<void>) {
        const queued = this.waiting.get(key);
        if (queued) queued.priority = Math.min(priority, queued.priority);
        else this.waiting.set(key, {priority, run});
        queueMicrotask(() => this.drain());
    }
    promote(key: string, priority: number) {
        const job = this.waiting.get(key);
        if (job) {
            job.priority = Math.min(job.priority, priority);
            this.drain();
        }
    }
    cancel(keep: (key: string) => boolean) {
        const cancelled: string[] = [];
        for (const key of this.waiting.keys())
            if (!keep(key)) {
                this.waiting.delete(key);
                cancelled.push(key);
            }
        return cancelled;
    }
    stop() {
        this.stopped = true;
        this.waiting.clear();
    }
    private drain() {
        if (this.stopped) return;
        while (this.waiting.size) {
            let next: [string, {priority: number; run: () => Promise<void>}] | undefined;
            for (const row of this.waiting) if (!next || row[1].priority < next[1].priority) next = row;
            if (!next || this.running >= (next[1].priority === 0 ? 3 : 2)) return;
            this.waiting.delete(next[0]);
            this.running++;
            void next[1].run().finally(() => {
                this.running--;
                this.drain();
            });
        }
    }
}

/** One total byte budget: LRU across outfits, with visible outfits evicted last. */
export function atlasVictims<T extends {bytes: number}>(
    atlases: ReadonlyMap<string, T>,
    visible: (key: string, value: T) => boolean,
    budget: number
): string[] {
    let bytes = 0;
    for (const atlas of atlases.values()) bytes += atlas.bytes;
    const victims: string[] = [];
    for (const isVisible of [false, true])
        for (const [key, atlas] of atlases) {
            if (bytes <= budget) return victims;
            if (visible(key, atlas) !== isVisible) continue;
            bytes -= atlas.bytes;
            victims.push(key);
        }
    return victims;
}

type Job = {
    request: CompositionRequest;
    resolve: (bitmap: ImageBitmap) => void;
    reject: (error: Error) => void;
    timer?: ReturnType<typeof setTimeout>;
    main?: boolean;
};
/** Keep pending jobs across two worker rebuilds, then use exactly the same composer on the main thread. */
export class CompositionClient {
    private worker: Worker | null = null;
    private main: OutfitComposer | null = null;
    private readonly sets: Record<string, SpriteRuntimeSet> = {};
    private readonly jobs = new Map<number, Job>();
    private nextId = 0;
    private crashes = 0;
    private reported = false;
    private disposed = false;
    private sourceStats = {pages: 0, bytes: 0, decodes: 0, leases: 0};
    constructor(private readonly onFailure: (error: Error) => void) {}
    stats() {
        return this.main?.stats() ?? this.sourceStats;
    }
    compose(request: Omit<CompositionRequest, 'id'>, sets: Record<string, SpriteRuntimeSet>): Promise<ImageBitmap> {
        if (this.disposed) return Promise.reject(Error('Outfit composition client destroyed'));
        const register: Record<string, SpriteRuntimeSet> = {};
        for (const [id, set] of Object.entries(sets))
            if (!this.sets[id]) {
                register[id] = set;
                this.sets[id] = set;
            }
        this.main?.register(register);
        return new Promise((resolve, reject) => {
            const job: Job = {request: {...request, id: ++this.nextId}, resolve, reject};
            this.jobs.set(job.request.id, job);
            if (this.main) this.runMain(job);
            else if (this.worker) {
                try {
                    if (Object.keys(register).length) this.worker.postMessage({register});
                    this.send(job);
                } catch (error) {
                    this.recover(error);
                }
            } else this.start();
        });
    }
    private send(job: Job) {
        job.timer = setTimeout(() => this.recover(Error('Outfit composition worker timed out')), 15000);
        this.worker!.postMessage(job.request);
    }
    private start() {
        try {
            const worker = new Worker(new URL('./composition.worker.ts', import.meta.url), {type: 'module'});
            this.worker = worker;
            worker.onmessage = (event: MessageEvent<CompositionReply>) => {
                const reply = event.data;
                if (worker !== this.worker) {
                    if ('bitmap' in reply) reply.bitmap.close();
                    return;
                }
                const job = this.jobs.get(reply.id);
                if (!job) {
                    if ('bitmap' in reply) reply.bitmap.close();
                    return;
                }
                clearTimeout(job.timer);
                this.jobs.delete(reply.id);
                if ('error' in reply) job.reject(Error(reply.error));
                else {
                    this.sourceStats = reply.sources;
                    job.resolve(reply.bitmap);
                }
            };
            worker.onerror = event => {
                event.preventDefault?.();
                if (worker === this.worker) this.recover(Error(event.message || 'Outfit composition worker failed'));
            };
            worker.onmessageerror = () => {
                if (worker === this.worker) this.recover(Error('Outfit composition worker message failed'));
            };
            worker.postMessage({register: this.sets});
            for (const job of this.jobs.values()) this.send(job);
        } catch (error) {
            this.recover(error);
        }
    }
    private recover(reason: unknown) {
        if (this.disposed) return;
        const error = reason instanceof Error ? reason : Error(String(reason));
        this.worker?.terminate();
        this.worker = null;
        for (const job of this.jobs.values()) clearTimeout(job.timer);
        if (!this.reported) {
            this.reported = true;
            this.onFailure(error);
        }
        if (++this.crashes <= 2) {
            this.start();
            return;
        }
        this.main = new OutfitComposer();
        this.main.register(this.sets);
        for (const job of this.jobs.values()) this.runMain(job);
    }
    private runMain(job: Job) {
        if (job.main) return;
        job.main = true;
        void this.main!.compose(job.request)
            .then(
                bitmap => {
                    if (this.disposed) bitmap.close();
                    else job.resolve(bitmap);
                },
                reason => job.reject(reason instanceof Error ? reason : Error(String(reason)))
            )
            .finally(() => this.jobs.delete(job.request.id));
    }
    destroy() {
        if (this.disposed) return;
        this.disposed = true;
        this.worker?.terminate();
        this.main?.destroy();
        for (const job of this.jobs.values()) {
            clearTimeout(job.timer);
            job.reject(Error('Outfit composition client destroyed'));
        }
        this.jobs.clear();
    }
}
