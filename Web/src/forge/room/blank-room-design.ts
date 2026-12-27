import {isRecord, errorMessage, isFiniteNumber} from '../json.ts';
import {isRelative} from '../lib/posix-path.ts';
import {validateModelPartAppearance, type ModelPartAppearance} from '../composed-model.ts';
import {RoomEditRefusal} from './room-edit-refusal.ts';
import {readRoomPlacementMarkers, type RoomPlacementMarker} from './room-placement-markers.ts';
import {blankRoomPieceBox, blankRoomPieceRenderBox, blankRoomTop} from './blank-room-parts.ts';
import {validateRoomColliders, type RoomCollider, type RoomCollisionMesh} from './room-colliders.ts';

// 空白房间（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD、§4.5 M5）：作者逐件摆放的零件表是唯一来源。
// 本文件只放文档形状与不依赖组件目录的校验；零件事实、可走格、门检查和铺段工具在旁边的文件里。

/** Door openings a blank room's exits and interior doors can take, as LG_Gate.GetBoundingSize labels (width × height, metres).
 *  `LG_GateType` Small (0) = 4x4 and Medium (1) = 8x4 both have measured gated plug assemblies
 *  (catalog/native/room-door-facts.json `assemblies`). */
export const blankRoomDoorSizes = ['8x4', '4x4'] as const;
export type BlankRoomDoorSize = (typeof blankRoomDoorSizes)[number];
export const blankRoomDoorOpening: Record<BlankRoomDoorSize, {width: number; height: number}> = {'8x4': {width: 8, height: 4}, '4x4': {width: 4, height: 4}};
const blankRoomFunctions = ['start'] as const;
export type BlankRoomFunction = (typeof blankRoomFunctions)[number];
export const blankRoomSides = ['north', 'south', 'east', 'west'] as const;
export type BlankRoomSide = (typeof blankRoomSides)[number];

/** One placed part. `component` is a room component catalog id (`native:<assetId>`): what the editors draw and measure. `node`, when set,
 *  is the vanilla object the game clones for it (a hierarchy path in a vanilla prefab, `name#k` = the k-th same-named sibling,
 *  0-based); without it the game clones the component's own vanilla spawner. A part copied from a vanilla room carries both, or
 *  only `node` when the catalog has no component for that object. The transform is room-local, Unity left-handed metres with the
 *  64 m cell centre at the origin, Euler degrees applied Y·X·Z like `Quaternion.Euler`. */
export interface BlankRoomPiece {
    id: string;
    component?: string;
    node?: {prefab: string; path: string};
    position: [number, number, number];
    rotation: [number, number, number];
    scale: [number, number, number];
    /** Row-major 3x4 matrix from this part's transform to its component's library mesh, when its `node` is not the component's
     *  spawn frame: a vanilla baked mesh is the renderer itself, so its mesh sits in its own frame, not where the component's
     *  `geometry` puts it below a prefab root. Absent, the component's `geometry` applies. Editor drawing and measuring only. */
    geometry?: number[];
    /** The innermost group of `BlankRoomDesign.groups` this piece belongs to. */
    group?: string;
    /** The piece this one hangs on (an effect on a lamp, a lamp on a wall). It keeps a room-space transform like every piece; the
     *  editor moves and turns it with its host, and the game parents it to the host's object. */
    host?: string;
    /** Colour, glow and opacity shown in the editor; the game does not paint vanilla parts yet. */
    appearance?: ModelPartAppearance;
    /** More meshes the same vanilla object draws (a level-of-detail unit, a random selector's standing layout), each with its matrix from this
     *  part's transform. Editor drawing only. */
    moreMeshes?: {assetId: string; geometry: number[]}[];
    /** What the game files say about this very object, for a part split out of a large prefab: `collision` is its collider box in the part's own
     *  frame (`[minX,minY,minZ,maxX,maxY,maxZ]`, null when it has none), `up` the own axis of its walking side when it is ground, `render` its
     *  drawn box. It stands in for the component's facts, which describe the component's own prefab. Editor checks only. */
    measured?: BlankRoomPieceMeasure;
}
export interface BlankRoomPieceMeasure {
    collision: number[] | null;
    up?: [number, number, number];
    render?: number[];
}
/** `SubComplex` values (dump.cs) an exit's LG_Plug can carry; a plug without one is `Storage`, the tutorial donor's. */
export const blankRoomSubComplexes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export const blankRoomDefaultSubComplex = 2;
/** A connector (the room's doorway to another room; FORGE-FRAMEWORK §3.2 I-ROOM-BUILD): a free pose in room-local Unity metres,
 *  `yaw` in degrees about +Y (0 looks out along +Z, 90 along +X), `pitch` and `roll` the other two Euler degrees applied Y·X·Z like
 *  `Quaternion.Euler` (absent is 0; the horizontal part of the outward direction is always `yaw`, so |pitch| stays within 90). No
 *  grid, range, direction or count rule applies. The author picks only the opening size; the door (none, normal, security) is chosen
 *  per connection in the map workshop. `subComplex` is LG_Plug.m_subComplex. `seal` closes the connector when nothing connects to it:
 *  absent, the vanilla cap of the room's terrain; `'open'`, left open; otherwise a vanilla plug-cap prefab path. */
