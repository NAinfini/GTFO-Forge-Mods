import {equipmentProjectSchema, isConsumableProject} from '../../forge/equipment/workshop-data.ts';
import {equipmentNameSchema} from '../../forge/equipment/equipment-authoring.ts';
import {isRecord} from '../../forge/json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {BrokenEquipment} from '../../shared/storage/workshop-projects.ts';
import type {WorkshopRow} from './workshop-types.ts';

export function workshopRow(key: string, name: string | undefined, data: unknown): WorkshopRow {
    const parsed = equipmentProjectSchema.safeParse(data),
        project = parsed.success ? parsed.data : undefined;
    return {
        key,
        name: name ?? project?.name ?? '',
        sourcePublication: project?.origin?.id,
        blockId: project?.blockId,
        equipmentType: project?.equipmentType,
        templateId: project && !isConsumableProject(project) ? project.templateId : undefined,
        item: project && isConsumableProject(project) ? project.item : undefined
    };
}
const equipmentDisplayName = (value: unknown) => {
    const name = equipmentNameSchema.safeParse(value);
    return name.success ? name.data : t('workshop.repair.unnamed');
};
/** 读不成工程的记录的名字：原始记录里有就用。 */
export const brokenRecordName = (row: BrokenEquipment) => equipmentDisplayName(isRecord(row.data) ? row.data.name : undefined);
export const rowsFromList = (list: {key: string; name?: string; state?: unknown; data?: unknown}[]): WorkshopRow[] =>
    list.map(row => workshopRow(row.key, row.name, row.state ?? row.data));
