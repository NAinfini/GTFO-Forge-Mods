import {WorkerPool} from 'three/addons/utils/WorkerPool.js';

export interface TextureTask {
    id: number;
    resource?: string;
    bytes: number;
    worker?: number;
    started?: number;
}
interface PendingTask extends TextureTask {
    reject: (reason: unknown) => void;
    timer?: ReturnType<typeof setTimeout>;
}
class TextureWorkerError extends Error {
    constructor(
        message: string,
        readonly task?: TextureTask,
        cause?: unknown
    ) {
        super(message, {cause});
        this.name = 'TextureWorkerError';
    }
}

/** Three's pool only resolves messages. A dead worker must reject its active and queued work. */
export class TextureWorkerPool extends WorkerPool {
    private nextId = 0;
    private pending = new Map<number, PendingTask>();
    private failure: TextureWorkerError | undefined;
    constructor(private resourceFor: (buffer: ArrayBuffer) => string | undefined) {
        super();
    }
    /** A failed pool rejects every request; its owner replaces it. */
    get failed(): boolean {
        return !!this.failure;
    }
    getPendingTasks(): TextureTask[] {
        return [...this.pending.values()].map(({id, resource, bytes, worker, started}) => ({id, resource, bytes, worker, started}));
    }
    override setWorkerCreator(create: () => Worker): void {
        super.setWorkerCreator(() => {
            const worker = create(),
                workerId = this.workers.length,
                send = worker.postMessage.bind(worker);
            worker.postMessage = ((message: {type?: string; id?: number}, transfer: Transferable[]) => {
                const task = message.id === undefined ? undefined : this.pending.get(message.id);
                if (task) {
                    task.worker = workerId;
                    task.started = performance.now();
                    task.timer = setTimeout(
                        () => this.fail(new TextureWorkerError('Texture worker did not reply within 30 seconds', this.describe(task))),
                        30000
                    );
                }
                try {
                    send(message, transfer);
                } catch (error) {
                    this.fail(new TextureWorkerError('Texture worker request failed', task && this.describe(task), error));
                }
            }) as Worker['postMessage'];
            worker.addEventListener('message', event => {
                const task = this.pending.get(event.data?.id);
                if (task) clearTimeout(task.timer);
            });
            worker.addEventListener('error', event =>
                this.fail(
                    new TextureWorkerError('Texture worker crashed', this.activeTask(workerId), {
                        message: event.message,
                        filename: event.filename,
                        line: event.lineno
                    })
                )
            );
            worker.addEventListener('messageerror', () =>
                this.fail(new TextureWorkerError('Texture worker reply could not be read', this.activeTask(workerId)))
            );
            return worker;
        });
    }
    override postMessage(message: {type: string; buffer: ArrayBuffer}, transfer: Transferable[]): Promise<MessageEvent> {
        if (this.failure) return Promise.reject(this.failure);
        const id = this.nextId++;
        const result = new Promise<MessageEvent>((resolve, reject) => {
            const task: PendingTask = {id, resource: this.resourceFor(message.buffer), bytes: message.buffer.byteLength, reject};
            this.pending.set(id, task);
            super.postMessage({...message, id}, transfer).then(
                event => {
                    if (event.data?.type === 'error') reject(new TextureWorkerError('Texture could not be decoded', this.describe(task), event.data.error));
                    else resolve(event);
                },
                error => {
                    this.fail(new TextureWorkerError('Texture worker could not start', this.describe(task), error));
                }
            );
        });
        return result.finally(() => {
            clearTimeout(this.pending.get(id)?.timer);
            this.pending.delete(id);
        });
    }
    private describe({id, resource, bytes, worker, started}: TextureTask): TextureTask {
        return {id, resource, bytes, worker, started};
    }
    private activeTask(worker: number): TextureTask | undefined {
        const task = [...this.pending.values()].find(task => task.worker === worker);
        return task && this.describe(task);
    }
    private fail(error: TextureWorkerError): void {
        if (this.failure) return;
        this.failure = error;
        for (const task of this.pending.values()) {
            clearTimeout(task.timer);
            task.reject(error);
        }
        this.pending.clear();
        super.dispose();
    }
    override dispose(): void {
        this.fail(new TextureWorkerError('Texture loader disposed'));
    }
}
