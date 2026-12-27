import {
    blankRoomExitPose,
    blankRoomResourceKey,
    isBlankRoomResourceKey,
    blankRoomSource,
    validateBlankRoomDesign,
    type BlankRoomDesign,
    type BlankRoomPiece,
    type BlankRoomDoorSize,
    type BlankRoomFunction,
    type BlankRoomExit,
    type BlankRoomInteriorDoorKind,
    type BlankRoomJumpLink,
    type BlankRoomLadder
} from './blank-room-design.ts';
import type {RoomDefinitionRecord, RoomLibraryArchive} from './room-library-model.ts';
import type {NativeBindings} from '../map/map-native-codec.ts';
import type {RuntimeRoomLocator} from '../map/map-balance-report.ts';
import {blankRoomDoorProblems} from './blank-room-door-fit.ts';
import {blankRoomPieceCollider, blankRoomPieceEntry} from './blank-room-parts.ts';
import {roomPrefabLoadedWith} from './room-component-catalog.ts';
import {blankRoomSpaces, blankRoomWalkableCells, type BlankRoomSpaces} from './blank-room-spaces.ts';
import type {RoomPlacementMarker} from './room-placement-markers.ts';
import {roomMarkerSource} from './room-marker-prototypes.ts';
import {roomAirWallMode, type RoomAirWallMode} from './room-air-wall.ts';
import type {RoomCollider, RoomCollisionMesh} from './room-colliders.ts';
import type {ModelPartAppearance} from '../composed-model.ts';

// room-build.forge 的一条房间（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD，schemaVersion 1.0.0）：每件零件写成一个原版对象的定位
// （prefab + 层级路径，ForgeMap 连子树一起克隆）、所属 Area 与变换；Area 的可走格和图源、出口和区内门两侧的 Area 都由网站算好。
// 空白房间与从原版复制来的房间是同一种配方。

type V3 = [number, number, number];
/** A room the map chose as a root stands in for a vanilla floor transition (I-ROOM-BUILD `function`): `start` the level's elevator,
 *  `dimension` the first room of another dimension. The game builds both from the same donor (RoomRecipeFunctions). */
export type RoomRecipeRole = 'start' | 'dimension';
interface BlankRoomRecipeHost {
    level: string;
    room: RuntimeRoomLocator;
}
/** `parent`: the part this one hangs on; the game parents it to that part's object once both are built. `appearance`: the author's
 *  colour, glow and visibility, painted on the built object (ForgeMap RoomRecipeLooks); only when the piece has one. */
interface BlankRoomRecipePart {
    id: string;
    prefab: string;
    node: string;
    area: string;
    position: V3;
    rotation: V3;
    scale: V3;
    parent?: string;
    appearance?: ModelPartAppearance;
}
/** A collider the game builds itself: `all` stops players and enemy navigation, `players` only players. Same transform meaning as a part. */
interface BlankRoomRecipeAirWall {
    id: string;
    mode: RoomAirWallMode;
    area: string;
    position: V3;
    rotation: V3;
    scale: V3;
}
export interface BlankRoomRecipe {
    schemaVersion: '1.0.0';
    id: string;
    revision: string;
    template: string;
    name?: string;
    resourceSetIds: number[];
    hosts?: BlankRoomRecipeHost[];
    design: {
        function?: RoomRecipeRole;
        parts: BlankRoomRecipePart[];
        airWalls?: BlankRoomRecipeAirWall[];
        /** The room's own colliders (room-colliders.ts) without their ground, each in the area of the cell it stands over. */
        colliders?: (Omit<RoomCollider, 'ground'> & {area: string})[];
        collisionMeshes?: RoomCollisionMesh[];
        areas: {id: string; cells: V3[]; graphSource: V3}[];
        markers: RoomPlacementMarker[];
        /** `subComplex` only when the design names one; without it the socket is Storage, the tutorial donor's. */
        /** `seal` only when the author chose one: `open` leaves an unconnected doorway open, otherwise a plug-cap prefab path. */
        exits: {id: string; position: V3; yaw: number; size: BlankRoomDoorSize; area: string; subComplex?: number; seal?: string}[];
        jumpLinks?: BlankRoomJumpLink[];
        ladders?: (BlankRoomLadder & {area: string})[];
        /** `kind` only when the author chose one; without it the game rolls the door from the level's door balance. */
        interiorDoors?: {id: string; position: V3; rotation: V3; size: BlankRoomDoorSize; kind?: BlankRoomInteriorDoorKind; from: string; to: string}[];
        /** One native free passage at its pose, `width` by `height` metres. */
    };
}
export interface BlankRoomFunctionRoom {
    id: string;
    zoneId: string;
    sourcePrefab?: string;
    sourceArea?: unknown;
    reference?: {id: string; revision: string};
}
interface BlankRoomFunctionHosts {
    start?: RuntimeRoomLocator;
}
type FunctionBindings = NativeBindings & {roomFunctionHosts?: BlankRoomFunctionHosts};

