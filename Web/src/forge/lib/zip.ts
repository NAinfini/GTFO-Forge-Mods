import {writeZip, zipStreamWriter, type ZipFiles, type StoredZipLimits} from './zip-codec.ts';
// The server's only entry to the codec (Tools/Forge/dependency-rules.json server-not-web-zip-codec).
export {compressZipEntry, openStoredZip, readStoredZip, zipDeflateLevel, zipStreamWriter} from './zip-codec.ts';

export type ZipWorkerRequest = {files: ZipFiles; limits: Partial<StoredZipLimits>};
/** The streaming writer's messages; each one is answered, so the caller reads its next entry only after the last one is written. */
export type ZipStreamRequest =
    | {op: 'open'; limits: Partial<StoredZipLimits>}
    | {op: 'add'; name: string; data: string | Uint8Array; stored: boolean}
    | {op: 'finish'};
export type ZipStreamReply = {ok: true; blob?: Blob} | {name: string; message: string};

/** A ZIP written entry by entry (zip-codec's zipStreamWriter). In a page, CRC and compression run in a worker and a whole
 *  added buffer moves there instead of being copied (it is detached here). */
export function openZipWriter(limits: Partial<StoredZipLimits> = {}) {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        const writer = zipStreamWriter(limits);
        return {
            add: async (name: string, data: string | Uint8Array, stored = false) => writer.add(name, data, stored),
            finish: async () => writer.finish(),
            close() {}
        };
    }
    const worker = new Worker(new URL('./zip-worker.ts', import.meta.url), {type: 'module', name: 'forge-zip-stream'});
    let failure: Error | undefined;
    // One message is in flight at a time: each reply answers the request sent before it.
    let queue: Promise<unknown> = Promise.resolve();
    const send = (request: ZipStreamRequest, transfer: Transferable[] = []) => {
        const reply = queue.then(
            () =>
                new Promise<Blob | undefined>((resolve, reject) => {
                    if (failure) {
                        reject(failure);
                        return;
                    }
                    worker.onmessage = ({data}: MessageEvent<ZipStreamReply>) => {
                        if ('ok' in data) resolve(data.blob);
                        else reject((failure = zipWorkerError(data)));
                    };
                    worker.onerror = event => reject((failure = Error(event.message || 'ZIP worker failed')));
                    worker.postMessage(request, transfer);
                })
        );
        queue = reply.catch(() => undefined);
        return reply;
    };
    const opened = send({op: 'open', limits});
    // A failed open reaches the caller through add/finish; a writer closed unused leaves no unhandled rejection.
    opened.catch(() => undefined);
    const whole = (data: string | Uint8Array) =>
        typeof data !== 'string' && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? [data.buffer as ArrayBuffer] : [];
    return {
        add: async (name: string, data: string | Uint8Array, stored = false) => {
            await opened;
            await send({op: 'add', name, data, stored}, whole(data));
        },
        finish: async () => {
            await opened;
            try {
                return (await send({op: 'finish'}))!;
            } finally {
                worker.terminate();
            }
        },
        close() {
            worker.terminate();
        }
    };
}

/** Compression and CRC run off the UI/Node main thread; input buffers remain owned by the caller, except
 *  the ones listed in `transfer`, which move to the worker instead of being copied and are detached here. */
export async function zipBytes(files: ZipFiles, limits: Partial<StoredZipLimits> = {}, transfer: ArrayBuffer[] = []): Promise<Uint8Array<ArrayBuffer>> {
    const scope = globalThis as unknown as {DedicatedWorkerGlobalScope?: {new (...args: never[]): object}};
    if (scope.DedicatedWorkerGlobalScope && globalThis instanceof scope.DedicatedWorkerGlobalScope) {
        return writeZip(files, limits);
    }
    if (typeof window !== 'undefined') {
        return new Promise((resolve, reject) => {
            const worker = new Worker(new URL('./zip-worker.ts', import.meta.url), {type: 'module', name: 'forge-zip-write'});
            const fail = (error: Error) => {
                worker.terminate();
                reject(error);
            };
            worker.onmessage = ({data}: MessageEvent<ZipWorkerReply>) => {
                worker.terminate();
                if ('bytes' in data) resolve(data.bytes);
                else reject(zipWorkerError(data));
            };
            worker.onerror = event => fail(Error(event.message || 'ZIP worker failed'));
            worker.onmessageerror = () => fail(Error('ZIP worker message could not be decoded'));
            try {
                worker.postMessage({files, limits} satisfies ZipWorkerRequest, transfer);
            } catch (error) {
                worker.terminate();
                reject(error);
            }
        });
    }
    // The Node entry uses native TypeScript stripping and no application/test loader or mocks.
    const nodeThreads = 'node:worker_threads';
    const {Worker: NodeWorker} = (await import(/* @vite-ignore */ nodeThreads)) as typeof import('node:worker_threads');
    return new Promise((resolve, reject) => {
        const worker = new NodeWorker(new URL(/* @vite-ignore */ './zip-worker.ts', import.meta.url), {
            execArgv: [],
            workerData: {files, limits} satisfies ZipWorkerRequest,
            transferList: transfer
        });
        let settled = false;
        worker.once('message', (data: ZipWorkerReply) => {
            settled = true;
            void worker.terminate();
            if ('bytes' in data) resolve(data.bytes);
            else reject(zipWorkerError(data));
        });
        worker.once('error', error => {
            settled = true;
            void worker.terminate();
            reject(error);
        });
        worker.once('exit', code => {
            if (!settled) reject(Error('ZIP worker exited before replying: ' + code));
        });
    });
}
export type ZipWorkerReply = {bytes: Uint8Array<ArrayBuffer>} | {name: string; message: string};
function zipWorkerError(reply: {name: string; message: string}): Error {
    const error = reply.name === 'TypeError' ? new TypeError(reply.message) : Error(reply.message);
    error.name = reply.name;
    return error;
}
// The one place archive bytes become a downloadable Blob, so the saved file and the
// hashed bytes are always the same object.
export function zipBlob(bytes: Uint8Array<ArrayBuffer>): Blob {
    return new Blob([bytes], {type: 'application/zip'});
}
