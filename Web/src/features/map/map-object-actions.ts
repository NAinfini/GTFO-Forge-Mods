import {deepCopyForgeJson} from '../../forge/json.ts';
/** 地图对象动作：复制先预览落点，确认后只提交一笔工程事务；Esc 不创建对象。
 * 纯函数只改 store.change 给的工程副本。三维查看只在选中身份仍有效时切换画布。 */
import {bulkheadKeyItemId, moveFixedEnemy, moveFixedItem} from '../../forge/map/map-fixed-placement.ts';
import {copyFixedEnemyInto, copyFixedItemInto, copyHostLinks, copyInteractionDeviceInto, copyPlacedModelInto} from '../../forge/map/map-object-copy.ts';
import {makeTriggerZoneId} from '../../forge/map/map-trigger-zone.ts';
import {confirmWith, type ConfirmOptions} from '../../shared/ui/alert-dialog.tsx';
import {interactionAppearance, interactionDeleteExtra, interactionDeviceImpact, removeInteractionDeviceInto} from '../../forge/map/map-place-objects.ts';
import {newMapObjectIdentity} from '../../forge/map/map-object-identity.ts';
import {impactText, replaceableDeleted, replacementChoices} from '../../forge/map/map-object-delete.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapState, MapSelection, MapSelectionType} from './state/map-state.ts';

/** 没有作者落点、只能看所属区域总览的选中：区域聚合行、随机规则与门的需求列表。 */
const zoneOverviewTypes: ReadonlySet<MapSelectionType> = new Set<MapSelectionType>([
    'enemy-budget',
    'random-item',
    'model-rule',
    'enemy-rule',
    'key',
    'power',
    'native-event',
    'terminal-command'
]);

/** 3D 里能指认的选中：原样保留，只校验它指得着——聚合行看所属区域在不在，定点对象按当前工程的真实
 *  归属补正 `roomId`；目标已不在工程里则返回 null。这里绝不把随机/聚合行换成另一个选中，检查器与
 *  3D 舞台读的必须是作者点的那一行。 */
export function selectionFor3D(project: MapProject, selection: MapSelection): MapSelection | null {
    if (zoneOverviewTypes.has(selection.type)) {
        const zoneId = selection.zoneId;
        return zoneId && project.zones.some(zone => zone.id === zoneId) ? selection : null;
    }
    if (selection.type === 'enemy') {
        const room = project.rooms.find(room => room.enemySpawns.some(enemy => enemy.id === selection.id));
        return room ? {...selection, roomId: room.id} : null;
    }
    if (selection.type === 'fixed-item') {
        const room = project.rooms.find(room => (room.fixedItems ?? []).some(item => item.id === selection.id));
        return room ? {...selection, roomId: room.id} : null;
    }
    if (selection.type === 'dimension-landing') {
        const room = project.rooms.find(room => room.dimensionLandings?.some(point => point.id === selection.id));
        return room ? {...selection, roomId: room.id} : null;
    }
    return selection;
}

type PendingCopy = {source: MapSelection; documentId: string | null; expeditionId: string | null; revision: number};
const pendingCopies = new WeakMap<MapState, PendingCopy>();
const copySource = (project: MapProject, selection: MapSelection): {roomId: string; name: string} | null => {
    if (selection.type === 'enemy') {
        const room = project.rooms.find(row => row.enemySpawns.some(item => item.id === selection.id));
        const item = room?.enemySpawns.find(row => row.id === selection.id);
        return room && item ? {roomId: room.id, name: item.enemyId} : null;
    }
    if (selection.type === 'fixed-item') {
        const room = project.rooms.find(row => row.fixedItems?.some(item => item.id === selection.id));
        const item = room?.fixedItems?.find(row => row.id === selection.id);
        if (
            !room ||
            !item ||
            (item.kind !== 'item' && item.kind !== 'container') ||
            (item.kind === 'item' && (item.objectiveCargo || item.itemId === bulkheadKeyItemId))
        )
            return null;
        if (
            item.kind === 'container' &&
            project.rooms
                .flatMap(row => row.fixedItems ?? [])
                .some(child => child.containerId === item.id && (child.kind !== 'item' || child.objectiveCargo || child.itemId === bulkheadKeyItemId))
        )
            return null;
        return {roomId: room.id, name: item.kind === 'container' ? item.containerType : String(item.itemId)};
    }
    if (selection.type === 'model') {
        const model = project.placedModels?.find(row => row.id === selection.id);
        return model ? {roomId: model.roomId, name: model.name} : null;
    }
    if (selection.type === 'interaction-point') {
        const point = project.interactionPoints?.find(row => row.id === selection.id),
            model = interactionAppearance(project, selection.id);
        return point && model ? {roomId: model.roomId, name: point.name} : null;
    }
    if (selection.type === 'trigger-zone') {
        const zone = project.triggerZones?.find(row => row.id === selection.id);
        return zone ? {roomId: zone.roomId, name: zone.name} : null;
    }
    return null;
};
export const objectCanCopy = (project: MapProject, selection: MapSelection): boolean =>
    selection.type === 'enemy-budget'
        ? project.zones.some(zone => zone.id === selection.zoneId && zone.enemies.some(row => row.id === selection.id))
        : !!copySource(project, selection);

