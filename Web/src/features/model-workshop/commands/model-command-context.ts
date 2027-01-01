import {z} from 'zod';
import {CommandFailure, type AnyPageCommand} from '../../../forge/lib/page-commands.ts';
import type {ComposedModel, ComposedModelPart} from '../../../forge/composed-model.ts';
import type {ModelLibraryEntry} from '../../../forge/model-parts-library.ts';
import type {PartBox} from '../model-workshop-editing.ts';
import {errorMessage} from '../../../forge/json.ts';

/** 模型命令的草稿：这件作品。命令把改好的作品放回 `document`；领域函数抛出的原始错误放进 `thrown`，界面据此用作者的语言说明原因。 */
export interface ModelCommandDraft {
    document: ComposedModel;
    thrown?: unknown;
}
/** 命令读的外部输入：零件目录、视口给的落点与包围盒、本机作品。 */
export interface ModelCommandEnv {
    entry(id: string): ModelLibraryEntry | undefined;
    /** Where a new part goes when no position is given (beside the selected part, or where the view looks); null without a viewport. */
    placement(): [number, number, number] | null;
    /** The measured box a part has in the work's frame when it stands like this; null while it is not drawn. */
    box(part: Pick<ComposedModelPart, 'id' | 'transform'>): PartBox | null;
    loadWork(id: string): Promise<ComposedModel | undefined>;
}
export type ModelCommand = AnyPageCommand<ModelCommandDraft, ModelCommandEnv>;

/** A parameter that is three numbers: x, y, z. */
export const vector = (description: string, optional?: true, min?: number) => {
    const axis = (min === undefined ? z.number() : z.number().min(min)).describe('x, y or z');
    const schema = z.array(axis).min(3).max(3).describe(description);
    return optional ? schema.optional() : schema;
};
export const partNotFound = (path: string) => new CommandFailure('NOT_FOUND', 'Part not found; read the work for the ids it has', path);

/** One edit of the work by a domain function; an error it throws refuses the step and the work stays as it was. */
export function editWork(draft: ModelCommandDraft, edit: (model: ComposedModel) => ComposedModel): ComposedModel {
    try {
        draft.document = edit(draft.document);
        return draft.document;
    } catch (error) {
        draft.thrown = error;
        throw new CommandFailure('INVALID', errorMessage(error));
    }
}
