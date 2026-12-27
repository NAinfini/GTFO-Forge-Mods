export interface ReloadTrigger {
    Type: number;
    TriggerTime: number;
}

export function weaponTimeline(clip: number, delay: number, reload: number, mode: string, charge: number, cooldown: number, burstCount = 0, burstDelay = 0) {
    const recovery = charge > 0 ? cooldown : 0;
    const gate = mode === 'Auto' ? delay : Math.max(delay, recovery);
    const burstGate = Math.max(delay, burstDelay, recovery);
    const within = (n: number) =>
        mode === 'Semi'
            ? (n - 1) * (charge + gate)
            : (n - 1) * delay + (mode === 'Burst' ? Math.floor((n - 1) / burstCount) * (charge + burstGate - delay) : 0);
    const cycle = within(clip) + Math.max(reload, gate, mode === 'Burst' && clip % burstCount === 0 ? burstDelay : 0) + charge;
    const interval = mode === 'Semi' ? charge + gate : mode === 'Burst' ? ((burstCount - 1) * delay + charge + burstGate) / burstCount : delay;
    return {
        cycle,
        interval,
        shot: (shots: number) => {
            const reloads = Math.floor((shots - 1) / clip);
            return {reloads, ttk: charge + reloads * cycle + within(shots - reloads * clip)};
        }
    };
}

/** Sequence times scale against the final array entry, not the latest trigger. */
export function reloadSequenceTimes(defaultReload: number, sequence?: ReloadTrigger[]): {fill: number; full: number} {
    if (!Number.isFinite(defaultReload) || defaultReload < 0) throw new RangeError('Invalid default reload time');
    if (sequence !== undefined && !Array.isArray(sequence)) throw new TypeError('Invalid reload sequence');
    let maximum = 0,
        fillTrigger: number | undefined;
    for (const trigger of sequence || []) {
        if (!trigger || !Number.isInteger(trigger.Type) || trigger.Type < 0 || !Number.isFinite(trigger.TriggerTime) || trigger.TriggerTime < 0)
            throw new RangeError('Invalid reload trigger');
        maximum = Math.max(maximum, trigger.TriggerTime);
        if (fillTrigger === undefined && trigger.Type === 6) fillTrigger = maximum;
    }
    const last = sequence?.at(-1)?.TriggerTime;
    if (!last) return {fill: defaultReload, full: defaultReload};
    const full = (maximum / last) * defaultReload,
        fill = ((fillTrigger ?? maximum) / last) * defaultReload;
    if (!Number.isFinite(fill) || !Number.isFinite(full)) throw new RangeError('Reload sequence time exceeds numeric limits');
    return {fill, full};
}
