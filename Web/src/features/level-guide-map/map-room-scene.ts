import * as THREE from 'three';
import {z} from 'zod';
import type {GuideBookmark, ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import type {MaterializedMapRoom, MapRoomPart} from '../../forge/map/map-types.ts';
import {mapAssetCatalog, parseMapModels, type MapModelSource} from '../../forge/map/map-catalog.ts';
import {loadThumbnailAliases} from '../../forge/thumbnail-path.ts';
import type {RoomWorldPlacement} from '../../forge/map/map-room-layout.ts';
import {loadLowModelCatalog} from '../../shared/render/low-model-catalog.ts';
import {fetchSceneBytes, fetchSceneJson, type SceneLoadProgress} from '../../shared/render/load-progress.ts';
import {loadFailureReason, type MissingComponent} from './map-assets.ts';
import {terrainPoint, terrainRotation} from './map-terrain-three.ts';
import {guideDoorways, type GuideDoorways} from './map-doorways.ts';
import type {RoomBoundary} from '../../forge/room/room-boundaries.ts';
import {decodeGuidePlacement, guidePlacementIdentityIssues, guidePlacementKindIssues} from '../../forge/level-guide/guide-props-binary.ts';
import {loadNativeRoom, type NativeRoomDetailTarget} from '../../shared/api/native-room-detail.ts';
import {readPublicData} from '../../forge/public-data.ts';
import {loadRoomTemplates} from './map-terrain.ts';
import {ExpandedRoom, expandRoomItems} from '../../forge/level-guide/guide-room-items.ts';
import {loadConnectorGeometry} from '../../forge/room/connector-geometry.ts';
import {mainThreadBudget} from '../../forge/lib/main-thread-budget.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import {
    applyConnectorNativePose,
    mapConnectorItems,
    mapConnectorScene,
    mapViewModelCatalog,
    type MapConnectorIssue
} from '../../shared/render/map-view-connectors.ts';
import {applyRoomPlacement} from '../../shared/render/map-item-batches.ts';
import {mapPartMatrix} from '../../forge/map/map-part-matrix.ts';
import type {GuideModelInstances} from './guide-batched-scene.ts';

const vector = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const rotation = z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()]);
const index = z.int().nonnegative(),
    text = z.string().min(1),
    matrix = z.array(z.number().finite()).length(16);
