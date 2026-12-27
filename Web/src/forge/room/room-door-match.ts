import {blankRoomDefaultSubComplex, isBlankRoomResourceKey, blankRoomSource, type BlankRoomDesign} from './blank-room-design.ts';
/** Door-to-door fit between two rooms, judged by the game's own connector data.
 *
 *  The game fills the gap between two geomorph ports with a plug prefab taken from a
 *  ComplexResourceSet pool, indexed by SubComplex and by the height difference between the two
 *  ports. Rooms of any terrain may meet: the pool is the terrain of the room the connection
 *  leaves (`connectionTerrainGroup`). A port is therefore usable only when:
 *  - the two individual doorways share an opening that a measured native plug in the actual
 *    height/sub-complex pool can place. Native sockets may allow several openings; an internal
 *    gate fixes its own Type. No representative room-wide assembly supplies a missing size,
 *  - the height family follows the native BuildPlug thresholds,
 *  - the two sub-complexes are the same, or the group has a transition plug for the pair,
 *  - the selected straight/single/double height family has a usable measured plug,
 *  - the room may turn by any angle about the vertical, so a match may use any doorway; the two doorways must then look
 *    straight at each other, tilt included, and their positions meet.
 *
 *  Door openings are the game's own enumeration — `['4x4','8x4','8x8']`, the labels
 *  `Tools/Forge/extract-room-door-facts.py` reads from LG_Gate.GetBoundingSize. A value outside it is
 *  not a measured opening, and two different openings are never equated by re-ordering width and
 *  height.
 *
 *  Everything the extracted data cannot answer is reported as `insufficient`, never as a fit, and
 *  an explicit incompatibility (opening size, drop, facing) is `cannot-connect`.
 */
import {defineDataResource} from '../lib/data-resource.ts';
import keepOut from './plug-keepout.generated.json' with {type: 'json'};
/** One connector's measured geometry (Tools/Forge/build-plug-keepout.ts): bounds on its own and far side of the socket, and per 1 m slice
 *  of the far side the highest face a walker can stand on (null where none). */
interface ConnectorAssembly {
    own: number[] | null;
    far: number[] | null;
    env: {far: {walk: (number | null)[]}; own: {bottom: (number | null)[]}} | null;
    gate?: number[];
    crossing?: number;
    hole?: number[];
    farHole?: number[];
    approach?: number[];
}
const connectorMeasures = keepOut.assemblies as Record<string, ConnectorAssembly | undefined>;
/** The measured row of a connector prefab path (lower case); the generated file keeps its shared folder once. */
export const connectorAssembly = (prefab: string): ConnectorAssembly | undefined => {
    const id = prefab.toLowerCase();
    return id.startsWith(keepOut.prefix) ? connectorMeasures[id.slice(keepOut.prefix.length)] : undefined;
};
/** A connector with no floor in its far half (the tech and mining `portal_01`): it is made for a portal socket whose own room supplies that
 *  floor. Anywhere else the far side of its door has no ground, so the native gate linking (LG_NodeLinkingTools.ConnectGateToGraph, which
 *  samples 1.5 m either side of the door) fails, LG_Gate.ProgressionSourceDirection falls back to the gate's own forward and
 *  LG_BuildSecurityDoorLockJob.CheckFlip turns a security door to face the zone it opens into; its scan cannot find ground either. */
const connectorFarFloorless = (prefab: string): boolean => {
    const walk = connectorAssembly(prefab)?.env?.far.walk;
    return !!walk && walk.slice(1).every(value => value === null);
};
export interface RoomTerrainGroup {
    name: string;
    resourceId: number;
    complexClass: number;
    complex: string;
    altitudeOffset: number;
    plugCaps: {Prefab: string; SubComplex: number}[];
    gates: Record<string, {Prefab: string; SubComplex: number}[]>;
    subComplexes: Record<string, PlugPoolRow | undefined>;
}
interface NativeRoomDoorFacts {
    heightSelection: {straightMaximumDelta: number; singleMaximumAltitudeMultiplier: number};
    prefabs: Record<string, RoomDoorFacts | undefined>;
    assemblies: Record<string, {doorSize: string} | undefined>;
    groups: RoomTerrainGroup[];
}
export const nativeRoomDoorFacts = defineDataResource('data/native/room-door-facts.json', value => value as NativeRoomDoorFacts);
import {connectorGeometry, NativeRoomEntry} from './room-library-sources.ts';
import {isNativeRoomPortal, type RoomVector} from './room-library-model.ts';
import {isRecord, isFiniteNumber} from '../json.ts';

