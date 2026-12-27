import {formatVersion} from '../forge-version.ts';
import {z} from 'zod';
import {
    maxBlankRoomPlaceholders,
    validateBlankRoomDesign,
    type BlankRoomDesign,
    type BlankRoomExit,
    type BlankRoomGroup,
    type BlankRoomPiece
} from './blank-room-design.ts';
import {blankRoomCellSize, blankRoomSpaces} from './blank-room-spaces.ts';
import {roomComponentByAssetId, roomComponentByLocator} from './room-component-catalog.ts';
import {roomPlacementFunctionIds, type RoomPlacementMarker} from './room-placement-markers.ts';
import {roomAirWallComponentIds, type RoomAirWallMode} from './room-air-wall.ts';
import {maxCollisionMeshBase64, roomColliderLayers, type RoomCollider, type RoomCollisionMesh} from './room-colliders.ts';
import {withBlankRoomDesign} from './blank-room-document.ts';
import {createRoomDocument, type RoomDocument} from './room-library-model.ts';
import {readGeomorphRoomSource, type GeomorphRoomSource} from './geomorph-room-source.ts';
import {resourceRightsSchema, type ResourceRights} from '../resource-rights.ts';
import {importedPartModel, type ComposedModel} from '../composed-model.ts';
import type {RoomModelAttachment} from '../model-assembly.ts';
import type {ResourceTransform} from '../resource-contracts.ts';

// 第三方 geomorph 包导入（FORGE-FRAMEWORK §4.5 Y14、§8 同名行）：VPS 隔离进程里的
// Tools/Models/convert-geomorph-pack.py 只读解析出瓦片事实，这里把一块瓦片映射成 Forge 自己的房间：
// 原版零件进 build.parts（嵌套组沿用包里的层级），插口变出口，可用的 MarkerProducer 变摆放位，
// 其余游戏自带组件（Area、插口、梯子、灯、终端／反应堆／HSU、遮挡）照原样记在 geomorphSource 里。
// 转不过来的逐项进 drops，转换完在降级报告里列给上传者；上传前的确认页已说明这些会被丢弃或变成占位盒。
// 包自带的模型（Y21）：转换器把能带走的取成 GLB，服务器用导入器同一份校验器收下后成为导入模型；上传者在上传前同意后，
// 房间里它们的占位框换成指向这些模型的装饰，不同意就保留占位框。