/** Why a room cannot go into the game, besides door fit:
 *  - `no-area`: no piece gives walkable floor, so the room has no area (this includes a room with no piece at all);
 *  - `floor-off-grid`: floor pieces stand in the room, but none covers a floor sample point (x and z at 2 m plus whole 4 m steps);
 *  - `component-missing`: a piece without a vanilla node names a component the catalog does not have;
 *  - `no-spawner`: a piece without a vanilla node has a component with no vanilla spawner the game can clone;
 *  - `scale`: a piece is scaled to zero on some axis, which the game cannot spawn (a negative scale mirrors the part, as vanilla geomorphs do);
 *  - `marker-area`: a placement point stands outside every area.
 *  A room without any doorway is legal: it is built where the map places it. */
type BlankRoomRecipeProblemCode = 'no-area' | 'floor-off-grid' | 'component-missing' | 'no-spawner' | 'scale' | 'marker-area';
export class BlankRoomRecipeError extends Error {
    constructor(
        readonly code: BlankRoomRecipeProblemCode,
        readonly pieces: readonly string[] = []
    ) {
        super(code + (pieces.length ? ': ' + pieces.join(', ') : ''));
        this.name = 'BlankRoomRecipeError';
    }
}

/** The game clones a spawner it finds at this path in this vanilla prefab. */
const readableBinding = (binding: {prefab: string; spawner: string} | undefined) =>
    !!binding &&
    /^Assets\/.+\.prefab$/.test(binding.prefab) &&
    binding.prefab.length <= 256 &&
    binding.spawner.trim() === binding.spawner &&
    binding.spawner.length > 0 &&
    binding.spawner.length <= 256;

/** Every reason this design cannot go into the game, door problems first. */
export function blankRoomRecipeProblems(design: BlankRoomDesign, spaces: BlankRoomSpaces = blankRoomSpaces(design)): Error[] {
    const problems: Error[] = [...blankRoomDoorProblems(design, spaces)];
    // The exits' plug floor alone is not a room: its own pieces must give floor (a room of placeholders only has none).
    if (!blankRoomWalkableCells(design).length) {
        // Floor is sampled at cell centres, 2 m plus whole 4 m steps: floor laid between them (edges at ±30 m, say) covers none.
        const floors = design.parts.filter(piece => blankRoomPieceCollider(piece)?.surface).map(piece => piece.id);
        problems.push(floors.length ? new BlankRoomRecipeError('floor-off-grid', floors) : new BlankRoomRecipeError('no-area'));
    }
    const flat = design.parts.filter(piece => piece.scale.some(value => value === 0 || !Number.isFinite(value))).map(piece => piece.id);
    if (flat.length) problems.push(new BlankRoomRecipeError('scale', flat));
    const missing = design.parts.filter(piece => !piece.node && !blankRoomPieceEntry(piece)).map(piece => piece.id);
    if (missing.length) problems.push(new BlankRoomRecipeError('component-missing', missing));
    const unbound = design.parts
        .filter(piece => {
            const entry = blankRoomPieceEntry(piece);
            return !piece.node && entry && !roomAirWallMode(piece) && !readableBinding(entry.binding);
        })
        .map(piece => piece.id);
    if (unbound.length) problems.push(new BlankRoomRecipeError('no-spawner', unbound));
    const markerAreas = new Set(spaces.areas.map(area => area.id));
    const orphanMarkers = (design.markers ?? []).filter(marker => !markerAreas.has(marker.area)).map(marker => marker.id);
    if (orphanMarkers.length) problems.push(new BlankRoomRecipeError('marker-area', orphanMarkers));
    return problems;
}