/** Door-height difference up to which the game selects a straight (flat) assembly: LG_BuildPlugJob.Build. */
export const straightMaximumDelta = (): number => nativeRoomDoorFacts.get().heightSelection.straightMaximumDelta;
/** 游戏自己的门洞枚举，尺寸核对安装版本的 LG_Gate.GetBoundingSize。 */
const gameDoorSizes: {label: string; width: number; height: number}[] = [
    {label: '4x4', width: 4, height: 4},
    {label: '8x4', width: 8, height: 4},
    {label: '8x8', width: 8, height: 8}
];
/** 门洞尺寸按游戏枚举归一：字符串只认枚举里的拼写，数值对按枚举自己的宽高比。
 *  `4x8` 因此不是 `8x4`——游戏没有这个开口，把两个数对调不是同一扇门，只能算未知。 */
function gameDoorSize(value: unknown): string | null {
    if (typeof value === 'string') {
        const label = value.trim().toLowerCase();
        return gameDoorSizes.find(size => size.label === label)?.label ?? null;
    }
    if (Array.isArray(value) && value.length === 2 && value.every(entry => isFiniteNumber(entry))) {
        const [width, height] = value as number[];
        return gameDoorSizes.find(size => size.width === width && size.height === height)?.label ?? null;
    }
    return null;
}

type DoorwayExpander = 'plug' | 'internal' | 'unknown';
export interface RoomDoorway {
    id: string;
    name: string;
    position: [number, number, number];
    outward: [number, number, number];
    /** The door's up, only when it is tilted: a tilted door meets only a door tilted to match. */
    up?: [number, number, number];
    expander: DoorwayExpander;
    /** 单一开口；多个候选由 doorSizes 表达，绝不任选一个冒充固定尺寸。 */
    doorSize: string | null;
    doorSizes?: string[];
    dropSizes?: string[][];
    subComplex?: number;
    /** Explicit native plug selection, not a measured opening on the geomorph. */
    plugPrefab?: string;
    /** The game's own built-in doorway (`nativeBuiltInDoorway`): inside a zone it takes only the native door-less gate. */
    builtIn?: true;
}
interface DoorwayFact {
    subComplex: number;
    mode: string;
    doorSizes: string[];
    dropSizes: string[][];
    connector: {class: string};
    /** The doorway's plug is an LG_PlugCustom (Tools/Forge/extract-room-door-facts.py reads its class). */
    builtInDoorway: boolean;
}
interface RoomDoorFacts {
    complexClass: number;
    complex: string;
    subComplexes: number[];
    groups: string[];
    doorways: Record<string, DoorwayFact>;
}
/** The author's doorway marks, facts stored on the room: at most one `entrance`, any number of `exitMarks`. */
export interface DoorwayMarks {
    entrance?: string;
    exitMarks?: readonly string[];
}
/** What a doorway may do when the map workshop joins rooms, from the marks. The one rule that the room workshop's
 *  labels, the map workshop's attach, drag, offer and swap, and the export check all read:
 *  - `enter`: an upstream exit may attach this room through it. With an entrance marked, only the entrance; otherwise
 *    any doorway that is not marked as an exit.
 *  - `leadOn`: a downstream room may attach to it. With exits marked, only those; otherwise any doorway.
 *  A loop (two free doorways that meet) ignores the marks, and a layout root (the start room) has no entrance. */
export function doorwayUse(marks: DoorwayMarks, id: string): {enter: boolean; leadOn: boolean} {
    const exits = marks.exitMarks ?? [];
    return {enter: marks.entrance !== undefined ? marks.entrance === id : !exits.includes(id), leadOn: exits.length ? exits.includes(id) : true};
}
/** `entrance` / `exitMarks`: the author's marks (`doorwayUse`). */
export interface RoomDoorProfile extends DoorwayMarks {
    prefab: string | null;
    facts: RoomDoorFacts | null;
    doors: RoomDoorway[];
    box: {width: number; depth: number};
    /** The room centre in prefab-root Unity metres (`room-pose.ts`). The doors stay in that frame; the published frame the room is drawn in is shifted by this. */
    center: RoomVector;
}
function vector(value: unknown): value is RoomVector {
    return Array.isArray(value) && value.length === 3 && value.every(entry => isFiniteNumber(entry));
}
function positionedConnector(value: unknown): value is Record<string, unknown> & {position: RoomVector; outward: RoomVector} {
    return isRecord(value) && vector(value.position) && vector(value.outward);
}

