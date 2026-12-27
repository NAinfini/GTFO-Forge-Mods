/** Long main-thread work runs in slices of at most `sliceMs`, then yields so input and drawing get their turn. */
export function mainThreadBudget(signal?: AbortSignal, sliceMs = 4) {
    let deadline = performance.now() + sliceMs;
    return {
        exhausted: () => performance.now() >= deadline,
        async yield() {
            signal?.throwIfAborted();
            const scheduler = (globalThis as typeof globalThis & {scheduler?: {yield(): Promise<void>}}).scheduler;
            if (scheduler) await scheduler.yield();
            else await new Promise<void>(resolve => setTimeout(resolve, 0));
            signal?.throwIfAborted();
            deadline = performance.now() + sliceMs;
        }
    };
}