export interface BlankRoomExit {
    id: string;
    position: [number, number, number];
    yaw: number;
    pitch?: number;
    roll?: number;
    size: BlankRoomDoorSize;
    subComplex?: number;
    seal?: string;
}
export const blankRoomSealOpen = 'open';
/** A Unity `OffMeshLink` (the vanilla `OffLink_Jump` objects): enemies cross between two points the floor does not join.
 *  `area` is the NavMesh area index (`OffMeshLinkArea`: 2 Jump, 3 Ladder, 4 PlayerBot; 0 is plain walkable). Points are room-local. */
export interface BlankRoomJumpLink {
    id: string;
    start: [number, number, number];
    end: [number, number, number];
    bidirectional: boolean;
    area: number;
}
/** A vanilla `LG_Ladder`: the game builds its rungs, its collider and its two graph nodes, which join floors the walkable mesh does not join.
 *  `top` is the room-local point of the floor it reaches; without it the game places the ladder's own default top. */
export interface BlankRoomLadder {
    id: string;
    position: [number, number, number];
    rotation: [number, number, number];
    width: number;
    enemyOnly: boolean;
    top?: [number, number, number];
}
/** What stands in an interior doorway (§4.5 方案 B): nothing (`none`, a free-passage gate: the two areas stay separate areas and
 *  nodes, open between them), a weak door, a weak door with a lock (the game's roll picks the lock, a melee lock when it rolls none),
 *  or a weak door with a melee or a hacking lock (`eWeakLockType` 1 / 2). Unset, the game rolls it from the level's door balance
 *  the way it does for every vanilla interior gate. */
export const blankRoomInteriorDoorKinds = ['none', 'weak', 'weak-locked', 'weak-melee', 'weak-hack'] as const;
export type BlankRoomInteriorDoorKind = (typeof blankRoomInteriorDoorKinds)[number];
/** An interior door: a breakable, openable weak door at a free pose like a part's (Unity Euler degrees, no grid and no facing rule).
 *  Its plane divides the floor it stands on into two areas (blank-room-spaces.ts); its first area lies behind it, its second in front. */
export interface BlankRoomInteriorDoor {
    id: string;
    position: [number, number, number];
    rotation: [number, number, number];
    size: BlankRoomDoorSize;
    kind?: BlankRoomInteriorDoorKind;
}
/** A named set of pieces that is selected, moved, copied and exported as one. Groups nest through `parent`; a piece names
 *  its innermost group. Pieces keep room-space transforms, so a group has no transform of its own and the part list the
 *  game reads is already flat. `source` is the vanilla node the group was expanded from, when it was. */
export interface BlankRoomGroup {
    id: string;
    name: string;
    parent?: string;
    source?: string;
}

/** Where an imported package shipped a model of its own that was not brought in: the model's world bounding box (centre,
 *  Unity Euler degrees, size in metres, room-local), shown as a ghost box in the editors. Display only: it is not a part,
 *  collides with nothing, joins no navigation and never reaches the game recipe. */
export interface BlankRoomPlaceholder {
    id: string;
    name: string;
    position: [number, number, number];
    rotation: [number, number, number];
    size: [number, number, number];
}
export const maxBlankRoomPlaceholders = 4096;

