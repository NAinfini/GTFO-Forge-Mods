import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {fixedEnemyTypeLabel, fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import {officialEnemyType} from '../../../forge/map/map-enemy-mounts.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {t} from '../../../shared/i18n/i18n.ts';

/** Describe the actual native choice without treating its code name as player copy.
 * Unknown kinds keep their existing editor; custom author names remain untouched. */
export function nativeOptionLabel(type: string, id: number, view: NativeEditingDocument, data: NativeGameData): string | undefined {
    if (!['Enemy', 'Item', 'ConsumableDistribution', 'BigPickupDistribution'].includes(type)) return;
    if (id === 0) return t('mapInspector.moreSettings.noneRef');
    const block = blockFor(view, data, type, id);
    if (!block) return t('mapInspector.moreSettings.unknownValue');
    const original = data[type]?.Blocks.find(row => row.persistentID === id),
        authored = view.blocks[type]?.find(row => row.persistentID === id);
    const name = nativeString(block.name);
    if (authored && name && name !== nativeString(original?.name)) return name;
    if (type === 'Enemy') return officialEnemyType(id) ? fixedEnemyTypeLabel(id) : (name ?? t('mapWaves.unnamedEnemy'));
    if (type === 'Item') return fixedItemName({itemId: id, name: name ?? undefined, publicName: nativeString(block.publicName) ?? undefined});
    const count = nativeNumber(block.SpawnsPerZone),
        rows = nativeObjects(block.SpawnData);
    const items = rows
        .map(row => {
            const itemId = nativeNumber(row.ItemID),
                weight = nativeNumber(row.Weight);
            const item = itemId === undefined ? undefined : blockFor(view, data, 'Item', itemId);
            const label =
                itemId === undefined
                    ? t('mapOutline.unknownItem')
                    : fixedItemName({itemId, name: nativeString(item?.name) ?? undefined, publicName: nativeString(item?.publicName) ?? undefined});
            return t('mapInspector.nativeChoiceWeight', {item: label, weight: weight ?? '—'});
        })
        .join(', ');
    return t('mapInspector.nativeChoiceDistribution', {count: count ?? '—', items: items || t('map.moreSettings.list.empty')});
}
