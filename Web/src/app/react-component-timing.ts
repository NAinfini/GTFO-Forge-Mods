/** React's development component details have already reached tracing and observers.
 * Keeping every copy in the native User Timing buffer makes long editing sessions
 * grow without a bound. Application measurements retain their existing lifetime. */
function releaseReactComponentTimings(entries: readonly PerformanceEntry[]): void {
    const names = new Set<string>();
    for (const entry of entries) {
        if (entry.entryType !== 'measure' || !entry.name.startsWith('\u200b')) continue;
        const detail = (entry as PerformanceMeasure).detail;
        if (detail?.devtools?.track === 'Components ⚛') names.add(entry.name);
    }
    for (const name of names) performance.clearMeasures(name);
}

export function installReactComponentTimingCleanup(): () => void {
    if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes.includes('measure')) return () => {};
    const observer = new PerformanceObserver(list => releaseReactComponentTimings(list.getEntries()));
    observer.observe({type: 'measure', buffered: true});
    return () => observer.disconnect();
}
