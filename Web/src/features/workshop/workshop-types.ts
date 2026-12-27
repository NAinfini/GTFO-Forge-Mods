import type {EquipmentProject, WorkshopCatalog, WorkshopPart, WorkshopSlot, WorkshopState, WorkshopTemplate} from '../../forge/equipment/workshop-data.ts';

export type {WorkshopCatalog, WorkshopPart, WorkshopSlot, WorkshopState, WorkshopTemplate};
/** A user-facing notice: already-rendered text or a catalogue key with its values. */
export type WorkshopNotice = string | {key: string; params?: Record<string, string | number>};
export type WorkshopPartModel = NonNullable<WorkshopPart['model']>;
/** One project in the library list. */
export interface WorkshopRow {
    key: string;
    name: string;
    sourcePublication?: string;
    blockId?: number;
    /** What kind of equipment it is: the fact its library card shows. */ equipmentType?: EquipmentProject['equipmentType'];
    /** The official template it was built from: its picture stands in on the card until the work has its own. */ templateId?: number;
    /** The original consumable whose picture represents the work. */ item?: number;
}
