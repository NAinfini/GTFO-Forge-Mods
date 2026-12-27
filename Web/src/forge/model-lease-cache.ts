import {t as englishErrorText} from '../shared/i18n/i18n.ts';
class ResourceQueueFullError extends Error {
    constructor() {
        super(englishErrorText('authoringMessages.englisherrors.modelQueueFull'));
        this.name = 'ResourceQueueFullError';
    }
}

type Entry<Key, Value> = {
    key: Key;
    refs: number;
    state: 'queued' | 'loading' | 'ready';
    result: {ready: false} | {ready: true; value: Value};
    controller: AbortController;
    promise: Promise<Value>;
    resolve: (value: Value) => void;
    reject: (reason: unknown) => void;
};

const aborted = () => new DOMException('Aborted', 'AbortError');

function deferred<Value>(): Pick<Entry<never, Value>, 'promise' | 'resolve' | 'reject'> {
    let resolve: (value: Value) => void = () => {
        throw Error('Deferred resolver was not initialized');
    };
    let reject: (reason: unknown) => void = () => {
        throw Error('Deferred rejecter was not initialized');
    };
    const promise = new Promise<Value>((accept, fail) => {
        resolve = accept;
        reject = fail;
    });
    return {promise, resolve, reject};
}

// Scene leases protect shared GPU resources. Only unused entries may be evicted;
// cancelled work retains its running slot until the real loader has settled.
export function createLeaseCache<Key, Value>({
    load,
    clone,
    dispose,
    onEvict,
    maxEntries = 16,
    maxConcurrent = 3,
    maxWaiting = 64
}: {
    load: (key: Key, signal: AbortSignal) => Promise<Value>;
    clone: (value: Value) => Value;
    dispose: (value: Value) => void;
    onEvict?: (key: Key) => void;
    maxEntries?: number;
    maxConcurrent?: number;
    maxWaiting?: number;
}) {
    for (const [name, value, minimum] of [
        ['maxEntries', maxEntries, 0],
        ['maxConcurrent', maxConcurrent, 1],
        ['maxWaiting', maxWaiting, 0]
    ] as const) {
        if (!Number.isSafeInteger(value) || value < minimum) throw new RangeError('Invalid ' + name);
    }

    const entries = new Map<Key, Entry<Key, Value>>();
    const waiting: Entry<Key, Value>[] = [];
    let running = 0;

    const remove = (entry: Entry<Key, Value>): void => {
        if (entries.get(entry.key) === entry) {
            entries.delete(entry.key);
            onEvict?.(entry.key);
        }
    };
    const disposeReady = (entry: Entry<Key, Value>): void => {
        if (entry.result.ready) dispose(entry.result.value);
    };
    const trim = (): void => {
        for (const entry of entries.values()) {
            if (entries.size <= maxEntries) break;
            if (!entry.refs && entry.state === 'ready') {
                remove(entry);
                disposeReady(entry);
            }
        }
    };

    const pump = (): void => {
        while (running < maxConcurrent && waiting.length) {
            const entry = waiting.shift();
            if (!entry) break;
            entry.state = 'loading';
            running++;
            Promise.resolve()
                .then(() => load(entry.key, entry.controller.signal))
                .then(value => {
                    if (!entry.refs || entry.controller.signal.aborted) {
                        dispose(value);
                        throw aborted();
                    }
                    entry.result = {ready: true, value};
                    entry.state = 'ready';
                    entry.resolve(value);
                })
                .catch((error: unknown) => {
                    remove(entry);
                    entry.reject(error);
                })
                .finally(() => {
                    running--;
                    pump();
                    trim();
                });
        }
    };

    const createEntry = (key: Key): Entry<Key, Value> => {
        const pending = deferred<Value>();
        return {
            key,
            refs: 0,
            state: 'queued',
            result: {ready: false},
            controller: new AbortController(),
            ...pending
        };
    };

    function acquire(key: Key, signal?: AbortSignal): Promise<{value: Value; release: () => void}> {
        if (signal?.aborted) return Promise.reject(aborted());

        let entry = entries.get(key);
        if (!entry) {
            if (running >= maxConcurrent && waiting.length >= maxWaiting) return Promise.reject(new ResourceQueueFullError());
            entry = createEntry(key);
            entries.set(key, entry);
            waiting.push(entry);
        } else {
            entries.delete(key);
            entries.set(key, entry);
        }

        const lease = entry;
        lease.refs++;
        const result = new Promise<{value: Value; release: () => void}>((resolve, reject) => {
            let released = false;
            const release = (): void => {
                if (released) return;
                released = true;
                signal?.removeEventListener('abort', cancel);
                lease.refs--;
                if (!lease.refs && lease.state !== 'ready') {
                    lease.controller.abort();
                    remove(lease);
                    if (lease.state === 'queued') {
                        const index = waiting.indexOf(lease);
                        if (index >= 0) waiting.splice(index, 1);
                        lease.reject(aborted());
                    }
                }
                trim();
            };
            const cancel = (): void => {
                release();
                reject(aborted());
            };
            signal?.addEventListener('abort', cancel, {once: true});
            lease.promise.then(
                value => {
                    if (released) return;
                    try {
                        resolve({value: clone(value), release});
                    } catch (error) {
                        release();
                        reject(error);
                    }
                },
                error => {
                    release();
                    reject(error);
                }
            );
        });
        pump();
        return result;
    }

    return {
        acquire,
        has: (key: Key) => entries.has(key),
        stats: () => ({
            entries: entries.size,
            running,
            waiting: waiting.length,
            leases: [...entries.values()].reduce((sum, entry) => sum + entry.refs, 0)
        }),
        clear(): void {
            for (const entry of entries.values()) {
                if (!entry.refs && entry.state === 'ready') {
                    remove(entry);
                    disposeReady(entry);
                }
            }
        }
    };
}
