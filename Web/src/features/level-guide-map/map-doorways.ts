import * as THREE from 'three';
import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import type {MapRoom, MapRoomConnection, MapRoomPart, MaterializedMapRoom} from '../../forge/map/map-types.ts';
import type {RoomWorldPlacement, RoomTurn} from '../../forge/map/map-room-layout.ts';
import {normalizeYaw} from '../../forge/map/yaw.ts';
import {connectorPartTransform} from '../../shared/render/map-view-connectors.ts';
import {resolveMapBoundaries, type RoomBoundary} from '../../forge/room/room-boundaries.ts';
import {doorwayOpenings, nativeRoomDoorFacts, roomDoorProfile, type RoomDoorProfile, type RoomDoorway} from '../../forge/room/room-door-match.ts';
import connectorGeometry, {loadConnectorGeometry} from '../../forge/room/connector-geometry.ts';
import type {MissingComponent} from './map-assets.ts';
import {loadRoomTemplates} from './map-terrain.ts';
import {terrainPoint, terrainRotation} from './map-terrain-three.ts';

// 门口与地图工坊同一套：每个地形块是一间房，房间模板的插口按实机位姿落到世界里，两两相对的插口就是一处连接。
// 连接上有实机门就是带门的连接件，没有就是通道；没接上的插口由游戏封墙。墙、门、通道、台阶都由地图工坊的边界解析与模型池零件画出。
// 对面是没有房间模板的地形块时，这个门口不知道该画什么：明确标出，不画墙也不留空。

type Piece = ReadyGuideTerrain['pieces'][number];
type Door = ReadyGuideTerrain['doors'][number];
type Socket = {piece: Piece; door: RoomDoorway; world: THREE.Vector3; outward: THREE.Vector3};
/** 一个门口在发布帧里的位置与朝向，用来标出画不出来的门口。 */
export type GuideDoorwaySpot = {id: string; zone: string; position: THREE.Vector3; yaw: number; width: number; height: number};
export type GuideDoorways = {
    rooms: MaterializedMapRoom[];
    placements: Map<string, RoomWorldPlacement>;
    boundaries: RoomBoundary[];
    /** 不在插口上的实机门（地形块内部的门）：零件按实机位姿放进所在区域。 */
    gates: {zone: string; door: Door; parts: MapRoomPart[]}[];
    spots: Map<string, GuideDoorwaySpot>;
    unknown: GuideDoorwaySpot[];
    missing: MissingComponent[];
};

/** 两个插口算作同一处连接的最大水平间距（实测各关成对插口相差不到 0.05 米）。 */
const PAIR_GAP = 1.5;
/** 实机门编号里记的两侧地形块；两侧是同一块的是地形块内部的子门。 */
const doorPieceIds = (door: Door) => /^door\/(.+)\/area\/\d+~(.+)\/area\/\d+\/[^/]+\/instance\/\d+$/.exec(door.id)?.slice(1, 3);
const joinsPieces = (door: Door, a: Piece, b: Piece) => {
    const sides = doorPieceIds(door);
    return !!sides && sides.includes(a.id) && sides.includes(b.id);
};
const socketKey = (roomId: string, doorwayId: string) => JSON.stringify([roomId, doorwayId]);
const roomYaw = (rotation: readonly number[]): RoomTurn =>
    normalizeYaw(Math.round(THREE.MathUtils.radToDeg(2 * Math.atan2(rotation[1]!, rotation[3]!)) * 1000) / 1000);