const v3 = z.tuple([z.number(), z.number(), z.number()]);
const v4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const pose = {path: z.string().max(2048), position: v3, rotation: v3, scale: v3};
const locator = z.object({sourcePrefab: z.string().min(1).max(512), spawnerPath: z.string().min(1).max(1024)}).strict();
const tileSchema = z
    .object({
        prefab: z.string().min(1).max(512),
        name: z.string().min(1).max(256),
        spawners: z
            .array(z.object({...pose, prefab: z.string().max(256).nullable(), library: locator.nullable(), applyScale: z.boolean()}).strict())
            .max(65536),
        meshes: z
            .array(z.object({...pose, mesh: z.object({file: z.string().max(256), pathId: z.number()}).strict(), assetId: z.string().max(64)}).strict())
            .max(65536),
        ownModels: z
            .array(
                z
                    .object({
                        name: z.string().max(256),
                        placements: z.number().int().nonnegative(),
                        bytes: z.number().int().nonnegative(),
                        reason: z.string().max(64).nullable()
                    })
                    .strict()
            )
            .max(65536),
        /** `model` is the key of the taken-out model that stood here and `placement` where it stood (the node's own pose); both null for a box without a model. */
        placeholders: z
            .array(
                z
                    .object({
                        name: z.string().max(256),
                        position: v3,
                        rotation: v3,
                        size: v3,
                        model: z
                            .string()
                            .regex(/^[a-f0-9]{32}$/)
                            .nullable(),
                        placement: z.object({position: v3, rotation: v4, scale: v3}).strict().nullable()
                    })
                    .strict()
            )
            .max(maxBlankRoomPlaceholders),
        plugs: z.array(z.object({...pose, forward: v3, subComplex: z.number().int().min(0).max(12)}).strict()).max(256),
        jumpLinks: z
            .array(z.object({path: z.string().max(2048), start: v3, end: v3, bidirectional: z.boolean(), area: z.number().int().min(0).max(31)}).strict())
            .max(65536),
        areas: z.array(z.object(pose).strict()).max(256),
        ladders: z.array(z.object({...pose, width: z.number(), enemyOnly: z.boolean(), top: v3.nullable()}).strict()).max(1024),
        lights: z
            .array(
                z
                    .object({
                        ...pose,
                        kind: z.enum(['spot', 'directional', 'point', 'area']),
                        script: z.string().max(64).nullable(),
                        color: v3,
                        intensity: z.number(),
                        range: z.number(),
                        spotAngle: z.number()
                    })
                    .strict()
            )
            .max(16384),
        markers: z
            .array(
                z
                    .object({
                        ...pose,
                        script: z.string().max(128),
                        block: z.string().max(64),
                        known: z.boolean(),
                        functions: z.array(z.number().int().min(0).max(255)).max(64),
                        dressing: z
                            .object({prefab: z.string().max(256), library: locator.nullable()})
                            .strict()
                            .nullable()
                    })
                    .strict()
                    // A known marker names its DataBlock as `<type>:<number>`; that number becomes the marker's source.
                    .refine(row => !row.known || /^[^:]+:\d+$/.test(row.block))
            )
            .max(65536),
        culling: z.array(z.object({...pose, script: z.string().max(128)}).strict()).max(16384),
        devices: z.array(z.object({...pose, kind: z.enum(['terminal', 'reactor', 'hsu']), script: z.string().max(128)}).strict()).max(1024),
        /** Colliders the tile carries itself, outside every spawned part: a box's pose is the 4 m unit air-wall box (`recipe:air-wall`); `mesh` is the
         *  mesh a mesh collider uses (an empty `file` for one in the package). */
        colliders: z
            .array(
                z
                    .object({
                        ...pose,
                        shape: z.enum(['box', 'sphere', 'capsule', 'mesh']),
                        layer: z.string().max(64),
                        mesh: z
                            .object({file: z.string().max(256), pathId: z.number()})
                            .strict()
                            .nullable(),
                        /** The mesh collider's entry in `collisionMeshes`; null when the mesh cannot be carried. */
                        meshKey: z.string().max(128).nullable().optional(),
                        center: v3.optional(),
                        radius: z.number().optional(),
                        height: z.number().optional(),
                        direction: z.number().int().min(0).max(2).optional(),
                        /** `[x, z, low, top]` quadruples: where the collider is walkable ground (convert-geomorph-pack.py Collision.ground). */
                        ground: z.array(z.number()).max(4 * 4096)
                    })
                    .strict()
            )
            .max(65536),
        degraded: z
            .object({animations: z.array(z.string().max(2048)), particles: z.array(z.string().max(2048)), offMeshLinks: z.array(z.string().max(2048))})
            .strict(),
        shear: z.number().int().nonnegative()
    })
    .strict();
export const geomorphRefusalCodes = ['no-asset-bundle', 'foreign-script', 'unreadable'] as const;
/** What the converter read to make a model: the bundle's own mesh and texture objects, each with the hash of its raw bytes (kept so a takedown reaches a re-conversion). */
const sourceObjectSchema = z
    .object({kind: z.enum(['mesh', 'texture']), bundle: digest, file: z.string().max(1024), pathId: z.string().max(32), sha256: digest})
    .strict();
const extractedModelSchema = z
    .object({
        key: z.string().regex(/^[a-f0-9]{32}$/),
        name: z.string().max(256),
        glb: z.object({file: z.string().regex(/^models\/[a-f0-9]{32}\.glb$/), bytes: z.number().int().positive(), sha256: digest}).strict(),
        faces: z.number().int().positive(),
        sourceObjects: z.array(sourceObjectSchema).min(1).max(64)
    })
    .strict();
const packageSchema = z
    .object({
        name: z.string().max(128),
        version: z.string().max(64),
        description: z.string().max(4096),
        websiteUrl: z.string().max(1024),
        dependencies: z.array(z.string().max(256)).max(256),
        sha256: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .nullable(),
        bytes: z.number().int().nonnegative().nullable()
    })
    .strict();
