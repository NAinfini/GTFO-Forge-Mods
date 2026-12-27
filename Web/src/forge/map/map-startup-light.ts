import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {NativeDataBlock} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';

/** 开局灯光：主目标落地时的事件（`EventsOnElevatorLand`）里有没有一条立即开灯或关灯（原版事件 4 开、3 关）。开局面板与 `level.setStartup` 共用。 */
export type StartupLightState = 'default' | 'on' | 'off';
export const startupLightStates: readonly StartupLightState[] = ['default', 'on', 'off'];

const immediate = (event: NativeBlock): boolean =>
    (nativeNumber(event.Trigger) ?? 0) === 0 &&
    (nativeNumber(event.Delay) ?? 0) === 0 &&
    (nativeNumber(nativeObject(event.Condition)?.ConditionIndex) ?? -1) < 0;

export function startupLight(objective: NativeDataBlock): StartupLightState {
    const event = [...nativeObjects(objective.EventsOnElevatorLand)].reverse().find(row => immediate(row) && [3, 4].includes(nativeNumber(row.Type) ?? -1));
    return event ? (event.Type === 4 ? 'on' : 'off') : 'default';
}
export function setStartupLight(objective: NativeDataBlock, state: StartupLightState): void {
    const events = nativeObjects(objective.EventsOnElevatorLand);
    objective.EventsOnElevatorLand = events;
    const rows = events.map((event, index) => ({event, index})).filter(({event}) => immediate(event) && [3, 4].includes(nativeNumber(event.Type) ?? -1));
    if (state === 'default') {
        for (const {index} of rows.reverse()) events.splice(index, 1);
        return;
    }
    const keep = rows.at(-1);
    for (const {index} of rows.slice(0, -1).reverse()) events.splice(index, 1);
    if (keep) keep.event.Type = state === 'on' ? 4 : 3;
    else
        events.push({
            authorId: 'startup:global-lights',
            Type: state === 'on' ? 4 : 3,
            Condition: {ConditionIndex: -1, IsTrue: false},
            Trigger: 0,
            Layer: 0,
            DimensionIndex: 0,
            LocalIndex: 0,
            Delay: 0,
            Duration: 0
        });
}