export interface BlankRoomDesign {
    parts: BlankRoomPiece[];
    placeholders?: BlankRoomPlaceholder[];
    groups?: BlankRoomGroup[];
    exits: BlankRoomExit[];
    /** The exit a room attached in the map workshop is entered through; every other exit only leads on. Absent, any exit that fits. */
    entrance?: string;
    /** Exits a room attached in the map workshop leads on through: marked, only these take the next room; absent, any exit. Never the entrance. */
    exitMarks?: string[];
    interiorDoors?: BlankRoomInteriorDoor[];
    jumpLinks?: BlankRoomJumpLink[];
    ladders?: BlankRoomLadder[];
    /** Candidate device/container locations; naming an event does not request a generated object. */
    markers?: RoomPlacementMarker[];
    /** The room's own colliders and the meshes they use (an imported geomorph's, room-colliders.ts); not parts. */
    colliders?: RoomCollider[];
    collisionMeshes?: RoomCollisionMesh[];
}

export const blankRoomSource = 'Assets/AssetPrefabs/Complex/Mining/Geomorphs/Storage/geo_64x64_mining_storage_tutorial_VS_01.prefab';
/** The vanilla node path that names a prefab's root itself (ForgeMap `RoomBuildRecipe.PrefabRootNode`): a marker composition that is one model and nothing else. */
export const prefabRootNode = '.';
export const blankRoomStartSource = 'Assets/AssetPrefabs/Complex/Mining/Geomorphs/geo_32x32_elevator_shaft_mining_03_tutorial.prefab';
/** Spawners in `blankRoomSource` the segment, light and wall tools lay. */
export const blankRoomGround = 'Area A/EnvProps/LG_PrefabSpawner_BuildingPart_StorageGround_Conc_8x8_a';
export const blankRoomWall = 'Area A/EnvProps/LG_PrefabSpawner_BuildingPart_StorageWall_Conc_4x6_a';
export const blankRoomDoorHead = 'Area A/EnvProps/LG_PrefabSpawner_BuildingPart_StorageWall_Metal_4x4_b (12)';
export const blankRoomLight = 'Area A/Lights/LG_PrefabSpawner_prop_generic_light_construction_portable_work_light_01 (15)';

/** Format ceiling of the game reader; it guards against damaged data, not against large rooms. */
export const maxBlankRoomParts = 65536;
const identifier = /^[a-zA-Z0-9._-]{1,64}$/;
const numbers = (value: unknown, length: number) => Array.isArray(value) && value.length === length && value.every(item => isFiniteNumber(item));
const float32Vector = (value: unknown): value is [number, number, number] =>
    Array.isArray(value) && value.length === 3 && value.every(item => isFiniteNumber(item) && Number.isFinite(Math.fround(item)));
const float32Angle = (value: unknown) => isFiniteNumber(value) && Math.fround(value) === value;
/** exact keeps surrounding spaces: a node path addresses vanilla objects by name, and some names end in a space. */
const nodeText = (value: unknown, limit = 256, exact = false) =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= limit && (exact || value === value.trim()) && !/[\x00-\x1f\x7f\\]/.test(value);
/** A vanilla prefab path and a hierarchy path below its root, the shape ForgeMap's recipe reader accepts. */
const vanillaNode = (value: unknown) =>
    isRecord(value) &&
    Object.keys(value).length === 2 &&
    nodeText(value.prefab) &&
    /^Assets\/.+\.prefab$/.test(value.prefab as string) &&
    nodeText(value.path, 1024, true) &&
    isRelative(value.path as string);

/** The x-z rectangle (room-local metres) enclosing the render boxes of every part: the room's real size and middle, the one
 *  place the editors, the segment tool and the map read them from. A part the catalog measures nothing for (an effect emitter,
 *  an unknown object) does not stretch it, unless no part is measured. Null for a room without parts. */