const conversionSchema = z
    .object({
        schemaVersion: z.literal(formatVersion),
        tool: z.literal('convert-geomorph-pack'),
        package: packageSchema.nullable(),
        refusal: z
            .object({code: z.enum(geomorphRefusalCodes), detail: z.string().max(4096)})
            .strict()
            .nullable(),
        bundles: z
            .array(z.object({path: z.string().max(1024), bytes: z.number().int().nonnegative(), sha256: z.string().regex(/^[a-f0-9]{64}$/)}).strict())
            .max(64),
        dlls: z.array(z.string().max(1024)).max(1024),
        unusedShaders: z.array(z.string().max(256)).max(1024),
        otherPrefabs: z.array(z.object({prefab: z.string().max(512), name: z.string().max(256)}).strict()).max(4096),
        /** Tiles (or unreadable bundles) refused one by one; the package's other tiles still convert. */
        rejected: z
            .array(
                z
                    .object({
                        prefab: z.string().max(1024),
                        name: z.string().max(1024),
                        code: z.enum(['foreign-script', 'unreadable']),
                        detail: z.string().max(4096)
                    })
                    .strict()
            )
            .max(4096),
        /** The models the converter took out of the bundles as GLB (`models/<key>.glb` in the conversion folder), with the objects they came from. */
        models: z.array(extractedModelSchema).max(256),
        /** The collision meshes the tiles' mesh colliders use, by `meshKey` (convert-geomorph-pack.py Collision). */
        collisionMeshes: z.record(
            z.string().max(128),
            z.discriminatedUnion('source', [
                z
                    .object({
                        source: z.literal('game'),
                        name: z.string().min(1).max(256),
                        vertices: z.number().int().positive(),
                        donor: z
                            .object({
                                prefab: z.string().max(256),
                                spawner: z.string().max(1024).optional(),
                                node: z.string().max(512),
                                loadedWith: z.string().max(256)
                            })
                            .strict()
                    })
                    .strict(),
                z
                    .object({source: z.literal('package'), positions: z.string().max(maxCollisionMeshBase64), indices: z.string().max(maxCollisionMeshBase64)})
                    .strict()
            ])
        ),
        tiles: z.array(tileSchema).max(512)
    })
    .strict();
export type GeomorphConversion = z.infer<typeof conversionSchema>;
type GeomorphTile = z.infer<typeof tileSchema>;
export const readGeomorphConversion = (value: unknown): GeomorphConversion => conversionSchema.parse(value);

/** One kind of content a tile loses in conversion, listed for the uploader before publishing.
 *  `part-missing`: vanilla part names the part library does not have yet (registered as gaps);
 *  `own-model`: meshes the author shipped in the bundle (not carried by this conversion yet);
 *  `flat`: a part scaled to zero on some axis (it draws nothing, and the game cannot spawn it);
 *  `animation` / `particle`: removed components; `off-mesh-link`: a jump link whose ends are not under the tile (the ones that are
 *  become the room's `jumpLinks`); `exit`: a plug that looks straight up or down;
 *  `marker-area`: a placement point outside every walkable area; `shear`: a part whose transform was skewed;
 *  `collider`: a collision shape of the tile's own the room cannot build (named by its physics layer and shape): `(layer)` one on a
 *  layer that is not room geometry (room-colliders.ts), `(mesh)` a mesh collider whose mesh cannot be carried (a game mesh the game
 *  holds in no loadable vanilla object, or a package mesh that is unreadable or too large). */
