import {isConsumableProject, type WorkshopCatalog} from '../equipment/workshop-data.ts';
import {officialGearCatalog} from './rundown-official-equipment.ts';
import {hashResourceContent} from '../resource-schema.ts';
import {gearTypeName} from '../equipment/gear-type-name.ts';
import type {ResolvedRundownEquipment} from '../rundown-equipment-reference.ts';

export type GearResourceKind = 'weapon' | 'tool';

/** Weapons and tools this Rundown carries. A work keeps its authoring number as the id until the owning export assigns the
 * native one; the Rundown's equipment resolver already refuses two works sharing a number. A carried item is not a gear block. */
export async function authoredGearResourceEntries(kind: GearResourceKind, sources: readonly ResolvedRundownEquipment[], catalog: WorkshopCatalog) {
    const gear = sources.flatMap(({state}) =>
        isConsumableProject(state) ? [] : [{kind: state.equipmentType === 'tool' ? ('tool' as const) : ('weapon' as const), state}]
    );
    return Promise.all(
        gear
            .filter(row => row.kind === kind)
            .map(async ({state}) => {
                const template = catalog.templates.find(row => row.id === state.templateId);
                // 作品记下的号表不是内容版本。
                const {contentIds: _contentIds, ...content} = state;
                return {
                    id: String(state.blockId),
                    revision: await hashResourceContent(content),
                    name: state.name,
                    nameZh: state.name,
                    typeName: template && gearTypeName(template),
                    group: 'level' as const
                };
            })
    );
}

/** The game's own gear of one kind: a tool is the class-tool slot, every other slot holds a weapon. The id is the block's own number. */
export async function vanillaGearResourceEntries(kind: GearResourceKind, catalog: WorkshopCatalog) {
    return Promise.all(
        officialGearCatalog(catalog)
            .filter(gear => (gear.slot === 'GearClass') === (kind === 'tool'))
            .map(async gear => ({
                id: String(gear.id),
                revision: await hashResourceContent({block: 'PlayerOfflineGear', id: gear.id}),
                name: gear.name,
                nameZh: gear.name,
                typeName: gearTypeName(gear.template),
                group: 'vanilla' as const
            }))
    );
}
