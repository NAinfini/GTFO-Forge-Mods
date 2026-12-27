import {isRecord, isFiniteNumber} from '../json.ts';
import {RoomEditRefusal} from './room-edit-refusal.ts';

// 房间自带的碰撞体（FORGE-FRAMEWORK §4.5 Y14、§8「第三方 geomorph 包导入」）：导入的 geomorph 自己带的盒子、球、胶囊与网格碰撞体，
// 照包里的物理层由 ForgeMap 在游戏里建出来（RoomRecipeColliders）。网格碰撞体引用 `collisionMeshes` 里的一条：
// 原版网格只记它在游戏里从哪件原版物体取回（不带原版几何），包自带的网格带上几何。`ground` 是转换器算好的可走面
// （每个 4 米格中心一条竖线碰到的可走面），房间工坊判可走格时与零件的可走面一起读。碰撞体不是零件，编辑器里不能挪动。

/** The physics layers a room's own collider may stand on: the world layers of the game's TagManager. Interaction (it does
 *  nothing without the game script it belongs to) and the player, enemy, item and interface layers are not room geometry. */
export const roomColliderLayers = [
    'Default',
    'Ignore Raycast',
    'Water',
    'Dynamic',
    'InvisibleWall',
    'Debris',
    'ProjectileBlocker',
    'MoverHelper',
    'Default_NoGraph',
    'Default_BlockGraph',
    'NoCollision_BlockGraph',
    'Elevator'
] as const;
export type RoomColliderLayer = (typeof roomColliderLayers)[number];
export const roomColliderShapes = ['box', 'sphere', 'capsule', 'mesh'] as const;
type V3 = [number, number, number];
/** `box`: the 4 m unit box standing on its pivot (as an air wall), sized by `scale`. `sphere` / `capsule`: Unity's own collider
 *  with `center`, `radius` (and `height` and `direction`, 0 x, 1 y, 2 z) under the pose. `mesh`: the mesh `mesh` names under the
 *  pose. `ground`: `[x, z, low, top]` quadruples, room space. */
export interface RoomCollider {
    id: string;
    layer: RoomColliderLayer;
    shape: (typeof roomColliderShapes)[number];
    position: V3;
    rotation: V3;
    scale: V3;
    center?: V3;
    radius?: number;
    height?: number;
    direction?: 0 | 1 | 2;
    mesh?: string;
    ground?: number[];
}
/** Where the game finds a vanilla mesh again: `loadedWith` is the published room whose shard carries `prefab`; `spawner` a name
 *  path to an LG_PrefabSpawner whose prefab holds the collider; `node` child indices below that root. A Unity built-in mesh travels as
 *  package geometry: the player build does not hand built-in meshes back by name. */
export type RoomCollisionMeshDonor = {prefab: string; spawner?: string; node: string; loadedWith: string};
export type RoomCollisionMesh =
    | {id: string; source: 'game'; key: string; name: string; vertices: number; donor: RoomCollisionMeshDonor}
    | {id: string; source: 'package'; positions: string; indices: string};

const identifier = /^[a-zA-Z0-9._-]{1,64}$/;
const finite = (value: unknown) => isFiniteNumber(value) && Number.isFinite(Math.fround(value));
const vector = (value: unknown): value is V3 => Array.isArray(value) && value.length === 3 && value.every(finite);
const base64 = (value: unknown, limit: number) =>
    typeof value === 'string' && value.length > 0 && value.length <= limit && /^[A-Za-z0-9+/]*={0,2}$/.test(value) && value.length % 4 === 0;
const prefabPath = (value: unknown) => typeof value === 'string' && value.length <= 256 && /^Assets\/.+\.prefab$/.test(value);
const donorOk = (donor: unknown) =>
    isRecord(donor) &&
    Object.keys(donor).every(k => ['prefab', 'spawner', 'node', 'loadedWith'].includes(k)) &&
    prefabPath(donor.prefab) &&
    prefabPath(donor.loadedWith) &&
    typeof donor.node === 'string' &&
    /^(\d{1,5}(\/\d{1,5}){0,63})?$/.test(donor.node) &&
    (donor.spawner === undefined || (typeof donor.spawner === 'string' && donor.spawner.length > 0 && donor.spawner.length <= 1024));
