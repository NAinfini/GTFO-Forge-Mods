import {createState, type WorkshopCatalog, type WorkshopState, type WorkshopTemplate} from '../equipment/workshop-data.ts';
import {t} from '../../shared/i18n/i18n.ts';

export type OfficialGearSlot = 'GearStandard' | 'GearSpecial' | 'GearClass' | 'GearMelee';
export interface OfficialGear {
    id: number;
    name: string;
    slot: OfficialGearSlot;
    template: WorkshopTemplate;
}
const slots: readonly string[] = ['GearStandard', 'GearSpecial', 'GearClass', 'GearMelee'];

/** 目录中的模板只提供名称、图片与数值；身份始终是启用的原版 PlayerOfflineGear 块。 */
export function officialGearCatalog(catalog: WorkshopCatalog): OfficialGear[] {
    const blocks = catalog.exportBlocks?.PlayerOfflineGear?.Blocks ?? [];
    return catalog.templates.flatMap(template => {
        const block = blocks.find(row => row.persistentID === template.id),
            slot = template.baseItem?.inventorySlot;
        if (!block || block.internalEnabled === false || block.Type !== 'StandardInventory' || !slots.includes(String(slot))) return [];
        return [{id: template.id, name: template.name, slot: slot as OfficialGearSlot, template}];
    });
}

export function resolveOfficialGear(catalog: WorkshopCatalog, ids: readonly number[]): OfficialGear[] {
    const available = new Map(officialGearCatalog(catalog).map(gear => [gear.id, gear]));
    return ids.map(id => {
        const gear = available.get(id);
        if (!gear) throw Error(t('map.weaponPage.officialUnavailable', {id}));
        return gear;
    });
}

/** 仅供数值估算，绝不进入自创装备导出：原版块身份与原版模板数值保持一致。 */
export function officialGearAnalysisStates(catalog: WorkshopCatalog, ids: readonly number[]): WorkshopState[] {
    return resolveOfficialGear(catalog, ids).map(gear => {
        const state = createState(catalog, gear.id);
        state.blockId = gear.id;
        state.name = gear.name;
        return state;
    });
}