/** 房间记录：房间文档本身、模板的 `room` 包装、或模板保存的工程里的入口房间。保存的模板把整份工程放在
 *  `project` 里，房间身份与门口都在入口房间上（`entryRoomId`；没有它时按第一间），不是 `rooms[0]`。 */
function roomHolder(room: Record<string, unknown>): Record<string, unknown> {
    if (isRecord(room.room)) return room.room;
    const project = isRecord(room.project) ? room.project : null,
        rooms = project && Array.isArray(project.rooms) ? project.rooms.filter(isRecord) : [];
    const anchor = rooms.find(row => row.id === project?.entryRoomId) ?? rooms[0];
    return anchor ?? room;
}
/** Prefab identity of a room instance, room document, published template or saved project room. */
function roomPrefabOriginal(room: unknown): unknown {
    if (!isRecord(room)) return null;
    return room.sourcePrefab ?? roomHolder(room).sourcePrefab;
}
export function roomPrefab(room: unknown): string | null {
    if (!isRecord(room)) return null;
    const holder = roomHolder(room),
        native = isRecord(holder.native) ? holder.native : isRecord(room.native) ? room.native : null;
    const area = isRecord(room.sourceArea) ? room.sourceArea : isRecord(holder.sourceArea) ? holder.sourceArea : null;
    const value = room.sourcePrefab ?? holder.sourcePrefab ?? native?.sourcePrefab ?? area?.prefab ?? null;
    return typeof value === 'string' && value ? value.toLowerCase() : null;
}
function roomDoorFacts(room: unknown): RoomDoorFacts | null {
    const prefab = roomPrefab(room);
    if (!prefab) return null;
    // Recipe facts describe the construction donor, not a restriction on the level's resource set.
    const original = (nativeRoomDoorFacts.get().prefabs as Record<string, RoomDoorFacts | undefined>)[
        isBlankRoomResourceKey(roomPrefabOriginal(room)) ? blankRoomSource.toLowerCase() : prefab
    ];
    return original ?? null;
}
/** Whether a published room is one the editor offers as the next room through a doorway. The picker
 *  and the connectivity checker both filter with this one function, so the audited set is exactly the
 *  offered set: a `kind === 'room'` template without an extracted area section. A room the game
 *  publishes no doorway for (`native-geo-c1c61e9bbcb5a8c6`) can never be reached through one, so it
 *  is not a neighbour either; an area section is a part of a prefab, not a standalone geomorph, and
 *  the map rules refuse to export a map holding one. */
/** Whether a doorway of an original room is the game's own built-in doorway: its plug is an LG_PlugCustom, whose Awake sets
 *  m_isCustom, so the native LG_BuildCustomPlugJob builds it with its own door-less gate, spawning no connector and hanging no
 *  door (ForgeMap CompiledMapGenerator.PlugJobs.cs FinishCustomConnections reads the same flag). Every original elevator shaft
 *  but one has such a doorway, and so does geo_64x64_mining_storage_tutorial_VS_05_v2. */
export function nativeBuiltInDoorway(prefab: string, doorwayId: string): boolean {
    return nativeRoomDoorFacts.get().prefabs[prefab.toLowerCase()]?.doorways[doorwayId]?.builtInDoorway === true;
}
export function roomExpansionCandidate(room: NativeRoomEntry): boolean {
    return room?.kind === 'room' && !room?.sourceArea && roomDoorways(room).length > 0;
}
export function terrainGroup(complexClass: number | null | undefined): RoomTerrainGroup | null {
    return nativeRoomDoorFacts.get().groups.find(group => group.complexClass === complexClass) ?? null;
}

/** Doorways in room-local metres, from whichever representation the caller holds: a published
 *  template (`descriptor.connectors` or `room.portals`), a room document (`connectors`), or a
 *  saved project's entry room. Positions are relative to the room centre, so rooms share one frame.
 *  A doorway keeps what the connector itself says — its own opening size, its expander kind, and
 *  whether the game fills it with a plug — instead of borrowing one room-wide number. */
