import {deepCopyForgeJson, isImmutableForgeJson, isFiniteNumber} from '../json.ts';
/** 地图工坊的房间摆放：两间房接不接得上，只看这对门洞的位置、朝向与尺寸（合同 §4.2.1）。
 *
 *  - 帧：预制体根的 Unity 局部帧，x 向右、z 向前，单位米。门位就在这个帧里（`descriptor.connectors`），
 *    房间根就是预制体根；转向是 Unity 绕 +Y 的 yaw（俯视顺时针），0/90/180/270 正是原生四个方向。
 *  - 存储：`room.tile` 记房间根的位置 `x·64 + offsetX`、`z·64 + offsetZ`，字段沿用，已有作品照常打开。
 *    64 是游戏自己的格子边长，作者看不到：写入时规范成离根最近的格加余数（`tileAt`），生成时由
 *    `createAnchorAssigner` 按每间房的实际占地重新推出它在游戏里登记的格子。
 *  - 门对门能不能接只问 `room-door-match.ts`（逐门洞尺寸、地形组、原生落差族）；这里加的是摆放本身：
 *    出口的世界位置、拖动时的吸附、占地重叠（只提醒），以及生成器能长出来的连接树。
 */
import {t} from '../../shared/i18n/i18n.ts';
import {blankRoomBounds, type BlankRoomDesign} from '../room/blank-room-design.ts';
import {blankRoomDesignForRoom} from '../room/blank-room-recipe.ts';
import {blankRoomPieceTop} from '../room/blank-room-parts.ts';
import type {RoomLibraryArchive} from '../room/room-library-model.ts';
import {introducedIssues, isExtractionRoom} from './map-placement.ts';
import {normalizeYaw, outwardYaw, sameYaw, turnFootprint, turnXZ} from './yaw.ts';
import type {NativeRoomCatalogTemplate as MapRoomTemplate} from './map-catalog.ts';
import {
    doorwayOpenings,
    doorwayPlugs,
    doorwayUse,
    roomDoorProfile,
    roomExits,
    roomPrefab,
    type PlugDropFamily,
    type RoomDoorProfile,
    type RoomDoorway
} from '../room/room-door-match.ts';
import {matchDoorwayProfile, resolveSeam, seamMeets, type Seam} from '../room/room-seam.ts';
import type {RoomPoseVector} from './room-pose.ts';
import {zoneOrder} from './map-zone-tree.ts';
import type {MapProject, MapRoom, MapRoomConnection, NativeRoomTemplate} from './map-types.ts';
import {isLayoutRootRoom, roomConnectionIssues, zoneEntryRoom} from './map-room-topology.ts';
import {bulkheadSourceAllowed, freeBulkheadLayer} from './map-objective-layers.ts';

/** 房间绕 +Y 的 yaw（度，[0,360)，任意实数）。 */
export type RoomTurn = number;
/** 一间房在关卡里的位置：根的位置（见文件头）、Unity yaw（度）。`altitude` 是相对当前维度基准的高度（米），
 *  未设置时为 0。`areaSeeds` 是这间房每个 Area 的种子，按模板 `areas` 的顺序写进生成计划；没写就由原版随机，
 *  个数必须等于模块的 Area 数（导出前在 `map-native-rules.ts` 核对）。 */
export interface MapRoomTile {
    x: number;
    z: number;
    rotation: RoomTurn;
    offsetX?: number;
    offsetZ?: number;
    altitude?: number;
    areaSeeds?: number[];
}
/** 区域种子的取值：LG_Area.AreaSeed 是 uint，配置里按非负 Int32 写，两边都能读。 */
export const AREA_SEED_MAX = 2147483647;
export const isAreaSeedList = (value: unknown): value is number[] =>
    Array.isArray(value) && value.length > 0 && value.every(seed => Number.isInteger(seed) && seed >= 0 && seed <= AREA_SEED_MAX);
export type RoomSide = 'forward' | 'right' | 'backward' | 'left';

/** 游戏的格子边长（米）：所有原版 ComplexResourceSet 的 LevelGenConfig.CellDimension。只在存储与生成里出现。 */
export const NATIVE_CELL = 64;
/** 原版楼层边长（格）：LevelGenConfig.GridSize 都是 40；电梯在中央格（`LG_Floor.CreateDimension`）。 */
const NATIVE_GRID_SIZE = 40;
export const isRoomTurn = (value: unknown): value is RoomTurn => isFiniteNumber(value) && Number.isFinite(Math.fround(value));
const zero = (value: number) => (value === 0 ? 0 : value);
const metres = (value: number) => zero(Math.round(value * 1000) / 1000);
/** 存储形状：整数格、有限的偏移、有限的 yaw。范围不在这里判断（`layoutIssues` 的 `room-too-far`）。 */
export const isTileShape = (tile: MapRoomTile) =>
    Number.isInteger(tile.x) &&
    Number.isInteger(tile.z) &&
    isRoomTurn(tile.rotation) &&
    [tile.offsetX, tile.offsetZ].every(value => value === undefined || (isFiniteNumber(value) && Number.isFinite(Math.fround(value))));
/** 按 Unity yaw 转一个本地点：90° 把前方 (0,0,1) 转到右方 (1,0,0)。 */
export function turnPoint(point: readonly number[], yaw: number): [number, number, number] {
    const [x = 0, y = 0, z = 0] = point,
        [tx, tz] = turnXZ(x, z, yaw);
    return [tx, y, tz];
}
/** The side of the room a doorway looks out to: its nearest compass direction, so an oblique doorway still has a side and is
 *  offered like any other (whether it can be joined is for `fitAtExit` to say). A doorway looking straight up or down has none. */
function sideOf(outward: readonly number[]): RoomSide | null {
    const [x = 0, , z = 0] = outward;
    if (Math.hypot(x, z) < 0.5) return null;
    return Math.abs(z) >= Math.abs(x) ? (z > 0 ? 'forward' : 'backward') : x > 0 ? 'right' : 'left';
}
/** 把朝向 outward 的门转到正对 facing（目标门洞的世界朝向）所需的 yaw；有一个朝上下则没有。 */
export function yawOpposing(outward: readonly number[], facing: readonly number[]): number | null {
    if (Math.hypot(outward[0]!, outward[2]!) < 1e-6 || Math.hypot(facing[0]!, facing[2]!) < 1e-6) return null;
    return normalizeYaw(outwardYaw(-facing[0]!, -facing[2]!) - outwardYaw(outward[0]!, outward[2]!));
}
/** 房间根在关卡帧里的位置（米）。 */
export function roomRoot(tile: MapRoomTile): [number, number, number] {
    return [tile.x * NATIVE_CELL + (tile.offsetX ?? 0), tile.altitude ?? 0, tile.z * NATIVE_CELL + (tile.offsetZ ?? 0)];
}
/** 根落在 (x, z) 的存储形状：离根最近的格加余数。 */
export function tileAt(x: number, z: number, rotation: RoomTurn, keep: Pick<MapRoomTile, 'altitude' | 'areaSeeds'> = {}): MapRoomTile {
    const cx = Math.round(x / NATIVE_CELL),
        cz = Math.round(z / NATIVE_CELL),
        ox = metres(x - cx * NATIVE_CELL),
        oz = metres(z - cz * NATIVE_CELL);
    return {
        x: zero(cx),
        z: zero(cz),
        rotation,
        ...(ox ? {offsetX: ox} : {}),
        ...(oz ? {offsetZ: oz} : {}),
        ...(keep.altitude !== undefined ? {altitude: keep.altitude} : {}),
        ...(keep.areaSeeds ? {areaSeeds: keep.areaSeeds} : {})
    };
}
const sameRoot = (a: MapRoomTile, b: MapRoomTile) => {
    const [ax, , az] = roomRoot(a),
        [bx, , bz] = roomRoot(b);
    return seamMeets(ax - bx, az - bz);
};
/** 同一个落点：根在门位导入误差之内、转向相同（高度不比）。 */
export const samePlacement = (a: MapRoomTile, b: MapRoomTile) => sameYaw(a.rotation, b.rotation) && sameRoot(a, b);

/** 模板门洞档案的查找：平面图、选择器与导出按 prefab 找发布模板，找不到时按房间自身。 */
export function roomProfiles(templates: readonly NativeRoomTemplate[]): (room: MapRoom) => RoomDoorProfile {
    const byPrefab = new Map<string, NativeRoomTemplate>();
    for (const template of templates) {
        const prefab = roomPrefab(template);
        if (prefab && !byPrefab.has(prefab)) byPrefab.set(prefab, template);
    }
    return room => {
        const template = byPrefab.get(roomPrefab(room) ?? '');
        return roomDoorProfile(template ?? room);
    };
}
/** 转到关卡方向上的门洞档案：门位与朝向都换到关卡帧，房间盒按转向互换宽深。 */
function worldProfile(profile: RoomDoorProfile, yaw: number): RoomDoorProfile {
    const radians = (normalizeYaw(yaw) * Math.PI) / 180,
        c = Math.abs(Math.cos(radians)),
        s = Math.abs(Math.sin(radians)),
        {width, depth} = profile.box;
    // 房间盒的外接轴对齐框（斜放时比房间本身大）。
    return {
        ...profile,
        box: {width: metres(width * c + depth * s), depth: metres(width * s + depth * c)},
        doors: profile.doors.map(door => ({
            ...door,
            position: turnPoint(door.position, yaw),
            outward: turnPoint(door.outward, yaw),
            ...(door.up ? {up: turnPoint(door.up, yaw)} : {})
        }))
    };
}
/** 门洞高度换到共用的布局帧；水平位置与本地门位不变。 */
export function roomAltitudeProfile(profile: RoomDoorProfile, tile: MapRoomTile): RoomDoorProfile {
    const altitude = tile.altitude ?? 0;
    return {...profile, doors: profile.doors.map(door => ({...door, position: [door.position[0], door.position[1] + altitude, door.position[2]]}))};
}
/** 一扇出口门洞在布局帧里的高度（含房间高度）；房间没放下或没有这扇门洞时 undefined。 */
export function exitDoorHeight(
    project: MapProject,
    from: {roomId: string; doorwayId: string},
    profileOf: (room: MapRoom) => RoomDoorProfile
): number | undefined {
    const room = project.rooms.find(row => row.id === from.roomId);
    return room?.tile ? roomAltitudeProfile(profileOf(room), room.tile).doors.find(door => door.id === from.doorwayId)?.position[1] : undefined;
}
/** 新房间待接时的门洞档案：点了出口时每个门洞都放在出口门洞高度加门到门高差 `drop` 上（游戏选连接件看的就是两个门洞的高度），
 *  所以出口所在的房间在地下也一样接得出去；没点出口时按房间高度 `drop` 放。房间选择器的「能不能连上」与 `room.add` 的门洞候选读这一份。 */