export interface RoomBounds {
    min: readonly [number, number];
    max: readonly [number, number];
}
export function blankRoomBounds(design: Pick<BlankRoomDesign, 'parts'>): RoomBounds | null {
    if (!design.parts.length) return null;
    const min: [number, number] = [Infinity, Infinity],
        max: [number, number] = [-Infinity, -Infinity];
    const measured = design.parts.flatMap(piece => {
        const box = blankRoomPieceRenderBox(piece);
        return box ? [box] : [];
    });
    for (const box of measured.length ? measured : design.parts.map(piece => blankRoomPieceBox(piece))) {
        min[0] = Math.min(min[0], box.min[0]);
        min[1] = Math.min(min[1], box.min[2]);
        max[0] = Math.max(max[0], box.max[0]);
        max[1] = Math.max(max[1], box.max[2]);
    }
    return {min, max};
}

/** `blankRoomBounds` rounded to the 4 m grid: wall thickness rounds away, so a room of 8 m of floor measures 8 m. The size an author thinks in. */
export function blankRoomGridBounds(design: Pick<BlankRoomDesign, 'parts'>): RoomBounds | null {
    const bounds = blankRoomBounds(design),
        grid = (value: number) => Math.round(value / 4) * 4;
    return bounds && {min: [grid(bounds.min[0]), grid(bounds.min[1])], max: [grid(bounds.max[0]), grid(bounds.max[1])]};
}

/** The box of a blank room: the width and depth of its bounds and the pieces' height; a room without parts is a 4 m cube. */
export function blankRoomDocumentSize(design: BlankRoomDesign): [number, number, number] {
    const {min, max} = blankRoomBounds(design) ?? {min: [0, 0], max: [4, 4]};
    return [max[0] - min[0], blankRoomTop(design.parts), max[1] - min[1]];
}

/** Throws the refusal for the first thing the game cannot read: `code` is the registered diagnostic code, `subject` the piece, group or doorway. */
function must(ok: unknown, code: string, message: string, subject?: string): asserts ok {
    if (!ok) throw new RoomEditRefusal(code, message, subject);
}
const subjectOf = (row: unknown) => (isRecord(row) && typeof row.id === 'string' ? row.id : undefined);

