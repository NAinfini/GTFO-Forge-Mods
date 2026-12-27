import {t} from '../../shared/i18n/i18n.ts';
import {blockFor} from './map-native-lookup.ts';
import {editNativeBlock} from './map-native-document.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import {objectiveLayoutKeys, objectiveReference} from './map-native-objective-context.ts';
import type {NativeGameDocument, NativeGameData} from './map-native-types.ts';

/** Zone distribution creates ordinary function 19 items with chain index 0. Cluster.Setup
 * requires that layer's main Type 9 objective; this field cannot select a chained objective.
 * Each cluster reads the same generator count, scan and fog steps from that objective. */
function generatorClusterLayer(game: NativeGameDocument, layoutId: number): 0 | 1 | 2 | undefined {
    const index = objectiveLayoutKeys.findIndex(key => game.level[key] === layoutId);
    const layer = index < 0 ? Object.values(game.bindings?.layouts ?? {}).find(row => row.id === layoutId)?.layer : index;
    return layer === 0 || layer === 1 || layer === 2 ? layer : undefined;
}
export function generatorClusterRegistrationProblem(game: NativeGameDocument, data: NativeGameData, layoutId: number): string | null {
    const layer = generatorClusterLayer(game, layoutId);
    const enabled = layer === 0 || (layer === 1 && game.level.SecondaryLayerEnabled === true) || (layer === 2 && game.level.ThirdLayerEnabled === true);
    const reference = layer === undefined ? undefined : objectiveReference(game.level, {layer});
    const id = nativeNumber(reference?.DataBlockId),
        objective = id === undefined ? undefined : blockFor(game, data, 'WardenObjective', id);
    return enabled && objective?.Type === 9 ? null : t('mapNativeGeneratorObjectiveUi.registrationRequired');
}
/** Changes only the selected zone; no objective replacement, cell allocation or fixed placement. */
export function editZoneGeneratorClusters(game: NativeGameDocument, data: NativeGameData, layoutId: number, zoneIndex: number, count: number): void {
    if (!Number.isInteger(count) || count < -2147483648 || count > 2147483647) throw Error(t('mapNativeGeneratorObjectiveUi.invalidClusterCount'));
    const layout = blockFor(game, data, 'LevelLayout', layoutId);
    if (!layout || !nativeObjects(layout.Zones).some(zone => zone.LocalIndex === zoneIndex)) throw Error(t('authoringMessages.englisherrors.zoneMissing'));
    if (count > 0) {
        const problem = generatorClusterRegistrationProblem(game, data, layoutId);
        if (problem) throw Error(problem);
    }
    editNativeBlock(game, data, 'LevelLayout', layoutId, target => {
        const zone = nativeObjects(target.Zones).find(row => row.LocalIndex === zoneIndex);
        if (!zone) throw Error(t('authoringMessages.englisherrors.zoneMissing'));
        zone.GeneratorClustersInZone = count;
    });
}
