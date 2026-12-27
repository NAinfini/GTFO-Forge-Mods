import {changeEquipmentType} from '../../forge/equipment/equipment-authoring.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {createConsumable, createHackingTool} from '../../forge/equipment/consumable-data.ts';
import {createState, type EquipmentProject, type WorkshopCatalog, type WorkshopState} from '../../forge/equipment/workshop-data.ts';

/** 新建一件装备：武器从模板开始，消耗品和骇入工具从原版物品开始。 */
export type NewProjectOptions =
    | {equipmentType: WorkshopState['equipmentType']; templateId: number; name: string}
    | {equipmentType: 'consumable' | 'tool'; item: number; name: string};

/** 起始页与编辑器共用的新建：`freeBlockId` 给出从某个号起第一个没被本机作品占用、也不是原版保留的块 id。 */
export function createProject(catalog: WorkshopCatalog, options: NewProjectOptions, freeBlockId: (start: number) => number): EquipmentProject {
    const name = options.name.trim();
    if ('item' in options) {
        const project = options.equipmentType === 'tool' ? createHackingTool(catalog) : createConsumable(catalog, options.item);
        if (project.item !== options.item) throw Error(t('workshop.tool.hackingBaseMissing'));
        return {...project, ...(name ? {name} : {}), blockId: freeBlockId(project.blockId)};
    }
    const state = changeEquipmentType(createState(catalog, options.templateId), options.equipmentType);
    if (name) state.name = name;
    // 同一个模板用多次也各拿一个独立的块 id。
    state.blockId = freeBlockId(state.blockId);
    return state;
}
