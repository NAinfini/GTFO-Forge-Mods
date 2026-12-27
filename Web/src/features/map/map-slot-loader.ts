import {useEffect, useSyncExternalStore} from 'react';
import {loadNativeRoom} from '../../shared/api/native-room-detail.ts';
import {isBlankRoomResourceKey} from '../../forge/room/blank-room-design.ts';
import {nativeRoomSlots, nativeRoomSlotsRevision, subscribeNativeRoomSlots} from '../../forge/room/native-room-slots.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {NativeRoomCatalogTemplate} from '../../forge/map/map-catalog.ts';

const pending = new Map<string, Promise<void>>();

/** 工程里原版房间的摆放位随房间明细发布；还没读过的房间在这里读一次（同一间房并发只读一次），读完后登记，地图才能显示、吸附和计数。 */
export function ensureNativeRoomSlots(project: MapProject, templates: readonly NativeRoomCatalogTemplate[]): Promise<void> {
    const reads: Promise<void>[] = [];
    for (const room of project.rooms) {
        const prefab = room.sourcePrefab;
        if (!prefab || isBlankRoomResourceKey(prefab) || nativeRoomSlots(prefab)) continue;
        const template = templates.find(row => row.sourcePrefab === prefab);
        if (!template) continue;
        let read = pending.get(prefab);
        if (!read) {
            read = loadNativeRoom(template)
                .then(() => undefined)
                .finally(() => pending.delete(prefab));
            pending.set(prefab, read);
        }
        reads.push(read);
    }
    return Promise.all(reads).then(() => undefined);
}

/** 属性面板用：保证本工程原版房间的摆放位读到，登记后重画。 */
export function useNativeRoomSlots(project: MapProject | null, templates: readonly NativeRoomCatalogTemplate[]): number {
    const revision = useSyncExternalStore(subscribeNativeRoomSlots, nativeRoomSlotsRevision);
    useEffect(() => {
        if (project) void ensureNativeRoomSlots(project, templates).catch(error => console.error('native room slots', error));
    }, [project, templates, revision]);
    return revision;
}