export function attachCandidateProfile(
    project: MapProject,
    from: {roomId: string; doorwayId: string} | null,
    profile: RoomDoorProfile,
    drop: number,
    profileOf: (room: MapRoom) => RoomDoorProfile
): RoomDoorProfile {
    const exitY = from ? exitDoorHeight(project, from, profileOf) : undefined;
    if (exitY === undefined) return roomAltitudeProfile(profile, {x: 0, z: 0, rotation: 0, altitude: drop});
    return {...profile, doors: profile.doors.map(door => ({...door, position: [door.position[0], exitY + drop, door.position[2]]}))};
}

/** 一扇对外门洞放在关卡里：它朝哪一侧、门洞中点的世界位置（含房间高度）。 */
export interface RoomExit {
    doorway: RoomDoorway;
    side: RoomSide;
    at: [number, number, number];
}
export type RoomExitReason = 'room-terrain-facts-missing' | 'doorway-geometry-missing' | 'no-plug-doorway' | 'doorway-not-facing-wall';
/** 房间的对外门洞（插口门），按 `tile` 放进关卡帧。`profile` 用未加高度的门洞档案。 */
export function placedExits(profile: RoomDoorProfile, tile: MapRoomTile): {exits: RoomExit[]; reason: RoomExitReason | null} {
    const {doors, reason} = roomExits(profile);
    if (reason) return {exits: [], reason};
    const [rx, ry, rz] = roomRoot(tile),
        exits: RoomExit[] = [];
    for (const door of doors) {
        const side = sideOf(turnPoint(door.outward, tile.rotation));
        if (!side) continue;
        const [x, y, z] = turnPoint(door.position, tile.rotation);
        exits.push({doorway: door, side, at: [metres(rx + x), metres(ry + y), metres(rz + z)]});
    }
    return {exits, reason: exits.length ? null : 'doorway-not-facing-wall'};
}

/** 一种能接上的摆法：新房间的转向、根的位置与它贴过来的那扇门。 */
export interface RoomFit {
    rotation: RoomTurn;
    tile: MapRoomTile;
    doorwayId: string;
    doorSize: string | null;
}
const entranceReasons: Record<string, string> = {
    'door-opening': 'entrance-door-opening',
    'drop-unsupported': 'entrance-drop-unsupported',
    'door-tilt': 'entrance-door-tilt'
};
/** 候选房间贴到 `exit` 上的所有摆法。门对门判定整条交给 `matchDoorwayProfile`（每次只给它候选的一扇门，
 *  所以每扇门各自给出一个转向）；它把落点取整到 0.5 m，导入误差不会沿连接链累积。 */
export function fitAtExit(
    source: RoomDoorProfile,
    tile: MapRoomTile,
    exit: RoomExit,
    candidate: RoomDoorProfile,
    kind?: MapRoomConnection['kind']
): {fits: RoomFit[]; reason: string | null} {
    const world = worldProfile(source, tile.rotation),
        door = world.doors.find(row => row.id === exit.doorway.id);
    if (!door) return {fits: [], reason: 'doorway-geometry-missing'};
    const own = roomExits(candidate);
    if (own.reason) return {fits: [], reason: own.reason};
    // 门洞标记决定能从哪扇门洞进（doorwayUse）：标了入口只用入口，标了出口的门洞不当入口。
    const entrance = candidate.entrance,
        doors = own.doors.filter(row => doorwayUse(candidate, row.id).enter);
    if (!doors.length) return {fits: [], reason: 'no-entrance-doorway'};
    const [rx, , rz] = roomRoot(tile),
        fits: RoomFit[] = [];
    let reason = entrance ? 'entrance-no-fit' : 'no-facing-doorway';
    for (const candidateDoor of doors) {
        const match = matchDoorwayProfile(world, door, {...candidate, doors: [candidateDoor]}, kind && kind !== 'none');
        // 标了入口的房间只能从入口接：接不上时明说是入口的尺寸或落差不行，别的门洞不会被拿来替代。
        if (match.status !== 'connects' || !match.placement) {
            reason = entrance ? (entranceReasons[match.reason] ?? 'entrance-no-fit') : match.reason;
            continue;
        }
        // matchDoorwayProfile 的转向是反向的（它把前方转到左方），换成 Unity yaw。
        const rotation = normalizeYaw(360 - match.rotation),
            [px, , pz] = match.placement.position;
        if (!fits.some(fit => sameYaw(fit.rotation, rotation) && fit.doorwayId === candidateDoor.id))
            fits.push({rotation, tile: tileAt(rx + px, rz + pz, rotation), doorwayId: candidateDoor.id, doorSize: match.doorSize});
    }
    return {fits, reason: fits.length ? null : reason};
}

/** 房间在发布帧里的世界落点：房间实体按足迹中心铺开，所以根再加上足迹中心按转向的偏移；x 取反是发布帧与
 *  关卡帧的镜像（`room-pose.ts`），与平面图读的是同一份位置。`rotation` 是关卡转向；视图按 `-rotation` 应用。
 *  `center` 是这间房的中心（预制体根 Unity 局部）：视图拿它在游戏坐标与视图帧之间换算房间里的位姿。 */
export interface RoomWorldPlacement {
    position: [number, number, number];
    rotation: RoomTurn;
    center: RoomPoseVector;
}
export function roomWorldPlacements(rooms: readonly MapRoom[], centers: ReadonlyMap<string, RoomPoseVector>): Map<string, RoomWorldPlacement> {
    const placed = new Map<string, RoomWorldPlacement>();
    for (const room of rooms) {
        const tile = room.tile;
        if (!tile || !isTileShape(tile)) continue;
        const center = (room.sourcePrefab ? centers.get(room.sourcePrefab) : undefined) ?? [0, 0, 0];
        const [ox, , oz] = turnPoint(center, tile.rotation),
            [x, y, z] = roomRoot(tile);
        placed.set(room.id, {position: [zero(-(x + ox)), center[1] + y, zero(z + oz)], rotation: tile.rotation, center});
    }
    return placed;
}

/** A connection without a pinned plug needs a non-empty pool; a pinned plug must be one of it. */
export const plugChoiceValid = (pinned: string | undefined, pool: readonly string[]): boolean =>
    pinned ? pool.includes(pinned.toLowerCase()) : pool.length > 0;
/** The seam of this actual pair for a boundary kind. Callers supply altitude-adjusted profiles. */
const kindSeam = (
    kind: MapRoomConnection['kind'],
    source: RoomDoorProfile,
    candidate: RoomDoorProfile,
    sourceDoor: RoomDoorway,
    candidateDoor: RoomDoorway,
    pinned?: string
): Seam =>
    resolveSeam({
        source: {profile: source, door: sourceDoor},
        target: {profile: candidate, door: candidateDoor},
        gated: kind !== 'none',
        pinned: pinned ?? null
    });
/** The plugs of a pair the game itself can build (its own slot is not empty): every original plug of the door kind the author may pin;
 *  with `native`, only that slot (what Automatic settles from). Empty when the game's slot is: the pair does not join. */
const pairPlugs = (seam: Seam, native = false): string[] => (!seam.native.length ? [] : native ? seam.native : seam.options);
export const connectionPlugPrefabs = (
    kind: MapRoomConnection['kind'],
    source: RoomDoorProfile,
    candidate: RoomDoorProfile,
    sourceDoor: RoomDoorway,
    candidateDoor: RoomDoorway,
    native = false
): string[] => pairPlugs(kindSeam(kind, source, candidate, sourceDoor, candidateDoor), native);

/** 一条已登记的连接对没对上：对上了，或差多少（米、度），或这对门洞本身接不了（原因代码）。 */
export interface DoorGap {
    dx: number;
    dz: number;
    turn: number;
}
type ConnectionVerdict = {joined: true} | {joined: false; gap: DoorGap | null; reason: string | null};
/** 一对不可变房间的结论只看这两间房与门洞档案：按子房间记（它只有一条入边），下一版没改动的连接不再重算。 */
const verdicts = new WeakMap<MapRoom, {parent: MapRoom; profileOf: (room: MapRoom) => RoomDoorProfile; verdict: ConnectionVerdict}>();
function connectionVerdict(parent: MapRoom, child: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): ConnectionVerdict {
    const known = verdicts.get(child);
    if (known?.parent === parent && known.profileOf === profileOf) return known.verdict;
    const verdict = computeConnectionVerdict(parent, child, profileOf);
    if (isImmutableForgeJson(parent) && isImmutableForgeJson(child)) verdicts.set(child, {parent, profileOf, verdict});
    return verdict;
}
function computeConnectionVerdict(parent: MapRoom, child: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): ConnectionVerdict {
    const edge = child.connection,
        aTile = parent.tile,
        bTile = child.tile;
    if (!edge || edge.fromRoomId !== parent.id || !aTile || !bTile) return {joined: false, gap: null, reason: 'room-unplaced'};
    const profileA = roomAltitudeProfile(profileOf(parent), aTile),
        profileB = roomAltitudeProfile(profileOf(child), bTile);
    const exit = placedExits(profileOf(parent), aTile).exits.find(row => row.doorway.id === edge.fromDoorwayId);
    const back = profileB.doors.find(door => door.id === edge.doorwayId);
    if (!exit || !back) return {joined: false, gap: null, reason: 'doorway-geometry-missing'};
    // 已登记的连接这里只问这对门洞对不对得上；门洞标记由 layoutIssues 的 doorway-mark 另查一次。
    const {entrance: _entrance, exitMarks: _exitMarks, ...own} = profileB;
    const verdict = fitAtExit(profileA, aTile, exit, {...own, doors: [back]}, edge.kind);
    const fit = verdict.fits.find(row => sameYaw(row.rotation, bTile.rotation)) ?? verdict.fits[0];
    if (!fit) return {joined: false, gap: null, reason: verdict.reason};
    if (sameYaw(fit.rotation, bTile.rotation) && sameRoot(fit.tile, bTile)) {
        const sourceDoor = profileA.doors.find(door => door.id === exit.doorway.id)!;
        if (edge.kind === 'weak' && (sourceDoor.builtIn || back.builtIn)) return {joined: false, gap: null, reason: 'built-in-doorway'};
        return kindSeam(edge.kind, profileA, profileB, sourceDoor, back, edge.plugPrefab).buildable
            ? {joined: true}
            : {joined: false, gap: null, reason: edge.kind === 'none' ? 'no-nogate-plug' : 'no-gate-plug'};
    }
    const [fx, , fz] = roomRoot(fit.tile),
        [bx, , bz] = roomRoot(bTile);
    return {joined: false, gap: {dx: metres(fx - bx), dz: metres(fz - bz), turn: normalizeYaw(fit.rotation - bTile.rotation)}, reason: null};
}
const joined = (parent: MapRoom, child: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile) => connectionVerdict(parent, child, profileOf).joined;

export type RoomExitState =
    | {exit: RoomExit; state: 'free'}
    | {exit: RoomExit; state: 'linked'; roomId: string}
    | {exit: RoomExit; state: 'misaligned'; roomId: string; gap: DoorGap | null; reason: string | null}
    | {exit: RoomExit; state: 'covered'; roomId: string};
