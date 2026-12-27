import {equipmentProjectSchema, isConsumableProject} from '../../forge/equipment/workshop-data.ts';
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
export const rowsFromList = (list: {key: string; name?: string; state?: unknown; data?: unknown}[]): WorkshopRow[] =>
    list.map(row => workshopRow(row.key, row.name, row.state ?? row.data));
