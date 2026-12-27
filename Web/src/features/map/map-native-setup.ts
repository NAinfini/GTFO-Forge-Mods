import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {resolveObjectiveContext, type ObjectiveContext} from '../../forge/map/map-native-objective-context.ts';
import {editNativeBlock} from '../../forge/map/map-native-document.ts';
import {nativeNumber, nativeObjects} from '../../forge/map/map-native-values.ts';
import {type NativeGameDocument, type NativeGameData} from '../../forge/map/map-native-types.ts';
import {generatorClusterRegistrationProblem} from '../../forge/map/map-generator-clusters.ts';

export interface ObjectiveSetupStatus {
    type: 3 | 6 | 9;
    required: number;
    supply: number;
    missing: number;
    groups: number;
    needsPlacement: boolean;
    clusters: number;
}

/** A local objective budget, not proof that shared cells or candidate zones are reachable. */
export function objectiveSetup(game: NativeGameDocument, data: NativeGameData, target: ObjectiveContext): ObjectiveSetupStatus | null {
    const {objective, reference, layout} = resolveObjectiveContext(game, data, target);
    if (!objective || !reference) return null;
    const type = nativeNumber(objective.Type);
    if (type !== 3 && type !== 6 && type !== 9) return null;
    const retrieveItems = Array.isArray(objective.Retrieve_Items) ? objective.Retrieve_Items : [];
    const required =
        type === 9
            ? nativeNumber(objective.CentralPowerGenClustser_NumberOfGenerators)
            : type === 3
              ? nativeNumber(objective.Gather_RequiredCount)
              : retrieveItems.length;
    const supply =
        type === 9 ? nativeNumber(objective.CentralPowerGenClustser_NumberOfPowerCells) : type === 3 ? nativeNumber(objective.Gather_SpawnCount) : required;
    if (required === undefined || !Number.isSafeInteger(required) || required < 0 || supply === undefined || !Number.isSafeInteger(supply) || supply < 0)
        throw Error(englishErrorText('authoringMessages.englisherrors.objectiveCount'));
    const rawGroups = reference.ZonePlacementDatas;
    const groups =
        rawGroups === undefined
            ? []
            : Array.isArray(rawGroups)
              ? rawGroups.map(group => {
                    if (!Array.isArray(group)) throw Error(englishErrorText('authoringMessages.englisherrors.placementInvalid'));
                    return group;
                })
              : (() => {
                    throw Error(englishErrorText('authoringMessages.englisherrors.placementInvalid'));
                })();
    const zones = nativeObjects(layout.Zones);
    if (!Array.isArray(layout.Zones) || zones.length !== layout.Zones.length) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveData'));
    const needsSupply = type === 9 ? supply > 0 : Math.max(required, supply) > 0;
    const clusters = zones.reduce((sum, zone) => sum + (typeof zone.GeneratorClustersInZone === 'number' ? Math.max(0, zone.GeneratorClustersInZone) : 0), 0);
    return {
        type,
        required,
        supply,
        missing: type === 9 ? 0 : Math.max(0, required - supply),
        groups: groups.length,
        needsPlacement: needsSupply && !groups.some(group => Array.isArray(group) && group.length > 0),
        clusters
    };
}

/** Explicit setup preserves all existing distributions, surplus items, scans and effects. */
export function completeObjectiveSetup(
    game: NativeGameDocument,
    data: NativeGameData,
    target: ObjectiveContext,
    {supplyZones, deviceZone, includeSupply = true}: {supplyZones: number[]; deviceZone?: number; includeSupply?: boolean}
): void {
    const status = objectiveSetup(game, data, target);
    if (!status) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveSetupUnsupported'));
    const {reference, layout, layoutId} = resolveObjectiveContext(game, data, target);
    const objectiveId = nativeNumber(reference?.DataBlockId);
    if (!reference || objectiveId === undefined) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveMissing'));
    const zones = nativeObjects(layout.Zones);
    if (!Array.isArray(layout.Zones) || zones.length !== layout.Zones.length) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveData'));
    const indices = new Set(zones.flatMap(zone => (typeof zone.LocalIndex === 'number' ? [zone.LocalIndex] : [])));
    if (
        includeSupply &&
        status.needsPlacement &&
        (!supplyZones.length || new Set(supplyZones).size !== supplyZones.length || supplyZones.some(index => !indices.has(index)))
    )
        throw Error(englishErrorText('authoringMessages.englisherrors.supplyZones'));
    if (status.type === 9 && status.required > 0 && !status.clusters && (deviceZone === undefined || !indices.has(deviceZone)))
        throw Error(englishErrorText('authoringMessages.englisherrors.generatorZone'));
    if (status.type === 9 && status.required > 0 && !status.clusters) {
        const problem = generatorClusterRegistrationProblem(game, data, layoutId);
        if (problem) throw Error(problem);
    }
    const count = status.type === 9 ? status.supply : Math.max(status.required, status.supply);
    if (includeSupply && status.needsPlacement && count > 256) throw Error(englishErrorText('authoringMessages.englisherrors.allocationLimit'));
    const placement =
        includeSupply && status.needsPlacement
            ? Array.from({length: count}, () => supplyZones.map(LocalIndex => ({DimensionIndex: 0, LocalIndex, Weights: {Start: 1, Middle: 1, End: 1}})))
            : null;
    if (includeSupply && status.missing)
        editNativeBlock(game, data, 'WardenObjective', objectiveId, objective => {
            objective.Gather_SpawnCount = count;
        });
    if (placement) reference.ZonePlacementDatas = placement;
    if (placement || (status.type === 9 && status.required > 0 && !status.clusters))
        editNativeBlock(game, data, 'LevelLayout', layoutId, block => {
            const blockZones = nativeObjects(block.Zones);
            if (!Array.isArray(block.Zones) || blockZones.length !== block.Zones.length)
                throw Error(englishErrorText('authoringMessages.englisherrors.objectiveData'));
            for (const zone of blockZones) {
                const zoneIndex = nativeNumber(zone.LocalIndex);
                if (zoneIndex === undefined) throw Error(englishErrorText('authoringMessages.englisherrors.objectiveData'));
                if (placement && supplyZones.includes(zoneIndex)) zone[status.type === 3 ? 'AllowSmallPickupsAllocation' : 'ForceBigPickupsAllocation'] = true;
                if (status.type === 9 && status.required > 0 && !status.clusters && zoneIndex === deviceZone) zone.GeneratorClustersInZone = 1;
            }
        });
}