/** 门洞被同一布局的另一间房挡住：门洞外 2 m 处落在那间房（按它门洞档案的房间盒）里，且门洞与那间房的高度范围相交
 *  （上下错开的不挡）。格子归属不在这里判：门洞对上就能接，格子由 `createAnchorAssigner` 另行分配。 */
function coveringRoom(project: MapProject, room: MapRoom, exit: RoomExit, profileOf: (room: MapRoom) => RoomDoorProfile): MapRoom | undefined {
    const layouts = new Map<string, string>();
    for (const zone of project.zones) if (!layouts.has(zone.id)) layouts.set(zone.id, zone.layoutId);
    const layout = layouts.get(room.zoneId),
        [ox, , oz] = turnPoint(exit.doorway.outward, room.tile!.rotation);
    const length = Math.hypot(ox, oz) || 1,
        px = exit.at[0] + (ox / length) * 2,
        pz = exit.at[2] + (oz / length) * 2;
    return project.rooms.find(other => {
        if (other.id === room.id || !other.tile || !isTileShape(other.tile) || layouts.get(other.zoneId) !== layout) return false;
        const [x, y, z] = roomRoot(other.tile),
            box = profileOf(other).box,
            [lx, , lz] = turnPoint([px - x, 0, pz - z], -other.tile.rotation);
        // 门洞高 4 m（4x4、8x4）；房间高度取房间尺寸，缺省 8 m（与 `roomFootprints` 同）；自建房取零件真实的最高点
        // （房间尺寸向上取整到整米，6.02 m 的墙会被当成 7 m，挡住叠在上面那间的门洞）。点按房间自己的朝向落进房间盒。
        const build = (other as MapRoom & {build?: BlankRoomDesign}).build,
            height = build ? blankRoomPieceTop(build.parts) : Number(other.size?.[1]) || 8;
        return Math.abs(lx) < box.width / 2 && Math.abs(lz) < box.depth / 2 && exit.at[1] + 4 > y + OVERLAP_MARGIN && exit.at[1] < y + height - OVERLAP_MARGIN;
    });
}
type RoomExitStates = {exits: RoomExitState[]; reason: RoomExitReason | 'room-unplaced' | null};
/** 不空闲的出口为什么接不了：已接上、被门外的房间盖住（不是没对上），或登记了连接却没对上。 */
const exitUsedReason = (state: Exclude<RoomExitState, {state: 'free'}>) =>
    state.state === 'linked' ? 'exit-linked' : state.state === 'covered' ? 'exit-covered' : 'exit-misaligned';
/** 不可变布局的出口状态按房间记：下一版只重算改过的房间与它们的父、子房间；别的房间沿用，空着的出口重查一遍挡没挡住。
 *  `base` 是上一版（只留一层）。导出给一致性检测：改坏一条，增量结果就与重算不同。 */
export interface RoomExitBook {
    project: MapProject;
    profileOf: (room: MapRoom) => RoomDoorProfile;
    states: Map<string, RoomExitStates>;
    base: RoomExitBook | null;
    dirty?: Set<string> | null;
}
export const roomExitBooks = new WeakMap<MapProject, RoomExitBook>();
let lastExitBook: RoomExitBook | null = null;
function exitBook(project: MapProject, profileOf: (room: MapRoom) => RoomDoorProfile): RoomExitBook {
    let book = roomExitBooks.get(project);
    if (book?.profileOf !== profileOf) {
        const base = lastExitBook?.profileOf === profileOf && lastExitBook.project !== project ? lastExitBook : null;
        if (base) base.base = null;
        book = {project, profileOf, states: new Map(), base};
        roomExitBooks.set(project, book);
    }
    return (lastExitBook = book);
}
/** 上一版到这一版要重算的房间：改过的房间、它们新旧连接的父房间、连到它们的子房间。区或房间序列变了就全算（null）。 */
function dirtyExitRooms(book: RoomExitBook): Set<string> | null {
    if (book.dirty !== undefined) return book.dirty;
    const before = book.base!.project,
        after = book.project;
    if (before.zones !== after.zones || before.rooms.length !== after.rooms.length) return (book.dirty = null);
    const changed = new Set<string>(),
        dirty = new Set<string>();
    for (const [index, room] of after.rooms.entries()) {
        const old = before.rooms[index]!;
        if (old.id !== room.id) return (book.dirty = null);
        if (old === room) continue;
        changed.add(room.id);
        for (const row of [old, room]) if (row.connection) dirty.add(row.connection.fromRoomId);
    }
    for (const room of after.rooms) if (changed.has(room.id) || (room.connection && changed.has(room.connection.fromRoomId))) dirty.add(room.id);
    return (book.dirty = dirty);
}
/** 一间已放下的房间的每个出口：空闲、已接上、被门外的房间挡住（`coveringRoom`），或登记了连接却没对上（带差值）。 */
export function roomExitStates(project: MapProject, room: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): RoomExitStates {
    // 只缓存不可变布局里它自己的房间：可变的草稿与别处拼出的房间每次重算。
    if (!isImmutableForgeJson(project) || !project.rooms.includes(room)) return computeRoomExitStates(project, room, profileOf);
    const book = exitBook(project, profileOf),
        known = book.states.get(room.id);
    if (known) return known;
    const base = book.base,
        previous = base?.states.get(room.id),
        dirty = base && previous ? dirtyExitRooms(book) : null;
    let states: RoomExitStates;
    if (!previous || !dirty || dirty.has(room.id)) states = computeRoomExitStates(project, room, profileOf);
    else if (base!.project.rooms === project.rooms) states = previous;
    else {
        // 连接没变：已接上和没对上的出口照旧；空着的出口看别的房间挪没挪过来挡住它。
        const exits = previous.exits.map(state => {
            if (state.state !== 'free' && state.state !== 'covered') return state;
            const neighbour = coveringRoom(project, room, state.exit, profileOf);
            if (neighbour ? neighbour.id === (state.state === 'covered' ? state.roomId : undefined) : state.state === 'free') return state;
            return neighbour ? {exit: state.exit, state: 'covered' as const, roomId: neighbour.id} : {exit: state.exit, state: 'free' as const};
        });
        states = exits.every((state, index) => state === previous.exits[index]) ? previous : {reason: previous.reason, exits};
    }
    book.states.set(room.id, states);
    return states;
}
function computeRoomExitStates(project: MapProject, room: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): RoomExitStates {
    if (!room.tile) return {exits: [], reason: 'room-unplaced'};
    const {exits, reason} = placedExits(profileOf(room), room.tile);
    return {
        reason,
        exits: exits.map((exit): RoomExitState => {
            // Bulkhead 的目标房间在另一个目标层的布局里，这条出口按已接上报。
            const bulkhead =
                project.rooms.find(
                    row => row.connection?.kind === 'bulkhead' && row.connection.fromRoomId === room.id && row.connection.fromDoorwayId === exit.doorway.id
                ) ?? (room.connection?.kind === 'bulkhead' && room.connection.doorwayId === exit.doorway.id ? room : undefined);
            if (bulkhead) return {exit, state: 'linked', roomId: bulkhead.id};
            const child = project.rooms.find(
                other => other.tile && other.connection?.fromRoomId === room.id && other.connection.fromDoorwayId === exit.doorway.id
            );
            const parent =
                !child && room.connection?.doorwayId === exit.doorway.id
                    ? project.rooms.find(other => other.tile && other.id === room.connection!.fromRoomId)
                    : undefined;
            const other = child ?? parent;
            if (!other) {
                // A doorway pressed against a neighbouring room cannot take a new room or a bulkhead door.
                const neighbour = coveringRoom(project, room, exit, profileOf);
                return neighbour ? {exit, state: 'covered', roomId: neighbour.id} : {exit, state: 'free'};
            }
            const verdict = child ? connectionVerdict(room, child, profileOf) : connectionVerdict(parent!, room, profileOf);
            return verdict.joined
                ? {exit, state: 'linked', roomId: other.id}
                : {exit, state: 'misaligned', roomId: other.id, gap: verdict.gap, reason: verdict.reason};
        })
    };
}

/** 生成顺序里这间房必须接上的前驱：出生区域以电梯为根；区域的第一间接父区域的房间，其余接同区更早的房间。 */
function predecessors(project: MapProject, room: MapRoom): MapRoom[] {
    const zone = project.zones.find(row => row.id === room.zoneId);
    if (!zone) return [];
    const peers = generationRooms(project, zone.id),
        index = peers.indexOf(room);
    if (index > 0) return peers.slice(0, index);
    return zone.parentZoneId ? generationRooms(project, zone.parentZoneId) : [];
}
/** 只排列给定房间集合：电梯及真实入边的根在前，其余保持原次序；缺根明确拒绝。 */
export function generationRooms(project: MapProject, zoneId: string, members: readonly MapRoom[] = project.rooms): MapRoom[] {
    const rooms = members.filter(room => room.zoneId === zoneId),
        entry = rooms.find(room => room.id === project.entryRoomId);
    const zoneRoot = zoneEntryRoom(project, zoneId);
    const expectedRoot =
        zoneRoot?.id === project.entryRoomId
            ? project.rooms.find(room => room.zoneId === zoneId && room.connection?.fromRoomId === project.entryRoomId)
            : zoneRoot;
    const root = rooms.find(room => room.id === expectedRoot?.id);
    if (expectedRoot && !root)
        throw Error(t('authoringMessages.englisherrors.mapExportIncomplete'), {
            cause: {code: 'zone-generation-root-missing', zoneId, roomId: expectedRoot.id}
        });
    return [...(entry ? [entry] : []), ...(root ? [root] : []), ...rooms.filter(room => room !== entry && room !== root)];
}
/** Only the persisted connector pair defines a predecessor; a door standing next to another is not a link. */
export function joinedParent(project: MapProject, room: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): MapRoom | null {
    const parent = project.rooms.find(other => other.id === room.connection?.fromRoomId);
    return parent && joined(parent, room, profileOf) ? parent : null;
}
/** 这间房的入边从前驱的哪一侧出来（前驱那扇门在关卡里朝哪边）。 */
export function connectionSide(project: MapProject, room: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): RoomSide | null {
    const edge = room.connection,
        parent = edge && project.rooms.find(other => other.id === edge.fromRoomId);
    if (!edge || !parent?.tile) return null;
    return placedExits(profileOf(parent), parent.tile).exits.find(row => row.doorway.id === edge.fromDoorwayId)?.side ?? null;
}

/** 作者布局的游戏格范围：按维度的原版楼层边长（生成选项可钉死），电梯在中央格。 */
function authoringGenerationGrid(project: MapProject, room: MapRoom): {min: number; max: number} {
    const zone = project.zones.find(row => row.id === room.zoneId),
        layout = project.native?.layouts.find(row => row.id === zone?.layoutId);
    const size = project.generation?.dimensions?.[layout?.dimensionId ?? 'main']?.grid?.size ?? NATIVE_GRID_SIZE;
    return {min: -Math.floor(size / 2), max: -Math.floor(size / 2) + size - 1};
}