/** A room holds at most this many colliders and collision meshes (the game reader's ceiling), and a package mesh this many bytes of geometry. */
export const maxRoomColliders = 65536,
    maxRoomCollisionMeshes = 4096,
    maxCollisionMeshBase64 = 4 << 20;

function must(ok: unknown, message: string, subject?: string): asserts ok {
    if (!ok) throw new RoomEditRefusal('room-edit-data', message, subject);
}

/** Throws for the first collider or collision mesh the game cannot read. */
export function validateRoomColliders(colliders: unknown, meshes: unknown, taken: ReadonlySet<string>): void {
    const meshIds = new Set<string>();
    if (meshes !== undefined) {
        must(Array.isArray(meshes) && meshes.length <= maxRoomCollisionMeshes, 'Too many collision meshes');
        for (const mesh of meshes) {
            must(
                isRecord(mesh) &&
                    typeof mesh.id === 'string' &&
                    identifier.test(mesh.id) &&
                    !meshIds.has(mesh.id) &&
                    (mesh.source === 'game'
                        ? Object.keys(mesh).length === 6 &&
                          typeof mesh.key === 'string' &&
                          mesh.key.length <= 128 &&
                          typeof mesh.name === 'string' &&
                          mesh.name.length > 0 &&
                          mesh.name.length <= 256 &&
                          Number.isInteger(mesh.vertices) &&
                          (mesh.vertices as number) > 0 &&
                          donorOk(mesh.donor)
                        : mesh.source === 'package' &&
                          Object.keys(mesh).length === 4 &&
                          base64(mesh.positions, maxCollisionMeshBase64) &&
                          base64(mesh.indices, maxCollisionMeshBase64)),
                'A collision mesh needs a unique id and a game mesh it names or geometry of its own',
                isRecord(mesh) && typeof mesh.id === 'string' ? mesh.id : undefined
            );
            meshIds.add(mesh.id as string);
        }
    }
    if (colliders === undefined) return;
    must(Array.isArray(colliders) && colliders.length <= maxRoomColliders, 'Too many colliders');
    const ids = new Set<string>();
    for (const row of colliders) {
        const id = isRecord(row) && typeof row.id === 'string' ? row.id : undefined;
        must(
            isRecord(row) &&
                id &&
                identifier.test(id) &&
                !ids.has(id) &&
                !taken.has(id) &&
                Object.keys(row).every(k =>
                    ['id', 'layer', 'shape', 'position', 'rotation', 'scale', 'center', 'radius', 'height', 'direction', 'mesh', 'ground'].includes(k)
                ) &&
                roomColliderLayers.includes(row.layer as never) &&
                roomColliderShapes.includes(row.shape as never) &&
                vector(row.position) &&
                vector(row.rotation) &&
                vector(row.scale) &&
                (row.scale as number[]).every(value => value !== 0) &&
                (row.shape === 'sphere' || row.shape === 'capsule'
                    ? vector(row.center) && finite(row.radius) && (row.radius as number) > 0
                    : row.center === undefined && row.radius === undefined) &&
                (row.shape === 'capsule'
                    ? finite(row.height) && (row.height as number) >= 0 && [0, 1, 2].includes(row.direction as number)
                    : row.height === undefined && row.direction === undefined) &&
                (row.shape === 'mesh' ? typeof row.mesh === 'string' && meshIds.has(row.mesh) : row.mesh === undefined) &&
                (row.ground === undefined ||
                    (Array.isArray(row.ground) && row.ground.length % 4 === 0 && row.ground.length <= 4 * 4096 && row.ground.every(finite))),
            'A collider needs a unique id, a world physics layer, a shape the game builds, finite numbers and a mesh that exists',
            id
        );
        ids.add(id);
    }
}

/** One walkable top of a room collider over one cell centre, as the floor cells read it. */
export interface RoomGroundTop {
    x: number;
    z: number;
    low: number;
    top: number;
}
export function roomColliderTops(colliders: readonly RoomCollider[] | undefined): RoomGroundTop[] {
    const tops: RoomGroundTop[] = [];
    for (const collider of colliders ?? [])
        for (let at = 0; at + 3 < (collider.ground?.length ?? 0); at += 4) {
            const [x, z, low, top] = collider.ground!.slice(at, at + 4) as [number, number, number, number];
            tops.push({x, z, low, top});
        }
    return tops;
}
