import {z} from 'zod';
import {CommandFailure, type AnyPageCommand} from '../../lib/page-commands.ts';
import {editBlankRoomDesign} from '../blank-room-document.ts';
import type {BlankRoomDesign} from '../blank-room-design.ts';
import {blankRoomGroupPieces} from '../blank-room-groups.ts';
import {blankRoomAttachedPieces} from '../blank-room-attach.ts';
import type {RoomComponentEntry} from '../room-component-catalog.ts';
import type {RoomDocument} from '../room-library-model.ts';
import {errorMessage} from '../../json.ts';
import type {ModelAttachmentSource, RoomModelAttachment} from '../../model-assembly.ts';

/** 房间命令的草稿：这间房的作品。命令把改好的作品放回 `document`；领域函数抛出的原始错误放进 `thrown`，界面据此用作者的语言说明原因。 */
export interface RoomCommandDraft {
    document: RoomDocument;
    thrown?: unknown;
}
/** 命令读的外部输入：房间组件目录里的一项。 */
export interface RoomCommandEnv {
    component(id: string): RoomComponentEntry | undefined;
    /** The model library's source (a vanilla model id) or the author's saved model (work:<id>) to hang on the room; fails with the reason when there is none or it cannot go into the game. */
    modelSource(id: string): Promise<ModelAttachmentSource>;
    /** The box these attached models take up together standing as given, measured on what the 3D view drew, room metres; null while one of
     *  them is not drawn. */
    modelBox(models: readonly Pick<RoomModelAttachment, 'id' | 'transform'>[]): {min: readonly number[]; max: readonly number[]} | null;
    /** The vanilla cap prefabs that can close a doorway nothing connects to. */
    sealCaps(): readonly string[];
}
export type RoomCommand = AnyPageCommand<RoomCommandDraft, RoomCommandEnv>;

/** A parameter that is three numbers: x, y, z. */
export const vector = (description: string, optional?: true) => {
    const schema = z.array(z.number().describe('x, y or z')).min(3).max(3).describe(description);
    return optional ? schema.optional() : schema;
};
/** Group ids among `ids` stand for every piece in the group, and with `attached` for what hangs on them too (it moves and copies along);
 *  other ids stay as they are. */
export function expandGroups(design: BlankRoomDesign, ids: readonly string[], attached = true): string[] {
    const members = (group: string) =>
        blankRoomGroupPieces(design, group).flatMap(member => [member, ...(attached ? blankRoomAttachedPieces(design, member) : [])]);
    return [...new Set(ids.flatMap(id => (design.groups?.some(group => group.id === id) ? members(id) : [id])))];
}
export const float = (values: readonly number[]) => values.map(value => Math.fround(value)) as [number, number, number];
export const notFound = (what: string, path: string) => new CommandFailure('NOT_FOUND', what + ' not found; read the room for the ids it has', path);

/** The part-list design. Every room the workshop opens has one (`validateRoomDocument`). */
export function designOf(draft: RoomCommandDraft): BlankRoomDesign {
    const design = draft.document.build;
    if (!design) throw Error('The room has no part list');
    return design;
}

/** One validated edit of the design; a design the game cannot read is refused whole and the room stays as it was. */
export function editDesign(draft: RoomCommandDraft, edit: (next: BlankRoomDesign) => BlankRoomDesign | void): BlankRoomDesign {
    designOf(draft);
    try {
        const result = editBlankRoomDesign(draft.document, edit);
        draft.document = result.document;
        return result.design;
    } catch (error) {
        throw refused(draft, error);
    }
}
/** The failure for an error a domain function threw; the original goes to the draft for the page to word in the author's language. */
export function refused(draft: RoomCommandDraft, error: unknown, path?: string): CommandFailure {
    draft.thrown = error;
    return new CommandFailure('INVALID', errorMessage(error), path);
}