/** `role`: the room is a root the map chose (never the room's own fact): the recipe then takes that floor transition's place. */
export function blankRoomRecipe(record: RoomDefinitionRecord, resourceSetId: number, role?: RoomRecipeRole): BlankRoomRecipe {
    const design = record.document.build;
    validateBlankRoomDesign(design);
    const spaces = blankRoomSpaces(design),
        problem = blankRoomRecipeProblems(design, spaces)[0];
    if (problem) throw problem;
    const id = record.document.id.replace(/^forge\.room:/, ''),
        revision = record.reference.revision;
    if (
        !/^[A-Za-z0-9._-]{1,256}$/.test(id) ||
        !/^[0-9a-f]{64}$/.test(revision) ||
        !Number.isInteger(resourceSetId) ||
        resourceSetId < 1 ||
        resourceSetId > 0xffffffff
    )
        throw Error('Blank room identity cannot be written as a room recipe');
    const v = (value: readonly number[]): V3 => [value[0]!, value[1]!, value[2]!];
    const byId = new Map(design.parts.map(piece => [piece.id, piece]));
    const cut = (id: string) => spaces.boundaries.find(row => row.cut.id === id)!;
    const doors = (design.interiorDoors ?? []).map(d => ({
        id: d.id,
        position: v(d.position),
        rotation: v(d.rotation),
        size: d.size,
        ...(d.kind ? {kind: d.kind} : {}),
        from: cut(d.id).from,
        to: cut(d.id).to
    }));
    const walls = design.parts.flatMap((piece): BlankRoomRecipeAirWall[] => {
        const mode = roomAirWallMode(piece);
        return mode
            ? [{id: piece.id, mode, area: spaces.pieceArea(piece)!, position: v(piece.position), rotation: v(piece.rotation), scale: v(piece.scale)}]
            : [];
    });
    // The room file carries the work's readable name (I-RESOLVE).
    const name = String(record.document.name ?? '')
        .replace(/[\x00-\x1f\x7f\s]+/g, ' ')
        .trim()
        .slice(0, 256)
        .trim();
    const markers = blankRoomMarkers(design, name || id);
    return {
        schemaVersion: '1.0.0',
        id,
        revision,
        template: blankRoomSource,
        ...(name ? {name} : {}),
        resourceSetIds: [resourceSetId],
        design: {
            ...(role ? {function: role} : {}),
            parts: design.parts
                .filter(piece => !roomAirWallMode(piece))
                .map(piece => {
                    const source = pieceSource(piece);
                    // An air wall is not a part of the game room: a piece hung on one stays where it is, unattached.
                    const parent = piece.host && !roomAirWallMode(byId.get(piece.host)!) ? piece.host : undefined;
                    return {
                        id: piece.id,
                        prefab: source.prefab,
                        node: source.path,
                        area: spaces.pieceArea(piece)!,
                        position: v(piece.position),
                        rotation: v(piece.rotation),
                        scale: v(piece.scale),
                        ...(parent ? {parent} : {}),
                        ...(piece.appearance ? {appearance: structuredClone(piece.appearance)} : {})
                    };
                }),
            ...(walls.length ? {airWalls: walls} : {}),
            ...(design.colliders?.length
                ? {
                      colliders: design.colliders.map(({ground: _, ...collider}) => ({
                          ...structuredClone(collider),
                          area: spaces.pointArea(collider.position[0], collider.position[2])!
                      }))
                  }
                : {}),
            ...(design.collisionMeshes?.length ? {collisionMeshes: structuredClone(design.collisionMeshes)} : {}),
            areas: spaces.areas.map(area => ({id: area.id, cells: area.cells.map(cell => [cell.x, cell.y, cell.z] as V3), graphSource: area.graphSource})),
            markers,
            exits: design.exits.map(exit => ({
                id: exit.id,
                position: v(exit.position),
                yaw: exit.yaw,
                ...(exit.pitch ? {pitch: exit.pitch} : {}),
                ...(exit.roll ? {roll: exit.roll} : {}),
                size: exit.size,
                area: exitArea(spaces, exit)!,
                ...(exit.subComplex !== undefined ? {subComplex: exit.subComplex} : {}),
                ...(exit.seal !== undefined ? {seal: exit.seal} : {})
            })),
            ...(design.jumpLinks?.length ? {jumpLinks: structuredClone(design.jumpLinks)} : {}),
            ...(design.ladders?.length
                ? {
                      ladders: design.ladders.map(ladder => ({
                          ...structuredClone(ladder),
                          area: spaces.pointArea(ladder.position[0], ladder.position[2]) ?? spaces.areas[0]!.id
                      }))
                  }
                : {}),
            ...(doors.length ? {interiorDoors: doors} : {})
        }
    };
}
/** A marker's composition prefabs load with its complex's resource set; one vanilla room of that complex asks for the set. */
const markerComplexDonors: Readonly<Record<string, string>> = {
    Mining: blankRoomSource,
    Tech: 'Assets/AssetPrefabs/Complex/Tech/Geomorphs/geo_64x64_tech_data_center_HA_03.prefab',
    Service: 'Assets/AssetPrefabs/Complex/Service/Geomorphs/Gardens/geo_64x64_service_gardens_HA_01_R8A2.prefab'
};
/** The room's placement points as the recipe carries them: every point but an event names the producer class and datablock ForgeMap
 *  builds it from (`roomMarkerSource`); throws `RoomMarkerPrototypeError`. */
