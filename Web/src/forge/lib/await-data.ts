/** Stop waiting for shared work for an abandoned reader, even when the underlying
 * API (dynamic import, browser cache, model parser) has no cancellation support.
 * A late resource may still need releasing; it must never reach an abandoned reader. */
export function awaitData<T>(work: Promise<T>, signal: AbortSignal, releaseLate?: (value: T) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        let abandoned = signal.aborted;
        const abort = () => {
            abandoned = true;
            signal.removeEventListener('abort', abort);
            reject(signal.reason);
        };
        if (abandoned) reject(signal.reason);
        else signal.addEventListener('abort', abort, {once: true});
        work.then(
            value => {
                signal.removeEventListener('abort', abort);
                if (abandoned) releaseLate?.(value);
                else resolve(value);
            },
            error => {
                signal.removeEventListener('abort', abort);
                if (!abandoned) reject(error);
            }
        );
    });
}
/** 等 ms 毫秒；signal 中止时立刻以其原因拒绝。 */
export const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        const abort = () => {
            clearTimeout(timer);
            reject(signal!.reason);
        };
        // A signal reused across many sleeps keeps no listener from a sleep that already ended.
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', abort);
            resolve();
        }, ms);
        signal?.addEventListener('abort', abort, {once: true});
    });
