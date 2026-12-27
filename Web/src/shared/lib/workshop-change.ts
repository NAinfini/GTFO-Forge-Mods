const eventName = 'forge-workshop-saved';
let batchDepth = 0,
    batchPending = false;
function emit() {
    window.dispatchEvent(new Event(eventName));
    if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(eventName);
        channel.postMessage('saved');
        channel.close();
    }
}
export function notifyWorkshopSaved() {
    if (typeof window === 'undefined') return;
    if (batchDepth > 0) {
        batchPending = true;
        return;
    }
    emit();
}
/** One bulk write (a whole-library restore) announces its saves once, when it ends: every subscriber re-reads its stores per event. */
export async function batchWorkshopSaved<T>(work: () => Promise<T>): Promise<T> {
    batchDepth++;
    try {
        return await work();
    } finally {
        batchDepth--;
        if (batchDepth === 0 && batchPending) {
            batchPending = false;
            if (typeof window !== 'undefined') emit();
        }
    }
}
export function onWorkshopSaved(callback: () => void) {
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(eventName) : null;
    if (channel) channel.onmessage = () => callback();
    window.addEventListener(eventName, callback);
    window.addEventListener('focus', callback);
    return () => {
        channel?.close();
        window.removeEventListener(eventName, callback);
        window.removeEventListener('focus', callback);
    };
}