export function validateBlankRoomDesign(value: unknown): asserts value is BlankRoomDesign {
    must(
        isRecord(value) &&
            Object.keys(value).every(k =>
                [
                    'function',
                    'parts',
                    'placeholders',
                    'groups',
                    'exits',
                    'entrance',
                    'exitMarks',
                    'interiorDoors',
                    'jumpLinks',
                    'ladders',
                    'markers',
                    'colliders',
                    'collisionMeshes'
                ].includes(k)
            ),
        'room-edit-data',
        'The room has a field the game does not read'
    );
    if (value.markers !== undefined) {
        try {
            readRoomPlacementMarkers(value.markers);
        } catch (error) {
            throw new RoomEditRefusal('room-edit-marker', 'A placement marker has a value the game cannot read: ' + errorMessage(error));
        }
    }
    if (value.placeholders !== undefined) {
        must(Array.isArray(value.placeholders) && value.placeholders.length <= maxBlankRoomPlaceholders, 'room-edit-data', 'Too many placeholder boxes');
        const ids = new Set<string>();
        for (const item of value.placeholders) {
            must(
                isRecord(item) &&
                    Object.keys(item).length === 5 &&
                    ['id', 'name', 'position', 'rotation', 'size'].every(k => Object.hasOwn(item, k)) &&
                    typeof item.id === 'string' &&
                    identifier.test(item.id) &&
                    !ids.has(item.id) &&
                    typeof item.name === 'string' &&
                    item.name.trim().length > 0 &&
                    !/[\x00-\x1f\x7f]/.test(item.name) &&
                    float32Vector(item.position) &&
                    float32Vector(item.rotation) &&
                    float32Vector(item.size) &&
                    (item.size as number[]).every(n => n > 0),
                'room-edit-data',
                'A placeholder box needs a unique id, finite numbers and a size above zero',
                subjectOf(item)
            );
            ids.add(item.id as string);
        }
    }
    // Rooms saved before the start room became the map's choice carry `function: 'start'`; their revisions hash it, so it is read and means nothing.
    if (value.function !== undefined) must(blankRoomFunctions.includes(value.function as never), 'room-edit-data', 'The room role is not one the game knows');
    must(Array.isArray(value.parts) && value.parts.length <= maxBlankRoomParts, 'room-edit-part-limit', 'A room holds at most ' + maxBlankRoomParts + ' parts');
    const pieceIds = new Set<string>();
    for (const piece of value.parts) {
        must(
            isRecord(piece) && typeof piece.id === 'string' && identifier.test(piece.id) && !pieceIds.has(piece.id),
            'room-edit-part-id',
            'A part id is empty, malformed or used twice',
            subjectOf(piece)
        );
        must(
            float32Vector(piece.position) && float32Vector(piece.rotation) && float32Vector(piece.scale),
            'room-edit-part-transform',
            'Position, rotation and scale must be finite numbers the game can store as 32-bit floats',
            piece.id as string
        );
        must(
            Object.keys(piece).every(k =>
                ['id', 'component', 'node', 'position', 'rotation', 'scale', 'geometry', 'group', 'host', 'appearance', 'moreMeshes', 'measured'].includes(k)
            ) &&
                (piece.component === undefined
                    ? piece.node !== undefined
                    : typeof piece.component === 'string' && piece.component.length > 0 && piece.component.length <= 200) &&
                (piece.node === undefined || vanillaNode(piece.node)) &&
                (piece.geometry === undefined ||
                    (piece.node !== undefined &&
                        piece.component !== undefined &&
                        Array.isArray(piece.geometry) &&
                        piece.geometry.length === 12 &&
                        piece.geometry.every(value => isFiniteNumber(value)))) &&
                (piece.moreMeshes === undefined ||
                    (piece.component !== undefined &&
                        Array.isArray(piece.moreMeshes) &&
                        piece.moreMeshes.every(
                            mesh =>
                                isRecord(mesh) &&
                                Object.keys(mesh).length === 2 &&
                                typeof mesh.assetId === 'string' &&
                                mesh.assetId.length > 0 &&
                                numbers(mesh.geometry, 12)
                        ))) &&
                (piece.measured === undefined ||
                    (isRecord(piece.measured) &&
                        Object.keys(piece.measured).every(k => ['collision', 'up', 'render'].includes(k)) &&
                        (piece.measured.collision === null || numbers(piece.measured.collision, 6)) &&
                        (piece.measured.up === undefined || numbers(piece.measured.up, 3)) &&
                        (piece.measured.render === undefined || numbers(piece.measured.render, 6)))) &&
                (piece.group === undefined || (typeof piece.group === 'string' && identifier.test(piece.group))) &&
                (piece.host === undefined || (typeof piece.host === 'string' && identifier.test(piece.host) && piece.host !== piece.id)),
            'room-edit-part',
            'The part has no readable component or vanilla source',
            piece.id as string
        );
        if (piece.appearance !== undefined) validateModelPartAppearance(piece.appearance);
        pieceIds.add(piece.id);
    }
    const groups = value.groups === undefined ? [] : value.groups;
    must(Array.isArray(groups) && groups.length <= maxBlankRoomParts, 'room-edit-part-limit', 'A room holds at most ' + maxBlankRoomParts + ' groups');
    const groupParents = new Map<string, string | undefined>();
    for (const group of groups) {
        must(
            isRecord(group) &&
                Object.keys(group).every(k => ['id', 'name', 'parent', 'source'].includes(k)) &&
                typeof group.id === 'string' &&
                identifier.test(group.id) &&
                !groupParents.has(group.id) &&
                !pieceIds.has(group.id) &&
                typeof group.name === 'string' &&
                group.name.trim().length > 0 &&
                !/[\x00-\x1f\x7f]/.test(group.name) &&
                (group.parent === undefined || (typeof group.parent === 'string' && identifier.test(group.parent))) &&
                (group.source === undefined || (typeof group.source === 'string' && group.source.length > 0 && group.source.length <= 512)),
            'room-edit-group',
            'A group needs a unique id, a name and a parent that exists',
            subjectOf(group)
        );
        groupParents.set(group.id, group.parent as string | undefined);
    }
    for (const [id, parent] of groupParents) {
        must(parent === undefined || groupParents.has(parent), 'room-edit-group', 'The group names a parent that does not exist', id);
        const seen = new Set([id]);
        for (let at = parent; at !== undefined; at = groupParents.get(at)) {
            must(!seen.has(at), 'room-edit-group', 'Groups contain each other in a loop', id);
            seen.add(at);
        }
    }
    for (const piece of value.parts as BlankRoomPiece[])
        must(piece.group === undefined || groupParents.has(piece.group), 'room-edit-group', 'The part names a group that does not exist', piece.id);
    const hosts = new Map((value.parts as BlankRoomPiece[]).map(piece => [piece.id, piece.host]));
    for (const [id, host] of hosts) {
        must(host === undefined || hosts.has(host), 'room-edit-host', 'The part hangs on a part that does not exist', id);
        const seen = new Set([id]);
        for (let at = host; at !== undefined; at = hosts.get(at)) {
            must(!seen.has(at), 'room-edit-host', 'Parts hang on each other in a loop', id);
            seen.add(at);
        }
    }
    must(Array.isArray(value.exits), 'room-edit-data', 'The room has no doorway list');
    const openingIds = new Set<string>();
    for (const exit of value.exits) {
        must(
            isRecord(exit) &&
                ['id', 'position', 'yaw', 'size'].every(k => Object.hasOwn(exit, k)) &&
                Object.keys(exit).every(k => ['id', 'position', 'yaw', 'pitch', 'roll', 'size', 'subComplex', 'seal'].includes(k)) &&
                typeof exit.id === 'string' &&
                identifier.test(exit.id) &&
                !openingIds.has(exit.id) &&
                float32Vector(exit.position) &&
                float32Angle(exit.yaw) &&
                (exit.pitch === undefined || (float32Angle(exit.pitch) && Math.abs(exit.pitch as number) <= 90)) &&
                (exit.roll === undefined || float32Angle(exit.roll)) &&
                blankRoomDoorSizes.includes(exit.size as never) &&
                (exit.subComplex === undefined || blankRoomSubComplexes.includes(exit.subComplex as never)) &&
                (exit.seal === undefined || (typeof exit.seal === 'string' && exit.seal.length > 0 && exit.seal.length <= 256)),
            'room-edit-exit',
            'A doorway needs a unique id, a finite position and turn, and an opening size the game has',
            subjectOf(exit)
        );
        openingIds.add(exit.id);
    }
    if (value.entrance !== undefined)
        must(
            (value.exits as BlankRoomExit[]).some(exit => exit.id === value.entrance),
            'room-edit-exit',
            'The room names an entrance doorway it does not have',
            String(value.entrance)
        );
    if (value.exitMarks !== undefined) {
        const marks = value.exitMarks;
        must(
            Array.isArray(marks) &&
                marks.length > 0 &&
                new Set(marks).size === marks.length &&
                marks.every(id => typeof id === 'string' && (value.exits as BlankRoomExit[]).some(exit => exit.id === id)),
            'room-edit-exit',
            'The room marks an exit doorway it does not have, or marks one twice',
            JSON.stringify(marks)
        );
        must(!(marks as string[]).includes(String(value.entrance)), 'room-edit-exit', 'A doorway is either the entrance or an exit', String(value.entrance));
    }
    if (value.jumpLinks !== undefined) {
        must(
            Array.isArray(value.jumpLinks) && value.jumpLinks.length <= maxBlankRoomParts,
            'room-edit-part-limit',
            'A room holds at most ' + maxBlankRoomParts + ' jump links'
        );
        for (const link of value.jumpLinks) {
            must(
                isRecord(link) &&
                    ['id', 'start', 'end', 'bidirectional', 'area'].every(k => Object.hasOwn(link, k)) &&
                    Object.keys(link).length === 5 &&
                    typeof link.id === 'string' &&
                    identifier.test(link.id) &&
                    !openingIds.has(link.id) &&
                    float32Vector(link.start) &&
                    float32Vector(link.end) &&
                    typeof link.bidirectional === 'boolean' &&
                    Number.isInteger(link.area) &&
                    (link.area as number) >= 0 &&
                    (link.area as number) < 32,
                'room-edit-data',
                'A jump link needs a unique id, finite ends and a navigation area from 0 to 31',
                subjectOf(link)
            );
            openingIds.add(link.id as string);
        }
    }
    if (value.ladders !== undefined) {
        must(
            Array.isArray(value.ladders) && value.ladders.length <= maxBlankRoomParts,
            'room-edit-part-limit',
            'A room holds at most ' + maxBlankRoomParts + ' ladders'
        );
        for (const ladder of value.ladders) {
            must(
                isRecord(ladder) &&
                    ['id', 'position', 'rotation', 'width', 'enemyOnly'].every(k => Object.hasOwn(ladder, k)) &&
                    Object.keys(ladder).every(k => ['id', 'position', 'rotation', 'width', 'enemyOnly', 'top'].includes(k)) &&
                    typeof ladder.id === 'string' &&
                    identifier.test(ladder.id) &&
                    !openingIds.has(ladder.id) &&
                    float32Vector(ladder.position) &&
                    float32Vector(ladder.rotation) &&
                    isFiniteNumber(ladder.width) &&
                    ladder.width >= 0 &&
                    typeof ladder.enemyOnly === 'boolean' &&
                    (ladder.top === undefined || float32Vector(ladder.top)),
                'room-edit-data',
                'A ladder needs a unique id, a finite pose, a width and a finite top',
                subjectOf(ladder)
            );
            openingIds.add(ladder.id as string);
        }
    }
    if (value.interiorDoors !== undefined) {
        must(Array.isArray(value.interiorDoors), 'room-edit-data', 'The room has no interior door list');
        for (const d of value.interiorDoors) {
            must(
                isRecord(d) &&
                    ['id', 'position', 'rotation', 'size'].every(k => Object.hasOwn(d, k)) &&
                    Object.keys(d).every(k => ['id', 'position', 'rotation', 'size', 'kind'].includes(k)) &&
                    typeof d.id === 'string' &&
                    identifier.test(d.id) &&
                    !openingIds.has(d.id) &&
                    blankRoomDoorSizes.includes(d.size as never) &&
                    float32Vector(d.position) &&
                    float32Vector(d.rotation) &&
                    (d.kind === undefined || blankRoomInteriorDoorKinds.includes(d.kind as never)),
                'room-edit-door',
                'An interior door needs a unique id, a finite pose, an opening size and a kind the game has',
                subjectOf(d)
            );
            openingIds.add(d.id);
        }
    }
    validateRoomColliders(value.colliders, value.collisionMeshes, new Set([...pieceIds, ...openingIds]));
}