export function roomDoorways(room: unknown): RoomDoorway[] {
    if (!isRecord(room)) return [];
    const holder = roomHolder(room),
        size = holderSize(room, holder),
        rows = connectorRows(room, holder);
    const native = roomDoorFacts(room)?.doorways;
    if (isBlankRoomResourceKey(roomPrefabOriginal(room))) {
        // Each blank doorway takes the opening its author chose; an exit's socket takes the SubComplex its design names, else the
        // tutorial donor's 2, and an interior gate is always 2.
        const build = (room.build ?? holder.build) as BlankRoomDesign | undefined,
            openings = new Map(
                build === undefined
                    ? []
                    : [
                          ...build.exits.map(exit => [exit.id, {size: exit.size, sub: exit.subComplex ?? blankRoomDefaultSubComplex}] as const),
                          ...(build.interiorDoors ?? []).map(door => [door.id, {size: door.size, sub: blankRoomDefaultSubComplex}] as const)
                      ]
            );
        return rows.filter(isRecord).flatMap(row => {
            const door = doorwayFromRow(row, size),
                opening = door && openings.get(door.id);
            return door
                ? [{...door, doorSize: opening?.size ?? null, doorSizes: opening ? [opening.size] : [], subComplex: opening?.sub ?? blankRoomDefaultSubComplex}]
                : [];
        });
    }
    const doors = rows
        .map(row => doorwayFromRow(row, size, isRecord(row) ? native?.[String(row.id)] : undefined))
        .filter((door): door is RoomDoorway => door !== null);
    return doors;
}
/** 房间尺寸：记录自己带的优先，外层包装的次之；发布门口（`portals`）没有坐标，只有尺寸才画得出位置。 */
function holderSize(room: Record<string, unknown>, holder: Record<string, unknown>): RoomVector | null {
    const value = holder.size ?? room.size;
    return vector(value) ? [...value] : null;
}
/** 连接口清单：发布模板的 `descriptor.connectors`、房间文档的 `connectors`、发布房间的 `portals`，
 *  或它们落在包装／入口房间上的那一份。只取第一份非空清单，不把两种表示混成一份门口表。 */