export const geomorphDropKinds = [
    'part-missing',
    'own-model',
    'flat',
    'animation',
    'particle',
    'off-mesh-link',
    'exit',
    'marker-area',
    'shear',
    'collider'
] as const;
/** The physics layers of vanilla's own invisible walls (catalog/native/invisible-wall-facts.json) and the air wall each one is. */
const geomorphAirWallLayers: Readonly<Record<string, RoomAirWallMode>> = {InvisibleWall: 'players', Default_BlockGraph: 'all'};
export type GeomorphDropKind = (typeof geomorphDropKinds)[number];
export interface GeomorphDrop {
    kind: GeomorphDropKind;
    count: number;
    names: string[];
}
/** Package-wide items: bundled DLLs (never loaded), prefabs that are not 64 m tiles, shaders no material uses. */
export interface GeomorphPackageNotes {
    dlls: string[];
    otherPrefabs: string[];
    unusedShaders: string[];
    rejected: {name: string; code: 'foreign-script' | 'unreadable'; detail: string}[];
}
/** A model of the package the site can carry: its identity once published and what the uploader is shown before agreeing to publish it.
 *  `key` is the converter's name for it and never leaves the server. */
export interface GeomorphModelOffer {
    key: string;
    id: string;
    revision: string;
    name: string;
    faces: number;
    textures: {width: number; height: number}[];
}
export type GeomorphModelListing = Omit<GeomorphModelOffer, 'key'>;
/** One model standing in a room: each placement replaces the placeholder box `placeholder` (an id in `design.placeholders`). */
export interface GeomorphPlacedModel {
    id: string;
    revision: string;
    name: string;
    placements: {placeholder: string; transform: ResourceTransform}[];
}
/** `design` and `drops` describe the room without its models (every own model a box); `models` is what stands in those boxes once the uploader agrees. */
export interface GeomorphRoomPlan {
    tile: string;
    name: string;
    design: BlankRoomDesign;
    source: GeomorphRoomSource;
    placed: number;
    total: number;
    drops: GeomorphDrop[];
    models: GeomorphPlacedModel[];
}
export interface GeomorphImportPlan {
    package: {name: string; version: string; sha256: string; description: string; websiteUrl: string};
    rooms: GeomorphRoomPlan[];
    notes: GeomorphPackageNotes;
    /** The models offered to the uploader, once each, in the order the rooms first use them. */
    models: GeomorphModelListing[];
}
/** A room shows at most this many placed models: a model assembly holds 256 attachments, and a map has other decorations. */
export const maxGeomorphRoomModelPlacements = 128;
export class GeomorphRefusal extends Error {
    constructor(
        readonly code: (typeof geomorphRefusalCodes)[number] | 'no-room',
        readonly detail: string
    ) {
        super(code + ': ' + detail);
        this.name = 'GeomorphRefusal';
    }
}

const nameText = (value: string) =>
    value
        .replace(/[\x00-\x1f\x7f]/g, ' ')
        .trim()
        .slice(0, 120) || '-';
const r6 = (value: number) => Math.round(value * 1e6) / 1e6 || 0;
const v = (value: readonly number[]): [number, number, number] => [r6(value[0]!), r6(value[1]!), r6(value[2]!)];

/** The centre of the 4 m floor cell a room-local coordinate falls in (`blankRoomSpaces` keys cells by their centres). */
const cellCentre = (value: number) => Math.floor(value / blankRoomCellSize) * blankRoomCellSize + blankRoomCellSize / 2;

/** A plug's doorway exactly as the tile has it: its position and the yaw of its forward vector.
 *  A plug that looks straight up or down is not a doorway. */
function exitPose(plug: {position: readonly number[]; forward: readonly number[]}): Pick<BlankRoomExit, 'position' | 'yaw'> | undefined {
    const [fx = 0, , fz = 0] = plug.forward;
    if (!(Math.hypot(fx, fz) > 1e-6)) return undefined;
    const degrees = 180 / Math.PI,
        float = (value: number) => Math.fround(r6(value));
    return {position: [float(plug.position[0]!), float(plug.position[1]!), float(plug.position[2]!)], yaw: float(Math.atan2(fx, fz) * degrees)};
}

class DropList {
    private readonly rows = new Map<GeomorphDropKind, Map<string, number>>();
    add(kind: GeomorphDropKind, name: string, count = 1) {
        const row = this.rows.get(kind) ?? new Map<string, number>();
        this.rows.set(kind, row);
        row.set(name, (row.get(name) ?? 0) + count);
    }
    list(): GeomorphDrop[] {
        return geomorphDropKinds.flatMap(kind => {
            const row = this.rows.get(kind);
            if (!row) return [];
            const names = [...row].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
            return [
                {
                    kind,
                    count: names.reduce((sum, [, count]) => sum + count, 0),
                    names: names.slice(0, 50).map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
                }
            ];
        });
    }
}

