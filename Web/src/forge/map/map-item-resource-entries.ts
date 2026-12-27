import {consumableItemBlock} from '../equipment/consumable-data.ts';
import {isConsumableProject, type WorkshopCatalog} from '../equipment/workshop-data.ts';
import {hashResourceContent} from '../resource-schema.ts';
import {mapConsumableAliasConflicts} from './map-consumables.ts';
import type {ResolvedRundownEquipment} from '../rundown-equipment-reference.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** Local Items retain an authoring alias until the owning export assigns its native ID. */
export async function authoredItemResourceEntries(sources: readonly ResolvedRundownEquipment[], catalog: WorkshopCatalog) {
    const selected = sources.flatMap(source =>
        isConsumableProject(source.state) && source.state.equipmentType === 'consumable' ? [{source, state: source.state}] : []
    );
    if (mapConsumableAliasConflicts(selected.map(row => row.state)).length) throw Error(t('logic.authoredResource.itemConflict'));
    const rows = await Promise.all(
        selected.map(async ({state}) => {
            const id = String(state.blockId);
            return {
                id,
                revision: await hashResourceContent(consumableItemBlock(catalog, state)),
                name: state.name,
                nameZh: state.name,
                aliases: [String(state.blockId)],
                group: 'level' as const
            };
        })
    );
    if (new Set(rows.map(row => row.id)).size !== rows.length) throw Error(t('logic.authoredResource.itemConflict'));
    return rows;
}
