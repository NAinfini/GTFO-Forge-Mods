import type {MapFixedItem, MapProject, MapRoom} from './map-types.ts';
import type {RoomLibraryArchive} from '../room/room-library-model.ts';
import type {RoomPlacementCategory} from '../room/room-placement-markers.ts';
import {blankRoomDesignForRoom} from '../room/blank-room-recipe.ts';
import {blankRoomInstanceDesign} from './map-blank-room-ground.ts';
import {nativeRoomSlots} from '../room/native-room-slots.ts';

// 房间「摆放位」与地图「固定摆放」是两套数据、一套界面（FORGE-FRAMEWORK §4.5 W3）：这里把房间的摆放位按地图房间帧读出来，
// 供地图显示、固定摆放吸附，以及随机规则数「所在房间有几个可用摆放位」。

export interface MapRoomSlot {
    id: string;
    roomId: string;
    category: RoomPlacementCategory;
    position: [number, number, number];
    yaw: number;
}

/** 这间房的摆放位，按游戏坐标（预制体根 Unity 局部，朝向是 Unity 度数）给出，与工程里存的位姿同一帧；房间的明细还没加载、没有可读的摆放位数据时返回 null。 */
export function mapRoomSlots(project: MapProject, room: MapRoom, archive: RoomLibraryArchive | null | undefined = project.roomLibrary): MapRoomSlot[] | null {
    const design = archive ? blankRoomDesignForRoom(room, archive) : blankRoomInstanceDesign(room);
    if (!design) {
        // 原版房间：用离线从游戏预制体提取的原版摆放位（预制体根局部坐标）。
        const native = nativeRoomSlots(room.sourcePrefab);
        return native
            ? native.markers.map(marker => ({
                  id: marker.id,
                  roomId: room.id,
                  category: marker.category,
                  position: [...marker.position] as [number, number, number],
                  yaw: marker.yaw
              }))
            : null;
    }
    return (design.markers ?? []).map(marker => ({
        id: marker.id,
        roomId: room.id,
        category: marker.category,
        position: [...marker.position] as [number, number, number],
        yaw: marker.yaw
    }));
}

/** 固定摆放的这一件可以落在哪几类摆放位上。 */
export function fixedItemSlotCategories(item: MapFixedItem): readonly RoomPlacementCategory[] {
    switch (item.kind) {
        case 'terminal':
        case 'download-terminal':
        case 'uplink-terminal':
            return ['terminal'];
        case 'generator':
            return ['generator', 'generator-cluster'];
        case 'generator-cluster':
            return ['generator-cluster'];
        case 'hsu':
            return ['hsu', 'hsu-cluster'];
        case 'container':
            return ['container', 'container-secure', 'container-cluster'];
        case 'bulkhead-controller':
            return ['bulkhead-controller'];
        case 'item':
        case 'door-key':
            return ['small-item', 'big-item'];
    }
    return [];
}

/** 原版分发里随机物品分发表对应的摆放位类别：消耗品走小件物品位，大件拾取走搬运物品位。 */
export const distributionSlotCategory: Readonly<Record<string, RoomPlacementCategory>> = {
    ConsumableDistribution: 'small-item',
    BigPickupDistribution: 'big-item'
};

/** 区域内某类摆放位的总数；区域里有任何一间房没有可读的摆放位数据时返回 null（不拿不完整的数字充数）。 */
export function zoneSlotCount(project: MapProject, zoneId: string, categories: readonly RoomPlacementCategory[]): number | null {
    let count = 0;
    for (const room of project.rooms) {
        if (room.zoneId !== zoneId) continue;
        const slots = mapRoomSlots(project, room);
        if (!slots) return null;
        count += slots.filter(slot => categories.includes(slot.category)).length;
    }
    return count;
}

/** 随机模型规则能用的摆放位：规则各区域里大件位的总数（游戏只在大件位上抽点，与随机大件物品同一类）；任一区域没有可读数据时为 null。 */
export function modelRuleSlotCount(project: MapProject, rule: {zoneIds: readonly string[]}): number | null {
    let count = 0;
    for (const zoneId of rule.zoneIds) {
        const zone = zoneSlotCount(project, zoneId, [distributionSlotCategory.BigPickupDistribution]);
        if (zone === null) return null;
        count += zone;
    }
    return count;
}

/** 离给定点最近的、类别合适的摆放位（只在同一间房里找）。 */
export function nearestRoomSlot(slots: readonly MapRoomSlot[], categories: readonly RoomPlacementCategory[], position: readonly number[]): MapRoomSlot | null {
    let best: MapRoomSlot | null = null,
        distance = Infinity;
    for (const slot of slots) {
        if (!categories.includes(slot.category)) continue;
        const d = Math.hypot(slot.position[0] - position[0], slot.position[1] - (position[1] ?? 0), slot.position[2] - (position[2] ?? 0));
        if (d < distance) {
            distance = d;
            best = slot;
        }
    }
    return best;
}