/** 一间房在关卡帧里的占地：中心、东西宽、南北深（米，已按转向换算）；`cells` 是游戏要登记的格：模板声明的
 *  形状（`LG_Geomorph.m_goShapeType`，与生成计划的 descriptor footprint 同一份），按转向转好，锚点为 (0,0)。 */
export interface RoomFootprint {
    x: number;
    z: number;
    /** 外接的轴对齐框宽深（斜放时大于房间本身）。 */
    w: number;
    d: number;
    cells: {x: number; z: number}[];
}
const shapeCells: Record<string, readonly [number, number]> = {s1x1: [1, 1], s2x1: [2, 1], s2x2: [2, 2]};
/** 自建房的占地外框：零件包围盒的外接矩形（blankRoomBounds）；原生房与还没有零件的自建房没有。 */
const authoredBounds = (room: MapRoom, library: RoomLibraryArchive | null | undefined) => {
    const build = blankRoomDesignForRoom(room, library) ?? (room as MapRoom & {build?: BlankRoomDesign}).build;
    return (build && blankRoomBounds(build)) || undefined;
};
/** 一间房在自己发布帧里的水平占地（未转向，`center`/`size` 是 [x, z]）：模板的原生占地，没有时用房间尺寸、中心在根上；
 *  自建房读零件的实际外框。平面图画房间与摆放提醒读同一份。 */
export function roomLocalFootprints(templates: readonly NativeRoomTemplate[], library?: RoomLibraryArchive | null) {
    const byPrefab = new Map<string, NativeRoomTemplate>();
    for (const template of templates) {
        const prefab = roomPrefab(template);
        if (prefab && !byPrefab.has(prefab)) byPrefab.set(prefab, template);
    }
    return (room: MapRoom) => {
        const template = byPrefab.get(roomPrefab(room) ?? ''),
            footprint = template?.coverage?.footprint,
            bounds = authoredBounds(room, library);
        const size = bounds
            ? [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1]]
            : Array.isArray(footprint?.size) && footprint.size.length >= 2
              ? footprint.size
              : [Number(room.size?.[0]) || NATIVE_CELL, Number(room.size?.[2]) || NATIVE_CELL];
        const center = bounds
            ? [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2]
            : Array.isArray(footprint?.center) && footprint.center.length >= 2
              ? footprint.center
              : [0, 0];
        return {
            template,
            authored: !!bounds,
            center: [Number(center[0]) || 0, Number(center[1]) || 0] as const,
            size: [Number(size[0]), Number(size[1])] as const
        };
    };
}
/** 一间房在关卡帧里的占地：本地占地（`roomLocalFootprints`）按房间的格位与转向放进关卡。 */
export function roomFootprints(templates: readonly NativeRoomTemplate[], library?: RoomLibraryArchive | null): (room: MapRoom) => RoomFootprint | null {
    const localFootprint = roomLocalFootprints(templates, library);
    return room => {
        const tile = room.tile;
        if (!tile || !isTileShape(tile)) return null;
        const {template, authored: bounds, center, size} = localFootprint(room);
        const [ox, , oz] = turnPoint([center[0], 0, center[1]], tile.rotation),
            [x, , z] = roomRoot(tile);
        // 自建房只登记一个锚点格，其余房间登记模板声明的形状。
        const [columns, rows] = shapeCells[String((template?.coverage?.nativeGridShape as {name?: unknown} | undefined)?.name)] ?? [1, 1],
            local: {x: number; z: number}[] = bounds ? [{x: 0, z: 0}] : [];
        if (!bounds) for (let a = 0; a < columns; a++) for (let b = 0; b < rows; b++) local.push({x: a, z: b});
        const width = Number(size[0]),
            depth = Number(size[1]),
            radians = (normalizeYaw(tile.rotation) * Math.PI) / 180,
            c = Math.abs(Math.cos(radians)),
            s = Math.abs(Math.sin(radians));
        return {
            x: metres(x + ox),
            z: metres(z + oz),
            w: metres(width * c + depth * s),
            d: metres(width * s + depth * c),
            cells: bounds ? local : turnFootprint(local, tile.rotation)
        };
    };
}
/** 门洞相贴的两间房共享墙面：每边让出 0.5 m。 */
const OVERLAP_MARGIN = 0.5;
/** 游戏里每间房要登记一组格子，一格只能属于一间房（引擎限制）。格子由房间实际占地推出：
 *  先取让根离格心最近的锚点；那组格子被更早的房间占了，就换一个仍压在本房占地上的相邻锚点，再不行换一个
 *  相邻的空锚点（格子不在房间下面，位置由偏移补回）；周围一圈都被占满才是游戏放不下（`room-too-close`）。`cells` 是按转向转好的本地占地格（锚点是本地 (0,0)），
 *  `rect` 是这间房在关卡帧里的占地。生成计划的位置 = 锚点格心 + 占地格外接框中心 + 偏移（ForgeMap 同一条公式）。 */
export interface AnchorRequest {
    root: readonly [number, number];
    cells: readonly {x: number; z: number}[];
    rect?: {x0: number; z0: number; x1: number; z1: number};
}
export interface GenerationAnchor {
    x: number;
    z: number;
    offsetX: number;
    offsetZ: number;
    cells: {x: number; z: number}[];
}
/** 登记格子的锚点离理想位置最多找几格：斜放的房间占格多，邻居挤在一起时要往外找空格（位置靠偏移补回）。 */
const ANCHOR_SEARCH = 4;
export function createAnchorAssigner(): (request: AnchorRequest) => GenerationAnchor | null {
    const taken = new Set<string>();
    return ({root, cells, rect}) => {
        const xs = cells.map(cell => cell.x),
            zs = cells.map(cell => cell.z);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
            cz = (Math.min(...zs) + Math.max(...zs)) / 2;
        const bx = Math.round(root[0] / NATIVE_CELL - cx),
            bz = Math.round(root[1] / NATIVE_CELL - cz),
            options: (GenerationAnchor & {onRoom: boolean})[] = [];
        // A room of many cells has more neighbours in the way: look as much further as the room is wide.
        const reach = ANCHOR_SEARCH + Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
        for (let dx = -reach; dx <= reach; dx++)
            for (let dz = -reach; dz <= reach; dz++) {
                const x = bx + dx,
                    z = bz + dz,
                    placed = cells.map(cell => ({x: cell.x + x, z: cell.z + z}));
                // 优先让登记的格子压在房间占地上；同一格里并排的小房间放不下时才退到相邻的空格（位置靠偏移补回，门洞照样对上）。
                const onRoom =
                    !(dx || dz) ||
                    (!!rect &&
                        placed.some(
                            cell =>
                                Math.min(rect.x1, cell.x * NATIVE_CELL + NATIVE_CELL / 2) - Math.max(rect.x0, cell.x * NATIVE_CELL - NATIVE_CELL / 2) >
                                    OVERLAP_MARGIN &&
                                Math.min(rect.z1, cell.z * NATIVE_CELL + NATIVE_CELL / 2) - Math.max(rect.z0, cell.z * NATIVE_CELL - NATIVE_CELL / 2) >
                                    OVERLAP_MARGIN
                        ));
                options.push({
                    x: zero(x),
                    z: zero(z),
                    offsetX: metres(root[0] - (x + cx) * NATIVE_CELL),
                    offsetZ: metres(root[1] - (z + cz) * NATIVE_CELL),
                    cells: placed,
                    onRoom
                });
            }
        options.sort((a, b) => +b.onRoom - +a.onRoom || Math.hypot(a.offsetX, a.offsetZ) - Math.hypot(b.offsetX, b.offsetZ));
        const free = options.find(option => option.cells.every(cell => !taken.has(cell.x + ',' + cell.z)));
        if (!free) return null;
        for (const cell of free.cells) taken.add(cell.x + ',' + cell.z);
        const {onRoom: _, ...anchor} = free;
        return anchor;
    };
}
export type LayoutIssueCode = 'room-unplaced' | 'room-too-far' | 'room-too-close' | 'entry-origin' | 'room-detached' | 'doorway-mark';
/** 没接上时：有差值就带差值；位置对了却接不上（落差太大、没有能用的连接件）就带原因代码（`layoutReasonKey`）。 */
export interface LayoutIssue {
    code: LayoutIssueCode;
    roomIds: string[];
    gap?: DoorGap | null;
    reason?: string | null;
}
/** 摆放与门对门原因代码的文案键：摆放自己的原因在 `mapShell.layoutReason.*`，门对门的原因沿用房间选择器的 `doorwayReason.*`。 */
const layoutReasons = new Set([
    'exit-linked',
    'exit-not-marked',
    'exit-misaligned',
    'exit-covered',
    'room-unplaced',
    'doorway-not-facing-wall',
    'no-fitting-room',
    'no-free-exit',
    'exit-not-in-zone'
]);
export const layoutReasonKey = (code: string) => (layoutReasons.has(code) ? 'mapShell.layoutReason.' + code : 'mapNativeLibrary.doorwayReason.' + code);
/** 布局的问题：没放、离电梯太远（出了游戏楼层）、和别的房间挤得游戏放不下、电梯不在原点、没接在前驱的门洞上
 *  （带差值）。 */
