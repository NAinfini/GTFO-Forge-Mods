import type {EditorContext} from '../../shared/editor/definition.ts';
import type {CommandStep} from '../../forge/lib/page-commands.ts';
import {runPageCommand, runPageCommandAsync, runPageSteps, type PageCommandRun, type PageRunOptions} from '../../shared/editor/page-command-run.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {roomCommands} from '../../forge/room/commands/room-commands.ts';
import type {RoomCommandEnv} from '../../forge/room/commands/room-command-context.ts';
import {roomComponentById} from '../../forge/room/room-component-catalog.ts';
import {plugCapName} from '../../forge/room/room-boundaries.ts';
import {nativeRoomDoorFacts} from '../../forge/room/room-door-match.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {RoomPlacementError} from '../../forge/room/room-placement.ts';
import {roomErrorText} from './room-editor-library.ts';
import {loadModelPartsLibrary} from '../../forge/model-parts-library.ts';
import {loadComposedModel} from '../../shared/storage/composed-models.ts';
import {resolveModelSource} from '../../shared/editor/model-source-picker.tsx';

// 房间工坊的命令怎么在页面里执行：界面上的按钮、视口里的拖放与聊天助手都经这一处，在作品的最新样子上执行一条命令，
// 成功就作为一笔撤销写进作品，失败什么都不改。

/** Measures attached models on what the open editor's 3D view drew; the editor hands it in. */
let modelBox: RoomCommandEnv['modelBox'] = () => null;
export function setRoomModelBox(next: RoomCommandEnv['modelBox'] | null) {
    modelBox = next ?? (() => null);
}
/** The vanilla caps that can close a doorway nothing connects to. */
export const roomSealCaps = (): string[] => [...new Set(nativeRoomDoorFacts.get().groups.flatMap(group => group.plugCaps.map(cap => cap.Prefab)))].sort();
export const roomSealName = (prefab: string) =>
    plugCapName(prefab) ??
    prefab
        .split('/')
        .pop()!
        .replace(/\.prefab$/, '');

export const roomCommandEnv: RoomCommandEnv = {
    modelBox: models => modelBox(models),
    sealCaps: roomSealCaps,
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
/** Why a command failed, in the author's language: the original error when a domain function threw it, else the generic sentence. */
export function roomCommandFailureText(run: Extract<RoomCommandRun, {ok: false}>, fallbackKey: string): string {
    const error = run.thrown ?? Error(run.error.message);
    if (error instanceof RoomPlacementError) return t('roomEditorPage.placement.needFloor');
    return roomErrorText(error, fallbackKey);
}
