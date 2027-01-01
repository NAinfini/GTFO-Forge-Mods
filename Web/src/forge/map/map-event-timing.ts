import {editNativeBlock} from './map-native-document.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';

// 目标事件的 `Trigger` 只在三处起作用：反应堆每一波的 `Events` 和激活 HSU 的 `ActivateHSU_Events` 各按 1–3 挑时机执行，写 0 永远不执行；
// 落地表 `EventsOnElevatorLand` 只执行 0。其余事件表（目标开始、去撤离、门、终端指令、扫描、定时终端）不看这个值。

/** 按 `Trigger` 挑时机的两张表各有哪三个时机。 */
export const eventMoments = {
    ReactorWaves: {warmup: 1, wave: 2, verified: 3},
    ActivateHSU_Events: {changed: 1, inserted: 2, extracted: 3}
} as const;
/** 修不合法的时机时改成哪一个：原版在这张表里用得最多的那个。 */
const usualMoment = {ReactorWaves: eventMoments.ReactorWaves.wave, ActivateHSU_Events: eventMoments.ActivateHSU_Events.extracted} as const;

/** 撤离效果、撤离波次的时机（原版 `eRetrieveExitWaveTrigger`）：0 目标完成时，1 撤离扫描有进展时。它是一个数，不是事件表。 */
const exitTimingFields = ['EventsOnGotoWinTrigger', 'WaveOnGotoWinTrigger'] as const;

export type EventTimingFault =
    /** 时机字段里存的不是 0 或 1（例如误写进了一张事件表）。 */
    | {kind: 'exit'; field: (typeof exitTimingFields)[number]; path: (string | number)[]}
    /** 反应堆或 HSU 的一条事件没有写时机：永远不会执行。 */
    | {kind: 'moment'; path: (string | number)[]}
    /** 落地的一条事件写了时机：会被跳过。 */
    | {kind: 'landing'; path: (string | number)[]};

const momentLess = (event: NativeBlock) => ![1, 2, 3].includes(nativeNumber(event.Trigger) ?? 0);

export function eventTimingFaults(objective: NativeBlock): EventTimingFault[] {
    const moments = (events: NativeBlock['Events'], path: (string | number)[]) =>
        nativeObjects(events).flatMap((event, index) => (momentLess(event) ? [{kind: 'moment' as const, path: [...path, index]}] : []));
    return [
        ...exitTimingFields.flatMap(field =>
            objective[field] === undefined || objective[field] === 0 || objective[field] === 1 ? [] : [{kind: 'exit' as const, field, path: [field]}]
        ),
        ...nativeObjects(objective.EventsOnElevatorLand).flatMap((event, index) =>
            nativeNumber(event.Trigger) ? [{kind: 'landing' as const, path: ['EventsOnElevatorLand', index]}] : []
        ),
        ...nativeObjects(objective.ReactorWaves).flatMap((wave, index) => moments(wave.Events, ['ReactorWaves', index, 'Events'])),
        ...moments(objective.ActivateHSU_Events, ['ActivateHSU_Events'])
    ];
}

/** 把上面查出来的全部改成会执行的样子，返回改了几处：误写进时机字段的事件搬回去撤离表、时机设成撤离扫描有进展时。 */
export function repairEventTimings(objective: NativeBlock): number {
    const faults = eventTimingFaults(objective);
    if (!faults.length) return 0;
    for (const field of exitTimingFields) {
        if (!faults.some(fault => fault.kind === 'exit' && fault.field === field)) continue;
        const misplaced = field === 'EventsOnGotoWinTrigger' ? nativeObjects(objective[field]) : [];
        if (misplaced.length) objective.EventsOnGotoWin = [...nativeObjects(objective.EventsOnGotoWin), ...misplaced];
        objective[field] = misplaced.length ? 1 : 0;
    }
    for (const event of nativeObjects(objective.EventsOnElevatorLand)) if (nativeNumber(event.Trigger)) event.Trigger = 0;
    for (const wave of nativeObjects(objective.ReactorWaves))
        for (const event of nativeObjects(wave.Events)) if (momentLess(event)) event.Trigger = usualMoment.ReactorWaves;
    for (const event of nativeObjects(objective.ActivateHSU_Events)) if (momentLess(event)) event.Trigger = usualMoment.ActivateHSU_Events;
    return faults.length;
}
/** 目标面板的一键改好与 `objective.repairEvents` 共用的写入。 */
export function repairObjectiveEvents(draft: NativeEditingDocument, data: NativeGameData, objectiveId: number): number {
    let repaired = 0;
    editNativeBlock(draft, data, 'WardenObjective', objectiveId, row => {
        repaired = repairEventTimings(row);
    });
    return repaired;
}
