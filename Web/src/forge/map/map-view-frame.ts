import {isRecord} from '../json.ts';
import type {MapProject, MapRoom} from './map-types.ts';
import {gameEuler, gameYaw, mirrorRoomYaw, publishedToUnityLocal, unityLocalToPublished, viewEuler, viewYaw, type RoomPoseVector} from './room-pose.ts';

/** 工程里每一个房间局部位姿在游戏坐标（存盘、导出）与视图帧（three.js 画的那一帧）之间的换算，两个方向共用一张字段表。
 *  视图拿到的是 `projectToView` 的结果，拖动和选点的结果用 `fromView` 一族换回游戏坐标再写进工程。 */
export interface RoomFrameConversion {
    /** 房间局部的点（以预制体根为原点的米）。 */
    point(position: readonly number[], center: RoomPoseVector): RoomPoseVector;
    /** 只绕 +Y 的朝向：游戏里是 Unity 度数，视图里是弧度。 */
    yaw(value: number): number;
    /** 三轴转动：游戏里是 Unity 欧拉角（度），视图里是 XYZ 欧拉角（弧度）。 */
    euler(value: readonly number[]): RoomPoseVector;
    /** 模型自身局部的点（碰撞盒中心）：没有房间中心，只有镜像。 */
    local(position: readonly number[]): RoomPoseVector;
    /** 扫描圈外形的朝向：两边都是弧度，只差镜像。 */
    shapeYaw(value: number): number;
}
const origin: RoomPoseVector = [0, 0, 0];
export const toViewFrame: RoomFrameConversion = {
    point: unityLocalToPublished,
    yaw: viewYaw,
    euler: viewEuler,
    local: position => unityLocalToPublished(position, origin),
    shapeYaw: mirrorRoomYaw
};
export const toGameFrame: RoomFrameConversion = {
    point: publishedToUnityLocal,
    yaw: gameYaw,
    euler: gameEuler,
    local: position => publishedToUnityLocal(position, origin),
    shapeYaw: mirrorRoomYaw
};

/** 房间中心 c：原生房间取目录里那条 prefab 的足迹中心，其余（自建房、找不到的）是原点——与视图摆房间、导出定位用的是同一条规则。 */
export function roomCenterOf(rooms: readonly Pick<MapRoom, 'id' | 'sourcePrefab'>[], centers: ReadonlyMap<string, RoomPoseVector>) {
    const byRoom = new Map(rooms.map(room => [room.id, (room.sourcePrefab && centers.get(room.sourcePrefab)) || origin]));
    return (roomId: string | undefined): RoomPoseVector => (roomId !== undefined && byRoom.get(roomId)) || origin;
}

/** 整份工程的房间局部位姿按 `frame` 换一遍；不碰的字段原样共享。 */
export function convertRoomPoses<T extends Pick<MapProject, 'rooms'> & Partial<MapProject>>(
    project: T,
    frame: RoomFrameConversion,
    centerOf: (roomId: string | undefined) => RoomPoseVector
): T {
    const point = (roomId: string | undefined, position: readonly number[]) => frame.point(position, centerOf(roomId));
    const posed = <V extends {position: readonly number[]; yaw: number}>(roomId: string, value: V): V => ({
        ...value,
        position: point(roomId, value.position),
        yaw: frame.yaw(value.yaw)
    });
    const rotated = <V extends {roomId: string; position: readonly number[]; rotation: readonly number[]}>(value: V): V => ({
        ...value,
        position: point(value.roomId, value.position),
        rotation: frame.euler(value.rotation)
    });
    const next: Pick<MapProject, 'rooms'> & Partial<MapProject> = {
        ...project,
        rooms: project.rooms.map(room => ({
            ...room,
            enemySpawns: room.enemySpawns.map(row => posed(room.id, row)),
            ...(room.fixedItems ? {fixedItems: room.fixedItems.map(row => posed(room.id, row))} : {}),
            ...(room.respawnSacks ? {respawnSacks: room.respawnSacks.map(row => posed(room.id, row))} : {}),
            ...(room.dimensionLandings ? {dimensionLandings: room.dimensionLandings.map(row => posed(room.id, row))} : {})
        }))
    };
    // A placed scene scan keeps its point on the zone's native row (`map-native-scene-scan.ts`).
    if (project.zones?.some(zone => Array.isArray(zone.nativeFields?.WorldEventChainedPuzzleDatas)))
        next.zones = project.zones!.map(zone => {
            const rows = zone.nativeFields?.WorldEventChainedPuzzleDatas;
            if (!Array.isArray(rows)) return zone;
            const placed = rows.map(row => {
                const at = isRecord(row) && isRecord(row.authorPlacement) ? row.authorPlacement : null;
                return isRecord(row) && at && typeof at.roomId === 'string' && Array.isArray(at.position)
                    ? {...row, authorPlacement: {...at, position: point(at.roomId, at.position as number[])}}
                    : row;
            });
            return {...zone, nativeFields: {...zone.nativeFields, WorldEventChainedPuzzleDatas: placed}};
        });
    if (project.triggerZones)
        next.triggerZones = project.triggerZones.map(zone => ({
            ...rotated(zone),
            ...(zone.route ? {route: {...zone.route, points: zone.route.points.map(row => point(zone.roomId, row))}} : {})
        }));
    if (project.teleportAreas)
        next.teleportAreas = project.teleportAreas.map(area => ({
            ...rotated(area),
            ...(area.landing ? {landing: posed(area.roomId, area.landing)} : {})
        }));
    if (project.interactionPoints) next.interactionPoints = project.interactionPoints.map(rotated);
    if (project.placedModels)
        next.placedModels = project.placedModels.map(model => ({
            ...rotated(model),
            collider: {...model.collider, center: frame.local(model.collider.center)},
            ...(model.shotCollider ? {shotCollider: {...model.shotCollider, center: frame.local(model.shotCollider.center)}} : {})
        }));
    if (project.systemObjects)
        next.systemObjects = project.systemObjects.map(object => ({
            ...object,
            ...(object.position ? {position: point(object.roomId, object.position)} : {}),
            ...(object.yaw !== undefined ? {yaw: frame.yaw(object.yaw)} : {})
        }));
    if (project.waves)
        next.waves = project.waves.map(wave =>
            wave.spawn.kind === 'point' ? {...wave, spawn: {...wave.spawn, position: point(wave.spawn.roomId, wave.spawn.position)}} : wave
        );
    if (project.scanCoverage)
        next.scanCoverage = project.scanCoverage.map(entry => ({
            ...entry,
            rows: entry.rows.map(row => ({
                ...row,
                ...(row.position ? {position: {...row.position, position: point(row.position.roomId, row.position.position)}} : {}),
                ...(row.route ? {route: {...row.route, points: row.route.points.map(spot => ({...spot, position: point(spot.roomId, spot.position)}))}} : {}),
                ...(row.shape ? {shape: {...row.shape, yaw: frame.shapeYaw(row.shape.yaw)}} : {})
            }))
        }));
    if (project.extraction?.kind === 'point') next.extraction = posed(project.extraction.roomId, project.extraction);
    if (project.entryLanding) next.entryLanding = posed(project.entryLanding.roomId, project.entryLanding);
    return next as T;
}
