import {deepCopyForgeJson} from '../json.ts';
import {mapFeatureMountIds} from './map-mounts.ts';
import {bulkheadKeyItemId, placeFixedEnemy, placeFixedItem} from './map-fixed-placement.ts';
import {makeInteractionPointId} from './map-interaction-point.ts';
import {makePlacedModelId} from './map-placed-model.ts';
import {makeTriggerZoneId} from './map-trigger-zone.ts';
import {levelObjectFor} from './map-level-objects.ts';
import {interactionAppearance} from './map-place-objects.ts';
import {identityChanges, newMapObjectIdentity, rewriteIdentities} from './map-object-identity.ts';
import type {MapProject} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** 地图对象的原地复制（同一房间、同一位置）：定点敌人、普通物品与容器、摆放模型、交互装置、区域敌人行。复制按钮、多选复制与
 *  `object.duplicate` 共用；对象挂着的世界对象和行为挂载一起复制。 */
export type MapObjectCopyType = 'enemy' | 'fixed-item' | 'model' | 'interaction-point' | 'trigger-zone' | 'enemy-budget';
export interface MapObjectCopy {
    id: string;
    type: MapObjectCopyType;
    roomId?: string;
    zoneId?: string;
}
/** 复制定点敌人的事务步骤；外层确认落点后才调用。随机规则不受影响。 */
export function copyFixedEnemyInto(project: MapProject, roomId: string, enemyId: string): MapObjectCopy | null {
    const room = project.rooms.find(row => row.id === roomId),
        source = room?.enemySpawns.find(row => row.id === enemyId);
    if (!room || !source) return null;
    const selection: MapObjectCopy = {id: placeFixedEnemy(project, roomId, source.enemyId, [...source.position], source.typeId), type: 'enemy', roomId};
    const copy = room.enemySpawns.find(row => row.id === selection.id)!;
    copy.intent = deepCopyForgeJson(source.intent);
    copy.yaw = source.yaw;
    copyHostLinks(project, 'enemy', source.id, copy.id);
    return selection;
}

/** 复制普通物品或容器的事务步骤；唯一任务角色与任务货物直接拒绝。 */
export function copyFixedItemInto(project: MapProject, roomId: string, itemId: string): MapObjectCopy | null {
    const room = project.rooms.find(row => row.id === roomId),
        source = room?.fixedItems?.find(row => row.id === itemId);
    if (
        !room ||
        !source ||
        (source.kind !== 'item' && source.kind !== 'container') ||
        (source.kind === 'item' && (source.objectiveCargo || source.itemId === bulkheadKeyItemId))
    )
        return null;
    const children = source.kind === 'container' ? project.rooms.flatMap(row => row.fixedItems ?? []).filter(row => row.containerId === source.id) : [];
    if (children.some(item => item.kind !== 'item' || item.objectiveCargo || item.itemId === bulkheadKeyItemId)) return null;
    const id =
        source.kind === 'container'
            ? placeFixedItem(project, roomId, {kind: 'container', containerType: source.containerType, ...(source.lock ? {lock: source.lock} : {})}, [
                  ...source.position
              ])
            : placeFixedItem(
                  project,
                  roomId,
                  {kind: 'item', itemId: source.itemId, amount: source.amount, reference: source.reference, containerId: source.containerId},
                  [...source.position]
              );
    const selection: MapObjectCopy = {id, type: 'fixed-item', roomId},
        ids = new Map([[source.id, id]]),
        behaviors = new Map<string, string>();
    const created = room.fixedItems!.find(row => row.id === id)!;
    created.yaw = source.yaw;
    if (source.kind === 'container' && created.kind === 'container' && source.taskItemsOnly !== undefined) created.taskItemsOnly = source.taskItemsOnly;
    if (source.kind === 'item' && created.kind === 'item' && source.startsOff !== undefined) created.startsOff = source.startsOff;
    for (const item of children) {
        if (item.kind !== 'item') continue;
        const child = placeFixedItem(project, roomId, {kind: 'item', itemId: item.itemId, amount: item.amount, reference: item.reference, containerId: id}, [
            ...item.position
        ]);
        const copy = room.fixedItems!.find(row => row.id === child)!;
        copy.yaw = item.yaw;
        if (copy.kind === 'item' && item.startsOff !== undefined) copy.startsOff = item.startsOff;
        ids.set(item.id, child);
    }
    for (const [from, to] of ids) copyHostLinks(project, 'item', from, to, ids, behaviors);
    return selection;
}