export function layoutIssues(
    project: MapProject,
    profileOf: (room: MapRoom) => RoomDoorProfile,
    footprintOf?: (room: MapRoom) => RoomFootprint | null
): LayoutIssue[] {
    const issues: LayoutIssue[] = [],
        assigners = new Map<string, ReturnType<typeof createAnchorAssigner>>();
    for (const id of zoneOrder(project))
        for (const room of generationRooms(project, id)) {
            const tile = room.tile;
            if (!tile || !isTileShape(tile)) {
                issues.push({code: 'room-unplaced', roomIds: [room.id]});
                continue;
            }
            const [x, , z] = roomRoot(tile),
                range = authoringGenerationGrid(project, room),
                cell = [Math.round(x / NATIVE_CELL), Math.round(z / NATIVE_CELL)];
            if (cell.some(value => value < range.min || value > range.max)) {
                issues.push({code: 'room-too-far', roomIds: [room.id]});
                continue;
            }
            const layout = project.zones.find(zone => zone.id === room.zoneId)?.layoutId ?? '',
                assign = assigners.get(layout) ?? createAnchorAssigner();
            assigners.set(layout, assign);
            // Without template footprints (editor transactions) the room is one cell with its door profile's box around the root.
            const box = worldProfile(profileOf(room), tile.rotation).box;
            const footprint = footprintOf ? footprintOf(room) : {x, z, w: box.width, d: box.depth, cells: [{x: 0, z: 0}]};
            const rect = footprint
                ? {x0: footprint.x - footprint.w / 2, z0: footprint.z - footprint.d / 2, x1: footprint.x + footprint.w / 2, z1: footprint.z + footprint.d / 2}
                : undefined;
            if (!assign({root: [x, z], cells: footprint?.cells ?? [{x: 0, z: 0}], rect})) issues.push({code: 'room-too-close', roomIds: [room.id]});
        }
    const entry = project.rooms.find(room => room.id === project.entryRoomId);
    for (const room of project.rooms.filter(room => room === entry || isLayoutRootRoom(project, room))) {
        if (!room.tile || !isTileShape(room.tile)) continue;
        const [x, , z] = roomRoot(room.tile);
        if (Math.round(x / NATIVE_CELL) !== 0 || Math.round(z / NATIVE_CELL) !== 0) issues.push({code: 'entry-origin', roomIds: [room.id]});
    }
    const flagged = new Set(issues.flatMap(issue => issue.roomIds));
    for (const id of zoneOrder(project))
        for (const room of generationRooms(project, id)) {
            if (room === entry || isLayoutRootRoom(project, room) || flagged.has(room.id) || !room.tile) continue;
            const parent = project.rooms.find(other => other.id === room.connection?.fromRoomId);
            const verdict = parent ? connectionVerdict(parent, room, profileOf) : null;
            if (!verdict?.joined)
                issues.push({
                    code: 'room-detached',
                    roomIds: [room.id],
                    gap: verdict && !verdict.joined ? verdict.gap : null,
                    reason: verdict && !verdict.joined ? verdict.reason : null
                });
        }
    // 已登记的连接要守两端房间的门洞标记（doorwayUse，与接房、拖动、换门洞同一条规则）；回环不在连接树里，不查。
    for (const room of project.rooms) {
        const edge = room.connection,
            parent = edge && project.rooms.find(other => other.id === edge.fromRoomId);
        if (!edge || !parent) continue;
        const reason = !doorwayUse(profileOf(parent), edge.fromDoorwayId).leadOn
            ? 'exit-not-marked'
            : !doorwayUse(profileOf(room), edge.doorwayId).enter
              ? profileOf(room).entrance
                  ? 'entrance-fixed'
                  : 'doorway-marked-exit'
              : null;
        if (reason) issues.push({code: 'doorway-mark', roomIds: [room.id, parent.id], reason});
    }
    return issues;
}

/** 这几间房各自和同一张布局里哪间房在平面上压在一起：盒与 `layoutIssues` 没有模板占地时同一个（门洞档案的盒，绕房间根），
 *  两边都超过容差才算。`layoutIssues` 只报挤不下的那一间，作者要知道和谁撞了时读这里。每对只报一次。 */
export function overlappingRooms(
    project: MapProject,
    roomIds: readonly string[],
    profileOf: (room: MapRoom) => RoomDoorProfile
): {roomId: string; otherRoomId: string}[] {
    const layoutOf = (room: MapRoom) => project.zones.find(zone => zone.id === room.zoneId)?.layoutId ?? '';
    const boxOf = (room: MapRoom) => {
        const [x, , z] = roomRoot(room.tile!),
            box = worldProfile(profileOf(room), room.tile!.rotation).box;
        return {x0: x - box.width / 2, x1: x + box.width / 2, z0: z - box.depth / 2, z1: z + box.depth / 2};
    };
    const found: {roomId: string; otherRoomId: string}[] = [];
    for (const id of roomIds) {
        const room = project.rooms.find(row => row.id === id);
        if (!room?.tile || !isTileShape(room.tile)) continue;
        const a = boxOf(room);
        for (const other of project.rooms) {
            if (other === room || !other.tile || !isTileShape(other.tile) || layoutOf(other) !== layoutOf(room)) continue;
            if (roomIds.includes(other.id) && found.some(row => row.roomId === other.id && row.otherRoomId === room.id)) continue;
            const b = boxOf(other);
            if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > OVERLAP_MARGIN && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > OVERLAP_MARGIN)
                found.push({roomId: room.id, otherRoomId: other.id});
        }
    }
    return found;
}

interface RoomPlacement {
    tile: MapRoomTile;
    connection?: MapRoomConnection;
}
/** 门型决定 Zone 归属（合同 §4.2.1）。这里只服务**没有指定出口的自动补位**与拖到没有入边的房间：同一 Zone 用弱门，
 *  跨 Zone 的边界按 `SecurityGateToEnter` 取门型。玩家点选出口的放置必须把门型显式传进来。 */
function connectionKind(project: MapProject, source: MapRoom, zoneId: string): MapRoomConnection['kind'] {
    if (source.zoneId === zoneId) return 'weak';
    return project.zones.find(zone => zone.id === zoneId)?.nativeFields.SecurityGateToEnter === 1 ? 'apex' : 'security';
}

export function automaticExitFits(
    project: MapProject,
    sources: readonly MapRoom[],
    zoneId: string,
    candidate: RoomDoorProfile,
    profileOf: (room: MapRoom) => RoomDoorProfile
) {
    const fits: (ExitFit & {kind: MapRoomConnection['kind']})[] = [];
    let reason: string | null = null;
    for (const source of sources) {
        const kind = connectionKind(project, source, zoneId);
        const primary = exitFits(project, [source], candidate, profileOf, undefined, kind);
        reason ??= primary.reason;
        for (const fit of primary.fits) fits.push({...fit, kind});
        if (kind !== 'weak') continue;
        // A built-in doorway already has its gate, so only a doorless connection fits inside this zone.
        for (const fit of exitFits(project, [source], candidate, profileOf, undefined, 'none').fits)
            if (fit.exit.doorway.builtIn || candidate.doors.find(door => door.id === fit.fit.doorwayId)?.builtIn) fits.push({...fit, kind: 'none'});
    }
    return {fits, reason: fits.length ? null : (reason ?? 'no-free-exit')};
}
function firstFreePlacement(project: MapProject, room: MapRoom, profileOf: (room: MapRoom) => RoomDoorProfile): RoomPlacement | null {
    // 布局根在原点。Bulkhead 入边连的是另一个目标层的根 Zone，它没有本布局的出口可以接，所以不影响落点。
    if (isLayoutRootRoom(project, room))
        return room.connection && room.connection.kind !== 'bulkhead' ? null : {tile: {x: 0, z: 0, rotation: room.tile?.rotation ?? 0}};
    if (room.connection) {
        const edge = room.connection;
        const found = placementAtExit(
            project,
            {roomId: edge.fromRoomId, doorwayId: edge.fromDoorwayId, kind: edge.kind},
            room,
            profileOf,
            room.tile?.rotation,
            edge.doorwayId
        );
        return found && plugChoiceValid(edge.plugPrefab, found.plugs) ? {...found.placement, connection: edge} : null;
    }
    const matches: RoomPlacement[] = [];
    const without = {...project, rooms: project.rooms.filter(other => other.id !== room.id)};
    const candidate = profileOf(room);
    for (const source of predecessors(project, room)) {
        for (const found of automaticExitFits(without, [source], room.zoneId, candidate, profileOf).fits) {
            const placement = placementOf(found, found.kind),
                tile = placement.tile;
            if (room.tile && (room.tile.rotation !== tile.rotation || !sameRoot(room.tile, tile))) continue;
            if (!room.tile) return placement;
            matches.push(placement);
        }
    }
    // Upgrading a positioned draft may resolve a unique pair, but never guess between coincident connectors or move a placed room.
    return matches.length === 1 ? matches[0] : null;
}
/** Non-mutating draft preview. Only an explicit placement command commits these choices; export never uses this to repair a project. */
export function withResolvedPlacements(project: MapProject, profileOf: (room: MapRoom) => RoomDoorProfile): MapProject {
    if (project.rooms.every(room => room.tile && (isLayoutRootRoom(project, room) || room.connection))) return project;
    const copy = {...project, rooms: project.rooms.map(room => ({...room}))};
    placeMissingRooms(copy, profileOf);
    return copy;
}
/** 一个区域怎么长：从哪间前驱的哪一侧开始（`StartExpansion`）、后续房间朝哪边长（`ZoneExpansion` 的 Directional_*）、
 *  前驱是父区域里第几间（`StartPosition`）。方向都读门洞在关卡里朝哪边。电梯自己没有生长。 */
export interface ZoneGrowth {
    from: MapRoom;
    start: RoomSide;
    expansion: RoomSide;
    fromIndex: number;
    fromCount: number;
}
export function zoneGrowth(project: MapProject, zoneId: string, profileOf: (room: MapRoom) => RoomDoorProfile): ZoneGrowth | null {
    const rooms = generationRooms(project, zoneId).filter(room => room.id !== project.entryRoomId);
    // A room may have no door, or none attached: it stands at its own place, so the zone grows the way its next attached room does.
    const first = rooms[0],
        second = rooms.slice(1).find(room => room.connection);
    if (!first?.tile) return null;
    // A first room without an attached door (the start room's or any other zone's) has nothing growing into it: it stands at its own
    // place, and its zone's other rooms start from it as from a layout's root.
    if (isLayoutRootRoom(project, first) || !first.connection)
        return {
            from: first,
            start: 'forward',
            expansion: second ? (connectionSide(project, second, profileOf) ?? 'forward') : 'forward',
            fromIndex: 0,
            fromCount: 1
        };
    const from = joinedParent(project, first, profileOf),
        start = connectionSide(project, first, profileOf);
    if (!from || !start) return null;
    const expansion = second ? connectionSide(project, second, profileOf) : start;
    if (!expansion) return null;
    const peers = generationRooms(project, from.zoneId);
    return {from, start, expansion, fromIndex: peers.indexOf(from), fromCount: peers.length};
}
/** 换区域：只列换过去以后这间房和别的房间都还接得上生成器的区域、已确认的无门 / 弱门连接两端仍同区（与 setRoomZone 同一判定），且区域规则放行（撤离模块独占一个区域）。 */
export function zoneMoveTargets(project: MapProject, roomId: string, profileOf: (room: MapRoom) => RoomDoorProfile): string[] {
    const room = project.rooms.find(row => row.id === roomId),
        isExtraction = (value: MapRoom) => isExtractionRoom(value);
    if (!room || room.id === project.entryRoomId || isLayoutRootRoom(project, room)) return [];
    const detached = (value: MapProject) =>
        new Set(
            layoutIssues(value, profileOf)
                .filter(issue => issue.code === 'room-detached')
                .flatMap(issue => issue.roomIds)
        );
    const before = detached(project),
        connections = roomConnectionIssues(project);
    const layoutId = project.zones.find(zone => zone.id === room.zoneId)?.layoutId;
    return project.zones
        .filter(zone => zone.layoutId === layoutId)
        .map(zone => zone.id)
        .filter(zoneId => {
            if (zoneId === room.zoneId) return false;
            const peers = project.rooms.filter(row => row.zoneId === zoneId && row.id !== room.id);
            if (isExtraction(room) ? peers.length > 0 : peers.some(isExtraction)) return false;
            const next = {...project, rooms: [...project.rooms.filter(row => row.id !== roomId), {...room, zoneId}]};
            return [...detached(next)].every(id => before.has(id)) && !introducedIssues(connections, roomConnectionIssues(next));
        });
}
/** 这条摆法在门型下能用的装配。`none` / `weak` 取不到就是这条摆法不成立，`weak` 碰到原版自带门洞（`builtIn`）也不成立；跨 Zone 的 `security` / `apex`
 *  与 `bulkhead` 由 Zone 来源规则决定能否成立，这里只带出装配列表。放置不替作者钉：导出时由 `resolveSeam` 定死。 */
