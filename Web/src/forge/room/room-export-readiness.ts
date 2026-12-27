import type {RoomDocument} from './room-library-model.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {BlankRoomDoorFitError} from './blank-room-door-fit.ts';
import {BlankRoomRecipeError, blankRoomRecipeProblems} from './blank-room-recipe.ts';

// 一间房能不能导出（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD）：只看这间房自己的零件清单——门、零件能否克隆、出口、区域与摆放位，
// 外加装饰能否进游戏。不和任何原版房间比较。房间工坊的状态栏与检查、房间导出、地图检查与地图导出共用判定；阻断导出不影响保存与打开。

/** 一件装饰进游戏的可用性：只外观可用、缺运行时绑定、不是可自由使用的模型库零件（判定与导出同一条规则，见 `roomDecorationUse`）。 */
export interface RoomDecorationUse {
    state: 'appearance' | 'unbound' | 'unusable';
    parts: string[];
}

/** 进不了游戏的原因。零件原因带零件 id，由调用方按自己的名字表念出来。 */
type RoomExportBlocker =
    | {kind: 'door'; problem: BlankRoomDoorFitError}
    | {kind: 'blank'; problem: BlankRoomRecipeError}
    /** 房间文档没有零件清单（不是空白房间、复制来的原版房或转换来的 geomorph），游戏没有可建的内容。 */
    | {kind: 'no-parts'}
    /** 装饰 id：缺运行时绑定或不是可用的模型库零件，导出会拒绝。 */
    | {kind: 'decoration'; parts: string[]};

interface RoomExportReadiness {
    ready: boolean;
    blockers: RoomExportBlocker[];
}

/** `decorationUse` is each decoration's game availability (`roomDecorationUse`); it loads asynchronously, so a caller without it only skips that check. */
export function roomExportReadiness(document: RoomDocument, decorationUse?: ReadonlyMap<string, RoomDecorationUse>): RoomExportReadiness {
    const blockers: RoomExportBlocker[] = [];
    // Models on any room go into the game as appearance-only placed models on every map room using it (map-room-export.ts).
    const unusable = (document.modelAttachments ?? [])
        .filter(row => {
            const use = decorationUse?.get(row.id);
            return use && use.state !== 'appearance';
        })
        .map(row => row.id);
    if (unusable.length) blockers.push({kind: 'decoration', parts: unusable});
    if (!document.build) blockers.push({kind: 'no-parts'});
    else
        for (const problem of blankRoomRecipeProblems(document.build)) {
            if (problem instanceof BlankRoomDoorFitError) blockers.push({kind: 'door', problem});
            else if (problem instanceof BlankRoomRecipeError) blockers.push({kind: 'blank', problem});
            else throw problem;
        }
    return {ready: !blockers.length, blockers};
}

const listed = (labels: readonly string[]) => labels.slice(0, 5).join('、') + (labels.length > 5 ? ' …' : '');
/** 地图检查与导出里的一句话：带房间名，零件最多点名五个。 */
export function roomExportBlockerMessage(blocker: RoomExportBlocker, room: string, partName: (id: string) => string): string {
    if (blocker.kind === 'door') return room + ' · ' + blankRoomDoorProblemMessage(blocker.problem);
    if (blocker.kind === 'blank') return room + ' · ' + blankRoomRecipeProblemMessage(blocker.problem, partName);
    if (blocker.kind === 'no-parts') return t('roomEditorPage.exportNoParts', {room});
    return t('roomEditorPage.exportDecorations', {room, count: blocker.parts.length, parts: listed(blocker.parts.map(partName))});
}

export function blankRoomDoorProblemMessage(problem: BlankRoomDoorFitError): string {
    return t('roomEditorPage.blankDoorProblem.' + problem.reason, {
        door: t('roomEditorPage.blankInteriorNumber', {number: problem.location.number}),
        size: problem.size
    });
}
export function blankRoomRecipeProblemMessage(problem: BlankRoomRecipeError, partName: (id: string) => string = id => id): string {
    if (problem.code === 'marker-area') return t('roomEditorPage.blankRecipeProblem.marker-area-count', {count: problem.pieces.length});
    return t('roomEditorPage.blankRecipeProblem.' + problem.code, {count: problem.pieces.length, parts: listed(problem.pieces.map(partName))});
}
