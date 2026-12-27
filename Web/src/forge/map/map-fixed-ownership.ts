/** 定点物品的归属闭包：一件东西被删时，凡是靠它存在的定点记录在同一次工程改动里一起走。
 *
 *  - 原生摆放行（终端、发电机规则）：定点设备按摆放身份（`placementId`）认它，行没了设备就没有归属；
 *  - 门的供电：门不再要发电机（或整扇门被撤掉）时，指向这扇门的定点发电机没有目标；
 *  - 容器：里面装的物品位置由容器决定，容器没了它们无处可放；
 *  - 隔离门控制器：作者点就是那台 DC，删掉它连同所在区域的控制器行一起撤，它开的门变成没有 DC 的隔离门；
 *  - 具名对象与挂载：挂在被删物品上的行为随之卸下，失效的名字一起回收（`removeWithMountedHosts`）。
 *
 *  校验（`fixedTaskObjectProblems` 等）不放宽：手工写出来的悬空记录照旧被点名，这里只负责
 *  「作者的一次删除不制造悬空记录」。所有入口（右栏删除、Delete 键、终端 / 摆放列表、门条件）共用这一处。 */
import type {MapFixedItem, MapProject} from './map-types.ts';
import type {NativeEditingDocument} from './map-native-types.ts';
import {nativeObjects} from './map-native-values.ts';
import {removeWithMountedHosts} from './map-mounts.ts';
import {removeBulkheadControllerRow} from './map-objective-layers.ts';

/** 删掉 `owned` 选中的定点物品，连同装在被删容器里的物品，并回收失效的未挂载名字。返回删掉的件数。 */
export function removeFixedItems(project: MapProject, owned: (item: MapFixedItem) => boolean): number {
    const removed = new Set<string>();
    for (const room of project.rooms) for (const item of room.fixedItems ?? []) if (owned(item)) removed.add(item.id);
    if (!removed.size) return 0;
    for (const room of project.rooms)
        for (const item of room.fixedItems ?? []) if (item.containerId !== undefined && removed.has(item.containerId)) removed.add(item.id);
    const controllerZones = new Set(
        project.rooms.filter(room => room.fixedItems?.some(item => item.kind === 'bulkhead-controller' && removed.has(item.id))).map(room => room.zoneId)
    );
    removeWithMountedHosts(project, () => {
        for (const room of project.rooms)
            if (room.fixedItems?.some(item => removed.has(item.id))) room.fixedItems = room.fixedItems.filter(item => !removed.has(item.id));
        for (const zoneId of controllerZones)
            if (project.native && !project.rooms.some(room => room.zoneId === zoneId && room.fixedItems?.some(item => item.kind === 'bulkhead-controller')))
                removeBulkheadControllerRow(project, zoneId);
    });
    return removed.size;
}
export const removeFixedItem = (project: MapProject, itemId: string): number => removeFixedItems(project, item => item.id === itemId);

/** 指向这扇门供电的定点发电机。 */
export const ownedByDoorPower =
    (doorId: string) =>
    (item: MapFixedItem): boolean =>
        item.kind === 'generator' && item.role.scope === 'door' && item.role.doorId === doorId;

const placementFields = ['TerminalPlacements', 'PowerGeneratorPlacements'] as const;
const placementIds = (document: NativeEditingDocument): Set<string> =>
    new Set(
        (document.blocks.LevelLayout ?? []).flatMap(layout =>
            nativeObjects(layout.Zones).flatMap(zone =>
                placementFields.flatMap(field => nativeObjects(zone[field]).flatMap(row => (typeof row.authorId === 'string' ? [row.authorId] : [])))
            )
        )
    );

/** 一次原生编辑里被删掉的终端 / 发电机摆放行，连同按身份认它们的定点设备一起撤掉。
 *  只处理这次编辑删掉的行：原本就悬空的记录不动，留给校验点名。 */
export function releaseRemovedPlacements(project: MapProject, before: NativeEditingDocument, after: NativeEditingDocument): void {
    const kept = placementIds(after),
        gone = new Set([...placementIds(before)].filter(id => !kept.has(id)));
    if (!gone.size) return;
    removeFixedItems(project, item =>
        item.kind === 'terminal' ? gone.has(item.role.placementId) : item.kind === 'generator' && item.role.scope === 'zone' && gone.has(item.role.placementId)
    );
}