/** The hierarchy groups of one tile: one group per GameObject that holds parts, nested as in the package. */
export class Groups {
    readonly rows: BlankRoomGroup[] = [];
    private readonly byPath = new Map<string, string>();
    of(path: string): string | undefined {
        const segments = path.split('/').slice(0, -1);
        let parent: string | undefined;
        for (let index = 0; index < segments.length; index++) {
            const key = segments.slice(0, index + 1).join('/');
            let id = this.byPath.get(key);
            if (!id) {
                id = 'g' + (this.rows.length + 1);
                this.byPath.set(key, id);
                this.rows.push({id, name: nameText(segments[index]!), ...(parent ? {parent} : {}), source: key.slice(0, 512)});
            }
            parent = id;
        }
        return parent;
    }
}

/** A tile's doorways, each plug a connector at the plug's own position and facing. LG_Plug carries no door size (the game picks
 *  the connector from the zone's plug pool), so every connector is 8x4; the author switches one to 4x4. */
export function tileExits(
    plugs: readonly {position: readonly number[]; forward: readonly number[]; subComplex: number}[],
    drop: (kind: 'exit', index: number) => void
): BlankRoomExit[] {
    const exits: BlankRoomExit[] = [];
    for (const [index, plug] of plugs.entries()) {
        const pose = exitPose(plug);
        if (!pose) {
            drop('exit', index);
            continue;
        }
        exits.push({id: 'e' + (exits.length + 1), ...pose, size: '8x4', subComplex: plug.subComplex});
    }
    return exits;
}
/** A tile's functional MarkerProducers as placement markers, each in the area of its floor cell; one outside every area is reported by index. */
export function tileMarkers(
    markers: readonly {position: readonly number[]; yaw: number; functions: readonly number[]; source?: {producer: string; block: number}}[],
    design: BlankRoomDesign,
    drop: (index: number) => void
): RoomPlacementMarker[] {
    const spaces = blankRoomSpaces(design),
        result: RoomPlacementMarker[] = [];
    for (const [index, marker] of markers.entries()) {
        const categories = roomPlacementFunctionIds.filter(([, id]) => marker.functions.includes(id)).map(([category]) => category);
        if (!categories.length) continue;
        const area = spaces.areaOf(cellCentre(marker.position[0]!), cellCentre(marker.position[2]!));
        if (!area) {
            drop(index);
            continue;
        }
        for (const category of categories)
            result.push({
                id: 'm' + (result.length + 1),
                area,
                category,
                position: v(marker.position),
                yaw: r6(marker.yaw),
                ...(marker.source ? {source: marker.source} : {})
            });
    }
    return result;
}
function tileRoom(
    tile: GeomorphTile,
    identity: GeomorphImportPlan['package'],
    offers: ReadonlyMap<string, GeomorphModelOffer>,
    collisionSources: GeomorphConversion['collisionMeshes']
): GeomorphRoomPlan {
    const drops = new DropList(),
        groups = new Groups(),
        parts: BlankRoomPiece[] = [];
    let total = 0;
    const place = (component: string, path: string, position: readonly number[], rotation: readonly number[], scale: readonly number[]) => {
        if (scale.some(value => value === 0)) {
            drops.add('flat', path.split('/').at(-1)!);
            return;
        }
        const group = groups.of(path);
        parts.push({id: 'p' + (parts.length + 1), component, position: v(position), rotation: v(rotation), scale: v(scale), ...(group ? {group} : {})});
    };
    for (const spawner of tile.spawners) {
        total++;
        const entry = spawner.library && roomComponentByLocator(spawner.library.sourcePrefab, spawner.library.spawnerPath);
        if (entry) place(entry.id, spawner.path, spawner.position, spawner.rotation, spawner.applyScale ? spawner.scale : [1, 1, 1]);
        else drops.add('part-missing', spawner.prefab ?? spawner.path.split('/').at(-1)!);
    }
    for (const mesh of tile.meshes) {
        total++;
        // A game mesh is a part only when the catalog has a vanilla spawner that builds it; a mesh the catalog only draws cannot go into the game.
        const entry = roomComponentByAssetId.get(mesh.assetId);
        if (entry?.binding) place(entry.id, mesh.path, mesh.position, mesh.rotation, mesh.scale);
        else drops.add('part-missing', `${mesh.mesh.file}:${mesh.mesh.pathId}`);
    }
    for (const marker of tile.markers) {
        if (!marker.dressing) continue;
        total++;
        const entry = marker.dressing.library && roomComponentByLocator(marker.dressing.library.sourcePrefab, marker.dressing.library.spawnerPath);
        if (entry) place(entry.id, marker.path + '/' + marker.dressing.prefab, marker.position, marker.rotation, [1, 1, 1]);
        else drops.add('part-missing', marker.dressing.prefab);
    }
    const colliders: RoomCollider[] = [],
        collisionMeshes: RoomCollisionMesh[] = [],
        meshIds = new Map<string, string>();
    for (const collider of tile.colliders) {
        total++;
        // A box on one of the two layers vanilla's own invisible walls use is that air wall (ForgeMap builds it on the same layer);
        // any other collider on a world layer is built as it is (room-colliders.ts); the rest are listed with the reason.
        const mode = collider.shape === 'box' ? geomorphAirWallLayers[collider.layer] : undefined;
        if (mode) {
            place(roomAirWallComponentIds[mode], collider.path, collider.position, collider.rotation, collider.scale);
            continue;
        }
        const name = collider.layer + ' ' + collider.shape,
            layer = roomColliderLayers.find(row => row === collider.layer);
        if (!layer) {
            drops.add('collider', name + ' (layer)');
            continue;
        }
        if (collider.scale.some(value => value === 0)) {
            drops.add('flat', collider.path.split('/').at(-1)!);
            continue;
        }
        let mesh: string | undefined;
        if (collider.shape === 'mesh') {
            const source = collider.meshKey ? collisionSources[collider.meshKey] : undefined;
            if (!source) {
                drops.add('collider', name + ' (mesh)');
                continue;
            }
            mesh = meshIds.get(collider.meshKey!);
            if (!mesh) {
                mesh = 'm' + (meshIds.size + 1);
                meshIds.set(collider.meshKey!, mesh);
                collisionMeshes.push(
                    source.source === 'game'
                        ? {id: mesh, source: 'game', key: collider.meshKey!, name: source.name, vertices: source.vertices, donor: structuredClone(source.donor)}
                        : {id: mesh, source: 'package', positions: source.positions, indices: source.indices}
                );
            }
        }
        colliders.push({
            id: 'c' + (colliders.length + 1),
            layer,
            shape: collider.shape,
            position: v(collider.position),
            rotation: v(collider.rotation),
            scale: v(collider.scale),
            ...(collider.center ? {center: v(collider.center)} : {}),
            ...(collider.radius !== undefined ? {radius: r6(collider.radius)} : {}),
            ...(collider.height !== undefined ? {height: r6(collider.height)} : {}),
            ...(collider.direction !== undefined ? {direction: collider.direction as 0 | 1 | 2} : {}),
            ...(mesh ? {mesh} : {}),
            ...(collider.ground.length ? {ground: collider.ground.map(r6)} : {})
        });
    }
    for (const model of tile.ownModels) {
        total += model.placements;
        drops.add('own-model', model.name, model.placements);
    }
    for (const path of tile.degraded.animations) drops.add('animation', path);
    for (const path of tile.degraded.particles) drops.add('particle', path);
    for (const path of tile.degraded.offMeshLinks) drops.add('off-mesh-link', path);
    if (tile.shear) drops.add('shear', tile.name, tile.shear);
    const base = {parts, ...(groups.rows.length ? {groups: groups.rows} : {})},
        exits = tileExits(tile.plugs, (kind, index) => drops.add(kind, tile.plugs[index]!.path));
    const placeholders = tile.placeholders.map((item, index) => ({
        id: 'h' + (index + 1),
        name: nameText(item.name),
        position: v(item.position),
        rotation: v(item.rotation),
        size: v(item.size)
    }));
    const models = new Map<string, GeomorphPlacedModel>();
    let placedModels = 0;
    for (const [index, item] of tile.placeholders.entries()) {
        const offer = item.model === null ? undefined : offers.get(item.model),
            pose = item.placement;
        if (!offer || !pose || pose.scale.some(value => value === 0) || placedModels >= maxGeomorphRoomModelPlacements) continue;
        const row = models.get(offer.key) ?? {id: offer.id, revision: offer.revision, name: offer.name, placements: []};
        models.set(offer.key, row);
        placedModels++;
        row.placements.push({
            placeholder: 'h' + (index + 1),
            transform: {position: v(pose.position), rotation: quaternion(pose.rotation), scale: v(pose.scale)}
        });
    }
    const design: BlankRoomDesign = {
        ...base,
        ...(placeholders.length ? {placeholders} : {}),
        exits,
        ...(colliders.length ? {colliders, ...(collisionMeshes.length ? {collisionMeshes} : {})} : {}),
        ...(tile.jumpLinks.length
            ? {
                  jumpLinks: tile.jumpLinks.map((link, index) => ({
                      id: 'j' + (index + 1),
                      start: v(link.start),
                      end: v(link.end),
                      bidirectional: link.bidirectional,
                      area: link.area
                  }))
              }
            : {}),
        ...(tile.ladders.length
            ? {
                  ladders: tile.ladders.map((row, index) => ({
                      id: 'l' + (index + 1),
                      position: v(row.position),
                      rotation: v(row.rotation),
                      width: r6(row.width),
                      enemyOnly: row.enemyOnly,
                      ...(row.top ? {top: v(row.top)} : {})
                  }))
              }
            : {})
    };
    const markers = tileMarkers(
        tile.markers.map(row => ({
            position: row.position,
            yaw: row.rotation[1]!,
            functions: row.functions,
            ...(row.known ? {source: {producer: row.script, block: Number(row.block.split(':')[1])}} : {})
        })),
        design,
        index => drops.add('marker-area', tile.markers[index]!.path)
    );
    if (markers.length) design.markers = markers;
    validateBlankRoomDesign(design);
    const posed = (row: {path: string; position: readonly number[]; rotation: readonly number[]}) => ({
        path: row.path,
        position: v(row.position),
        rotation: v(row.rotation)
    });
    const source = readGeomorphRoomSource({
        kind: 'geomorph-pack',
        package: {name: identity.name, version: identity.version, sha256: identity.sha256},
        prefab: tile.prefab,
        areas: tile.areas.map(posed),
        plugs: tile.plugs.map(row => ({...posed(row), forward: v(row.forward)})),
        ladders: tile.ladders.map(row => ({...posed(row), width: row.width, enemyOnly: row.enemyOnly, top: row.top && v(row.top)})),
        lights: tile.lights.map(row => ({
            ...posed(row),
            kind: row.kind,
            script: row.script,
            color: v(row.color),
            intensity: row.intensity,
            range: row.range,
            spotAngle: row.spotAngle
        })),
        devices: tile.devices.map(row => ({...posed(row), kind: row.kind, script: row.script})),
        culling: tile.culling.map(row => ({...posed(row), script: row.script}))
    });
    return {tile: tile.prefab, name: nameText(tile.name), design, source, placed: parts.length, total, drops: drops.list(), models: [...models.values()]};
}
/** A quaternion with the length the resource contract asks for after its components were rounded. */
const quaternion = (value: readonly number[]): [number, number, number, number] => {
    const length = Math.hypot(...value) || 1,
        [x, y, z, w] = value.map(item => r6(item / length));
    return [x!, y!, z!, w!];
};

