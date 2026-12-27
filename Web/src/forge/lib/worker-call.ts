import {errorMessage} from '../json.ts';
/** Numbered request/reply over one page-lifetime worker. The worker starts on the first call and is replaced after it fails;
 *  a call's signal stops the worker, so pass one only when no other caller shares that worker's work. */
export type WorkerCall<Q> = {request: number; input: Q};
export type WorkerReply<R> = {request: number} & ({ok: true; value: R} | {ok: false; message: string; stack?: string});

export function createWorkerCalls<Q, R>(create: () => Worker, label: string) {
    let worker: Worker | undefined,
        sequence = 0;
    const pending = new Map<number, {resolve: (value: R) => void; reject: (error: unknown) => void}>();
    const stop = (error: unknown) => {
        worker?.terminate();
        worker = undefined;
        for (const call of pending.values()) call.reject(error);
        pending.clear();
    };
    function call(input: Q, signal?: AbortSignal): Promise<R> {
        signal?.throwIfAborted();
        if (!worker) {
            worker = create();
            worker.onmessage = ({data}: MessageEvent<WorkerReply<R>>) => {
                const call = pending.get(data.request);
                if (!call) return;
                pending.delete(data.request);
                if (data.ok) call.resolve(data.value);
                else {
                    const error = new Error(data.message);
                    if (data.stack) error.stack = data.stack;
                    call.reject(error);
                }
            };
            worker.onerror = event => stop(new Error(event.message || label + ' worker failed'));
            worker.onmessageerror = () => stop(new Error(label + ' response could not be read'));
        }
        const request = ++sequence;
        return new Promise<R>((resolve, reject) => {
            const abort = () => stop(signal!.reason);
            signal?.addEventListener('abort', abort, {once: true});
            const clean = () => signal?.removeEventListener('abort', abort);
            pending.set(request, {
                resolve: value => {
                    clean();
                    resolve(value);
                },
                reject: error => {
                    clean();
                    reject(error);
                }
            });
            try {
                worker!.postMessage({request, input} satisfies WorkerCall<Q>);
            } catch (error) {
                pending.delete(request);
                clean();
                reject(error);
            }
        });
    }
    return {call, stop};
}

/** The worker side: requests are answered one at a time, in arrival order. */
export function answerWorkerCalls<Q, R>(handle: (input: Q) => Promise<R>): void {
    const scope = self as unknown as {onmessage: ((event: MessageEvent<WorkerCall<Q>>) => void) | null; postMessage: (reply: WorkerReply<R>) => void};
    let queue = Promise.resolve();
    scope.onmessage = ({data}) => {
        queue = queue.then(async () => {
            try {
                scope.postMessage({request: data.request, ok: true, value: await handle(data.input)});
            } catch (error) {
                scope.postMessage({
                    request: data.request,
                    ok: false,
                    message: errorMessage(error),
                    ...(error instanceof Error && error.stack ? {stack: error.stack} : {})
                });
            }
        });
    };
}
