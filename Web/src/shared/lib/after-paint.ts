/** Run `work` once the browser has painted the current frame: an edit shows first, its follow-up work (saving, rebuilding
 *  derived views) runs in the next task. A hidden tab paints no frames, so a short timer stands in. */
export function afterPaint(work: () => void): void {
    let done = false;
    const run = () => {
        if (!done) {
            done = true;
            work();
        }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0));
    setTimeout(run, 250);
}