const sideOutward: Record<BlankRoomSide, [number, number, number]> = {north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0]};
const sideYaw: Record<BlankRoomSide, number> = {north: 180, south: 0, east: 90, west: 270};
const degrees = Math.PI / 180;
// Sine and cosine differ in the last bit between JS engines; every derived value is rounded to 1e-9 so the stored string and the digest agree in Node and in the browser.
const clean = (value: number) => Math.round(value * 1e9) / 1e9 + 0;
/** The unit vector a door looks out along, and its up: +Z and +Y turned by Euler degrees applied Y·X·Z like `Quaternion.Euler`. */
export function blankRoomExitOutward(yaw: number, pitch = 0): [number, number, number] {
    const cosPitch = Math.cos(pitch * degrees);
    return [clean(Math.sin(yaw * degrees) * cosPitch), clean(-Math.sin(pitch * degrees)), clean(Math.cos(yaw * degrees) * cosPitch)];
}
function blankRoomDoorUp(yaw: number, pitch: number, roll: number): [number, number, number] {
    const [sy, cy, sp, cp, sr, cr] = [
        Math.sin(yaw * degrees),
        Math.cos(yaw * degrees),
        Math.sin(pitch * degrees),
        Math.cos(pitch * degrees),
        Math.sin(roll * degrees),
        Math.cos(roll * degrees)
    ];
    return [clean(-sr * cy + cr * sp * sy), clean(cr * cp), clean(sr * sy + cr * sp * cy)];
}
/** A connector's pose: where it stands and which way it looks out. */
export function blankRoomExitPose(exit: Pick<BlankRoomExit, 'position' | 'yaw' | 'pitch'>) {
    const outward = blankRoomExitOutward(exit.yaw, exit.pitch);
    // `along`: the floor-plan axis the doorway's frame runs along, the nearer of the two to square with `outward`.
    return {position: exit.position, outward, yaw: exit.yaw, along: (Math.abs(outward[0]) > Math.abs(outward[2]) ? 'z' : 'x') as 'x' | 'z'};
}
/** The side of the room a connector looks out to when it is within half a degree of a compass direction; none otherwise. */
export function blankRoomExitSide(exit: Pick<BlankRoomExit, 'yaw'>): BlankRoomSide | undefined {
    const outward = blankRoomExitOutward(exit.yaw);
    return blankRoomSides.find(side => {
        const [x, , z] = sideOutward[side];
        return outward[0] * x + outward[2] * z >= Math.cos(0.5 * degrees);
    });
}
/** Euler degrees (x, y, z) as a connector stores them, the same turn with |pitch| at most 90: `yaw` then always names the horizontal
 *  part of the outward direction, which is what the map and the generator read. A zero pitch or roll is left out. */
