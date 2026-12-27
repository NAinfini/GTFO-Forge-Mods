/** 地图工坊 2D 结构图的投影：作品 → 区卡片（房间小卡、区内门、空门洞、内容条）、区域门、跨区回环。
 *  纯函数，不排版：房间的游戏坐标、门的朝向和作者拖过的区位置原样带出，位置由 `map-graph-layout.ts` 按这份投影排出来。 */
import type {MapProject, MapRoom, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {placedExits, roomExitStates, roomRoot, type RoomSide} from '../../../forge/map/map-room-layout.ts';
import {doorwayOpenings, doorwayUse, plugOpening, type RoomDoorProfile} from '../../../forge/room/room-door-match.ts';
import {resolveSeam} from '../../../forge/room/room-seam.ts';
import {zoneAliases, zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {zoneLayer} from '../../../forge/map/map-objective-layers.ts';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import {bloodDoorOf} from '../../../forge/map/map-blood-door.ts';
import {roomAltitude} from '../../../forge/map/map-room-altitude.ts';
import {roomLinkBypassedZones, type RoomLinkCandidate} from '../../../forge/map/map-room-links.ts';
import {nativeObject} from '../../../forge/map/map-native-values.ts';
import {projectNativeBlock} from '../../../forge/map/map-native-lookup.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {MapDiagramObject} from '../canvas/map-diagram-objects.ts';
import type {MapSelection} from '../state/map-selection.ts';

/** 「看什么」的几种看法；`all` 什么都不压暗。 */
export type GraphLens = 'all' | 'enemy' | 'supply' | 'keys' | 'alarm' | 'mission';
export const graphLenses: readonly GraphLens[] = ['all', 'enemy', 'supply', 'keys', 'alarm', 'mission'];
export type DoorKind = 'none' | 'weak' | 'security' | 'apex' | 'bulkhead';
export type DoorBadge = {kind: 'key' | 'cells' | 'sealed' | 'alarm' | 'scan' | 'blood'; count?: number};

export interface GraphFreeDoorway {
    doorwayId: string;
    side: string;
    size: string;
}
export interface GraphRoom {
    id: string;
    name: string;
    /** 作者写的整名（中英连写时两种都在），给悬停提示。 */ fullName: string;
    altitude: number;
    /** 房间在关卡里的平面位置（游戏坐标 x、z，米）；还没落到格子上时为 null。结构图按它排上下左右。 */ at: [number, number] | null;
    entry: boolean;
    free: GraphFreeDoorway[];
}
/** 区内一扇门：父房间 → 子房间。 */
export interface GraphInnerDoor {
    id: string;
    fromRoomId: string;
    toRoomId: string;
    kind: DoorKind;
    size: string;
    /** 门开在父房间的哪一面（游戏里的朝向）；算不出时为 null。 */ side: RoomSide | null;
    selection: MapSelection;
}
export interface GraphChip {
    key: string;
    lens: Exclude<GraphLens, 'all'>;
    group: MapDiagramObject['group'];
    name: string;
    count: number;
    art?: string;
    selection: MapSelection;
}
export interface GraphZone {
    id: string;
    number: string;
    title: string;
    name: string;
    layer: 0 | 1 | 2;
    parentZoneId: string | null;
    /** 作者在图上拖过的位置（`MapZone.graphAt`）；没拖过为 null。 */ pinned: {x: number; y: number} | null;
    rooms: GraphRoom[];
    doors: GraphInnerDoor[];
    chips: GraphChip[];
    /** 敌人只数：随机预算与定点是确数；没写预算时按原版刷怪行估一个范围；读不出时为 null。 */
    enemies: {min: number; max: number; named: {name: string; count: number}[]} | null;
}
/** 区域门：父区里的房间 → 子区入口房间。 */
export interface GraphZoneDoor {
    id: string;
    name: string;
    fromZoneId: string;
    toZoneId: string;
    fromRoomId: string;
    toRoomId: string;
    kind: DoorKind;
    size: string;
    /** 门开在父区那间房的哪一面；算不出时为 null。 */ side: RoomSide | null;
    badges: DoorBadge[];
    selection: MapSelection;
}
/** 一对对齐的洞口：作者选了连通（`candidate.link`）或封住（没有行）。 */
export interface GraphLoop {
    candidate: RoomLinkCandidate;
    aZoneId: string;
    bZoneId: string;
    bypass: string[];
}
export interface MapGraph {
    zones: GraphZone[];
    zoneDoors: GraphZoneDoor[];
    loops: GraphLoop[];
}

const planeOf = ([x, , z]: readonly number[]): [number, number] => [x!, z!];
const sizeText = (sizes: readonly string[]) => sizes.map(size => size.replace('x', '×')).join(' / ');
/** 内容条落在哪一种看法下：钥匙、电池、发电机算「钥匙与电源」，其余任务物品与终端算「任务」。 */
function chipLens(object: MapDiagramObject): GraphChip['lens'] {
    if (object.group === 'enemy') return 'enemy';
    if (object.group === 'supply') return 'supply';
    if (
        object.group === 'mission' &&
        (object.art?.startsWith('keycard') || object.art === 'generator' || object.key.startsWith('power:') || object.itemId === 131)
    )
        return 'keys';
    return 'mission';
}
/** 选中对象对应的看法：选中钥匙、电池就看「钥匙与电源」；选中房间、区、门不改看法。 */
export function lensForSelection(graph: MapGraph, selection: MapSelection | null): GraphLens | null {
    if (!selection) return 'all';
    if (selection.type === 'enemy' || selection.type === 'enemy-budget') return 'enemy';
    for (const zone of graph.zones)
        for (const chip of zone.chips) if (chip.selection.type === selection.type && chip.selection.id === selection.id) return chip.lens;
    return null;
}

interface GraphInput {
    /** 当前维度与范围里看得见的那一份（`scopedProject`）。 */
    scoped: MapProject;
    /** 完整作品：门、区入口、原生块按它查。 */
    source: MapProject;
    /** 落定格位的作品（`doc.grid()`）：空门洞与回环按它算。 */
    grid: MapProject;
    profileOf: (room: MapRoom) => RoomDoorProfile;
    templates: readonly NativeRoomTemplate[];
    objects: readonly MapDiagramObject[];
    data: NativeGameData | null;
    /** 各区的敌人只数：区域平衡账本（`zoneEnemyTotals`）；按文档版本算一次，由调用方给。 */
    enemyTotals: ReadonlyMap<string, {min: number; max: number}> | null;
    links: readonly RoomLinkCandidate[];
}

export function buildMapGraph({scoped, source, grid, profileOf, templates, objects, data, enemyTotals, links}: GraphInput): MapGraph {
    const aliases = zoneAliases(source),
        zoneIds = new Set(scoped.zones.map(zone => zone.id));
    const roomById = new Map(source.rooms.map(room => [room.id, room])),
        gridRoom = new Map(grid.rooms.map(room => [room.id, room]));
    const doorway = (room: MapRoom, id: string) => profileOf(room).doors.find(row => row.id === id);
    /** 进这间房的门开在父房间的哪一面：按父房间落定的格位与转向算。 */
    const entrySide = (room: MapRoom): RoomSide | null => {
        const parent = room.connection && gridRoom.get(room.connection.fromRoomId);
        if (!parent?.tile) return null;
        return placedExits(profileOf(parent), parent.tile).exits.find(exit => exit.doorway.id === room.connection!.fromDoorwayId)?.side ?? null;
    };
    const connectionSize = (room: MapRoom) => {
        const edge = room.connection,
            parent = edge && roomById.get(edge.fromRoomId);
        if (!edge || !parent) return '';
        const own = doorway(room, edge.doorwayId),
            theirs = doorway(parent, edge.fromDoorwayId);
        const chosen = edge.plugPrefab ? plugOpening(edge.plugPrefab) : null;
        return sizeText(
            chosen
                ? [chosen]
                : own && theirs
                  ? resolveSeam({
                        source: {profile: profileOf(parent), door: theirs},
                        target: {profile: profileOf(room), door: own},
                        gated: edge.kind !== 'none'
                    }).openings
                  : doorwayOpenings(own)
        );
    };
    // 区卡片的敌人只数读区域平衡的同一份区域账本，不在这里另算。

    const zones: GraphZone[] = [],
        zoneDoors: GraphZoneDoor[] = [];
    for (const zone of scoped.zones) {
        const entry = zoneEntryRoom(source, zone.id);
        const rooms = scoped.rooms.filter(room => room.zoneId === zone.id);
        const graphRooms: GraphRoom[] = rooms.map(room => {
            const placed = gridRoom.get(room.id);
            const free = placed
                ? roomExitStates(grid, placed, profileOf)
                      .exits.filter(state => state.state === 'free' && doorwayUse(profileOf(placed), state.exit.doorway.id).leadOn)
                      .map(state => ({doorwayId: state.exit.doorway.id, side: state.exit.side, size: sizeText(doorwayOpenings(state.exit.doorway))}))
                : [];
            return {
                id: room.id,
                name: roomTitle(source, room, templates),
                fullName: room.name,
                altitude: roomAltitude(placed ?? room),
                at: placed?.tile ? planeOf(roomRoot(placed.tile)) : null,
                entry: entry?.id === room.id,
                free
            };
        });
        const doors: GraphInnerDoor[] = rooms.flatMap(room => {
            const edge = room.connection,
                parent = edge && roomById.get(edge.fromRoomId);
            if (!edge || !parent || parent.zoneId !== zone.id) return [];
            return [
                {
                    id: 'd:' + room.id,
                    fromRoomId: parent.id,
                    toRoomId: room.id,
                    kind: edge.kind,
                    size: connectionSize(room),
                    side: entrySide(room),
                    selection: {type: 'connector', id: edge.doorwayId, roomId: room.id}
                }
            ];
        });
        // 内容条：同一区、同一种、同名的合成一条带数量。
        const merged = new Map<string, GraphChip>();
        for (const object of objects) {
            // 区卡片只写玩法内容（钥匙、电池、发电机、物资、任务物品、终端）；摆放的模型、交互点、系统物件与目标标记在 3D 和检查器里看。
            if (object.zoneId !== zone.id || object.group === 'enemy' || /^(model|interaction-point|system-object|objective):/.test(object.key)) continue;
            const lens = chipLens(object),
                key = lens + '\n' + object.name;
            const row = merged.get(key);
            if (row) row.count += Math.max(1, object.count);
            else
                merged.set(key, {
                    key: object.key,
                    lens,
                    group: object.group,
                    name: object.name,
                    count: Math.max(1, object.count),
                    ...(object.art ? {art: object.art} : {}),
                    selection: object.selection
                });
        }
        const enemyRows = objects.filter(object => object.zoneId === zone.id && object.group === 'enemy');
        const named = new Map<string, number>();
        for (const row of enemyRows) named.set(row.name, (named.get(row.name) ?? 0) + row.count);
        const exact = enemyRows.reduce((sum, row) => sum + row.count, 0);
        // 平衡账本还没算出来（原版数据没读完或读不出）时只写已摆下的。
        const range: {min: number; max: number} = enemyTotals?.get(zone.id) ?? {min: exact, max: exact};
        // 敌人条也可以点：落到第一条敌人记录上。
        const enemyChip = enemyRows[0];
        if (enemyChip)
            merged.set('enemy', {key: enemyChip.key, lens: 'enemy', group: 'enemy', name: enemyChip.name, count: exact, selection: enemyChip.selection});
        zones.push({
            id: zone.id,
            number: String(aliases.get(zone.id) ?? zoneTitle(source, zone.id)),
            title: zoneTitle(source, zone.id),
            name: zone.name ?? '',
            layer: (zoneLayer(source, zone.id) ?? 0) as 0 | 1 | 2,
            parentZoneId: zone.parentZoneId && zoneIds.has(zone.parentZoneId) ? zone.parentZoneId : null,
            pinned: zone.graphAt ? {x: zone.graphAt.x, y: zone.graphAt.y} : null,
            rooms: graphRooms,
            doors,
            chips: [...merged.values()],
            enemies: range.max > 0 || named.size ? {...range, named: [...named].map(([name, count]) => ({name, count}))} : null
        });

        // 区域门：子区入口房间进来的那扇。
        const edge = entry?.connection,
            parent = edge && roomById.get(edge.fromRoomId);
        if (!entry || !edge || !parent || !zoneIds.has(parent.zoneId) || parent.zoneId === zone.id) continue;
        const door = zone.entryDoorId ? source.doors.find(row => row.id === zone.entryDoorId) : undefined;
        const badges: DoorBadge[] = [];
        if (door?.keyRequired) badges.push({kind: 'key'});
        if (door?.power?.cellCount) badges.push({kind: 'cells', count: door.power.cellCount});
        if (door?.sealed) badges.push({kind: 'sealed'});
        const puzzle = zone.nativeFields.ChainedPuzzleToEnter;
        if (puzzle !== undefined && puzzle !== null && puzzle !== 0)
            badges.push({kind: data && projectNativeBlock(source, data, 'ChainedPuzzle', puzzle)?.TriggerAlarmOnActivate === true ? 'alarm' : 'scan'});
        if (bloodDoorOf(zone.nativeFields).enabled) badges.push({kind: 'blood'});
        zoneDoors.push({
            id: 'z:' + entry.id,
            name: door?.name ?? '',
            fromZoneId: parent.zoneId,
            toZoneId: zone.id,
            fromRoomId: parent.id,
            toRoomId: entry.id,
            kind: edge.kind,
            size: connectionSize(entry),
            side: entrySide(entry),
            badges,
            selection: door ? {type: 'door', id: door.id, roomId: entry.id} : {type: 'connector', id: edge.doorwayId, roomId: entry.id}
        });
    }
    const zoneOfRoom = (id: string) => roomById.get(id)?.zoneId;
    // 被绕开的区入口：只有连通的回环会绕开，只有上锁、要扫描或会报警的入口才值得提醒。
    const guarded = new Set(zoneDoors.filter(door => door.badges.some(badge => badge.kind !== 'blood')).map(door => door.toZoneId));
    const loops = links.flatMap(candidate => {
        const aZoneId = zoneOfRoom(candidate.a.roomId),
            bZoneId = zoneOfRoom(candidate.b.roomId);
        if (!aZoneId || !bZoneId || !zoneIds.has(aZoneId) || !zoneIds.has(bZoneId)) return [];
        const bypass = candidate.link
            ? roomLinkBypassedZones(source, candidate)
                  .filter(id => guarded.has(id))
                  .map(id => String(aliases.get(id) ?? zoneTitle(source, id)))
            : [];
        return [{candidate, aZoneId, bZoneId, bypass}];
    });
    return {zones, zoneDoors, loops};
}