/** The rooms one conversion becomes. Needs the room component catalog loaded; `offers` are the taken-out models the site admitted, by the converter's key. Throws GeomorphRefusal for a package with no tile to judge, or whose every tile is refused; a tile refused on its own (`rejected`) leaves the others importable. */
export function geomorphImportPlan(value: GeomorphConversion, offers: ReadonlyMap<string, GeomorphModelOffer> = new Map()): GeomorphImportPlan {
    if (value.refusal) throw new GeomorphRefusal(value.refusal.code, value.refusal.detail);
    const identity = value.package;
    if (!identity?.sha256) throw new GeomorphRefusal('unreadable', 'package identity is missing');
    const pack = {name: identity.name, version: identity.version, sha256: identity.sha256, description: identity.description, websiteUrl: identity.websiteUrl};
    const rooms = value.tiles.map(tile => tileRoom(tile, pack, offers, value.collisionMeshes));
    if (!rooms.length)
        throw value.rejected.length
            ? new GeomorphRefusal(value.rejected[0]!.code, value.rejected.map(row => row.name + ': ' + row.detail).join('; '))
            : new GeomorphRefusal('no-room', 'the package has no geomorph tile');
    const used = new Set(rooms.flatMap(room => room.models.map(model => model.id)));
    const models = [...offers.values()]
        .filter(offer => used.has(offer.id))
        .map(offer => ({id: offer.id, revision: offer.revision, name: offer.name, faces: offer.faces, textures: offer.textures}));
    return {
        package: pack,
        rooms,
        models,
        notes: {
            dlls: value.dlls,
            otherPrefabs: value.otherPrefabs.map(row => row.name),
            unusedShaders: value.unusedShaders,
            rejected: value.rejected.map(({name, code, detail}) => ({name, code, detail}))
        }
    };
}