function connectorRows(room: Record<string, unknown>, holder: Record<string, unknown>): unknown[] {
    const descriptor = isRecord(room.descriptor) ? room.descriptor : isRecord(holder.descriptor) ? holder.descriptor : null;
    for (const list of [descriptor?.connectors, holder.connectors, holder.portals, room.connectors, room.portals])
        if (Array.isArray(list) && list.length) return list;
    return [];
}
/** 一扇门口：带 `position`/`outward` 的按原样读，只有 `side`/`offset` 的发布门口按房间尺寸换算。 */
function doorwayFromRow(row: unknown, size: RoomVector | null, native?: DoorwayFact): RoomDoorway | null {
    if (!isRecord(row)) return null;
    // Explicit author metadata, including unknown values, does not borrow a native measurement.
    const explicit = 'doorSize' in row || 'doorSizes' in row;
    const openings = explicit
        ? Array.isArray(row.doorSizes)
            ? row.doorSizes.map(gameDoorSize).filter((size): size is string => !!size)
            : [gameDoorSize(row.doorSize)].filter((size): size is string => !!size)
        : (native?.doorSizes ?? []);
    const doorSizes = [...new Set(openings)],
        ownSize = doorSizes.length === 1 ? doorSizes[0] : null;
    const evidence = {
        doorSize: ownSize,
        doorSizes,
        ...(native ? {subComplex: native.subComplex, ...(!explicit ? {dropSizes: native.dropSizes} : {})} : {}),
        ...(native?.builtInDoorway ? {builtIn: true as const} : {})
    };
    if (!positionedConnector(row)) {
        if (!isNativeRoomPortal(row) || !size) return null;
        const geometry = connectorGeometry(row, size, 'document'),
            internal = row.sealed === true || native?.connector.class === 'LG_InternalGate' || native?.connector.class === 'LG_PlugDoorAlign';
        return {
            id: String(row.id),
            name: String(row.name ?? row.id),
            position: geometry.position,
            outward: geometry.outward,
            expander: internal ? 'internal' : 'plug',
            ...evidence
        };
    }
    const expander =
        row.expanderType === 'plug' || row.kind === 'external' ? 'plug' : row.expanderType === 'gate' || row.kind === 'internal' ? 'internal' : 'unknown';
    return {
        id: String(row.id),
        name: String(row.name ?? row.id),
        position: [...row.position],
        outward: [...row.outward],
        ...(vector(row.up) ? {up: [...row.up] as [number, number, number]} : {}),
        expander,
        ...evidence
    };
}
/** 每个消费者都从这扇门读完整候选集；空集表示未测量。 */
export function doorwayOpenings(door: RoomDoorway | null | undefined, drop?: PlugDropFamily): string[] {
    const values = drop !== undefined && door?.dropSizes ? door.dropSizes[drop] : (door?.doorSizes ?? [door?.doorSize]);
    return [...new Set(values.map(gameDoorSize).filter((size): size is string => !!size))];
}
export function plugOpening(prefab: string | null | undefined): string | null {
    return prefab
        ? gameDoorSize((nativeRoomDoorFacts.get().assemblies as Record<string, {doorSize: string} | undefined>)[prefab.toLowerCase()]?.doorSize)
        : null;
}
/** A native template's room centre (`coverage.footprint.center`, metres in x and z); a room without one is centred on its root. */
function footprintCenter(room: unknown): RoomVector {
    const center = isRecord(room) && isRecord(room.coverage) && isRecord(room.coverage.footprint) ? room.coverage.footprint.center : undefined;
    return Array.isArray(center) && center.length === 2 && center.every(Number.isFinite) ? [center[0], 0, center[1]] : [0, 0, 0];
}
/** Read connector evidence without selecting a plug or guessing a missing size. */
export function roomDoorProfile(room: unknown): RoomDoorProfile {
    const holder = isRecord(room) ? roomHolder(room) : null,
        size = isRecord(room) ? holderSize(room, holder!) : null,
        build = isRecord(room) ? ((room.build ?? holder!.build) as BlankRoomDesign | undefined) : undefined;
    return {
        prefab: roomPrefab(room),
        facts: roomDoorFacts(room),
        doors: roomDoorways(room),
        box: {width: Number(size?.[0]) || 0, depth: Number(size?.[2]) || 0},
        center: footprintCenter(room),
        ...(build?.entrance ? {entrance: build.entrance} : {}),
        ...(build?.exitMarks?.length ? {exitMarks: [...build.exitMarks]} : {})
    };
}
const plugDoors = (profile: RoomDoorProfile) => profile.doors.filter(door => door.expander === 'plug');
/** 一间房向外接新房间的出口：只有插头门口能让生成器接下一块地形，内部门与未知门口不算。
 *  一个出口都没有时给出原因代码（与 `matchRoomPorts` 同一套 `doorwayReason.*` 文案）：
 *  没有 prefab 就查不到门口事实，有 prefab 没有门口几何是数据缺口，有门口却全是内部门是这间房本身接不了。 */
export function roomExits(profile: RoomDoorProfile): {
    doors: RoomDoorway[];
    reason: 'room-terrain-facts-missing' | 'doorway-geometry-missing' | 'no-plug-doorway' | null;
} {
    const doors = plugDoors(profile);
    if (doors.length) return {doors, reason: null};
    return {doors, reason: !profile.prefab ? 'room-terrain-facts-missing' : profile.doors.length ? 'no-plug-doorway' : 'doorway-geometry-missing'};
}
/** 原生装配的三种高度族：平地、单落差、双落差；不是允许高度的上限。 */
export type PlugDropFamily = 0 | 1 | 2;
export type PlugPoolName = 'straightNoGate' | 'straightWithGate' | 'singleNoGate' | 'singleWithGate' | 'doubleNoGate' | 'doubleWithGate';
const plugPoolNames: Record<PlugDropFamily, {noGate: PlugPoolName; withGate: PlugPoolName}> = {
    0: {noGate: 'straightNoGate', withGate: 'straightWithGate'},
    1: {noGate: 'singleNoGate', withGate: 'singleWithGate'},
    2: {noGate: 'doubleNoGate', withGate: 'doubleWithGate'}
};
/** 一行地形组 × SubComplex 事实（`build-room-door-facts.ts` 生成）。 */
export type PlugPoolRow = {straight: boolean; singleDrop: boolean; doubleDrop: boolean; doorSizes: string[]} & Record<PlugPoolName, string[]>;
const plugPoolSets = new Map<boolean, ReadonlySet<string>>();
/** 无门 / 带门装配的全部 prefab（小写）。读入边界据此把历史 `internal` 边归到 `none` 或 `weak`；
 *  导出据此校验 `plugPrefab` 与门型一致。 */
