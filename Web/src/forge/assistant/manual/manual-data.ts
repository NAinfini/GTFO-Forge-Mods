import {officialEnemyName} from '../../map/map-enemy-candidates.ts';
import {doorScanMode} from '../../map/map-native-door.ts';
import {nativeScanFacts} from '../../map/map-scan-preview.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from '../../map/map-native-values.ts';
import type {NativeDataBlock, NativeGameData} from '../../map/map-native-types.ts';
import type {NativeBlock} from '../../map/map-types.ts';

// What the topics share: reading the vanilla blocks, counting over the vanilla levels, and writing tables and example calls.

export const blocksOf = (data: NativeGameData, type: string): readonly NativeDataBlock[] => data[type]?.Blocks ?? [];
export const blockOf = (data: NativeGameData, type: string, id: number | undefined): NativeDataBlock | undefined =>
    blocksOf(data, type).find(block => block.persistentID === id);
/** The same, but an empty row when there is no such block, for reading single fields. */
export const rowOf = (data: NativeGameData, type: string, id: number | undefined): NativeBlock => blockOf(data, type, id) ?? {};
export const nameOf = (block: NativeBlock | undefined): string => nativeString(block?.name) ?? '';
export const num = (value: NativeBlock[string] | undefined): number => nativeNumber(value) ?? 0;

/** A number as a reader wants it: no float noise, no trailing zeros. */
export const fmt = (value: number, digits = 2): string => String(Number(value.toFixed(digits)));
export const span = (range: {min: number; max: number}, digits = 0): string => {
    const [low, high] = [fmt(range.min, digits), fmt(range.max, digits)];
    return low === high ? low : low + '-' + high;
};
/** Lowest - median - highest. */
export const spread = (values: readonly number[]): string => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? `${fmt(sorted[0]!)} / ${fmt(quantile(sorted, 0.5))} / ${fmt(sorted.at(-1)!)}` : '-';
};
export const quantile = (values: readonly number[], share: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
};
export function tally<T>(values: Iterable<T>): [T, number][] {
    const counts = new Map<T, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
}
export const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[]): string =>
    [head, head.map(() => '-'), ...rows].map(row => '| ' + row.join(' | ') + ' |').join('\n');

/** One call as it is typed: the command, then its arguments as JSON. Words in capitals (ZONE, DOOR, ROOM, WAVE ...) are ids to fill in. */
export const call = (command: string, args: Readonly<Record<string, unknown>>): string => '    ' + command + ' ' + JSON.stringify(args);
export const idsNote = 'Words in capitals are ids of your level, read with map_read: level/zones, level/doors, level/rooms, level/waves, scans.';

export interface VanillaLayer {
    /** 0 main, 1 secondary, 2 overload. */
    layer: 0 | 1 | 2;
    zones: NativeBlock[];
    objective: NativeDataBlock | undefined;
    data: NativeBlock;
}
export interface VanillaLevel {
    tier: string;
    expedition: NativeBlock;
    layers: VanillaLayer[];
}
const levels = new WeakMap<NativeGameData, VanillaLevel[]>();
export const levelCountNote = (data: NativeGameData): string =>
    `Counted over the ${vanillaLevels(data).length} enabled expeditions of the game's numbered rundowns (original and ALT).`;
/** The game's own levels: every enabled expedition of the numbered rundowns; test and tutorial rundowns are left out. */
export function vanillaLevels(data: NativeGameData): VanillaLevel[] {
    let found = levels.get(data);
    if (!found) levels.set(data, (found = readLevels(data)));
    return found;
}
function readLevels(data: NativeGameData): VanillaLevel[] {
    return blocksOf(data, 'Rundown')
        .filter(rundown => /^(ALT )?Rundown/.test(nameOf(rundown)))
        .flatMap(rundown =>
            ['A', 'B', 'C', 'D', 'E'].flatMap(tier =>
                nativeObjects(rundown['Tier' + tier])
                    .filter(expedition => expedition.Enabled === true)
                    .map(expedition => ({
                        tier,
                        expedition,
                        layers: [
                            layerOf(data, 0, expedition.LevelLayoutData, expedition.MainLayerData),
                            ...(expedition.SecondaryLayerEnabled === true ? [layerOf(data, 1, expedition.SecondaryLayout, expedition.SecondaryLayerData)] : []),
                            ...(expedition.ThirdLayerEnabled === true ? [layerOf(data, 2, expedition.ThirdLayout, expedition.ThirdLayerData)] : [])
                        ]
                    }))
            )
        );
}
function layerOf(data: NativeGameData, layer: 0 | 1 | 2, layout: NativeBlock[string] | undefined, value: NativeBlock[string] | undefined): VanillaLayer {
    const own = nativeObject(value) ?? {};
    return {
        layer,
        zones: nativeObjects(blockOf(data, 'LevelLayout', nativeNumber(layout))?.Zones),
        objective: blockOf(data, 'WardenObjective', nativeNumber(nativeObject(own.ObjectiveData)?.DataBlockId)),
        data: own
    };
}
export const vanillaZones = (data: NativeGameData): NativeBlock[] => vanillaLevels(data).flatMap(level => level.layers.flatMap(layer => layer.zones));
/** The zones that have an entry door of their own; zone 0 of a layer has none (or the bulkhead door). */
export const vanillaDoors = (data: NativeGameData): NativeBlock[] => vanillaZones(data).filter(zone => num(zone.LocalIndex) !== 0);
export const doorPuzzle = (data: NativeGameData, zone: NativeBlock): NativeDataBlock | undefined =>
    blockOf(data, 'ChainedPuzzle', nativeNumber(zone.ChainedPuzzleToEnter));
export const doorMode = (data: NativeGameData, zone: NativeBlock) => doorScanMode(doorPuzzle(data, zone));

/** Reads the file of scan circle facts; without it the scan columns stay empty. */
export const loadManualFacts = (signal?: AbortSignal) => nativeScanFacts.load(signal);
export function scanFacts() {
    try {
        return nativeScanFacts.get().presets;
    } catch {
        return [];
    }
}
export const enemyName = (data: NativeGameData, id: number): string => {
    let named: string | undefined;
    try {
        named = officialEnemyName(id)?.en;
    } catch {
        // The name file is not loaded: the block's own name is still a name.
    }
    return named ?? (nameOf(blockOf(data, 'Enemy', id)) || 'enemy ' + id);
};
export const itemName = (data: NativeGameData, id: number): string => {
    const item = blockOf(data, 'Item', id);
    return nativeString(item?.publicName) || nameOf(item) || 'item ' + id;
};