function exitPlugs(
    kind: MapRoomConnection['kind'],
    source: RoomDoorProfile,
    candidate: RoomDoorProfile,
    sourceDoor: RoomDoorway,
    candidateDoor: RoomDoorway
): {plugs: string[]; drop: PlugDropFamily | null; reason: 'no-nogate-plug' | 'no-gate-plug' | 'built-in-doorway' | null} {
    const seam = kindSeam(kind, source, candidate, sourceDoor, candidateDoor);
    if (kind === 'weak' && (sourceDoor.builtIn || candidateDoor.builtIn)) return {plugs: [], drop: seam.family, reason: 'built-in-doorway'};
    const plugs = pairPlugs(seam);
    return {
        plugs,
        drop: seam.family,
        reason: plugs.length || (kind !== 'none' && kind !== 'weak') ? null : kind === 'weak' ? 'no-gate-plug' : 'no-nogate-plug'
    };
}
/** 一个新房间贴在哪个出口上、这条边是什么门型：有出口就必须有门型，自动补位由 `connectionKind` 决定。 */
export interface RoomExitAnchor {
    roomId: string;
    doorwayId: string;
    kind: MapRoomConnection['kind'];
}
function placementAtExit(
    project: MapProject,
    from: RoomExitAnchor,
    room: MapRoom,
    profileOf: (room: MapRoom) => RoomDoorProfile,
    rotation?: RoomTurn | null,
    doorwayId?: string
): {placement: RoomPlacement; plugs: readonly string[]} | null {
    const source = project.rooms.find(row => row.id === from.roomId);
    if (!source || source.id === room.id || !predecessors(project, room).includes(source)) return null;
    const without = {...project, rooms: project.rooms.filter(other => other.id !== room.id)};
    const candidate = roomAltitudeProfile(profileOf(room), room.tile ?? {x: 0, z: 0, rotation: 0});
    const found = exitFits(without, [source], candidate, profileOf, from.doorwayId, from.kind).fits.find(
        row => (rotation == null || row.fit.rotation === rotation) && (doorwayId === undefined || row.fit.doorwayId === doorwayId)
    );
    if (!found) return null;
    const placement = placementOf(found, from.kind);
    return {
        placement: {
            ...placement,
            tile: {
                ...placement.tile,
                ...(room.tile?.altitude !== undefined ? {altitude: room.tile.altitude} : {}),
                ...(room.tile?.areaSeeds ? {areaSeeds: room.tile.areaSeeds} : {})
            }
        },
        plugs: found.plugs
    };
}
/** 已接好的一条连接换门型：同一出口、同一门洞、同一摆法，按新门型重取装配。区域归属要先按新门型改好
 *  （门型决定区域）；取不到或落点变了就是这扇门洞换不成这种门，返回 null。 */
export function connectionWithKind(
    project: MapProject,
    room: MapRoom,
    kind: MapRoomConnection['kind'],
    profileOf: (room: MapRoom) => RoomDoorProfile
): MapRoomConnection | null {
    const edge = room.connection,
        tile = room.tile;
    if (!edge || !tile) return null;
    const found = placementAtExit(project, {roomId: edge.fromRoomId, doorwayId: edge.fromDoorwayId, kind}, room, profileOf, tile.rotation, edge.doorwayId),
        connection = found?.placement.connection;
    if (!found || !connection || !sameRoot(found.placement.tile, tile)) return null;
    // The author's pinned plug survives when the new kind's pool still holds it; otherwise the game chooses again.
    return edge.plugPrefab && found.plugs.includes(edge.plugPrefab.toLowerCase()) ? {...connection, plugPrefab: edge.plugPrefab} : connection;
}
const placementOf = ({source, exit, fit}: ExitFit, kind: MapRoomConnection['kind']): RoomPlacement => ({
    tile: fit.tile,
    connection: {fromRoomId: source.id, fromDoorwayId: exit.doorway.id, doorwayId: fit.doorwayId, kind}
});
/** `plugs` is the native pool the game chooses from for this fit and kind (empty without a kind). */
interface ExitFit {
    source: MapRoom;
    exit: RoomExit;
    fit: RoomFit;
    plugs: readonly string[];
}
/**
 * 一间新房能从 `sources` 的哪些空闲出口接上（给了 `doorwayId` 就只看那一扇，给了 `kind` 还要按门型取到装配）。
 * 放房间、补位与房间选择器的“能不能连上”读的都是这一条判定，所以选择器说能连上的房间提交时一定放得下。
 * `project` 里不能含这间新房。一处都接不上时给出最常见的原因代码。
 */
export function exitFits(
    project: MapProject,
    sources: readonly MapRoom[],
    candidate: RoomDoorProfile,
    profileOf: (room: MapRoom) => RoomDoorProfile,
    doorwayId?: string | null,
    kind?: MapRoomConnection['kind']
): {fits: ExitFit[]; reason: string | null} {
    const fits: ExitFit[] = [],
        reasons = new Map<string, number>(),
        note = (code: string) => reasons.set(code, (reasons.get(code) ?? 0) + 1);
    for (const source of sources) {
        const tile = source.tile;
        if (!tile) {
            note('room-unplaced');
            continue;
        }
        const {exits, reason} = roomExitStates(project, source, profileOf);
        const rows = doorwayId ? exits.filter(row => row.exit.doorway.id === doorwayId) : exits;
        if (!rows.length) note(reason ?? (doorwayId ? 'doorway-not-facing-wall' : 'no-free-exit'));
        for (const state of rows) {
            if (state.state !== 'free') {
                note(exitUsedReason(state));
                continue;
            }
            if (!doorwayUse(profileOf(source), state.exit.doorway.id).leadOn) {
                note('exit-not-marked');
                continue;
            }
            const sourceProfile = roomAltitudeProfile(profileOf(source), tile);
            const sourceDoor = sourceProfile.doors.find(door => door.id === state.exit.doorway.id)!;
            const verdict = fitAtExit(sourceProfile, tile, state.exit, candidate, kind);
            if (!verdict.fits.length) note(verdict.reason ?? 'no-fitting-room');
            for (const fit of verdict.fits) {
                if (!kind) {
                    fits.push({source, exit: state.exit, fit, plugs: []});
                    continue;
                }
                const candidateDoor = candidate.doors.find(door => door.id === fit.doorwayId);
                if (!candidateDoor) {
                    note('doorway-geometry-missing');
                    continue;
                }
                const plug = exitPlugs(kind, sourceProfile, candidate, sourceDoor, candidateDoor);
                if (plug.reason) {
                    note(plug.reason);
                    continue;
                }
                fits.push({source, exit: state.exit, fit, plugs: plug.plugs});
            }
        }
    }
    if (!sources.length) note('no-free-exit');
    return {fits, reason: fits.length ? null : ([...reasons].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'no-free-exit')};
}
/** 新房间按这个落法接上后，还有几个门洞能往外接：不算接进来的那扇、没标成出口的和门外被别的房间挡住的。
 *  `candidate` 是判定用的那份 `attachCandidateProfile`，`profile` 是房间自己没加高度的档案。 */
export function exitsLeftAfter(
    project: MapProject,
    profile: RoomDoorProfile,
    candidate: RoomDoorProfile,
    {source, fit}: Pick<ExitFit, 'source' | 'fit'>,
    profileOf: (room: MapRoom) => RoomDoorProfile
): number {
    const doorHeight = (value: RoomDoorProfile) => value.doors.find(door => door.id === fit.doorwayId)!.position[1],
        tile = {...fit.tile, altitude: doorHeight(candidate) - doorHeight(profile)},
        room = {...source, id: '', tile};
    return placedExits(profile, tile).exits.filter(
        exit => exit.doorway.id !== fit.doorwayId && doorwayUse(profile, exit.doorway.id).leadOn && !coveringRoom(project, room, exit, profileOf)
    ).length;
}
/** 没说从哪个门洞接时用哪个（房间选择器与 `room.add` 同一份）：先用上一间用的那个，再按门洞编号取第一个能接的；会让新房间没有出口的
 *  排在留得下出口的后面。 */
export function defaultEntrance(
    {profile, fitDoorways, exitsLeft}: {profile: RoomDoorProfile; fitDoorways: {has(doorwayId: string): boolean}; exitsLeft: (doorwayId: string) => number},
    last: string | null = null
): string | undefined {
    const usable = roomExits(profile)
            .doors.map(door => door.id)
            .filter(id => fitDoorways.has(id)),
        ordered = last && usable.includes(last) ? [last, ...usable.filter(id => id !== last)] : usable;
    return ordered.find(id => exitsLeft(id) > 0) ?? ordered[0];
}
/**
 * 往 `zoneId` 里加一间新房时它要接的前驱：区域已有房间就接它们，空区域接父区域的房间（与 `predecessors` 同一条规则）。
 * 空的顶层区域返回 null：新房间就是这张布局的根，落在原点，不接任何出口。
 */
export function attachSources(project: MapProject, zoneId: string): MapRoom[] | null {
    const peers = generationRooms(project, zoneId);
    if (peers.length) return peers;
    const zone = project.zones.find(row => row.id === zoneId);
    if (zone && zone.parentZoneId === null) return null;
    return zone?.parentZoneId ? generationRooms(project, zone.parentZoneId) : [];
}
/** 加房间的提交：先把已有房间推出来的位置落定（加房间不许挪动别人），再把新房间贴到点的出口上，
 *  其余新房间按生成规则放。 */