function gateKind(prefab: string): Exclude<MapRoomConnection['kind'], 'none'> {
    return /bulkhead/i.test(prefab) ? 'bulkhead' : /apex/i.test(prefab) ? 'apex' : /security/i.test(prefab) ? 'security' : 'weak';
}
/** 连接件几何按完整资源路径登记；实机门只记文件名。 */
function assemblyIndex() {
    const byName = new Map<string, string>();
    for (const key of Object.keys(connectorGeometry.assemblies))
        byName.set(
            key
                .split('/')
                .at(-1)!
                .replace(/\.prefab$/, ''),
            key
        );
    return (name: string | null | undefined) => (name ? byName.get(name.toLowerCase()) : undefined);
}
/** 实机门的原生路径里带着游戏当时放的连接件（`env_plug_…(Clone)`）。 */
const capturedPlug = (door: Door) => /(env_plug_[^/[]+?)\(Clone\)/i.exec(door.snapshot?.nativePath ?? '')?.[1];
function spot(id: string, socket: Socket): GuideDoorwaySpot {
    const size = (doorwayOpenings(socket.door)[0] ?? '8x4').split('x').map(Number);
    return {
        id,
        zone: socket.piece.zoneId,
        position: terrainPoint(socket.world.toArray()),
        yaw: Math.atan2(-socket.outward.x, socket.outward.z),
        width: size[0]!,
        height: size[1]!
    };
}
function gateParts(door: Door, key: string): MapRoomPart[] {
    const root = new THREE.Matrix4().compose(terrainPoint(door.position), terrainRotation(door.rotation), new THREE.Vector3(...door.scale));
    return connectorGeometry.assemblies[key]!.placements.map((part, index) => ({
        id: 'door/' + door.id + '/' + index,
        assetId: part.assetId,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        geometryTransform: root
            .clone()
            .multiply(new THREE.Matrix4().fromArray(connectorPartTransform(part.matrix)))
            .toArray()
    }));
}

export async function guideDoorways(terrain: ReadyGuideTerrain, dimension: number, visible: ReadonlySet<string>, signal: AbortSignal): Promise<GuideDoorways> {
    const [templates] = await Promise.all([loadRoomTemplates(), nativeRoomDoorFacts.load(signal), loadConnectorGeometry(signal)]);
    signal.throwIfAborted();
    const pieces = terrain.pieces.filter(piece => piece.dimension === dimension),
        missing: MissingComponent[] = [],
        assembly = assemblyIndex();
    const profiles = new Map<string, RoomDoorProfile>(),
        bare: Piece[] = [],
        sockets: Socket[] = [];
    for (const piece of pieces) {
        const template = templates(piece.prefab);
        if (!template) {
            bare.push(piece);
            continue;
        }
        const profile = roomDoorProfile(template);
        profiles.set(piece.id, profile);
        const rotation = new THREE.Quaternion(...piece.rotation),
            origin = new THREE.Vector3(...piece.position);
        for (const door of profile.doors)
            if (door.expander === 'plug')
                sockets.push({
                    piece,
                    door,
                    world: new THREE.Vector3(...door.position).applyQuaternion(rotation).add(origin),
                    outward: new THREE.Vector3(...door.outward).applyQuaternion(rotation).setY(0).normalize()
                });
    }
    const rooms = new Map(
        pieces
            .filter(piece => profiles.has(piece.id))
            .map(piece => [
                piece.id,
                {
                    id: piece.id,
                    name: piece.id,
                    zoneId: piece.zoneId,
                    size: [1, 1, 1],
                    tags: [],
                    items: [],
                    enemySpawns: [],
                    tile: {x: 0, z: 0, rotation: roomYaw(piece.rotation), altitude: piece.position[1]}
                } satisfies MaterializedMapRoom
            ])
    );
    const profileOf = (room: MapRoom) => profiles.get(room.id)!;
    // 没接上的插口先全部按封墙解析；成对的插口随后换成连接。
    const boundaries = new Map(
        resolveMapBoundaries({rooms: [...rooms.values()]}, profileOf).map(boundary => [socketKey(boundary.roomId, boundary.doorwayId), boundary])
    );
    const paired = new Set<Socket>(),
        doors = new Set<Door>();
    for (const [index, a] of sockets.entries())
        for (const b of sockets.slice(index + 1)) {
            if (a.piece === b.piece || paired.has(a) || paired.has(b)) continue;
            if (Math.hypot(a.world.x - b.world.x, a.world.z - b.world.z) > PAIR_GAP || a.outward.dot(b.outward) > -0.9) continue;
            paired.add(a);
            paired.add(b);
            const middle = a.world.clone().add(b.world).multiplyScalar(0.5);
            // 实机门的编号 `door/<地形块>/area/N~<地形块>/area/M/<位置>/instance/K` 记着门两侧的地形块：连接上的门两侧是这两块地形，
            // 地形块内部的子门两侧是同一块。按这条记录配给，不按区对、朝向推断（一块地形可以分属几个区）；同一对地形块之间有几扇门时取最近的。
            const distance = (door: Door) => Math.hypot(door.position[0] - middle.x, door.position[1] - middle.y, door.position[2] - middle.z);
            const door = terrain.doors.filter(door => !doors.has(door) && joinsPieces(door, a.piece, b.piece)).sort((x, y) => distance(x) - distance(y))[0];
            if (door) doors.add(door);
            // 隔断门的正面朝来源区域：来源一侧作连接的起点。实机记录的正面朝向落在哪块地形就是哪块（全部关卡里正面所朝的地形块的区都等于 zoneIds[0]；
            // 门两侧 Area 属于第三个区时 zoneIds[0] 不等于任何一块地形的区，按区判断会取错）。
            const [from, to] = door && door.facing[0]! * a.outward.x + door.facing[2]! * a.outward.z > 0 ? [b, a] : [a, b];
            const connection: MapRoomConnection = {
                fromRoomId: from.piece.id,
                fromDoorwayId: from.door.id,
                doorwayId: to.door.id,
                kind: door ? gateKind(door.prefab) : 'none'
            };
            const plug = door ? assembly(capturedPlug(door)) : undefined,
                gate = door ? assembly(door.prefab) : undefined;
            for (const boundary of resolveMapBoundaries({rooms: [rooms.get(from.piece.id)!, {...rooms.get(to.piece.id)!, connection}]}, profileOf)) {
                const key = socketKey(boundary.roomId, boundary.doorwayId);
                if (!boundaries.has(key) || boundary.kind === 'cap') continue;
                // 实机录下了游戏当时放的连接件与门：画录下的那一件，不再按资源池重新挑。
                if (plug) {
                    Object.assign(boundary, {prefab: plug, plugPrefab: plug, chosenByGame: false});
                    if (boundary.reason === 'connection-pool-unavailable' || boundary.reason === 'selected-prefab-invalid') delete boundary.reason;
                }
                if (gate && boundary.kind === 'gated') {
                    boundary.gatePrefab = gate;
                    delete boundary.gateChosenByGame;
                }
                boundaries.set(key, boundary);
            }
        }
    const spots = new Map(sockets.map(socket => [socketKey(socket.piece.id, socket.door.id), spot(socket.piece.id + '/' + socket.door.id, socket)]));
    const unknown: GuideDoorwaySpot[] = [];
    for (const socket of sockets) {
        if (paired.has(socket)) continue;
        const probe = socket.world.clone().addScaledVector(socket.outward, 4);
        if (
            !bare.some(
                piece =>
                    Math.abs(probe.x - piece.position[0]) <= 32 && Math.abs(probe.z - piece.position[2]) <= 32 && Math.abs(probe.y - piece.position[1]) <= 16
            )
        )
            continue;
        const key = socketKey(socket.piece.id, socket.door.id);
        boundaries.delete(key);
        if (!visible.has(socket.piece.zoneId)) continue;
        const at = spots.get(key)!;
        unknown.push(at);
        missing.push({
            id: 'doorway/' + at.id,
            category: 'terrain',
            reason: 'template',
            kind: 'door',
            zones: [socket.piece.zoneId],
            dimension,
            position: socket.world.toArray()
        });
    }
    const gates: GuideDoorways['gates'] = [];
    for (const door of terrain.doors) {
        if (doors.has(door)) continue;
        const zone = door.zoneIds.find((id): id is string => id !== null && visible.has(id));
        if (!zone) continue;
        const key = assembly(door.prefab);
        if (!key || !connectorGeometry.assemblies[key]?.placements.length) {
            missing.push({
                id: door.id,
                category: 'object',
                reason: 'asset',
                kind: 'door',
                zones: [zone],
                dimension,
                position: door.position,
                prefab: door.prefab
            });
            continue;
        }
        gates.push({zone, door, parts: gateParts(door, key)});
    }
    const shown = [...rooms.values()].filter(room => visible.has(room.zoneId!));
    return {
        rooms: shown,
        placements: new Map(
            shown.map(room => {
                const piece = pieces.find(piece => piece.id === room.id)!;
                // The guide draws vanilla rooms with no authored objects in them, so no pose is converted with a centre.
                return [
                    room.id,
                    {position: terrainPoint(piece.position).toArray() as [number, number, number], rotation: room.tile!.rotation, center: [0, 0, 0]}
                ];
            })
        ),
        boundaries: [...boundaries.values()],
        gates,
        spots,
        unknown,
        missing
    };
}
