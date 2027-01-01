import {deepCopyForgeJson} from '../json.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import type {MapFixedTaskObject, MapProject} from './map-types.ts';
import type {NativeGameData} from './map-native-types.ts';
import {fixedItemProblems, moveFixedItem, placeFixedItem} from './map-fixed-placement.ts';
import {fixedTaskRoleKey, isFixedTaskObject, pinFixedTaskObjectZone} from './map-fixed-task-objects.ts';
import {createNativeEditingView, submitNativeEdit} from './map-native-authoring.ts';
import {editNativeBlock} from './map-native-document.ts';
import {nativeObjects} from './map-native-values.ts';
import {createTerminalPlacement} from './map-native-terminal.ts';
import {doorLockConditions} from './map-door-locks.ts';
import {generatorPlacementSourceId} from './map-door-lock-generators.ts';
import {editPlacementList, placementEntries} from './map-placement-list-model.ts';

export interface TaskRolePick {
    choice: MapFixedTaskObject;
    roomId: string;
    createPlacement?: boolean;
}

function taskChoice(project: MapProject, picked: TaskRolePick): MapFixedTaskObject {
    if (!picked.createPlacement) return picked.choice;
    if (picked.choice.kind !== 'generator') throw Error(t('map.changedProject'));
    const room = project.rooms.find(row => row.id === picked.roomId),
        zone = project.zones.find(row => row.id === room?.zoneId);
    if (!zone) throw Error(t('map.changedProject'));
    const rows = editPlacementList(zone.nativeFields.PowerGeneratorPlacements, {kind: 'add'}),
        placementId = rows.at(-1)?.authorId;
    if (typeof placementId !== 'string') throw Error(t('map.changedProject'));
    zone.nativeFields.PowerGeneratorPlacements = rows;
    return {kind: 'generator', role: {scope: 'zone', zoneId: zone.id, placementId}};
}

/** 调用方在一笔 MapState.change 中创建原生生成行和定点设备；失败由事务丢弃整份草稿。 */
export function createPlacedTaskDevice(project: MapProject, picked: TaskRolePick, position: number[]): string {
    return placeFixedItem(project, picked.roomId, taskChoice(project, picked), position);
}

/** 换用途保持设备身份；同区域自由用途复用原行，被门引用的旧行不得删除。 */
export function changePlacedTaskDeviceRole(project: MapProject, itemId: string, picked: TaskRolePick, position?: [number, number, number]): void {
    const source = project.rooms.find(room => room.fixedItems?.some(row => row.id === itemId)),
        target = project.rooms.find(row => row.id === picked.roomId);
    const entry = source?.fixedItems?.find(row => row.id === itemId);
    if (!source || !target || !entry || !isFixedTaskObject(entry) || entry.kind !== picked.choice.kind) throw Error(t('mapShell.place.roleNoRoom'));
    const old = deepCopyForgeJson(entry);
    const reuse =
        picked.createPlacement &&
        old.kind === 'generator' &&
        old.role.scope === 'zone' &&
        picked.choice.kind === 'generator' &&
        picked.choice.role.scope === 'zone' &&
        picked.choice.role.zoneId === old.role.zoneId;
    const removesRow =
        old.kind === 'generator' &&
        old.role.scope === 'zone' &&
        !reuse &&
        (picked.createPlacement || fixedTaskRoleKey(old) !== fixedTaskRoleKey(picked.choice));
    if (removesRow && old.kind === 'generator' && old.role.scope === 'zone') {
        const sources = new Set([itemId, generatorPlacementSourceId(old.role.placementId)]);
        const doors = project.doors.filter(door => doorLockConditions(door).some(row => row.kind === 'generator' && sources.has(row.objectId)));
        if (doors.length)
            throw Error(
                t('mapShell.place.generatorUsedByDoors', {
                    doors: new Intl.ListFormat(getLanguage()).format(
                        doors.map(door => t('mapShell.place.quotedDoor', {name: door.name || t('map.selectiondoor')}))
                    )
                })
            );
    }
    const choice = reuse ? old : taskChoice(project, picked);
    Object.assign(entry, {role: deepCopyForgeJson(choice.role)});
    if (removesRow && old.kind === 'generator' && old.role.scope === 'zone') {
        const role = old.role,
            zone = project.zones.find(row => row.id === role.zoneId);
        if (!zone) throw Error(t('map.changedProject'));
        const rows = placementEntries(zone.nativeFields.PowerGeneratorPlacements),
            index = rows.findIndex(row => row.authorId === role.placementId);
        if (index < 0) throw Error(t('map.changedProject'));
        zone.nativeFields.PowerGeneratorPlacements = editPlacementList(zone.nativeFields.PowerGeneratorPlacements, {kind: 'remove', index});
    }
    pinFixedTaskObjectZone(project, entry, target);
    if (source.id !== target.id) moveFixedItem(project, itemId, target.id, position);
    else {
        const problems = fixedItemProblems(project, entry, null, '', target).filter(problem => problem.severity !== 'warning');
        if (problems.length) throw Error(problems.map(problem => problem.code).join(', '));
    }
}

/** 原生终端及定点引用共用同一事务，已有终端及其配置不变。 */
export function createOrdinaryTerminal(project: MapProject, data: NativeGameData, roomId: string, position: number[]): string {
    const room = project.rooms.find(row => row.id === roomId);
    if (!room) throw Error(t('map.changedProject'));
    const before = createNativeEditingView(project, data),
        draft = deepCopyForgeJson(before),
        binding = draft.bindings.zones[room.zoneId];
    if (!binding) throw Error(t('map.changedProject'));
    const layoutId = draft.bindings.layouts[binding.layoutId]?.id;
    if (layoutId === undefined) throw Error(t('map.changedProject'));
    const terminal = createTerminalPlacement(data),
        placementId = typeof terminal.authorId === 'string' ? terminal.authorId : '';
    if (!placementId) throw Error(t('map.changedProject'));
    editNativeBlock(draft, data, 'LevelLayout', layoutId, root => {
        const zone = nativeObjects(root.Zones).find(row => row.authorId === room.zoneId);
        if (!zone) throw Error(t('map.changedProject'));
        zone.ForbidTerminalsInZone = false;
        zone.TerminalPlacements = [...nativeObjects(zone.TerminalPlacements), terminal];
    });
    Object.assign(project, submitNativeEdit(project, before, draft, data));
    return placeFixedItem(project, roomId, {kind: 'terminal', role: {scope: 'zone', zoneId: room.zoneId, placementId}}, position);
}