export const blankRoomMarkers = (design: BlankRoomDesign, roomName: string): RoomPlacementMarker[] =>
    (design.markers ?? []).map(marker => {
        const source = roomMarkerSource(marker, roomName);
        return marker.category === 'event' ? structuredClone(marker) : {...structuredClone(marker), source};
    });
/** The vanilla object the game clones for a piece: its own node, else its component's spawner. */
function pieceSource(piece: BlankRoomPiece): {prefab: string; path: string} {
    if (piece.node) return piece.node;
    const binding = blankRoomPieceEntry(piece)!.binding!;
    return {prefab: binding.prefab, path: binding.spawner};
}
/** The area of the floor cell a doorway opens onto: the cell holding the point 2 m behind it, else the nearest cell of the room
 *  (a doorway may stand anywhere, off the floor included; the game's plug only needs an area to belong to). */
function exitArea(spaces: BlankRoomSpaces, exit: Pick<BlankRoomExit, 'position' | 'yaw' | 'pitch'>): string | undefined {
    const {position, outward} = blankRoomExitPose(exit),
        x = position[0] - outward[0] * 2,
        z = position[2] - outward[2] * 2;
    const nearest = [...spaces.cells].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    return nearest && spaces.areaOf(nearest.x, nearest.z);
}

/** The node ForgeMap gives a blank room's exit plug under its area (`BlankRoomRecipe.Exit` names the plug `Exit <id>`);
 *  map generation addresses the plug by `<area node>/<this name>`, so both sides must change together. */
const blankRoomExitNode = (exitId: string) => 'Exit ' + exitId;
/** A root recipe keeps the vanilla shaft's own area node as its first area (RoomRecipeFunctions.Preserve, RoomRecipeBuilder), so that
 *  area's exits hang under this name; every other area is named by its id. */
const blankRoomStartAreaNode = 'Area_A';
/** The hierarchy path from a blank room's root to one exit plug, exactly as ForgeMap builds the room; `root` when the room has a root role. */
export const blankRoomExitPath = (root: boolean, areas: readonly {id: string}[], areaId: string, exitId: string) =>
    (root && areas[0]?.id === areaId ? blankRoomStartAreaNode : areaId) + '/' + blankRoomExitNode(exitId);

/** What map generation needs from a blank room without reading its pieces: each exit with its area and cell-edge
 *  placement, each area, and the vanilla geomorphs whose resource sets its spawners need loaded (the template first, then by path). */
