import {t} from '../../shared/i18n/i18n.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {type NativeGameData} from './map-native-types.ts';
import type {MapZone, NativeBlock} from './map-types.ts';

/** StaticSpawnDataBlock dump: 1 InfectionSpitter, 3 EggSack_Spreadout, 9 Parasite. */
const zoneEnvironmentSpawns = [1, 3, 9] as const;
export function zoneStaticCount(zone: MapZone, id: number): number {
    return nativeObjects(zone.nativeFields.StaticSpawnDataContainers)
        .filter(row => row.StaticSpawnDataId === id)
        .reduce((sum, row) => sum + (nativeNumber(row.Count) ?? 0), 0);
}
export function setZoneStaticCount(zone: MapZone, id: number, count: number, data: NativeGameData): void {
    if (!zoneEnvironmentSpawns.some(value => value === id) || !Number.isSafeInteger(count) || count < 0)
        throw Error(t('authoringMessages.mapFieldSettings.invalid_environment_count_a2afe2'));
    const rows = nativeObjects(zone.nativeFields.StaticSpawnDataContainers),
        first =
            rows.find(row => row.StaticSpawnDataId === id) ??
            data.LevelLayout?.Blocks.flatMap(row => nativeObjects(row.Zones))
                .flatMap(row => nativeObjects(row.StaticSpawnDataContainers))
                .find(row => row.StaticSpawnDataId === id && row.FixedSeed === 0);
    if (count && !first) throw Error(t('authoringMessages.mapFieldSettings.no_verified_vanilla_placement_settings_fcbeb4'));
    zone.nativeFields.StaticSpawnDataContainers = rows.filter(row => row.StaticSpawnDataId !== id);
    if (count) zone.nativeFields.StaticSpawnDataContainers.push({...first, StaticSpawnDataId: id, Count: count});
}
export const zonePlacementModes = ['any', 'start', 'middle', 'end'] as const;
export function placementWeights(mode: string): NativeBlock {
    if (!zonePlacementModes.some(value => value === mode)) throw Error(t('authoringMessages.mapFieldSettings.invalid_placement_520b7d'));
    return {
        Start: mode === 'any' || mode === 'start' ? 1 : 0,
        Middle: mode === 'any' || mode === 'middle' ? 1 : 0,
        End: mode === 'any' || mode === 'end' ? 1 : 0
    };
}
export function placementMode(row: NativeBlock): string {
    const w = nativeObject(row.PlacementWeights);
    return zonePlacementModes.find(mode => Object.entries(placementWeights(mode)).every(([key, value]) => w?.[key] === value)) ?? 'custom';
}
