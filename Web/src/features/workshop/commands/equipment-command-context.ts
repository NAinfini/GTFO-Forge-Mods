import {CommandFailure, type AnyPageCommand} from '../../../forge/lib/page-commands.ts';
import type {ComposedModel} from '../../../forge/composed-model.ts';
import type {ModelLibraryEntry} from '../../../forge/model-parts-library.ts';
import type {EquipmentProject} from '../../../forge/equipment/workshop-data.ts';
import type {WorkshopCatalog, WorkshopState} from '../workshop-types.ts';
import {errorMessage} from '../../../forge/json.ts';
import type {GraphDocument} from '../../../forge/graph-document.ts';
import type {BehaviorSource} from '../../logic/behavior-sources.ts';

/** 装备命令的草稿：这件作品（武器或消耗品）。领域函数抛出的原始错误放进 `thrown`，界面据此用作者的语言说明原因。 */
export interface EquipmentCommandDraft {
    document: EquipmentProject;
    thrown?: unknown;
}
/** 命令读的外部输入：装备目录、模板出厂的样子、模型库与本机作品（加模型时才读）。 */
export interface EquipmentCommandEnv {
    catalog: WorkshopCatalog;
    original(state: WorkshopState): WorkshopState;
    library(): Promise<readonly ModelLibraryEntry[]>;
    works(): Promise<readonly ComposedModel[]>;
    /** Names of the game's sound events (the audio catalogue). */
    soundNames(): Promise<ReadonlySet<string>>;
    /** The behavior a source names, ready to hang on this item: a template copy locked to it, a saved or a published behavior. */
    behaviorToMount(state: EquipmentProject, source: BehaviorSource): Promise<GraphDocument>;
}
export type EquipmentCommand = AnyPageCommand<EquipmentCommandDraft, EquipmentCommandEnv>;

export const fieldNotFound = (path = 'field') => new CommandFailure('NOT_FOUND', 'No such setting on this item; equipment_fields lists the ids it has', path);
export const objectNotFound = (path = 'target') =>
    new CommandFailure('NOT_FOUND', 'No such part or model on this item; read the item for the ids it has', path);

/** One edit of the item by a domain function; an error it throws refuses the step and the item stays as it was. */
export function editItem(draft: EquipmentCommandDraft, edit: (state: EquipmentProject) => EquipmentProject): EquipmentProject {
    try {
        draft.document = edit(draft.document);
        return draft.document;
    } catch (error) {
        if (error instanceof CommandFailure) throw error;
        draft.thrown = error;
        throw new CommandFailure('INVALID', errorMessage(error));
    }
}