/** The blank room a converted tile publishes as: with the uploader's agreement the placeholder boxes that now hold a model are gone, without it every box stays. */
export function geomorphRoomDesign(room: GeomorphRoomPlan, withModels: boolean): BlankRoomDesign {
    const design = structuredClone(room.design);
    if (!withModels || !room.models.length) return design;
    const replaced = new Set(room.models.flatMap(model => model.placements.map(placement => placement.placeholder)));
    const left = design.placeholders?.filter(box => !replaced.has(box.id));
    if (left?.length) design.placeholders = left;
    else delete design.placeholders;
    return design;
}

/** An imported model as a one-part model of its own, the shape a room hangs on itself. Deterministic: the same model is the same snapshot everywhere. */
export function geomorphModelSnapshot(model: Pick<GeomorphPlacedModel, 'id' | 'revision' | 'name'>): Promise<ComposedModel> {
    return importedPartModel({id: model.id, revision: model.revision}, nameText(model.name), {name: nameText(model.name)});
}

/** The decorations that stand in the boxes `geomorphRoomDesign(room,true)` removed: each holds its own copy of the model as the conversion describes it. */
export async function geomorphModelAttachments(room: GeomorphRoomPlan): Promise<RoomModelAttachment[]> {
    const attachments: RoomModelAttachment[] = [];
    for (const model of room.models) {
        const snapshot = await geomorphModelSnapshot(model);
        for (const placement of model.placements)
            attachments.push({
                id: 'geomorph-' + placement.placeholder,
                host: {kind: 'room'},
                source: {kind: 'composed', reference: structuredClone(snapshot.reference), snapshot: structuredClone(snapshot)},
                transform: structuredClone(placement.transform)
            });
    }
    return attachments;
}

/** The room document a converted tile is kept as. The name is the uploader's; everything else follows from the conversion, the rights the uploader stated and whether the uploader agreed to bring the models along. */
export async function geomorphRoomDocument(room: GeomorphRoomPlan, name: string, withModels = false, rights?: ResourceRights): Promise<RoomDocument> {
    const document = withBlankRoomDesign(createRoomDocument(name), geomorphRoomDesign(room, withModels));
    document.geomorphSource = {...structuredClone(room.source), ...(rights ? {rights} : {})};
    if (withModels && room.models.length) document.modelAttachments = await geomorphModelAttachments(room);
    return document;
}

/** What a published converted room keeps in its publication receipt: the source package, the tile and the stated rights (both read from the room's own geomorph source). Reports reach the source package through it. */
export const geomorphPublicationSchema = z
    .object({
        package: z.object({name: z.string().max(128), version: z.string().max(64), sha256: z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
        tile: z.string().min(1).max(512),
        rights: resourceRightsSchema
    })
    .strict();
export type GeomorphPublication = z.infer<typeof geomorphPublicationSchema>;
