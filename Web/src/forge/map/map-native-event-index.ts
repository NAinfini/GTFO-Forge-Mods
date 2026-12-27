import type {NativeDataBlock} from './map-native-types.ts';
import type {NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {isRecord} from '../json.ts';
const nativeBlock = (value: JsonValue): value is NativeBlock => isRecord(value);

export type NativeEventEntry = {
    ownerType: string;
    ownerId: number;
    ownerName: string;
    path: (string | number)[];
    kind: 'warden' | 'level';
    source: string;
    collection: string;
    round: number | null;
    event: NativeBlock;
    zoneId?: string;
};

// Only native event-bearing fields are indexed. A scan placement or an object's
// Type member alone is not an event, and two-dimensional rounds retain their path.
export function collectNativeEvents(ownerType: string, ownerId: number, root: NativeDataBlock | NativeBlock): NativeEventEntry[] {
    const entries: NativeEventEntry[] = [];
    const collection = (path: (string | number)[]) => {
        const name = path.join('/');
        if (ownerType === 'LevelLayout') {
            if (/^Zones\/\d+\/EventsOnEnter$/.test(name)) return {kind: 'level' as const, source: 'zone', rounds: false};
            if (
                /^Zones\/\d+\/EventsOn(?:PortalWarp|ApproachDoor|UnlockDoor|OpenDoor|DoorScanStart|DoorScanDone|TerminalDeactivateAlarm|Trigger|BossDeath)$/.test(
                    name
                )
            )
                return {kind: 'warden' as const, source: 'zone', rounds: false};
            if (/^Zones\/\d+\/WorldEventChainedPuzzleDatas\/\d+\/EventsOnScanDone$/.test(name)) return {kind: 'warden' as const, source: 'scan', rounds: false};
            if (/^Zones\/\d+\/(?:TerminalPlacements|SpecificTerminalSpawnDatas)\/\d+\/UniqueCommands\/\d+\/CommandEvents$/.test(name))
                return {kind: 'warden' as const, source: 'terminal', rounds: false};
        }
        if (ownerType === 'WardenObjective') {
            if (/^(?:EventsOnElevatorLand|EventsOnActivate|EventsOnGotoWin|ActivateHSU_Events|ReactorWaves\/\d+\/Events)$/.test(name))
                return {kind: 'warden' as const, source: 'objective', rounds: false};
            if (/^TimedTerminalSequence_EventsOnSequence(?:Start|Done|Fail)$/.test(name)) return {kind: 'warden' as const, source: 'objective', rounds: true};
        }
        if (ownerType === 'Dimension' && /^DimensionData\/EventsOnBossDeath$/.test(name)) return {kind: 'warden' as const, source: 'dimension', rounds: false};
        if (ownerType === 'Dimension' && /^DimensionData\/StaticTerminalPlacements\/\d+\/UniqueCommands\/\d+\/CommandEvents$/.test(name))
            return {kind: 'warden' as const, source: 'terminal', rounds: false};
        return null;
    };
    const zoneAuthorId = (path: (string | number)[]): string | undefined => {
        const index = path[1],
            zones = root.Zones;
        if (typeof index !== 'number' || !Array.isArray(zones) || !isRecord(zones[index])) return undefined;
        return typeof zones[index].authorId === 'string' ? zones[index].authorId : undefined;
    };
    const ownerName = typeof root.name === 'string' ? root.name : String(ownerId);
    const visit = (value: JsonValue, path: (string | number)[]): void => {
        if (!value || typeof value !== 'object') return;
        if (Array.isArray(value)) {
            const spec = collection(path);
            if (spec) {
                const append = (event: JsonValue, index: number, round: number | null = null): void => {
                    if (!nativeBlock(event)) return;
                    entries.push({
                        ownerType,
                        ownerId,
                        ownerName,
                        path: [...path, ...(round === null ? [] : [round]), index],
                        kind: spec.kind,
                        source: spec.source,
                        collection: String(path.at(-1)),
                        round,
                        event,
                        zoneId: ownerType === 'LevelLayout' ? zoneAuthorId(path) : undefined
                    });
                };
                if (spec.rounds)
                    value.forEach((events, round) => {
                        if (Array.isArray(events)) events.forEach((event, index) => append(event, index, round));
                    });
                else value.forEach((event, index) => append(event, index));
                return;
            }
            value.forEach((child, index) => visit(child, [...path, index]));
            return;
        }
        for (const [key, child] of Object.entries(value)) visit(child, [...path, key]);
    };
    visit(root, []);
    return entries;
}