export function blankRoomExitTurn([x, y, z]: readonly number[]): Pick<BlankRoomExit, 'yaw' | 'pitch' | 'roll'> {
    let pitch = (((x! % 360) + 540) % 360) - 180,
        yaw = y!,
        roll = z!;
    if (Math.abs(pitch) > 90) {
        pitch = (pitch > 0 ? 180 : -180) - pitch;
        yaw += 180;
        roll += 180;
    }
    roll = (((roll % 360) + 540) % 360) - 180;
    yaw = ((yaw % 360) + 360) % 360;
    return {yaw: Math.fround(yaw), ...(pitch ? {pitch: Math.fround(pitch)} : {}), ...(roll ? {roll: Math.fround(roll)} : {})};
}
/** A connector at the middle of one edge of the `extent` rectangle, y 0,
 *  looking out of that edge: what a room starts with. */
export function blankRoomEdgeExit(
    id: string,
    facing: BlankRoomSide,
    size: BlankRoomDoorSize,
    subComplex: number | undefined,
    extent: RoomBounds
): BlankRoomExit {
    const centre = [(extent.min[0] + extent.max[0]) / 2, (extent.min[1] + extent.max[1]) / 2],
        position: [number, number, number] =
            facing === 'east'
                ? [extent.max[0], 0, centre[1]!]
                : facing === 'west'
                  ? [extent.min[0], 0, centre[1]!]
                  : facing === 'south'
                    ? [centre[0]!, 0, extent.max[1]]
                    : [centre[0]!, 0, extent.min[1]];
    return {id, position, yaw: sideYaw[facing], size, ...(subComplex !== undefined ? {subComplex} : {})};
}
export function blankRoomConnectors(design: BlankRoomDesign) {
    return [
        ...design.exits.map((exit, index) => {
            const pose = blankRoomExitPose(exit);
            return {
                id: exit.id,
                name: index === 0 ? 'Entrance' : `Door ${index + 1}`,
                position: [...exit.position] as [number, number, number],
                outward: [...pose.outward] as [number, number, number],
                ...(exit.pitch || exit.roll ? {up: blankRoomDoorUp(exit.yaw, exit.pitch ?? 0, exit.roll ?? 0)} : {}),
                kind: 'external' as const,
                evidence: {kind: 'authored' as const}
            };
        }),
        ...(design.interiorDoors ?? []).map((d, i) => ({
            id: d.id,
            name: `SubGate ${i + 1}`,
            position: [...d.position] as [number, number, number],
            outward: blankRoomExitOutward(d.rotation[1], d.rotation[0]),
            kind: 'internal' as const,
            evidence: {kind: 'authored' as const}
        }))
    ];
}
export const emptyBlankRoomDesign = (): BlankRoomDesign => ({parts: [], exits: []});
/** 新门洞（出口或区内门）的编号：`base` 没人用就用它，否则依次加 -2、-3…… */
export function uniqueBlankRoomOpeningId(design: BlankRoomDesign, base: string): string {
    const ids = new Set([...design.exits, ...(design.interiorDoors ?? [])].map(row => row.id));
    let id = base,
        n = 2;
    while (ids.has(id)) id = `${base}-${n++}`;
    return id;
}
export function blankRoomResourceKey(id: string, revision: string) {
    return `Assets/Forge/Rooms/${id.replace(/^forge\.room:/, '')}/${revision}.prefab`;
}
export function isBlankRoomResourceKey(value: unknown): value is string {
    return typeof value === 'string' && /^Assets\/Forge\/Rooms\/(?!native\.)[a-zA-Z0-9._-]+\/[a-f0-9]{64}\.prefab$/.test(value);
}