export function settleRooms(
    project: MapProject,
    roomIds: readonly string[],
    profileOf: (room: MapRoom) => RoomDoorProfile,
    from?: RoomExitAnchor | null,
    rotation?: RoomTurn | null,
    doorwayId?: string
): void {
    const candidate = deepCopyForgeJson(project);
    const added = new Set(roomIds);
    if (!roomIds.length || added.size !== roomIds.length || roomIds.some(id => !candidate.rooms.some(room => room.id === id)))
        throw Error(t('authoringMessages.mapTileGrid.invalid_room_placement_set_06206d'));
    placeMissingRooms({...candidate, rooms: candidate.rooms.filter(room => !added.has(room.id))}, profileOf);
    const first = candidate.rooms.find(room => room.id === roomIds[0])!;
    if (from) {
        if (added.has(from.roomId)) throw Error(t('authoringMessages.mapTileGrid.attach_to_an_existing_room_33b688'));
        // 已带高度的房间（贴上去时就站在那个高度）清掉位置后仍保留高度。
        for (const room of candidate.rooms.filter(room => added.has(room.id))) {
            const altitude = room.tile?.altitude;
            delete room.tile;
            if (altitude !== undefined) room.tile = {x: 0, z: 0, rotation: 0, altitude};
        }
        const placement = placementAtExit(candidate, from, first, profileOf, rotation, doorwayId)?.placement;
        if (!placement) throw Error(t('authoringMessages.mapTileGrid.the_selected_room_cannot_connect_698ccd'));
        Object.assign(first, placement);
    }
    const missing = placeMissingRooms(candidate, profileOf).filter(id => added.has(id));
    // Any issue on an added room, or one the added rooms cause elsewhere (a cell taken from a room earlier in generation order),
    // refuses the whole transaction before the project is mutated. Overlap only warns.
    const key = (issue: {code: string; roomIds: readonly string[]}) => issue.code + '\n' + issue.roomIds.join('\n');
    const before = new Set([...roomConnectionIssues(project), ...layoutIssues(project, profileOf)].map(key));
    const issues = [...roomConnectionIssues(candidate), ...layoutIssues(candidate, profileOf)].filter(
        issue => issue.roomIds.some(id => added.has(id)) || !before.has(key(issue))
    );
    if (missing.length || issues.length)
        throw Error(t('authoringMessages.mapTileGrid.invalid_room_connection_or_zone_ac5f4a') + [...missing, ...issues.map(issue => issue.code)].join(', '));
    Object.assign(project, candidate);
}
/** 给所有还没放的房间按生成顺序放（改的就是传入的工程）；返回仍然放不下的房间。 */
export function placeMissingRooms(project: MapProject, profileOf: (room: MapRoom) => RoomDoorProfile): string[] {
    const missing: string[] = [];
    for (const id of zoneOrder(project))
        for (const room of generationRooms(project, id)) {
            if (room.tile && (isLayoutRootRoom(project, room) || room.connection)) continue;
            const placement = firstFreePlacement(project, room, profileOf);
            if (placement) Object.assign(room, placement);
            else missing.push(room.id);
        }
    return missing;
}

// ---------- 拖动房间 ----------
/** 被拖房间和跟着它走的房间：它连接树上的后代（同一张布局；Bulkhead 后面是另一张布局，不跟）。 */
export function dragGroup(project: MapProject, room: MapRoom): MapRoom[] {
    const group = [room];
    for (let i = 0; i < group.length; i++)
        for (const child of project.rooms)
            if (child.connection?.fromRoomId === group[i]!.id && child.connection.kind !== 'bulkhead' && !group.includes(child)) group.push(child);
    return group;
}
/** 拖动能挂到哪些房间的门洞上，以及挂上去用什么门型：保持这间房和区域的关系不变——同区的入边只接同区房间，
 *  区域入口的入边只接原来那个父区域的房间；没有入边的房间按 `connectionKind` 取。 */
function dragSources(project: MapProject, room: MapRoom, group: readonly MapRoom[]): {source: MapRoom; kind: MapRoomConnection['kind']}[] {
    const layout = project.zones.find(zone => zone.id === room.zoneId)?.layoutId,
        edge = room.connection;
    const oldSource = edge && project.rooms.find(row => row.id === edge.fromRoomId);
    const parentZone = project.zones.find(zone => zone.id === room.zoneId)?.parentZoneId ?? null;
    return project.rooms.flatMap(source => {
        if (!source.tile || group.includes(source) || project.zones.find(zone => zone.id === source.zoneId)?.layoutId !== layout) return [];
        if (edge && oldSource) {
            const sameZone = oldSource.zoneId === room.zoneId;
            if (sameZone ? source.zoneId !== room.zoneId : source.zoneId !== oldSource.zoneId) return [];
            return [{source, kind: edge.kind}];
        }
        if (source.zoneId !== room.zoneId && source.zoneId !== parentZone) return [];
        return [{source, kind: connectionKind(project, source, room.zoneId)}];
    });
}
/** 拖动时一处可吸附的门洞：哪间房的哪扇门、在关卡里的位置、尺寸。 */
export interface SnapPoint {
    roomId: string;
    doorwayId: string;
    at: [number, number];
    side: RoomSide;
    sizes: string[];
}
/** 吸附上的落点：被拖房间的新位置、新入边、这条连接的落差（0 平接、1 约 6 m、2 约 12 m）与门洞高差。 */
export interface RoomSnap {
    tile: MapRoomTile;
    connection: MapRoomConnection;
    drop: PlugDropFamily;
    dy: number;
    at: [number, number];
}
/** 最近的一处还没对上：被拖房间那扇门在哪、目标门在哪、差多少（米、度），对不上时的原因（尺寸不同带两边尺寸）。 */
export interface SnapMiss {
    from: [number, number];
    at: [number, number];
    dx: number;
    dz: number;
    turn: number;
    reason: string | null;
    sizes: [string[], string[]] | null;
}
export interface RoomDrag {
    roomId: string;
    /** 跟着一起移动的房间（被拖房间在第一位）。 */
    group: string[];
    points: SnapPoint[];
    /** 根落在 (x, z) 时的吸附结果。 */
    probe(x: number, z: number): {snap: RoomSnap | null; miss: SnapMiss | null};
    /** 直接接到 `points` 里的一处门洞上（结构图的「改挂」）：这扇门洞没有能接上的落法时返回 null。 */
    attach(roomId: string, doorwayId: string): RoomSnap | null;
}
interface DragPair {
    source: MapRoom;
    kind: MapRoomConnection['kind'];
    exit: RoomExit;
    door: RoomDoorway;
    rotation: RoomTurn;
    local: [number, number];
    fit: RoomFit | null;
    drop: PlugDropFamily | null;
    dy: number;
    reason: string | null;
    plugs: readonly string[];
}
const SNAP_RADIUS = 6,
    NEAR_RADIUS = 24;
/** 开始拖一间房：先算好每一对「目标空闲门洞 × 本房门洞」能不能接（与指针位置无关），拖动中只比距离。
 *  布局根（电梯、维度入口、Bulkhead 层的根）不能拖。 */
export function startRoomDrag(project: MapProject, roomId: string, profileOf: (room: MapRoom) => RoomDoorProfile): RoomDrag | null {
    const room = project.rooms.find(row => row.id === roomId),
        tile = room?.tile;
    if (!room || !tile || !isTileShape(tile) || room.id === project.entryRoomId || isLayoutRootRoom(project, room)) return null;
    // 被拖的房间只用它能进的门洞（doorwayUse）贴到上游能接下一间的门洞上。
    const group = dragGroup(project, room),
        own = roomExits(profileOf(room)).doors.filter(door => doorwayUse(profileOf(room), door.id).enter),
        pairs: DragPair[] = [];
    const candidate = roomAltitudeProfile(profileOf(room), tile);
    for (const {source, kind} of dragSources(project, room, group)) {
        const sourceProfile = roomAltitudeProfile(profileOf(source), source.tile!);
        for (const state of roomExitStates(project, source, profileOf).exits) {
            // 空闲门洞、这间房自己现在入边用着的那扇（拖回原处就接回去），或只是被正在拖的这组房挡住的门洞。
            if (state.state !== 'free' && state.roomId !== room.id && !(state.state === 'covered' && group.some(member => member.id === state.roomId)))
                continue;
            if (!doorwayUse(profileOf(source), state.exit.doorway.id).leadOn) continue;
            const facing = turnPoint(state.exit.doorway.outward, source.tile!.rotation);
            for (const door of own) {
                const rotation = yawOpposing(door.outward, facing);
                if (rotation === null) continue;
                const [lx, , lz] = turnPoint(door.position, rotation);
                const verdict = fitAtExit(sourceProfile, source.tile!, state.exit, {...candidate, doors: [door]}, kind);
                const fit = verdict.fits.find(row => sameYaw(row.rotation, rotation)) ?? null;
                const sourceDoor = sourceProfile.doors.find(row => row.id === state.exit.doorway.id)!,
                    targetDoor = candidate.doors.find(row => row.id === door.id)!;
                const plug = fit ? exitPlugs(kind, sourceProfile, candidate, sourceDoor, targetDoor) : null;
                const drop = (plug ?? exitPlugs(kind, sourceProfile, candidate, sourceDoor, targetDoor)).drop;
                pairs.push({
                    source,
                    kind,
                    exit: state.exit,
                    door,
                    rotation,
                    local: [lx, lz],
                    fit: fit && !plug?.reason ? fit : null,
                    drop,
                    dy: metres(targetDoor.position[1] - sourceDoor.position[1]),
                    reason: fit ? (plug?.reason ?? null) : verdict.reason,
                    plugs: plug?.plugs ?? []
                });
            }
        }
    }
    const points = new Map<string, SnapPoint>();
    for (const pair of pairs)
        if (pair.fit) {
            const key = pair.source.id + '\n' + pair.exit.doorway.id;
            if (!points.has(key))
                points.set(key, {
                    roomId: pair.source.id,
                    doorwayId: pair.exit.doorway.id,
                    at: [pair.exit.at[0], pair.exit.at[2]],
                    side: pair.exit.side,
                    sizes: doorwayOpenings(pair.exit.doorway)
                });
        }
    const snapOf = (pair: DragPair): RoomSnap => {
        const edge = room.connection;
        const keep =
            edge &&
            edge.fromRoomId === pair.source.id &&
            edge.fromDoorwayId === pair.exit.doorway.id &&
            edge.doorwayId === pair.door.id &&
            edge.plugPrefab &&
            pair.plugs.includes(edge.plugPrefab.toLowerCase())
                ? {plugPrefab: edge.plugPrefab}
                : {};
        return {
            tile: {
                ...pair.fit!.tile,
                ...(tile.altitude !== undefined ? {altitude: tile.altitude} : {}),
                ...(tile.areaSeeds ? {areaSeeds: tile.areaSeeds} : {})
            },
            connection: {fromRoomId: pair.source.id, fromDoorwayId: pair.exit.doorway.id, doorwayId: pair.door.id, kind: pair.kind, ...keep},
            drop: pair.drop ?? 0,
            dy: pair.dy,
            at: [pair.exit.at[0], pair.exit.at[2]]
        };
    };
    return {
        roomId,
        group: group.map(row => row.id),
        points: [...points.values()],
        attach(target, doorwayId) {
            // 同一扇门洞有几种落法时取落差最小的那种。
            const pair = pairs
                .filter(row => row.fit && row.source.id === target && row.exit.doorway.id === doorwayId)
                .sort((a, b) => (a.drop ?? 0) - (b.drop ?? 0))[0];
            return pair ? snapOf(pair) : null;
        },
        probe(x, z) {
            let snap: {pair: DragPair; distance: number} | null = null,
                near: {pair: DragPair; distance: number} | null = null;
            for (const pair of pairs) {
                // 这扇门贴到目标门上时根应在的位置，与指针给的根相比。
                const rx = pair.exit.at[0] - pair.local[0],
                    rz = pair.exit.at[2] - pair.local[1],
                    distance = Math.hypot(rx - x, rz - z);
                if (pair.fit && distance <= SNAP_RADIUS && (!snap || distance < snap.distance)) snap = {pair, distance};
                if (distance <= NEAR_RADIUS && (!near || distance < near.distance)) near = {pair, distance};
            }
            if (snap) return {snap: snapOf(snap.pair), miss: null};
            if (!near) return {snap: null, miss: null};
            const {pair} = near,
                [lx, , lz] = turnPoint(pair.door.position, tile.rotation);
            const from: [number, number] = [metres(x + lx), metres(z + lz)],
                at: [number, number] = [pair.exit.at[0], pair.exit.at[2]];
            const reason = pair.fit ? null : pair.reason;
            return {
                snap: null,
                miss: {
                    from,
                    at,
                    dx: metres(at[0] - from[0]),
                    dz: metres(at[1] - from[1]),
                    turn: normalizeYaw(pair.rotation - tile.rotation),
                    reason,
                    sizes: reason === 'door-opening' ? [doorwayOpenings(pair.door), doorwayOpenings(pair.exit.doorway)] : null
                }
            };
        }
    };
}
/** 放下被拖的房间：整组按同一个刚体变换移动（转向绕被拖房间的根）。吸附上就换成新入边；没吸附也照放，
 *  原来的入边留着，问题面板报没对上和差值。房间按连接树重新排序，前驱总在后继前面。 */