export function copyHostLinks(
    project: MapProject,
    category: 'model' | 'interaction_point' | 'trigger_zone' | 'item' | 'enemy',
    from: string,
    to: string,
    ids: ReadonlyMap<string, string> = new Map([[from, to]]),
    copiedBehaviors: Map<string, string> = new Map()
): void {
    const host = levelObjectFor(project, category, from);
    if (!host) return;
    const replacement = {...deepCopyForgeJson(host), id: `object:${crypto.randomUUID()}`, target: to, name: host.name};
    let suffix = 2;
    while (project.levelObjects.some(row => row.name === replacement.name)) replacement.name = `${host.name} (${suffix++})`;
    project.levelObjects.push(replacement);
    // 机关持有的挂载不跟着普通复制走：要带机关用机关的「复制到别的地方」。
    const owned = mapFeatureMountIds(project);
    for (const mount of project.mounts.filter(row => row.host === host.id && !owned.has(row.id))) {
        const id = `mount:${crypto.randomUUID()}`;
        const copy = {...deepCopyForgeJson(mount), id, host: replacement.id};
        if (copy.inputs) copy.inputs = rewriteIdentities(copy.inputs, identityChanges(ids));
        const reference = project.behaviors?.references.find(row => row.id === mount.behavior);
        const document = reference?.behavior && project.behaviors?.definitions.find(row => row.document.id === reference.behavior)?.document;
        if (document && [...ids.keys()].some(old => JSON.stringify(document).includes(old))) {
            let newReference = copiedBehaviors.get(reference.id);
            if (!newReference) {
                const clone = {...rewriteIdentities(document, identityChanges(ids)), id: newMapObjectIdentity(document.id)};
                project.behaviors!.definitions.push({document: clone});
                newReference = `behavior-ref:${crypto.randomUUID()}`;
                project.behaviors!.references.push({id: newReference, behavior: clone.id});
                copiedBehaviors.set(reference.id, newReference);
            }
            copy.behavior = newReference;
        }
        project.mounts.push(copy);
    }
}

/** Mutate a disposable project copy inside one store.change. Missing appearances remain repairable,
 * but they cannot be duplicated into a second silently broken device. */
export function copyInteractionDeviceInto(project: MapProject, id: string): MapObjectCopy {
    const point = project.interactionPoints?.find(row => row.id === id);
    if (!point) throw Error(t('mapShell.transferMissing'));
    const appearance = interactionAppearance(project, id);
    if (!appearance) throw Error(t('mapOutline.missingAppearance'));
    const nextModel = deepCopyForgeJson(appearance),
        nextPoint = deepCopyForgeJson(point);
    nextModel.id = makePlacedModelId();
    nextPoint.id = makeInteractionPointId();
    nextPoint.appearance = {placedModelId: nextModel.id};
    nextPoint.roomId = nextModel.roomId;
    project.placedModels!.push(nextModel);
    project.interactionPoints!.push(nextPoint);
    const ids = new Map([
            [appearance.id, nextModel.id],
            [point.id, nextPoint.id]
        ]),
        behaviors = new Map<string, string>();
    copyHostLinks(project, 'model', appearance.id, nextModel.id, ids, behaviors);
    copyHostLinks(project, 'interaction_point', point.id, nextPoint.id, ids, behaviors);
    return {id: nextPoint.id, type: 'interaction-point', roomId: nextPoint.roomId};
}

export function copyPlacedModelInto(project: MapProject, id: string): MapObjectCopy {
    const source = project.placedModels?.find(row => row.id === id);
    if (!source) throw Error(t('mapShell.transferMissing'));
    const copy = deepCopyForgeJson(source);
    copy.id = makePlacedModelId();
    copy.name = t('mapMedia.copyName', {name: source.name});
    project.placedModels!.push(copy);
    copyHostLinks(project, 'model', source.id, copy.id);
    return {id: copy.id, type: 'model', roomId: copy.roomId};
}

/** 复制触发区的事务步骤：同一位置、同一形状，挂着的行为一起复制。 */
export function copyTriggerZoneInto(project: MapProject, id: string): MapObjectCopy {
    const source = project.triggerZones?.find(row => row.id === id);
    if (!source) throw Error(t('mapShell.transferMissing'));
    const copy = deepCopyForgeJson(source);
    copy.id = makeTriggerZoneId();
    project.triggerZones!.push(copy);
    copyHostLinks(project, 'trigger_zone', source.id, copy.id);
    return {id: copy.id, type: 'trigger-zone', roomId: copy.roomId};
}

/** 复制一个对象，返回副本；复制不了（任务专用、对象已不在）返回 null。 */
export function duplicateMapObject(project: MapProject, value: {type: MapObjectCopyType; id: string; zoneId?: string}): MapObjectCopy | null {
    const roomOf = (found: (room: MapProject['rooms'][number]) => boolean) => project.rooms.find(found)?.id;
    if (value.type === 'enemy') {
        const roomId = roomOf(room => room.enemySpawns.some(row => row.id === value.id));
        return roomId ? copyFixedEnemyInto(project, roomId, value.id) : null;
    }
    if (value.type === 'fixed-item') {
        const roomId = roomOf(room => !!room.fixedItems?.some(row => row.id === value.id));
        return roomId ? copyFixedItemInto(project, roomId, value.id) : null;
    }
    if (value.type === 'model') return project.placedModels?.some(row => row.id === value.id) ? copyPlacedModelInto(project, value.id) : null;
    if (value.type === 'interaction-point')
        return project.interactionPoints?.some(row => row.id === value.id) ? copyInteractionDeviceInto(project, value.id) : null;
    if (value.type === 'trigger-zone') return project.triggerZones?.some(row => row.id === value.id) ? copyTriggerZoneInto(project, value.id) : null;
    const zone = project.zones.find(row => row.id === value.zoneId),
        source = zone?.enemies.find(row => row.id === value.id);
    if (!zone || !source) return null;
    const created = deepCopyForgeJson(source);
    created.id = newMapObjectIdentity(source.id);
    zone.enemies.push(created);
    return {type: 'enemy-budget', id: created.id, zoneId: zone.id};
}