/** Start a preview without adding an object. Esc clears the store placement and invalidates this pending copy. */
export async function beginObjectCopy(store: MapState, selection: MapSelection): Promise<boolean> {
    const request = store.prepareSelection();
    if (!(await request.ready) || !request.current()) return false;
    const project = store.doc.project;
    if (project && selection.type === 'enemy-budget') {
        const source = project.zones.find(zone => zone.id === selection.zoneId)?.enemies.find(row => row.id === selection.id);
        if (!source) {
            store.report(Error(t('mapShell.transferMissing')));
            return false;
        }
        const copy = structuredClone(source);
        copy.id = newMapObjectIdentity(source.id);
        const added = store.change(
            next => {
                next.zones.find(zone => zone.id === selection.zoneId)!.enemies.push(copy);
            },
            {select: {type: 'enemy-budget', id: copy.id, zoneId: selection.zoneId}}
        );
        if (added) store.inspect();
        return added;
    }
    if (project && selection.type === 'model') {
        const linked = (project.interactionPoints ?? []).filter(point => point.appearance?.placedModelId === selection.id);
        if (linked.length > 1) {
            store.report(Error(t('mapOutline.sharedAppearanceCopy')));
            return false;
        }
        if (linked.length === 1) selection = {id: linked[0].id, type: 'interaction-point', roomId: selection.roomId};
    }
    const source = project && copySource(project, selection);
    if (!source) {
        store.report(Error(t('mapShell.place.noDuplicate')));
        return false;
    }
    const target = {...selection, roomId: source.roomId};
    if (!(await store.setSelection(target, {request})) || !request.current()) return false;
    const {documentId, expeditionId, revision} = store.doc;
    store.beginPointPlacement();
    pendingCopies.set(store, {source: target, documentId, expeditionId, revision});
    return true;
}
export function pendingObjectCopy(store: MapState): {target: MapSelection; name: string} | undefined {
    const pending = pendingCopies.get(store),
        project = store.doc.project,
        placing = store.sel.pointPlacement;
    if (
        !pending ||
        !project ||
        store.closed ||
        store.doc.documentId !== pending.documentId ||
        store.doc.expeditionId !== pending.expeditionId ||
        store.doc.revision !== pending.revision ||
        placing?.type !== pending.source.type ||
        placing.id !== pending.source.id
    ) {
        pendingCopies.delete(store);
        return;
    }
    const source = copySource(project, pending.source);
    if (!source) {
        pendingCopies.delete(store);
        return;
    }
    return {target: pending.source, name: source.name};
}
export async function commitObjectCopy(store: MapState, roomId: string, position: readonly number[]): Promise<boolean> {
    const pending = pendingCopies.get(store),
        visible = pendingObjectCopy(store);
    if (!pending || !visible || position.length !== 3 || position.some(value => !Number.isFinite(value))) return false;
    const project = store.doc.project!,
        room = project.rooms.find(row => row.id === roomId);
    if (!room) {
        store.report(Error(t('mapCanvas.transferRoomMissing')));
        return false;
    }
    if (!(await store.prepareContextChange()) || !pendingObjectCopy(store)) return false;
    const source = pending.source,
        select: MapSelection = {id: '', type: source.type, roomId};
    const written = store.change(
        next => {
            if (source.type === 'enemy') {
                const created = copyFixedEnemyInto(next, source.roomId!, source.id);
                if (!created) throw Error(t('mapShell.transferMissing'));
                moveFixedEnemy(next, created.id, roomId, position);
                Object.assign(select, created, {roomId});
            } else if (source.type === 'fixed-item') {
                const created = copyFixedItemInto(next, source.roomId!, source.id);
                if (!created) throw Error(t('mapShell.place.noDuplicate'));
                moveFixedItem(next, created.id, roomId, position);
                Object.assign(select, created, {roomId});
            } else if (source.type === 'model') {
                const created = copyPlacedModelInto(next, source.id),
                    model = next.placedModels!.find(row => row.id === created.id)!;
                model.roomId = roomId;
                model.position = [position[0], position[1], position[2]];
                Object.assign(select, created, {roomId});
            } else if (source.type === 'interaction-point') {
                const created = copyInteractionDeviceInto(next, source.id);
                Object.assign(select, moveInteractionDeviceInto(next, created.id, roomId, position));
            } else if (source.type === 'trigger-zone') {
                const original = next.triggerZones?.find(row => row.id === source.id);
                if (!original) throw Error(t('mapShell.transferMissing'));
                const clone = deepCopyForgeJson(original);
                clone.id = makeTriggerZoneId();
                clone.roomId = roomId;
                clone.position = [position[0], position[1], position[2]];
                next.triggerZones!.push(clone);
                copyHostLinks(next, 'trigger_zone', original.id, clone.id);
                Object.assign(select, {id: clone.id, type: 'trigger-zone', roomId});
            }
        },
        {select}
    );
    if (written) {
        pendingCopies.delete(store);
        store.cancelPointPlacement();
        store.inspect();
    }
    return written;
}