export function moveRoom(
    project: MapProject,
    drag: Pick<RoomDrag, 'roomId' | 'group'>,
    target: {tile: MapRoomTile; connection?: MapRoomConnection | null}
): void {
    const room = project.rooms.find(row => row.id === drag.roomId),
        before = room?.tile;
    if (!room || !before) throw Error(t('authoringMessages.mapTileGrid.invalid_room_placement_set_06206d'));
    const [ox, , oz] = roomRoot(before),
        [nx, , nz] = roomRoot(target.tile),
        turn = normalizeYaw(target.tile.rotation - before.rotation);
    for (const id of drag.group) {
        const row = project.rooms.find(other => other.id === id),
            tile = row?.tile;
        if (!row || !tile) continue;
        const [x, , z] = roomRoot(tile),
            [dx, , dz] = turnPoint([x - ox, 0, z - oz], turn);
        row.tile = tileAt(nx + dx, nz + dz, normalizeYaw(tile.rotation + turn), {
            altitude: row === room ? (target.tile.altitude ?? tile.altitude) : tile.altitude,
            areaSeeds: tile.areaSeeds
        });
    }
    if (target.connection) room.connection = target.connection;
    const ordered: MapRoom[] = [],
        rest = [...project.rooms];
    while (rest.length) {
        const next = rest.findIndex(row => !row.connection || !rest.some(parent => parent !== row && parent.id === row.connection!.fromRoomId));
        ordered.push(rest.splice(next < 0 ? 0 : next, 1)[0]!);
    }
    project.rooms = ordered;
}

/** 这间房已接着的连接换一个门洞接：上游那扇门和门型不变，整组下游跟着刚体移动（`moveRoom`）。标了入口的房间只能从入口进。
 *  返回新工程副本和被带动的下游房间，预览与提交读同一份；接不上时返回原因代码。 */
export type EntryDoorwaySwap = {ok: true; project: MapProject; moved: string[]} | {ok: false; reason: string};
export function swapEntryDoorway(project: MapProject, roomId: string, doorwayId: string, profileOf: (room: MapRoom) => RoomDoorProfile): EntryDoorwaySwap {
    const room = project.rooms.find(row => row.id === roomId),
        edge = room?.connection,
        source = edge && project.rooms.find(row => row.id === edge.fromRoomId);
    if (!room?.tile || !edge || !source || edge.kind === 'bulkhead') return {ok: false, reason: 'room-unplaced'};
    const profile = profileOf(room);
    if (!doorwayUse(profile, doorwayId).enter) return {ok: false, reason: profile.entrance ? 'entrance-fixed' : 'doorway-marked-exit'};
    if (project.rooms.some(row => row.connection?.fromRoomId === roomId && row.connection.fromDoorwayId === doorwayId))
        return {ok: false, reason: 'exit-linked'};
    const group = dragGroup(project, room),
        without = {...project, rooms: project.rooms.filter(row => !group.includes(row))};
    const {fits, reason} = exitFits(without, [source], roomAltitudeProfile(profile, room.tile), profileOf, edge.fromDoorwayId, edge.kind);
    const found = fits.find(row => row.fit.doorwayId === doorwayId);
    if (!found) return {ok: false, reason: reason ?? 'no-facing-doorway'};
    const next = deepCopyForgeJson(project),
        keep = edge.plugPrefab && found.plugs.includes(edge.plugPrefab.toLowerCase()) ? {plugPrefab: edge.plugPrefab} : {};
    const {plugPrefab: _plug, ...rest} = edge;
    moveRoom(
        next,
        {roomId, group: group.map(row => row.id)},
        {tile: {...found.fit.tile, ...(room.tile.altitude !== undefined ? {altitude: room.tile.altitude} : {})}, connection: {...rest, doorwayId, ...keep}}
    );
    const key = (issue: {code: string; roomIds: readonly string[]}) => issue.code + '\n' + issue.roomIds.join('\n'),
        before = new Set(layoutIssues(project, profileOf).map(key));
    const added = layoutIssues(next, profileOf).find(issue => !before.has(key(issue)));
    if (added) return {ok: false, reason: added.reason ?? 'no-fitting-room'};
    return {ok: true, project: next, moved: group.filter(row => row !== room).map(row => row.id)};
}
/** 新房间能从这扇出口用哪些门洞接：去重后的门洞 id（标了入口的房间最多一个）；一个都没有时带原因代码。`project` 里不能含这间新房。 */
export function attachDoorwayChoices(
    project: MapProject,
    from: RoomExitAnchor | {zoneId: string; sources: readonly MapRoom[]},
    candidate: RoomDoorProfile,
    profileOf: (room: MapRoom) => RoomDoorProfile
): {doorways: string[]; reason: string | null; fits: ExitFit[]} {
    let verdict: ReturnType<typeof exitFits>;
    if ('sources' in from) verdict = automaticExitFits(project, from.sources, from.zoneId, candidate, profileOf);
    else {
        const source = project.rooms.find(row => row.id === from.roomId);
        if (!source) return {doorways: [], reason: 'room-unplaced', fits: []};
        verdict = exitFits(project, [source], candidate, profileOf, from.doorwayId, from.kind);
    }
    const {fits, reason} = verdict;
    return {doorways: [...new Set(fits.map(row => row.fit.doorwayId))], reason, fits};
}

/** 出口可选门型的固定顺序：门型决定 Zone 归属与是否新建目标层，界面按这一行一行显示。 */
const exitDoorKinds: readonly MapRoomConnection['kind'][] = ['none', 'weak', 'security', 'apex', 'bulkhead'];
export interface ExitDoorOption {
    kind: MapRoomConnection['kind'];
    available: boolean;
    reason: string | null;
}
const exitDoorReason = (code: string) => 'mapProject.exitDoorReason.' + code;
/** 选下一间房之前，只问这扇出口自身的实际候选池；具体装配留到两扇门配对后选择。 */
function connectionPlugAvailability(profile: RoomDoorProfile, door: RoomDoorway, gated: boolean): {available: boolean; reason?: string} {
    // Inside a zone the game builds a built-in doorway with its own door-less gate (gen-custom-plug-door refuses a weak door there).
    if (gated && door.builtIn) return {available: false, reason: 'built-in-doorway'};
    for (const drop of [0, 1, 2] as const)
        for (const size of doorwayOpenings(door, drop)) if (doorwayPlugs(profile, door, profile, door, drop, size, gated).length) return {available: true};
    return {available: false, reason: gated ? 'no-gate-plug' : 'no-nogate-plug'};
}
/**
 * 一个出口能选哪五种门型（合同 §4.2.1）：出口空闲且是游戏能配对的插口门，才有门型自己的规则。
 * `none` / `weak` 看该房间环境里的无门 / 带门装配列表；`security` / `apex` 是 Zone 边界的两种门；
 * `bulkhead` 建的是新目标层，条件与 `attachRoomTemplate` 建层时读的是同一组事实。`reason` 是可直接喂给 `t()` 的 i18n 键。
 */
export function exitDoorOptions(
    project: MapProject,
    from: {roomId: string; doorwayId: string},
    profileOf: (room: MapRoom) => RoomDoorProfile
): ExitDoorOption[] {
    const room = project.rooms.find(row => row.id === from.roomId),
        profile = room ? profileOf(room) : null;
    const exits = room ? roomExitStates(project, room, profileOf) : null;
    const state = exits?.exits.find(row => row.exit.doorway.id === from.doorwayId);
    const geometry = !profile ? 'room-missing' : state ? null : (exits?.reason ?? 'doorway-not-facing-wall');
    const used =
        state && state.state !== 'free' ? exitUsedReason(state) : state && profile && !doorwayUse(profile, from.doorwayId).leadOn ? 'exit-not-marked' : null;
    return exitDoorKinds.map(kind => {
        if (kind === 'bulkhead') return {kind, ...bulkheadDoorOption(project, room, geometry, used)};
        const closed = geometry ?? used;
        if (closed) return {kind, available: false, reason: exitDoorReason(closed)};
        if (kind === 'security' || kind === 'apex') return {kind, available: true, reason: null};
        const plug = connectionPlugAvailability(profile!, state!.exit.doorway, kind === 'weak');
        return plug.available ? {kind, available: true, reason: null} : {kind, available: false, reason: exitDoorReason(plug.reason!)};
    });
}
/** Bulkhead 一行：门洞能不能接、来源布局是不是主维度的模块布局、还有没有空闲目标层、来源层能不能建它。 */
function bulkheadDoorOption(
    project: MapProject,
    room: MapRoom | undefined,
    geometry: string | null,
    used: string | null
): {available: boolean; reason: string | null} {
    if (geometry) return {available: false, reason: exitDoorReason(geometry)};
    if (used) return {available: false, reason: exitDoorReason(used)};
    const zone = project.zones.find(row => row.id === room?.zoneId),
        layout = project.native?.layouts.find(row => row.id === zone?.layoutId);
    if (!layout || layout.dimensionId) return {available: false, reason: exitDoorReason('bulkhead-layout')};
    const target = freeBulkheadLayer(project);
    if (target === null) return {available: false, reason: exitDoorReason('bulkhead-layers-exist')};
    if (!bulkheadSourceAllowed(target, layout.layer)) return {available: false, reason: exitDoorReason('bulkhead-source-layer')};
    return {available: true, reason: null};
}