export function blankRoomGenerationFacts(design: BlankRoomDesign, roomName: string) {
    const spaces = blankRoomSpaces(design);
    // A marker prefab donor is loaded with the room of its shard (`loadedWith`); a room donor loads itself.
    // A game collision mesh is found in its donor's object, which the room of its shard loads (room-colliders.ts).
    const meshDonors = (design.collisionMeshes ?? []).flatMap(mesh =>
        mesh.source === 'game' && 'loadedWith' in mesh.donor && mesh.donor.loadedWith !== blankRoomSource ? [mesh.donor.loadedWith] : []
    );
    const markerDonors = blankRoomMarkers(design, roomName).flatMap(marker => {
        const donor = 'source' in marker && marker.source ? markerComplexDonors[/^(Mining|Service|Tech)/.exec(marker.source.producer)![1]!] : undefined;
        return donor && donor !== blankRoomSource ? [donor] : [];
    });
    const donors = [
        ...new Set([
            ...design.parts.flatMap(piece => {
                const binding = piece.node ? undefined : blankRoomPieceEntry(piece)?.binding,
                    prefab = piece.node
                        ? (roomPrefabLoadedWith(piece.node.prefab) ?? piece.node.prefab)
                        : binding
                          ? (binding.loadedWith ?? binding.prefab)
                          : undefined;
                return prefab && prefab !== blankRoomSource ? [prefab] : [];
            }),
            ...meshDonors,
            ...markerDonors
        ])
    ].sort();
    return {
        exits: design.exits.map(exit => {
            const pose = blankRoomExitPose(exit);
            return {
                id: exit.id,
                yaw: exit.yaw,
                size: exit.size,
                area: exitArea(spaces, exit),
                position: pose.position,
                outward: pose.outward,
                ...(exit.seal !== undefined ? {seal: exit.seal} : {})
            };
        }),
        areas: spaces.areas,
        donors: [blankRoomSource, ...donors]
    };
}

export function roomRecordPrefab(record: RoomDefinitionRecord) {
    return record.document.build ? blankRoomResourceKey(record.reference.id, record.reference.revision) : (record.document.native?.sourcePrefab ?? undefined);
}

/** Resolve the locked design carried by a room instance. The prefab name never decides its function. */
export function blankRoomDesignForRoom(room: BlankRoomFunctionRoom, archive: RoomLibraryArchive | null | undefined): BlankRoomDesign | undefined {
    const design = archive?.rooms.find(row => room.reference && row.reference.id === room.reference.id && row.reference.revision === room.reference.revision)
        ?.document.build;
    if (design) validateBlankRoomDesign(design);
    return design;
}
/** The level's start room when it is a room built from pieces (blank, copied from vanilla or community): it takes the elevator's place in
 *  the game (I-ROOM-BUILD `function: start`). Being chosen as the start room is the only fact; the room itself carries no role. */
export function recipeStartRoom<Room extends BlankRoomFunctionRoom>(project: {entryRoomId?: string | null; rooms: readonly Room[]}): Room | undefined {
    const entry = project.rooms.find(room => room.id === project.entryRoomId);
    return entry && isRecipeRoom(entry) ? entry : undefined;
}
/** A whole room the game builds from its piece list (blank, copied from vanilla or community), not a vanilla prefab or a cut-out area. */
export const isRecipeRoom = (room: {sourcePrefab?: string; sourceArea?: unknown}) => !room.sourceArea && isBlankRoomResourceKey(room.sourcePrefab);

/** Functional start rooms are absent from the authored room list, so their host locator is derived directly from the compiled zone receipt. */
export function compiledBlankRoomLocator(room: BlankRoomFunctionRoom, bindings: NativeBindings | undefined): RuntimeRoomLocator | undefined {
    const zone = bindings?.zones[room.zoneId],
        layout = zone && bindings?.layouts[zone.layoutId];
    if (!zone || !layout || !room.reference || !room.sourcePrefab || room.sourceArea !== undefined) return undefined;
    return {
        kind: 'authored-geomorph-in-zone',
        instanceId: room.id,
        zoneAuthorId: room.zoneId,
        dimension: layout.dimension,
        layer: layout.layer,
        localIndex: zone.index,
        room: {...room.reference},
        sourcePrefab: room.sourcePrefab
    };
}
export function bindBlankRoomFunctionHost(bindings: NativeBindings, functionName: BlankRoomFunction, room: RuntimeRoomLocator): void {
    const target = bindings as FunctionBindings;
    const hosts = target.roomFunctionHosts ?? (target.roomFunctionHosts = {});
    if (hosts[functionName]) throw Error('Duplicate compiled ' + functionName + ' room host');
    hosts[functionName] = structuredClone(room);
}
