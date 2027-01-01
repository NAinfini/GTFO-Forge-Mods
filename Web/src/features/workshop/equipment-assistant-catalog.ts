import type {AssistantCatalog} from '../../shared/editor/assistant/assistant-host.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {workshopHomeDataResources} from '../../forge/lib/data-resource-paths.ts';
import {loadEquipmentCatalog, openLibraryDocuments} from '../../shared/storage/document-library.ts';
import {consumableBases, hackingToolBase} from '../../forge/equipment/consumable-data.ts';
import {defaultEquipmentType} from '../../forge/equipment/workshop-data.ts';
import {equipmentTypeLabel} from './equipment-copy.ts';
import type {NewProjectOptions} from './new-project.ts';
import {brokenRecordName, rowsFromList} from './workshop-rows.ts';
import {brokenEquipmentText, readEquipment} from '../../shared/storage/equipment-backup.ts';
import {localDocumentKey} from '../../shared/storage/equipment-heads.ts';
import type {WorkshopCatalog} from './workshop-types.ts';

/** 首页模板网格按用途分开；消耗品一栏列原版消耗品，点一件就以它为底。 */
export const TEMPLATE_TYPES = ['main', 'special', 'melee', 'tool', 'consumable'] as const;

export async function fetchCatalog({signal}: {signal?: AbortSignal} = {}): Promise<WorkshopCatalog> {
    await preloadDataResources(workshopHomeDataResources, signal);
    return loadEquipmentCatalog(signal);
}
/** Every starting point of every kind: the start page only shows the kind it is on. */
export const equipmentStarts = (catalog: WorkshopCatalog) =>
    TEMPLATE_TYPES.flatMap(type => {
        const hacking = type === 'tool' ? hackingToolBase(catalog) : undefined,
            bases = type === 'consumable' ? consumableBases(catalog) : hacking ? [hacking] : [],
            detail = equipmentTypeLabel(type);
        return [
            ...bases.map(base => ({
                id: type + ':item-' + base.item,
                name: base.name,
                detail,
                options: {equipmentType: type, item: base.item, name: ''} as NewProjectOptions
            })),
            ...catalog.templates
                .filter(template => defaultEquipmentType(template).key === type)
                .map(template => ({
                    id: type + ':' + template.id,
                    name: template.name,
                    detail,
                    options: {templateId: template.id, equipmentType: type, name: ''} as NewProjectOptions
                }))
        ];
    });
export const catalog: AssistantCatalog = {
    works: async () => {
        const store = await openLibraryDocuments('weapon', await fetchCatalog());
        try {
            const [list, {broken}] = await Promise.all([store.list(), readEquipment()]);
            return [
                ...rowsFromList(list).map(row => ({id: row.key, name: row.name})),
                ...broken.map(row => ({id: localDocumentKey(row.id), name: brokenRecordName(row), unreadable: brokenEquipmentText(row)}))
            ];
        } finally {
            store.close();
        }
    },
    starts: async () => equipmentStarts(await fetchCatalog()).map(({id, name, detail}) => ({id, name, detail}))
};
