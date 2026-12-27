import {createListeners} from '../lib/listeners.ts';
import {readRoomPlacementMarkers, type RoomPlacementMarker} from './room-placement-markers.ts';

// 原版房间自带的摆放位（候选位）：离线从游戏预制体提取（Tools/Models/room_parts.py，类别与房间工坊 14 类一致），
// 随房间明细 `descriptor.placements` 发布。明细加载时登记在这里，按原版预制体路径取用；还没加载的房间返回 undefined，不拿空数组充数。

export interface NativeRoomSlots {
    markers: readonly RoomPlacementMarker[];
    center: [number, number, number];
}
const bySourcePrefab = new Map<string, NativeRoomSlots>();
let revision = 0;
const listeners = createListeners();

/** 登记一间原版房间的摆放位；数据不合 14 类摆放位规则时直接抛错，不静默丢弃。 */
export function registerNativeRoomSlots(sourcePrefab: string, placements: unknown, center: [number, number, number]): void {
    if (bySourcePrefab.has(sourcePrefab)) return;
    bySourcePrefab.set(sourcePrefab, {
        markers: Object.freeze(readRoomPlacementMarkers((placements as readonly Record<string, unknown>[]).map(({sourceId: _source, ...row}) => row))),
        center
    });
    revision++;
    listeners.emit();
}
export const nativeRoomSlots = (sourcePrefab: string | undefined): NativeRoomSlots | undefined =>
    sourcePrefab === undefined ? undefined : bySourcePrefab.get(sourcePrefab);
export const nativeRoomSlotsRevision = () => revision;
export const subscribeNativeRoomSlots = listeners.subscribe;