export function moveInteractionDeviceInto(project: MapProject, id: string, roomId: string, position: readonly number[]): MapSelection {
    const point = project.interactionPoints?.find(row => row.id === id);
    const appearance = interactionAppearance(project, id);
    if (!point || !appearance || !project.rooms.some(row => row.id === roomId) || position.length !== 3 || position.some(value => !Number.isFinite(value)))
        throw Error(t('mapOutline.missingAppearance'));
    if ((project.interactionPoints ?? []).some(row => row.id !== id && row.appearance?.placedModelId === appearance.id))
        throw Error(t('mapOutline.sharedAppearanceMove'));
    appearance.roomId = roomId;
    appearance.position = [position[0], position[1], position[2]];
    point.roomId = roomId;
    point.position = [...appearance.position];
    point.rotation = [...appearance.rotation];
    return {id, type: 'interaction-point', roomId};
}

/** 删除确认窗里的「换成另一个对象」：要删的几件里正好一件被行为用着、且本关有同类对象时才给。 */
export function replacementChoice(
    project: MapProject,
    selection: {type: string; id: string},
    extraIds: readonly string[] = []
): Pick<ConfirmOptions, 'choice'> {
    const from = replaceableDeleted(project, selection, extraIds),
        items = from ? replacementChoices(project, from) : [];
    return items.length ? {choice: {label: t('mapAdd.deleteReplaceLabel'), none: t('mapAdd.deleteReplaceNone'), items}} : {};
}

export async function deleteInteractionDevice(store: MapState, id: string, appearance: 'keep' | 'delete'): Promise<boolean> {
    const documentId = store.doc.documentId,
        expeditionId = store.doc.expeditionId;
    if (!(await store.prepareContextChange()) || store.closed || store.doc.documentId !== documentId || store.doc.expeditionId !== expeditionId) return false;
    const project = store.doc.project,
        point = project?.interactionPoints?.find(row => row.id === id),
        revision = store.doc.revision;
    if (!project || !point) return false;
    const answer = await confirmWith({
        title: t(appearance === 'keep' ? 'mapOutline.removeInteraction' : 'mapOutline.deleteWholeDevice'),
        message: ({choice}) =>
            t(appearance === 'keep' ? 'mapOutline.removeInteractionPrompt' : 'mapOutline.deleteDevicePrompt', {
                impact: impactText(interactionDeviceImpact(project, id, appearance, choice || undefined)) || t('mapOutline.noExternalImpact')
            }),
        confirmLabel: t('map.delete'),
        danger: true,
        ...replacementChoice(project, {id, type: 'interaction-point'}, interactionDeleteExtra(project, id, appearance))
    });
    if (!answer) return false;
    if (store.closed || store.doc.documentId !== documentId || store.doc.expeditionId !== expeditionId || store.doc.revision !== revision) return false;
    return store.undoableDelete(t('map.deletedNamed', {name: point.name}), () =>
        store.change(next => removeInteractionDeviceInto(next, id, appearance, answer.choice || undefined), {
            select: {id: point.roomId, type: 'room', roomId: point.roomId}
        })
    );
}