function plugPoolSet(gated: boolean): ReadonlySet<string> {
    const cached = plugPoolSets.get(gated);
    if (cached) return cached;
    const names: PlugPoolName[] = gated ? ['straightWithGate', 'singleWithGate', 'doubleWithGate'] : ['straightNoGate', 'singleNoGate', 'doubleNoGate'];
    const set = new Set<string>(),
        groups = nativeRoomDoorFacts.get().groups as {subComplexes: Record<string, PlugPoolRow | undefined>}[];
    for (const group of groups)
        for (const row of Object.values(group.subComplexes)) for (const name of names) for (const prefab of row?.[name] ?? []) set.add(prefab);
    plugPoolSets.set(gated, set);
    return set;
}
export const isNoGatePlug = (prefab: string): boolean => plugPoolSet(false).has(prefab.trim().toLowerCase());
export const isWithGatePlug = (prefab: string): boolean => plugPoolSet(true).has(prefab.trim().toLowerCase());
/** The terrain whose pools build a connection: the room the connection leaves (`source`), which is how ForgeMap's
 * generator selects them (`CompiledMapGenerator.ConnectionSet`). Rooms of different terrains may meet; their two
 * SubComplexes differ, so the pair asks that terrain's transition pool. A recipe is registered into the level's
 * resource set, independently of its construction donor, so at a native seam the native room supplies the terrain
 * pool, just as it supplies the SubComplex below. */
export function connectionTerrainGroup(source: RoomDoorProfile, candidate: RoomDoorProfile): ReturnType<typeof terrainGroup> {
    const native = isRecipeRoom(source) && !isRecipeRoom(candidate) ? candidate : source;
    return terrainGroup(native.facts?.complexClass);
}
/** Both rooms need their terrain facts, and the connection's terrain needs its measured pools. */
export const terrainFactsMissing = (source: RoomDoorProfile, candidate: RoomDoorProfile): boolean =>
    !source.facts || !candidate.facts || !connectionTerrainGroup(source, candidate);
/** 房间配方房（Assets/Forge/Rooms/…）。它的门口 SubComplex 是作者在房间工坊里定的（没定是仓储区 2），不是地形事实：
 *  接原版房间时游戏改用原版那一头的（下面 `connectorSubComplex`），只有两个配方房相连时才用它。 */
export const isRecipeRoom = (profile: RoomDoorProfile) => !!profile.prefab && /^assets\/forge\/rooms\/[a-z0-9._-]+\/[a-f0-9]{64}\.prefab$/.test(profile.prefab);
/** The SubComplex native BuildPlug requests for a pair of sockets. It uses transition (8) when they differ, but a
 * recipe room joined to a native room takes that room's value first (ForgeMap `RoomRecipeDoorSelection.Enter`):
 * the transition plugs raise the gate 1 m on a stair platform whose stairs sit in the half a recipe room clears. */
export function connectorSubComplex(source: RoomDoorProfile, sourceDoor: RoomDoorway, candidate: RoomDoorProfile, candidateDoor: RoomDoorway): number {
    const sourceRecipe = isRecipeRoom(source),
        candidateRecipe = isRecipeRoom(candidate);
    if (sourceRecipe !== candidateRecipe) return (sourceRecipe ? candidateDoor : sourceDoor).subComplex!;
    return sourceDoor.subComplex === candidateDoor.subComplex ? sourceDoor.subComplex! : 8;
}
/** Plugs a recipe room cannot join a native room through. Measured in game on the A2 Zone lock (tech, Data Center neighbour):
 * env_plug_8mheight_flat_tech_with_gate_02 lifts the gate 1 m, and the native cluster scan then touches only one of the
 * room's two portals (room.build-aigraph phase portal-miss, POSSIBLE NODE LEAK), so the readback refuses the room. */
