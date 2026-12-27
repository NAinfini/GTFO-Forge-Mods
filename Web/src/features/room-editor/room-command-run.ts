import type {EditorContext} from '../../shared/editor/definition.ts';
import type {CommandStep} from '../../forge/lib/page-commands.ts';
import {runPageCommand, runPageCommandAsync, runPageSteps, type PageCommandRun, type PageRunOptions} from '../../shared/editor/page-command-run.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {roomCommands} from '../../forge/room/commands/room-commands.ts';
import type {RoomCommandEnv} from '../../forge/room/commands/room-command-context.ts';
import {roomComponentById} from '../../forge/room/room-component-catalog.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {RoomPlacementError} from '../../forge/room/room-placement.ts';
import {roomErrorText} from './room-editor-library.ts';
import {jsonEqual} from '../../forge/json.ts';
import {loadModelPartsLibrary} from '../../forge/model-parts-library.ts';
import {loadComposedModel} from '../../shared/storage/composed-models.ts';
import {resolveModelSource} from '../../shared/editor/model-source-picker.tsx';

// 房间工坊的命令怎么在页面里执行：界面上的按钮、视口里的拖放与聊天助手都经这一处，在作品的最新样子上执行一条命令，
// 成功就作为一笔撤销写进作品，失败什么都不改。

export const roomCommandEnv: RoomCommandEnv = {
    component: id => roomComponentById.get(id),
    modelSource: async id => resolveModelSource(id, await loadModelPartsLibrary(), key => loadComposedModel(key).catch(() => undefined), 'search room_models')
};

export type RoomCommandRun = PageCommandRun;

/** Several commands on one draft of the newest room, committed as one edit (one undo step) only when every one succeeds.
 *  Null when the shell turned the edit away (the assistant has the work). */
export function runRoomSteps(
    context: Pick<EditorContext<RoomDocument>, 'edit'>,
    steps: readonly CommandStep[],
    options: PageRunOptions = {}
): RoomCommandRun | null {
    return runPageSteps(roomCommands, context, roomCommandEnv, steps, options);
}
/** Runs one command on the newest version of the room. Null when the shell turned the edit away (the assistant has the work). */
export function runRoomCommand(
    context: Pick<EditorContext<RoomDocument>, 'edit'>,
    command: string,
    args: Record<string, unknown>,
    options: PageRunOptions = {}
): RoomCommandRun | null {
    return runPageCommand(roomCommands, context, roomCommandEnv, command, args, options);
}

/** Any room command, including one that reads resources first (room.addModel): it runs on the room as it is now and commits only if nothing changed meanwhile. */

export function runRoomCommandAsync(
    context: Pick<EditorContext<RoomDocument>, 'edit' | 'latest'>,
    command: string,
    args: Record<string, unknown>,
    options: PageRunOptions = {}
): Promise<RoomCommandRun | null> {
    return runPageCommandAsync(roomCommands, context, roomCommandEnv, command, args, options);
}

/** A sort order for piece ids that puts every host before the pieces hanging on it (nearest the root first). */
export function hostFirst(parts: readonly {id: string; host?: string}[]): (a: string, b: string) => number {
    const hosts = new Map(parts.map(piece => [piece.id, piece.host])),
        depth = (id: string) => {
            let count = 0;
            for (let at = hosts.get(id); at !== undefined && count <= hosts.size; at = hosts.get(at)) count++;
            return count;
        };
    return (a, b) => depth(a) - depth(b);
}
/** The commands that take `before` to `after` where objects only moved, turned or resized (a teleport, a mirror, a snap, a multi-drag):
 *  a piece by room.movePart, an attached model by room.setTransform. */
export function transformSteps(before: RoomDocument, after: RoomDocument): CommandStep[] {
    const steps: CommandStep[] = [],
        same = (a: unknown, b: unknown) => jsonEqual(a, b);
    const pieces = new Map((before.build?.parts ?? []).map(piece => [piece.id, piece]));
    for (const piece of after.build?.parts ?? []) {
        const old = pieces.get(piece.id);
        if (old && !(same(old.position, piece.position) && same(old.rotation, piece.rotation) && same(old.scale, piece.scale)))
            steps.push({
                command: 'room.movePart',
                args: {part: piece.id, position: [...piece.position], rotation: [...piece.rotation], scale: [...piece.scale]}
            });
    }
    // 每条 room.movePart 都会带着挂在该件上的零件一起走：挂载件排在宿主前面就会先到位再被宿主带第二遍。宿主先、挂载件后，
    // 挂载件最后一步写下的绝对位置才是最终位置。
    const hostFirstOrder = hostFirst(before.build?.parts ?? []);
    steps.sort((a, b) => hostFirstOrder(String(a.args?.part), String(b.args?.part)));
    const placed = (id: string, local: ResourceTransform) =>
        steps.push({command: 'room.setTransform', args: {object: id, position: [...local.position], rotation: [...local.rotation], scale: [...local.scale]}});
    const models = new Map((before.modelAttachments ?? []).map(row => [row.id, row.transform]));
    for (const row of after.modelAttachments ?? []) {
        const old = models.get(row.id);
        if (old && !same(old, row.transform)) placed(row.id, row.transform);
    }
    return steps;
}
/** Why a command failed, in the author's language: the original error when a domain function threw it, else the generic sentence. */
export function roomCommandFailureText(run: Extract<RoomCommandRun, {ok: false}>, fallbackKey: string): string {
    const error = run.thrown ?? Error(run.error.message);
    if (error instanceof RoomPlacementError) return t('roomEditorPage.placement.needFloor');
    return roomErrorText(error, fallbackKey);
}