const part = z.object({
    assetId: text,
    modelId: text,
    revision: text,
    geometryTransform: matrix,
    geometryBounds: z.tuple([vector, vector]).optional(),
    materials: z.array(text).optional()
});
const model = part.extend({status: z.literal('resolved'), parts: z.array(part).nonempty().optional(), missing: z.int().nonnegative().optional()});
const GUIDE_TEXTURE_MAX_SIZE = 512;
/** 物件分组格子的边长（米）。 */
const GUIDE_CELL = 32;
const file = z.object({
    file: z.string().regex(/^assets\/textures\/[a-f0-9]{64}\.ktx2$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    bytes: z.int().positive()
});
const texture = z.object({
    kind: z.enum(['image', 'array']),
    files: z.array(file).length(1),
    width: z.int().positive().max(GUIDE_TEXTURE_MAX_SIZE),
    height: z.int().positive().max(GUIDE_TEXTURE_MAX_SIZE),
    name: text,
    source: text,
    colorSpace: z.enum(['srgb', 'linear']),
    encoding: z.enum(['uastc', 'etc1s', 'rgba8-zstd', 'r8-zstd', 'rg8-zstd']),
    layers: z.int().positive(),
    mipLevels: z.int().positive(),
    scale: z.tuple([z.number().finite(), z.number().finite()]),
    offset: z.tuple([z.number().finite(), z.number().finite()])
});
export const nativeGuideMaterial = z.object({
    name: text,
    source: text,
    shader: text,
    terrainClass: text.nullable().optional(),
    keywords: z.array(text),
    alpha: z.enum(['opaque', 'mask', 'blend']),
    cutoff: z.number().finite(),
    floats: z.record(text, z.number().finite()),
    colors: z.record(text, rotation),
    textures: z.record(text, texture.nullable())
});
export type GuideNativeMaterial = z.infer<typeof nativeGuideMaterial>;
/** Public guide recipes must already carry the offline decision. Never classify old data in the browser. */
export const publishedGuideMaterial = nativeGuideMaterial.superRefine((material, ctx) => {
    if (material.terrainClass === undefined) ctx.addIssue({code: 'custom', message: 'guide.terrain-reprocess-required'});
});
/** Count the immutable dependency closure once, including shared arrays/materials. */
export function guideTextureInventory(materials: Record<string, GuideNativeMaterial>) {
    const files = new Map<string, z.infer<typeof file>>();
    for (const material of Object.values(materials))
        for (const input of Object.values(material.textures))
            if (input) {
                if ((input.kind === 'image' && input.layers !== 1) || (input.kind === 'array' && input.layers < 2))
                    throw Error('Native material texture dimensions mismatch');
                if (input.kind === 'array' && (input.encoding === 'r8-zstd' || input.encoding === 'rg8-zstd'))
                    throw Error('Guide lossless arrays require RGBA8');
                if (input.mipLevels !== Math.floor(Math.log2(Math.max(input.width, input.height))) + 1) throw Error('Native texture mip chain is incomplete');
                for (const row of input.files) {
                    if (row.file !== 'assets/textures/' + row.sha256 + '.ktx2') throw Error('Native material texture identity mismatch');
                    const prior = files.get(row.sha256);
                    if (prior && prior.bytes !== row.bytes) throw Error('Native material texture byte identity mismatch');
                    files.set(row.sha256, row);
                }
            }
    const bytes = [...files.values()].reduce((sum, row) => sum + row.bytes, 0);
    return {bytes, files: [...files.values()].sort((a, b) => a.sha256.localeCompare(b.sha256))};
}
/** 房间库条目只带素材号；模型必须存在，且编号同本关生成时记下的一致，否则按缺模型报告。 */
export function roomModelMatches(
    pins: Readonly<Record<string, readonly [string, string]>>,
    available: ReadonlyMap<string, {id: string; revision?: string}>,
    assetId: string
): boolean {
    const pin = pins[assetId],
        model = available.get(assetId);
    return !!pin && !!model && model.id === pin[0];
}
const spawnedProps = z.object({
    format: z.literal('gtfo-forge-guide-spawned-props'),
    level: text,
    gameRevision: z.int(),
    gameBuild: text,
    generationId: text,
    sourceSha256: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .nullable(),
    seed: z.int().nullable(),
    capturedAtUtc: text.nullable(),
    kinds: z.array(text),
    prefabs: z.array(z.object({name: text.nullable(), model})),
    sources: z.array(z.object({origin: z.enum(['capture', 'export']), status: z.enum(['observed', 'unknown'])}).passthrough()),
    zones: z.array(text),
    roomParts: z.array(
        z.object({
            pieceId: text,
            zoneId: text,
            prefab: text,
            templateId: text.nullable(),
            geometryHash: z
                .string()
                .regex(/^[a-f0-9]{64}$/)
                .nullable(),
            skipped: z.array(index)
        })
    ),
    instances: z.array(z.tuple([index, index, index, index.nullable(), index.nullable(), vector, rotation, vector, index.nullable()])),
    containers: z.array(
        z.object({
            objectId: text,
            instanceIndex: index.nullable(),
            rootInstanceIndex: index.nullable(),
            roomPartIndex: index.nullable(),
            zoneIndex: index.nullable(),
            isLocker: z.boolean(),
            position: vector,
            rotation,
            scale: vector
        })
    ),
    gaps: z.array(z.object({roomPartIndex: index.nullable(), zoneIndex: index.nullable(), prefab: text.nullable(), count: z.int().positive(), reason: text})),
    roomModels: z.record(text, z.tuple([text, text])),
    nativeMaterials: z.record(text, publishedGuideMaterial),
    materialModels: z.record(text, z.array(text)),
    modelBounds: z.record(text, z.tuple([vector, vector])).optional(),
    nonvisual: index,
    textureBudget: z.object({bytes: index}),
    doors: z.array(z.object({id: text, zoneIds: z.tuple([text.nullable(), text.nullable()]), position: vector, rotation, scale: vector, facing: vector}))
});
type GuideSpawnedProps = z.infer<typeof spawnedProps>;

/** Reject another generation, old publications and dangling references before placing anything. */
function parseGuideSpawnedProps(input: Uint8Array, terrain: ReadyGuideTerrain): GuideSpawnedProps {
    // Only the current binary structure is accepted; anything else is refused without touching the bytes.
    const result = spawnedProps.parse(decodeGuidePlacement(input));
    for (const key of ['level', 'gameRevision', 'gameBuild', 'generationId'] as const)
        if (result[key] !== terrain[key]) throw Error('Spawned props/terrain identity mismatch: ' + key);
    const source = terrain.sourceInstances;
    if (
        result.sources.some(row => row.origin === 'capture') &&
        (!source || source.sourceSha256 !== result.sourceSha256 || source.seed !== result.seed || source.capturedAtUtc !== result.capturedAtUtc)
    )
        throw Error('Spawned props/terrain source mismatch');
    const check = (value: number | null, length: number) => {
        if (value !== null && value >= length) throw Error('Spawned props dictionary reference is missing');
    };
    const identity = guidePlacementIdentityIssues(result, terrain);
    if (identity.length) throw Error('Spawned props/terrain identity mismatch: ' + identity[0]);
    const kindIssues = guidePlacementKindIssues(result);
    if (kindIssues.length) throw Error('Spawned props contain non-functional instances: ' + kindIssues[0]);
    for (const row of result.instances) {
        check(row[0], result.kinds.length);
        check(row[1], result.prefabs.length);
        check(row[2], result.sources.length);
        check(row[3], result.roomParts.length);
        check(row[4], result.zones.length);
        check(row[8], result.instances.length);
    }
    for (const row of result.containers) {
        check(row.instanceIndex, result.instances.length);
        check(row.rootInstanceIndex, result.instances.length);
        check(row.roomPartIndex, result.roomParts.length);
        check(row.zoneIndex, result.zones.length);
    }
    for (const row of result.gaps) {
        check(row.roomPartIndex, result.roomParts.length);
        check(row.zoneIndex, result.zones.length);
    }
    for (const binding of result.prefabs.map(row => row.model))
        for (const part of binding.parts ?? [binding])
            for (const id of part.materials ?? []) if (!result.nativeMaterials[id]) throw Error('Native material dictionary reference is missing');
    for (const ids of Object.values(result.materialModels))
        for (const id of ids) if (!result.nativeMaterials[id]) throw Error('Native material dictionary reference is missing');
    const inventory = guideTextureInventory(result.nativeMaterials);
    if (inventory.bytes !== result.textureBudget.bytes) throw Error('Guide texture total declaration mismatch');
    return result;
}

/** The captured root pose replaces the source root; each renderer retains its native local matrix. */
function guidePrefabParts(
    id: string,
    binding: z.infer<typeof model>,
    position: readonly number[],
    rotation: readonly number[],
    scale: readonly number[]
): MapRoomPart[] {
    const world = new THREE.Matrix4().compose(terrainPoint(position), terrainRotation(rotation), new THREE.Vector3(...scale));
    return (binding.parts ?? [binding]).map((part, index) => ({
        id: id + '/' + index,
        assetId: part.assetId,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        geometryTransform: world.clone().multiply(new THREE.Matrix4().fromArray(part.geometryTransform)).toArray()
    }));
}

export function guideBookmarkPose(terrain: ReadyGuideTerrain, bookmark: GuideBookmark | undefined) {
    if (!bookmark) return null;
    const owners = bookmark.anchor.kind === 'zone' ? terrain.zones : bookmark.anchor.kind === 'door' ? terrain.doors : terrain.objects;
    if (!owners.some(owner => owner.id === bookmark.anchor.id)) return null;
    return {position: terrainPoint(bookmark.camera.position).toArray(), target: terrainPoint(bookmark.camera.target).toArray()};
}

const expandedRooms = new Map<string, Promise<ExpandedRoom>>();
async function libraryRoom(id: string, hash: string, template: object | undefined) {
    const target = template as NativeRoomDetailTarget | undefined;
    if (!target || target.id !== id || target.geometryHash !== hash) throw Error('Guide room template identity mismatch: ' + id);
    const loaded = await loadNativeRoom(target);
    return expandRoomItems(loaded.room!.items!, target.coverage?.footprint?.center ?? [0, 0]);
}
/** 房间库不收的原生竞技场：攻略自带一份同格式的明细。 */
async function arenaRoom(id: string, hash: string) {
    if (!/^guide-arena-[a-z0-9_]+$/.test(id)) throw Error('Invalid guide arena id: ' + id);
    const document = await readPublicData<{id?: unknown; geometryHash?: unknown; room?: {items?: unknown}}>('data/level-guides/arenas/' + id + '.json');
    if (document.id !== id || document.geometryHash !== hash || !Array.isArray(document.room?.items)) throw Error('Guide arena identity mismatch: ' + id);
    return expandRoomItems(document.room.items, [0, 0]);
}
function expandedRoom(id: string, hash: string, template: object | undefined): Promise<ExpandedRoom> {
    const key = id + ':' + hash;
    let task = expandedRooms.get(key);
    if (!task) {
        task = (id.startsWith('guide-arena-') ? arenaRoom(id, hash) : libraryRoom(id, hash, template)).catch((error: unknown) => {
            expandedRooms.delete(key);
            throw error;
        });
        expandedRooms.set(key, task);
    }
    return task;
}

export type GuideRoomScene = {
    rooms: MaterializedMapRoom[];
    placements: Map<string, RoomWorldPlacement>;
    boundaries: RoomBoundary[];
    doorways: GuideDoorways;
    models: MapModelSource[];
    missing: MissingComponent[];
};
/** 房间固定结构取自房间库的一个固定变体，不记哪一关抽到哪个变体；这一关自己的内容只有功能物件及其装配子件。 */
export async function loadGuideRoomScene(
    terrain: ReadyGuideTerrain,
    dimension: number,
    visible: ReadonlySet<string>,
    signal: AbortSignal,
    progress: SceneLoadProgress
): Promise<GuideRoomScene> {
    const missing: MissingComponent[] = [],
        [low, assets] = await Promise.all([
            loadLowModelCatalog(signal, progress),
            fetchSceneJson('/data/maps/room-assets.json', signal, progress),
            loadThumbnailAliases(signal)
        ]);
    const roomModels = parseMapModels((assets as {models: unknown}).models, 'guide room models'),
        models = mapAssetCatalog(low, roomModels);
    const available = new Map(models.map(model => [model.assetId ?? model.id, model]));
    const zones = new Set(terrain.zones.filter(zone => zone.dimension === dimension && visible.has(zone.id)).map(zone => zone.id));
    let spawned: GuideSpawnedProps | null = null;
    const url = '/data/level-guides/props/' + encodeURIComponent(terrain.level) + '.bin';
    try {
        // The URL carries the file's published SHA-256 (a republished prop set is a different URL), so it is cached for good.
        spawned = parseGuideSpawnedProps(await fetchSceneBytes(url, signal, progress), terrain);
    } catch (error) {
        signal.throwIfAborted();
        missing.push({
            id: 'props/' + terrain.level,
            category: 'object',
            reason: loadFailureReason(error),
            kind: 'props',
            zones: [...visible],
            message: String(error)
        });
    }
    // 物件按区域内 GUIDE_CELL 米见方的格子分组：每格每个模型一批 GPU 实例，批的包围球小，视野外的格子整批不画。
    const cells = new Map<string, MaterializedMapRoom>();
    const cell = (zone: string, position: readonly number[]) => {
        const id = zone + '#' + Math.floor(position[0]! / GUIDE_CELL) + ',' + Math.floor(position[2]! / GUIDE_CELL);
        let room = cells.get(id);
        if (!room) cells.set(id, (room = {id, name: id, zoneId: zone, size: [1, 1, 1], tags: [], items: [], enemySpawns: []}));
        return room;
    };
    const place = (
        id: string,
        binding: z.infer<typeof model>,
        zone: string,
        position: readonly number[],
        rotation: readonly number[],
        scale: readonly number[],
        kind: string,
        prefab?: string
    ) => {
        if (!zones.has(zone)) return;
        const room = cell(zone, position);
        const parts = guidePrefabParts(id, binding, position, rotation, scale),
            bindings = binding.parts ?? [binding];
        parts.forEach((part, index) => {
            const source = bindings[index]!,
                model = available.get(part.assetId);
            if (!model || model.id !== source.modelId || model.revision !== source.revision) {
                missing.push({id: part.id, category: 'object', reason: 'asset', kind, zones: [zone], position, prefab});
                return;
            }
            room.items.push(part);
        });
    };
    if (spawned) {
        const pieces = new Map(terrain.pieces.map(piece => [piece.id, piece] as const));
        // 房间的固定结构一律取自房间库的固定变体（同模板整站只展开一次）；本关自己的功能物件在下面的实例里。
        const roomPins = spawned.roomModels,
            visibleRooms = spawned.roomParts.filter(row => zones.has(row.zoneId));
        const templates = await loadRoomTemplates();
        const loaded = await Promise.all(
            visibleRooms.map(async row => {
                if (row.templateId === null) return null;
                try {
                    return await expandedRoom(row.templateId, row.geometryHash!, templates(row.prefab));
                } catch (error) {
                    signal.throwIfAborted();
                    return error;
                }
            })
        );
        visibleRooms.forEach((row, at) => {
            const piece = pieces.get(row.pieceId)!,
                items = loaded[at];
            if (items === null) {
                missing.push({id: piece.id, category: 'terrain', reason: 'template', kind: 'piece', zones: [row.zoneId], dimension, position: piece.position});
                return;
            }
            if (!(items instanceof ExpandedRoom)) {
                missing.push({
                    id: piece.id,
                    category: 'terrain',
                    reason: loadFailureReason(items),
                    kind: 'piece',
                    zones: [row.zoneId],
                    dimension,
                    position: piece.position,
                    message: String(items)
                });
                return;
            }
            const world = new THREE.Matrix4().compose(terrainPoint(piece.position), terrainRotation(piece.rotation), new THREE.Vector3(...piece.scale)),
                skipped = new Set(row.skipped),
                matrix = new THREE.Matrix4();
            let unavailable = 0;
            for (let i = 0; i < items.assets.length; i++) {
                if (skipped.has(i)) continue;
                if (!roomModelMatches(roomPins, available, items.assets[i]!)) {
                    unavailable++;
                    continue;
                }
                matrix.fromArray(items.matrices, i * 16).premultiply(world);
                cell(row.zoneId, [matrix.elements[12]!, 0, matrix.elements[14]!]).items.push({
                    id: piece.id + '/' + i,
                    assetId: items.assets[i]!,
                    position: [0, 0, 0],
                    rotation: [0, 0, 0],
                    scale: [1, 1, 1],
                    geometryTransform: matrix.toArray()
                });
            }
            if (unavailable)
                missing.push({
                    id: piece.id + '/missing',
                    category: 'terrain',
                    reason: 'asset',
                    kind: 'piece',
                    zones: [row.zoneId],
                    dimension,
                    position: piece.position,
                    count: unavailable
                });
        });
        for (const [index, gap] of spawned.gaps.entries()) {
            const zone = gap.zoneIndex === null ? undefined : spawned.zones[gap.zoneIndex];
            if (zone && !visible.has(zone)) continue;
            const piece = gap.roomPartIndex === null ? undefined : pieces.get(spawned!.roomParts[gap.roomPartIndex!]!.pieceId);
            missing.push({
                id: 'gap/' + index,
                category: 'object',
                reason: 'asset',
                kind: 'props',
                zones: zone ? [zone] : [],
                dimension,
                position: piece?.position,
                prefab: gap.prefab ?? undefined,
                count: gap.count
            });
        }
        spawned.instances.forEach((row, index) => {
            const zone = row[4] === null ? undefined : spawned!.zones[row[4]],
                prefab = spawned!.prefabs[row[1]]!;
            if (!zone) {
                missing.push({
                    id: 'spawn/' + index,
                    category: 'object',
                    reason: 'identity',
                    kind: spawned!.kinds[row[0]]!,
                    zones: [],
                    position: row[5],
                    prefab: prefab.name ?? undefined
                });
                return;
            }
            if (row[8] !== null && row[8] !== index) {
                const root = spawned!.instances[row[8]]!,
                    rootZone = root[4] === null ? undefined : spawned!.zones[root[4]];
                const source = spawned!.prefabs[root[1]]!.model;
                if (
                    rootZone &&
                    zones.has(rootZone) &&
                    (source.parts ?? [source]).every(part => {
                        const model = available.get(part.assetId);
                        return model?.id === part.modelId && model.revision === part.revision;
                    })
                )
                    return;
            }
            place('spawn/' + index, prefab.model, zone, row[5], row[6], row[7], spawned!.kinds[row[0]]!, prefab.name ?? undefined);
        });
    }
    // 门口与门：地图工坊的边界解析画墙、通道、台阶与插口上的门；地形块内部的门按实机位姿放进所在区域。门一律画关着的样子（与 2D 图一致）。
    const doorways = await guideDoorways(terrain, dimension, visible, signal);
    missing.push(...doorways.missing);
    for (const {zone, door, parts} of doorways.gates) {
        if (parts.some(part => !available.has(part.assetId!))) {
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
        cell(zone, door.position).items.push(...parts);
    }
    const placements = new Map<string, RoomWorldPlacement>([
        ...[...cells.keys()].map((id): [string, RoomWorldPlacement] => [id, {position: [0, 0, 0], rotation: 0, center: [0, 0, 0]}]),
        ...doorways.placements
    ]);
    return {rooms: [...cells.values(), ...doorways.rooms], placements, boundaries: doorways.boundaries, doorways, models, missing};
}

/** 一个 Low 模型与它在整关的全部摆放。`structure`：房间固定结构与门口零件（先下载、先画），其余是本关的功能物件。 */
export interface GuideManifestModel {
    url: string;
    assetId: string;
    structure: boolean;
    instances: GuideModelInstances;
}
/** 整关要画什么，在下载任何几何之前就算完：每个模型的世界矩阵、区域与房间格，门口零件的诊断，以及每间房、每个区按摆放位置估出的范围（取景用）。 */
export interface GuideSceneManifest {
    zones: string[];
    cellBoxes: THREE.Box3[];
    zoneBoxes: Map<string, THREE.Box3>;
    models: GuideManifestModel[];
    connectorIssues: MapConnectorIssue[];
    unavailable: {id: string; assetId: string}[];
    /** 门口零件用到的模型：模型加载失败时，这些门口记为缺模型。 */
    connectorAssets: Map<string, MapConnectorIssue[]>;
}
/** 摆放位置外扩这么多米当作它占的范围（几何还没下载时的取景估计）。 */
const PLACEMENT_EXTENT = 1.5;
/**
 * 不搭场景，直接从房间、门口与模型目录算出整关清单：与地图工坊视口同一套摆放矩阵（`mapPartMatrix`、`applyRoomPlacement`）
 * 与门口解析（`mapConnectorItems`）；只在某些候选组装里出现、预览不画的门口零件不列入，也就不下载。
 */
export async function guideSceneManifest(scene: GuideRoomScene, signal: AbortSignal): Promise<GuideSceneManifest> {
    await loadConnectorGeometry(signal);
    const catalog = mapViewModelCatalog(scene.models),
        zones: string[] = [],
        zoneIndex = new Map<string, number>(),
        cellBoxes: THREE.Box3[] = [],
        zoneBoxes = new Map<string, THREE.Box3>();
    const rows = new Map<string, {url: string; assetId: string; structure: boolean; matrices: Float32Array; used: number; zones: number[]; cells: number[]}>();
    const connectorIssues: MapConnectorIssue[] = [],
        unavailable: {id: string; assetId: string}[] = [],
        connectorAssets = new Map<string, MapConnectorIssue[]>();
    const roomMatrix = new THREE.Matrix4(),
        matrix = new THREE.Matrix4(),
        holder = new THREE.Object3D(),
        point = new THREE.Vector3(),
        low = new THREE.Vector3(),
        high = new THREE.Vector3(),
        extent = new THREE.Vector3().setScalar(PLACEMENT_EXTENT),
        budget = mainThreadBudget(signal, 8);
    const add = (id: string, assetId: string, zoneId: string, cell: number, structure: boolean) => {
        const model = catalog.get(assetId);
        if (!model) {
            unavailable.push({id, assetId});
            return false;
        }
        const url = model.modelUrl
            ? '/' + model.modelUrl + (model.modelUrl.includes('?') ? '&' : '?') + 'v=' + model.revision
            : `/${modelFile(model.id)}?v=${model.revision}`;
        let row = rows.get(url);
        if (!row) rows.set(url, (row = {url, assetId, structure, matrices: new Float32Array(256), used: 0, zones: [], cells: []}));
        row.structure ||= structure;
        let zone = zoneIndex.get(zoneId);
        if (zone === undefined) {
            zone = zones.length;
            zones.push(zoneId);
            zoneIndex.set(zoneId, zone);
        }
        if (row.used + 16 > row.matrices.length) {
            const bigger = new Float32Array(row.matrices.length * 2);
            bigger.set(row.matrices);
            row.matrices = bigger;
        }
        row.matrices.set(matrix.elements, row.used);
        row.used += 16;
        row.zones.push(zone);
        row.cells.push(cell);
        point.setFromMatrixPosition(matrix);
        low.copy(point).sub(extent);
        high.copy(point).add(extent);
        cellBoxes[cell]!.expandByPoint(low).expandByPoint(high);
        let box = zoneBoxes.get(zoneId);
        if (!box) zoneBoxes.set(zoneId, (box = new THREE.Box3()));
        box.expandByPoint(low).expandByPoint(high);
        return true;
    };
    const cells = new Map<string, number>();
    for (const room of scene.rooms) {
        const placement = scene.placements.get(room.id);
        if (!placement || !room.zoneId) continue;
        cells.set(room.id, cellBoxes.length);
        cellBoxes.push(new THREE.Box3());
        applyRoomPlacement(holder, placement);
        holder.updateMatrix();
        roomMatrix.copy(holder.matrix);
        for (const item of room.items ?? []) {
            // A level of 270 thousand placements is one task otherwise; each slice stops at 8 ms.
            if (budget.exhausted()) await budget.yield();
            matrix.multiplyMatrices(roomMatrix, mapPartMatrix(item));
            add(item.id, item.assetId || item.id, room.zoneId, cells.get(room.id)!, !item.id.startsWith('spawn/'));
        }
    }
    const visibleRooms = new Set(cells.keys()),
        native = new THREE.Object3D(),
        socket = new THREE.Matrix4();
    for (const node of mapConnectorScene(scene.boundaries, visibleRooms).children) {
        const boundary = node.userData.roomBoundary as RoomBoundary,
            room = scene.rooms.find(entry => entry.id === boundary.roomId)!;
        const {items, issues} = mapConnectorItems(boundary);
        connectorIssues.push(...issues);
        applyRoomPlacement(holder, scene.placements.get(room.id)!);
        holder.updateMatrix();
        node.updateMatrix();
        native.position.set(0, 0, 0);
        native.rotation.set(0, 0, 0);
        applyConnectorNativePose(native, boundary);
        native.updateMatrix();
        socket.multiplyMatrices(holder.matrix, node.matrix).multiply(native.matrix);
        for (const item of items) {
            if (budget.exhausted()) await budget.yield();
            // 只在某些候选组装里出现、预览不画的零件：游戏可能建也可能不建，攻略不画也不下载。
            if (item.variant && !item.shown) continue;
            matrix.multiplyMatrices(socket, mapPartMatrix(item));
            const missing: MapConnectorIssue = {
                roomId: boundary.roomId,
                doorwayId: boundary.doorwayId,
                neighbor: boundary.neighbor,
                reason: 'model',
                assetId: item.assetId
            };
            if (!add(item.id, item.assetId!, room.zoneId!, cells.get(room.id)!, true)) {
                connectorIssues.push(missing);
                continue;
            }
            const uses = connectorAssets.get(item.assetId!);
            if (uses) uses.push(missing);
            else connectorAssets.set(item.assetId!, [missing]);
        }
    }
    const models = [...rows.values()].map(row => ({
        url: row.url,
        assetId: row.assetId,
        structure: row.structure,
        instances: {matrices: row.matrices.slice(0, row.used), zones: new Uint16Array(row.zones), cells: new Uint16Array(row.cells)}
    }));
    return {zones, cellBoxes, zoneBoxes, models, connectorIssues, unavailable, connectorAssets};
}
/** 下载与绘制顺序：先房间固定结构与门口，再功能物件；同一类里按「离镜头近、在画面里、摆放多」排前面。 */
export function guideModelOrder(models: readonly GuideManifestModel[], camera: THREE.PerspectiveCamera): GuideManifestModel[] {
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.getWorldPosition(new THREE.Vector3()),
        point = new THREE.Vector3();
    const score = new Map(
        models.map(model => {
            let total = 0;
            const {matrices} = model.instances;
            for (let at = 0; at < matrices.length; at += 16) {
                point.set(matrices[at + 12]!, matrices[at + 13]!, matrices[at + 14]!);
                total += (frustum.containsPoint(point) ? 1 : 0.1) / (1 + point.distanceToSquared(eye) / 400);
            }
            return [model, total] as const;
        })
    );
    return [...models].sort((a, b) => Number(b.structure) - Number(a.structure) || score.get(b)! - score.get(a)!);
}

/** 门口亮框的尺寸（门洞宽、高，米，由预制体名里的 gate_宽x高 给出）与世界位姿：模型加载失败时门洞轮廓仍可辨认。它是标记，不是替代的场景。 */
export function guideDoorSpec(door: ReadyGuideTerrain['doors'][number]): {width: number; height: number; matrix: THREE.Matrix4} | null {
    const size = /gate_(\d+)x(\d+)_/i.exec(door.prefab ?? '');
    if (!size) return null;
    return {
        width: Number(size[1]),
        height: Number(size[2]),
        matrix: new THREE.Matrix4().compose(terrainPoint(door.position), terrainRotation(door.rotation), new THREE.Vector3().fromArray(door.scale))
    };
}