const recipeSeamRefusedPlugs: ReadonlySet<string> = new Set(['assets/assetprefabs/complex/tech/plugs/env_plug_8mheight_flat_tech_with_gate_02.prefab']);
/** A recipe room meeting a native room: the pairs `recipeSeamRefusedPlugs` applies to. */
export const isRecipeSeam = (source: RoomDoorProfile, candidate: RoomDoorProfile): boolean => isRecipeRoom(source) !== isRecipeRoom(candidate);
/** Whether this pair cannot use the plug (`recipeSeamRefusedPlugs`). */
export const recipeSeamRefuses = (source: RoomDoorProfile, candidate: RoomDoorProfile, plug: string): boolean =>
    isRecipeSeam(source, candidate) && recipeSeamRefusedPlugs.has(plug);
export {connectorFarFloorless};
/** One original plug of a door kind: its height family and the complex its path names (`complex/<name>/`). */
export interface NativePlug {
    prefab: string;
    family: PlugDropFamily;
    complex: string;
}
const nativePlugLists = new Map<boolean, readonly NativePlug[]>();
/** Every plug of one door kind (with or without a gate) in every original resource set of every complex, each once. */
export function nativePlugs(gated: boolean): readonly NativePlug[] {
    const cached = nativePlugLists.get(gated);
    if (cached) return cached;
    const rows: NativePlug[] = [],
        seen = new Set<string>();
    for (const group of nativeRoomDoorFacts.get().groups as {subComplexes: Record<string, PlugPoolRow | undefined>}[])
        for (const row of Object.values(group.subComplexes))
            for (const family of [0, 1, 2] as const)
                for (const prefab of row?.[plugPoolNames[family][gated ? 'withGate' : 'noGate']] ?? [])
                    if (!seen.has(prefab)) {
                        seen.add(prefab);
                        rows.push({prefab, family, complex: prefab.match(/\/complex\/([^/]+)\//)?.[1] ?? 'other'});
                    }
    nativePlugLists.set(gated, rows);
    return rows;
}
/** Candidate assemblies for the two actual sockets, including the game's All-pool retry.
 * Native BuildPlug compares LG_Plug.m_subComplex, uses transition (8) if they differ, then
 * selects the straight/single/double family. Its selected gate supplies the opening. */
export function doorwayPlugs(
    source: RoomDoorProfile,
    sourceDoor: RoomDoorway,
    candidate: RoomDoorProfile,
    candidateDoor: RoomDoorway,
    drop: PlugDropFamily,
    size: string,
    gated = true
): string[] {
    if (terrainFactsMissing(source, candidate) || sourceDoor.subComplex === undefined || candidateDoor.subComplex === undefined) return [];
    if (!doorwayOpenings(sourceDoor, drop).includes(size) || !doorwayOpenings(candidateDoor, drop).includes(size)) return [];
    const sub = connectorSubComplex(source, sourceDoor, candidate, candidateDoor);
    const pool = plugPoolNames[drop][gated ? 'withGate' : 'noGate'],
        selected = candidateDoor.plugPrefab ?? sourceDoor.plugPrefab;
    if (sourceDoor.plugPrefab && candidateDoor.plugPrefab && sourceDoor.plugPrefab.toLowerCase() !== candidateDoor.plugPrefab.toLowerCase()) return [];
    const result: string[] = [];
    for (const group of nativeRoomDoorFacts.get().groups) {
        if (group.complexClass !== connectionTerrainGroup(source, candidate)!.complexClass) continue;
        const rows = group.subComplexes as Record<string, PlugPoolRow | undefined>,
            own = rows[String(sub)]?.[pool];
        const seam = isRecipeRoom(source) !== isRecipeRoom(candidate);
        const joinable = (plug: string) => !seam || !recipeSeamRefusedPlugs.has(plug);
        const fits = (plug: string) => (!gated || plugOpening(plug) === size) && joinable(plug);
        // Native GetRandomPrefab retries the All pool (5) only when the requested slot is empty, whatever opening sizes it holds
        // (a transition pool of 8x4 plugs never yields a 4x4 one); a seam does the same once the plugs its recipe side cannot
        // join are set aside. The retry never yields a connector without a far floor: only its own portal SubComplex row places one.
        const retry = !own?.some(joinable),
            plugs = retry ? (rows['5']?.[pool] ?? []).filter(plug => !connectorFarFloorless(plug)) : own!;
        for (const plug of plugs) if (fits(plug) && (!selected || selected.toLowerCase() === plug) && !result.includes(plug)) result.push(plug);
    }
    return result;
}
