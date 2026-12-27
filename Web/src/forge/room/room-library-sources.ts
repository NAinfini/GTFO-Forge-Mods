import {defineDataResource, loadVerifiedDataResource} from '../lib/data-resource.ts';
import {sha256Bytes, sha256Text} from '../lib/hash.ts';
import {mainThreadBudget} from '../lib/main-thread-budget.ts';
import {composeMatrix, eulerQuaternion, matrixDeterminant, multiplyMatrices} from '../affine-matrix.ts';
import {formatVersion} from '../forge-version.ts';
import type {CatalogResourceRecord, ContentPackSnapshot, ForgeContentCatalog} from '../model-library-catalog.ts';
import type {ResourceDefinition, ResourceReference, ResourceTransform} from '../resource-contracts.ts';
import {requireResource, resourceHash, resourcePath} from '../resource-schema.ts';
import {
    canonicalResourceJson,
    assertForgeJson,
    cloneForgeSnapshot,
    freezeForgeJson,
    freezeForgeJsonInSteps,
    freezeParsedJsonInSteps,
    isRecord,
    isFiniteNumber
} from '../json.ts';
import {
    canonicalRoomRotation,
    createRoomDocument,
    emptyRoomArchive,
    isNativeRoomPortal,
    makeRoomRecord,
    nativePartJson,
    roomCatalog,
    roomIdentity,
    verifyRoomArchive,
    type ConnectorSide,
    type NativeRoomPortal,
    type RoomDefinitionRecord,
    type RoomDocument,
    type RoomLibraryArchive,
    type RoomNativeEvidence,
    type RoomVector
} from './room-library-model.ts';
import {expandRoomDetail} from './room-detail-format.ts';
import {nativeRoomCatalog, parseNativeRoomCatalog} from '../map/map-catalog.ts';
import type {MapRoomPart, NativeRoomTemplate} from '../map/map-types.ts';
import {finiteSingle} from '../map/map-room-point.ts';
import {evictOnFailure} from '../storage/transaction-settle.ts';
import {assetPaths, modelFile} from '../asset-paths.ts';
import {roomContentRevision} from './room-native-revision.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {createWorkerCalls} from '../lib/worker-call.ts';
import type {RoomSourceRequest} from './room-source.worker.ts';

/** 发布目录里的一间原版房间。`room` 只有身份、尺寸与门口：部件清单只在房间详情文件里，
 *  打开工程时不必打开它（`room.size` 与 `room.portals` 足够画出房间与连接口）。 */
interface NativeRoomAreaViewAnchor {
    sourcePath: string;
    position: RoomVector;
}
interface NativeRoomArea {
    path: string;
    name: string;
    availability?: string;
    templateId?: string;
    viewAnchor?: NativeRoomAreaViewAnchor;
}
export type NativeRoomEntry = Omit<NativeRoomTemplate, 'geometryHash' | 'detail' | 'room'> & {
    geometryHash: string;
    detail: string;
    room?: {id?: string; name?: string; position?: number[]; size: number[]; portals?: NativeRoomPortal[]; connectors?: NativeRoomPortal[]};
};
interface NativeRoomModel {
    id: string;
    assetId: string;
    name: string;
    available: boolean;
    sha256: string;
    bytes: number;
    group?: string;
    category?: string;
    level?: string;
    revision: string;
    previewBytes?: number;
    triangles?: number;
    previewLandmark?: boolean;
    thumbnail?: string;
    textures?: string[];
}
interface RoomCatalogSource {
    schemaVersion: string;
    templates: NativeRoomEntry[];
    subrooms: NativeRoomEntry[];
    assetManifest: string;
}
interface NativeRoomAssetManifest {
    models: NativeRoomModel[];
}
export interface RoomSourceContext {
    templates: NativeRoomEntry[];
    models: NativeRoomModel[];
    resourceRecords: CatalogResourceRecord[];
    modelReferences: Map<string, ResourceReference>;
    sourceRevision: string;
    loadNative(entry: NativeRoomEntry): Promise<RoomDefinitionRecord>;
    /** 区域在原版里的取景点。作品记的原版证据与现行发布目录不一致时返回 null，不借用新版的取景点。 */
    areaViewTarget(document: RoomDocument, area: RoomDocument['layout']['areas'][number]): RoomVector | null;
}
/**
 * Column-major 4×4 matrices in three.js element order, with the same arithmetic as three's
 * Matrix4/Quaternion (Euler order XYZ), so room transforms do not load three on pages that only read rooms.
 */
type Matrix = readonly number[];
function rotationQuaternion(
    m11: number,
    m12: number,
    m13: number,
    m21: number,
    m22: number,
    m23: number,
    m31: number,
    m32: number,
    m33: number
): [number, number, number, number] {
    const trace = m11 + m22 + m33;
    if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1);
        return [(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s];
    }
    if (m11 > m22 && m11 > m33) {
        const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
        return [0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s];
    }
    if (m22 > m33) {
        const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
        return [(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s];
    }
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    return [(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s];
}
function decompose(t: Matrix): {position: [number, number, number]; rotation: [number, number, number, number]; scale: [number, number, number]} {
    const length = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
    const sx = length(t[0], t[1], t[2]) * (matrixDeterminant(t) < 0 ? -1 : 1),
        sy = length(t[4], t[5], t[6]),
        sz = length(t[8], t[9], t[10]);
    const ix = 1 / sx,
        iy = 1 / sy,
        iz = 1 / sz;
    return {
        position: [t[12], t[13], t[14]],
        rotation: rotationQuaternion(t[0] * ix, t[4] * iy, t[8] * iz, t[1] * ix, t[5] * iy, t[9] * iz, t[2] * ix, t[6] * iy, t[10] * iz),
        scale: [sx, sy, sz]
    };
}
const axis: Matrix = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export type {ConnectorSide, NativeRoomPortal} from './room-library-model.ts';
/**
 * 门口几何的唯一换算。房间文档是 Unity 左手米，x 与发布/预览空间镜像；`side`、`offset` 与 `inset`
 * 都不随镜像变化（它们只描述「哪一面、离中心多远、离墙多远」），所以两种表示共用一套公式：
 * 文档坐标按 side 直接算出，发布/预览空间把 x 取反。门口位置只存在于房间文档或发布数据里，
 * 工程文档不保存它。
 */
export function connectorGeometry(
    portal: {side: ConnectorSide; offset: number; inset?: number; height?: number},
    size: RoomVector,
    space: 'document' | 'published'
): {position: RoomVector; outward: RoomVector} {
    const [width, , depth] = size,
        inset = portal.inset ?? 0,
        height = portal.height ?? 0,
        mirror = space === 'published' ? -1 : 1;
    const flip = (value: number) => (mirror < 0 ? 0 - value : value);
    const position: Record<ConnectorSide, RoomVector> = {
        north: [-portal.offset, height, -depth / 2 + inset],
        south: [-portal.offset, height, depth / 2 - inset],
        east: [-width / 2 + inset, height, portal.offset],
        west: [width / 2 - inset, height, portal.offset]
    };
    const outward: Record<ConnectorSide, RoomVector> = {north: [0, 0, -1], south: [0, 0, 1], east: [-1, 0, 0], west: [1, 0, 0]};
    const [x, y, z] = position[portal.side],
        [nx, , nz] = outward[portal.side];
    return {position: [flip(x), y, z], outward: [flip(nx), 0, nz]};
}
function gltfToRoomTransform(value: {position: number[]; rotation: number[]; scale: number[]; geometryTransform?: number[]}): ResourceTransform {
    requireResource(
        (['position', 'rotation', 'scale'] as const).every(key => Array.isArray(value[key]) && value[key].length === 3 && value[key].every(Number.isFinite)),
        'Invalid native source part transform'
    );
    let matrix = composeMatrix(value.position, eulerQuaternion(value.rotation), value.scale);
    if (value.geometryTransform) {
        requireResource(
            Array.isArray(value.geometryTransform) && value.geometryTransform.length === 16 && value.geometryTransform.every(Number.isFinite),
            'Invalid native source geometry matrix'
        );
        matrix = multiplyMatrices(matrix, value.geometryTransform);
    }
    matrix = multiplyMatrices(multiplyMatrices(axis, matrix), axis);
    const {position, rotation, scale} = decompose(matrix),
        restored = composeMatrix(position, rotation, scale);
    requireResource(
        matrix.every((value, index) => Math.abs(value - restored[index]) <= Math.max(1, Math.abs(value)) * 0.00001),
        'Room part contains unsupported shear; its original file has not been modified'
    );
    return {position, rotation, scale};
}
export function roomTransformToGltf(value: ResourceTransform): ResourceTransform {
    return {
        position: [-value.position[0], value.position[1], value.position[2]],
        rotation: [value.rotation[0], -value.rotation[1], -value.rotation[2], value.rotation[3]],
        scale: [...value.scale]
    };
}
/** 一个发布帧部件（`MapRoomPart` 的形状）的完整矩阵，three.js 列主序：先 TRS（欧拉 XYZ），再乘几何残差，
 *  与地图视图摆放部件的算法相同（`Web/src/shared/render/map-view.ts`）。 */
export function publishedPartMatrix(item: {
    position: readonly number[];
    rotation: readonly number[];
    scale: readonly number[];
    geometryTransform?: readonly number[];
}): number[] {
    requireResource(
        [item.position, item.rotation, item.scale].every(row => Array.isArray(row) && row.length === 3 && row.every(Number.isFinite)) &&
            (item.geometryTransform === undefined || (item.geometryTransform.length === 16 && item.geometryTransform.every(Number.isFinite))),
        'Invalid room part transform'
    );
    const matrix = composeMatrix(item.position, eulerQuaternion(item.rotation), item.scale);
    return [...(item.geometryTransform ? multiplyMatrices(matrix, item.geometryTransform) : matrix)];
}
const sourceKey = (assetId: string) => 'forge.native.preview:' + encodeURIComponent(assetId);
async function bytesHash(bytes: ArrayBuffer): Promise<string> {
    return sha256Bytes(bytes);
}
/** 发布目录里一个文件的原始字节与它自己的摘要：房间来源的读取与遭遇导出读的是同一个口，所以
 *  「按锁定摘要核对读到的字节」只有这一处实现。路径必须在 `data/maps/` 下：发布目录之外的相对路径
 *  不是可读的来源。 */
async function readPublishedPreview(path: string, signal?: AbortSignal): Promise<{value: unknown; sha256: string}> {
    requireResource(resourcePath(path) && path.startsWith(assetPaths.maps + '/'), 'Unsafe room source path');
    const document = await loadVerifiedDataResource(path, signal);
    signal?.throwIfAborted();
    requireResource(document.bytes <= 24 * 1024 * 1024, 'Room source exceeds size limit');
    return {value: document.value, sha256: document.sha256};
}
function isNativeRoomModel(value: unknown): value is NativeRoomModel {
    return (
        isRecord(value) &&
        ['id', 'assetId', 'name', 'sha256', 'revision'].every(key => typeof value[key] === 'string') &&
        ['group', 'category', 'level', 'thumbnail'].every(key => value[key] === undefined || typeof value[key] === 'string') &&
        typeof value.available === 'boolean' &&
        isFiniteNumber(value.bytes) &&
        (value.previewBytes === undefined || isFiniteNumber(value.previewBytes)) &&
        (value.triangles === undefined || isFiniteNumber(value.triangles)) &&
        (value.previewLandmark === undefined || typeof value.previewLandmark === 'boolean') &&
        (value.textures === undefined || (Array.isArray(value.textures) && value.textures.every(item => typeof item === 'string')))
    );
}
function readRoomAssets(value: unknown): NativeRoomAssetManifest {
    if (!isRecord(value) || !Array.isArray(value.models)) throw Error('Invalid native room assets');
    const models = value.models.filter(isNativeRoomModel);
    if (models.length !== value.models.length) throw Error('Invalid native room model');
    assertForgeJson(value, 'native room assets');
    return {models};
}
function readPublishedRoomCatalog(value: unknown, parsed = parseNativeRoomCatalog(value)): RoomCatalogSource {
    if (!isRecord(value) || value.schemaVersion !== formatVersion || typeof value.assetManifest !== 'string') throw Error('Invalid native room catalog');
    const templates = parsed.templates.filter(isRoomCatalogEntry),
        subrooms = parsed.subrooms.filter(isRoomCatalogEntry);
    if (templates.length !== parsed.templates.length || subrooms.length !== parsed.subrooms.length) throw Error('Invalid native room catalog area metadata');
    return {schemaVersion: formatVersion, templates, subrooms, assetManifest: value.assetManifest};
}
/** Parsed once per loader: every open of the room sources compares content hashes instead of parsing the catalogue again. */
const publishedRoomCatalog = defineDataResource(assetPaths.maps + '/rooms.json', value => readPublishedRoomCatalog(value, nativeRoomCatalog.get()));

interface NativeSourcePart {
    id: string;
    assetId: string;
    position: number[];
    rotation: number[];
    scale: number[];
    geometryTransform?: number[];
}
interface NativeRoomSpawn {
    id: string;
    position: number[];
    rotation: number[];
    source: {path: string; gameObject: {file: string; pathId: string | number; name?: string | null}};
}
export interface NativeRoomDetail {
    id: string;
    kind?: string;
    geometryHash: string;
    sourcePrefab?: string | null;
    sourceArea?: RoomNativeEvidence['sourceArea'];
    coverage?: {nativeRoot?: {file: string; pathId: string | number} | null};
    portalSources?: Record<string, {path?: string; connector?: {class?: string}}>;
    areas?: Array<{path: string; name: string}>;
    spawns?: NativeRoomSpawn[];
    room: {name: string; size: RoomVector; items: NativeSourcePart[]; portals: NativeRoomPortal[]};
}
const numberArray = (value: unknown, length?: number): value is number[] =>
    Array.isArray(value) && (length === undefined || value.length === length) && value.every(entry => isFiniteNumber(entry));
const nativeSourcePath = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 2048 && !/[\u0000-\u001f]/.test(value);
function nativeRoomArea(value: unknown): NativeRoomArea | null {
    if (!isRecord(value) || !nativeSourcePath(value.path) || typeof value.name !== 'string' || !value.name || value.name.length > 512) return null;
    if (
        (value.availability !== undefined && typeof value.availability !== 'string') ||
        (value.templateId !== undefined && typeof value.templateId !== 'string')
    )
        return null;
    const anchor = value.viewAnchor;
    if (
        anchor !== undefined &&
        (!isRecord(anchor) ||
            !nativeSourcePath(anchor.sourcePath) ||
            (anchor.sourcePath !== value.path && !anchor.sourcePath.startsWith(value.path + '/')) ||
            !numberArray(anchor.position, 3) ||
            !anchor.position.every(finiteSingle))
    )
        return null;
    return {
        path: value.path,
        name: value.name,
        ...(typeof value.availability === 'string' ? {availability: value.availability} : {}),
        ...(typeof value.templateId === 'string' ? {templateId: value.templateId} : {}),
        ...(isRecord(anchor) && nativeSourcePath(anchor.sourcePath) && numberArray(anchor.position, 3)
            ? {viewAnchor: {sourcePath: anchor.sourcePath, position: [anchor.position[0], anchor.position[1], anchor.position[2]]}}
            : {})
    };
}
function isRoomCatalogEntry(value: unknown): value is NativeRoomEntry {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        typeof value.name !== 'string' ||
        typeof value.kind !== 'string' ||
        typeof value.geometryHash !== 'string' ||
        typeof value.detail !== 'string'
    )
        return false;
    if (value.areas !== undefined) {
        if (!Array.isArray(value.areas)) return false;
        const areas = value.areas.map(nativeRoomArea);
        if (areas.some(area => !area) || new Set(areas.map(area => area?.path)).size !== areas.length) return false;
    }
    if (value.room === undefined) return true;
    return (
        isRecord(value.room) &&
        numberArray(value.room.size, 3) &&
        (value.room.id === undefined || typeof value.room.id === 'string') &&
        (value.room.name === undefined || typeof value.room.name === 'string') &&
        (value.room.position === undefined || numberArray(value.room.position, 3)) &&
        (value.room.portals === undefined || (Array.isArray(value.room.portals) && value.room.portals.every(isNativeRoomPortal))) &&
        (value.room.connectors === undefined || (Array.isArray(value.room.connectors) && value.room.connectors.every(isNativeRoomPortal)))
    );
}
function readRoomCatalogSource(value: unknown): RoomCatalogSource {
    if (isRecord(value) && typeof value.defaultEntryId === 'string') return readPublishedRoomCatalog(value);
    if (
        !isRecord(value) ||
        value.schemaVersion !== formatVersion ||
        typeof value.assetManifest !== 'string' ||
        !Array.isArray(value.templates) ||
        !Array.isArray(value.subrooms)
    )
        throw Error('Invalid native room catalog');
    const templates = value.templates.filter(isRoomCatalogEntry),
        subrooms = value.subrooms.filter(isRoomCatalogEntry);
    if (templates.length !== value.templates.length || subrooms.length !== value.subrooms.length) throw Error('Invalid native room catalog');
    assertForgeJson(value, 'native room catalog');
    return {schemaVersion: formatVersion, templates, subrooms, assetManifest: value.assetManifest};
}
function isNativeSourcePart(value: unknown): value is NativeSourcePart {
    return (
        isRecord(value) &&
        typeof value.id === 'string' &&
        typeof value.assetId === 'string' &&
        numberArray(value.position, 3) &&
        numberArray(value.rotation, 3) &&
        numberArray(value.scale, 3) &&
        (value.geometryTransform === undefined || numberArray(value.geometryTransform, 16))
    );
}
function isNativeRoomSpawn(value: unknown): value is NativeRoomSpawn {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        !numberArray(value.position, 3) ||
        !numberArray(value.rotation, 3) ||
        !isRecord(value.source) ||
        typeof value.source.path !== 'string' ||
        !isRecord(value.source.gameObject)
    )
        return false;
    const object = value.source.gameObject;
    return (
        typeof object.file === 'string' &&
        (typeof object.pathId === 'string' || (typeof object.pathId === 'number' && Number.isSafeInteger(object.pathId))) &&
        (object.name === undefined || object.name === null || typeof object.name === 'string')
    );
}
function isNativeRoomDetail(value: unknown): value is NativeRoomDetail {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        typeof value.geometryHash !== 'string' ||
        !isRecord(value.room) ||
        typeof value.room.name !== 'string' ||
        !numberArray(value.room.size, 3) ||
        !Array.isArray(value.room.items) ||
        !value.room.items.every(isNativeSourcePart) ||
        !Array.isArray(value.room.portals) ||
        !value.room.portals.every(isNativeRoomPortal)
    )
        return false;
    if (value.sourcePrefab !== undefined && value.sourcePrefab !== null && typeof value.sourcePrefab !== 'string') return false;
    if (
        value.sourceArea !== undefined &&
        value.sourceArea !== null &&
        (!isRecord(value.sourceArea) || typeof value.sourceArea.prefab !== 'string' || typeof value.sourceArea.path !== 'string')
    )
        return false;
    if (value.kind !== undefined && typeof value.kind !== 'string') return false;
    if (value.spawns !== undefined && (!Array.isArray(value.spawns) || !value.spawns.every(isNativeRoomSpawn))) return false;
    if (
        value.areas !== undefined &&
        (!Array.isArray(value.areas) || !value.areas.every(area => isRecord(area) && typeof area.path === 'string' && typeof area.name === 'string'))
    )
        return false;
    if (
        value.portalSources !== undefined &&
        (!isRecord(value.portalSources) ||
            !Object.values(value.portalSources).every(
                source =>
                    isRecord(source) &&
                    (source.path === undefined || typeof source.path === 'string') &&
                    (source.connector === undefined ||
                        (isRecord(source.connector) && (source.connector.class === undefined || typeof source.connector.class === 'string')))
            ))
    )
        return false;
    if (
        value.coverage !== undefined &&
        (!isRecord(value.coverage) ||
            (value.coverage.nativeRoot !== undefined &&
                value.coverage.nativeRoot !== null &&
                (!isRecord(value.coverage.nativeRoot) ||
                    typeof value.coverage.nativeRoot.file !== 'string' ||
                    !['string', 'number'].includes(typeof value.coverage.nativeRoot.pathId))))
    )
        return false;
    return true;
}
function readNativeRoomDetail(published: unknown): NativeRoomDetail {
    assertForgeJson(published, 'native room detail');
    const value = freezeForgeJson(expandRoomDetail(published));
    if (!isNativeRoomDetail(value)) throw Error('Invalid native room detail');
    return value;
}

export async function createRoomSourceContext(
    catalogInput: unknown,
    assetsInput: unknown,
    assetManifestSha256: string,
    loadDetail: (path: string) => Promise<{value: unknown; sha256: string}>
): Promise<RoomSourceContext> {
    const catalog = readRoomCatalogSource(catalogInput);
    const assets = readRoomAssets(assetsInput);
    requireResource(
        catalog.schemaVersion === formatVersion &&
            Array.isArray(catalog.templates) &&
            Array.isArray(catalog.subrooms) &&
            resourceHash.test(assetManifestSha256),
        'Invalid native room catalog'
    );
    const records: CatalogResourceRecord[] = [],
        modelReferences = new Map<string, ResourceReference>(),
        budget = typeof window === 'undefined' ? null : mainThreadBudget();
    for (const model of assets.models) {
        if (budget?.exhausted()) await budget.yield();
        requireResource(
            typeof model.assetId === 'string' && typeof model.id === 'string' && resourceHash.test(model.sha256),
            'Native preview model has no locked identity'
        );
        // Identity comes from the game's own data only (asset id and mesh name); digests of our published files stay evidence.
        const revision = sha256Text(canonicalResourceJson({assetId: model.assetId, name: model.name})),
            reference = {id: sourceKey(model.assetId), revision};
        requireResource(!modelReferences.has(model.assetId), 'Duplicate native model family: ' + model.assetId);
        modelReferences.set(model.assetId, reference);
        const path = modelFile(model.id);
        records.push({
            label: model.name || model.assetId,
            kind: 'mapPart',
            access: 'public',
            resource: {
                schemaVersion: formatVersion,
                reference,
                source: {
                    kind: 'native',
                    sourceId: model.assetId,
                    contentSha256: revision,
                    evidence: {path, sha256: model.sha256},
                    assetPath: path,
                    object: null
                },
                domains: ['room', 'map'],
                dependencies: [],
                preview: {location: {kind: 'site', path}, sha256: model.sha256, bytes: model.previewBytes ?? model.bytes},
                hierarchy: null,
                previewParts: null,
                blockers: {preview: model.available === false ? ['preview-unavailable'] : [], runtime: ['native-resource-binding-unverified']}
            }
        });
    }
    const templates = [...catalog.templates, ...catalog.subrooms];
    const nativeRecords = new Map<string, Promise<RoomDefinitionRecord>>();
    async function nativeDetail(entry: NativeRoomEntry) {
        const actual = templates.find(row => row.id === entry.id);
        if (!actual || actual.geometryHash !== entry.geometryHash || actual.detail !== entry.detail) throw Error('Native room source changed');
        const detail = await loadDetail(actual.detail),
            data = readNativeRoomDetail(detail.value);
        requireResource(data.id === actual.id && data.geometryHash === actual.geometryHash, 'Native room detail does not match its catalog');
        // The producer hashes compact JSON, then writes a trailing newline to disk.
        const filePrefix = actual.detail.match(/-([a-f0-9]{12})\.json$/)?.[1],
            identityDigest = await bytesHash(new TextEncoder().encode(JSON.stringify(detail.value)).buffer);
        requireResource(!!filePrefix && identityDigest.startsWith(filePrefix), 'Native room detail content digest mismatch');
        return {...detail, value: data};
    }
    const evidenceOutdated = (document: RoomDocument) => {
        const native = document.native;
        if (!native) return false;
        const entry = templates.find(row => row.id === native.templateId);
        return !!entry && (entry.geometryHash !== native.geometryHash || entry.detail !== native.detail.path);
    };
    const loadNative = async (entry: NativeRoomEntry): Promise<RoomDefinitionRecord> => {
        const pending = nativeRecords.get(entry.id);
        if (pending) return pending;
        const work = (async () => {
            const actual = templates.find(row => row.id === entry.id),
                detail = await nativeDetail(entry),
                data = detail.value;
            if (!actual) throw Error('Native room source changed');
            const document = await adaptNativeRoomDocument(data.room, modelReferences, {
                id: 'forge.native.room:' + actual.id,
                native: {
                    templateId: actual.id,
                    sourcePrefab: data.sourcePrefab ?? null,
                    sourceArea: data.sourceArea ?? null,
                    geometryHash: actual.geometryHash,
                    detail: {path: actual.detail, sha256: detail.sha256},
                    thumbnail: actual.thumbnail ?? null
                },
                source: data
            });
            const revision = await roomContentRevision(document),
                root = data.coverage?.nativeRoot;
            requireResource(
                !root || typeof root.pathId === 'string' || Number.isSafeInteger(root.pathId),
                'Native room object id cannot be represented exactly'
            );
            return freezeForgeJson(
                await makeRoomRecord(
                    document,
                    {
                        kind: 'native',
                        sourceId: actual.id,
                        contentSha256: revision,
                        evidence: {path: actual.detail, sha256: detail.sha256},
                        assetPath: data.sourcePrefab ?? actual.detail,
                        object: root ? {file: root.file, pathId: String(root.pathId)} : null
                    },
                    true
                )
            );
        })().catch(error => {
            nativeRecords.delete(entry.id);
            throw error;
        });
        nativeRecords.set(entry.id, work);
        return work;
    };
    return {
        templates,
        models: structuredClone(assets.models),
        resourceRecords: await freezeForgeJsonInSteps(records),
        modelReferences,
        sourceRevision: assetManifestSha256,
        loadNative,
        areaViewTarget(document, area) {
            const native = document.native,
                sourcePath = area.sourcePath;
            if (!native || !sourcePath || evidenceOutdated(document)) return null;
            const anchor = templates
                .find(row => row.id === native.templateId)
                ?.areas?.map(nativeRoomArea)
                .find(row => row?.path === sourcePath)?.viewAnchor;
            if (!anchor) return null;
            const [x, y, z] = anchor.position;
            return [x === 0 ? 0 : -x, y, z];
        }
    };
}
/** The preview file of every vanilla room part model, by assetId: how a room part kept in a workshop model is drawn. The revision is the
 *  model's published revision (what the asset assembly lists and the room canvas loads by), not the file's full hash. */
export async function loadRoomPartPreviews({signal}: {signal?: AbortSignal} = {}): Promise<Map<string, {file: string; revision: string}>> {
    await readPublishedPreview(assetPaths.maps + '/rooms.json', signal);
    const catalog = publishedRoomCatalog.get();
    const assets = readRoomAssets((await readPublishedPreview(catalog.assetManifest, signal)).value);
    return new Map(
        assets.models.filter(model => model.available !== false).map(model => [model.assetId, {file: modelFile(model.id), revision: model.revision}])
    );
}
/** 一页只有一份原版房间来源：地图工坊、社区预览与房间工坊拿到同一个上下文，每间原版房间只读、只解码一次。
 *  目录或资源清单换了内容就换一份。房间明细的读取不跟某一个调用方的取消信号走：别的调用方还在等同一份。
 *  在页面上，原版房间的解码（明细核对、变换、存档往返与摘要）交给同一个房间来源 worker；worker 里与 Node 上就地解码。 */
let sharedRoomSources: {key: string; context: Promise<RoomSourceContext>} | undefined;
export async function openRoomSources({signal}: {signal?: AbortSignal} = {}): Promise<{key: string; context: Promise<RoomSourceContext>}> {
    const catalogFile = await readPublishedPreview(assetPaths.maps + '/rooms.json', signal),
        catalog = publishedRoomCatalog.get(),
        assets = await readPublishedPreview(catalog.assetManifest, signal);
    const key = catalogFile.sha256 + ':' + assets.sha256;
    if (sharedRoomSources?.key !== key) {
        const local = createRoomSourceContext(catalog, assets.value, assets.sha256, path => readPublishedPreview(path));
        const context =
            typeof window !== 'undefined' && typeof Worker !== 'undefined' ? local.then(value => ({...value, loadNative: decodeInWorker(key)})) : local;
        sharedRoomSources = {key, context};
        void evictOnFailure(context, () => {
            if (sharedRoomSources?.context === context) sharedRoomSources = undefined;
        });
    }
    return sharedRoomSources;
}
export async function loadRoomSources(options: {signal?: AbortSignal} = {}): Promise<RoomSourceContext> {
    return (await openRoomSources(options)).context;
}
let roomSourceWorker: ReturnType<typeof createWorkerCalls<RoomSourceRequest, RoomDefinitionRecord>> | undefined;
function decodeInWorker(key: string): RoomSourceContext['loadNative'] {
    const records = new Map<string, Promise<RoomDefinitionRecord>>();
    roomSourceWorker ??= createWorkerCalls(
        () => new Worker(new URL('./room-source.worker.ts', import.meta.url), {type: 'module', name: 'forge-room-source'}),
        'Room source'
    );
    return entry => {
        const pending = records.get(entry.id);
        if (pending) return pending;
        // A structured clone loses immutability: the record is frozen again, as loadNative's own records are, in steps so a
        // large room does not hold the page thread.
        const work = roomSourceWorker!
            .call({key, entry})
            .then(record => freezeParsedJsonInSteps(record, 'room source'))
            .catch(error => {
                records.delete(entry.id);
                throw error;
            });
        records.set(entry.id, work);
        return work;
    };
}
// Unity transforms are float32. Trigonometry/decomposition can differ in the last
// double-precision bits across JS engines; those bits must not create a new source.
function nativeRoomPrecision(document: RoomDocument): RoomDocument {
    const result = structuredClone(document);
    for (const part of result.composition.instances) {
        const {position, rotation, scale} = part.local,
            canonical = canonicalRoomRotation(rotation);
        part.local = {
            position: [Math.fround(position[0]), Math.fround(position[1]), Math.fround(position[2])],
            rotation: [Math.fround(canonical[0]), Math.fround(canonical[1]), Math.fround(canonical[2]), Math.fround(canonical[3])],
            scale: [Math.fround(scale[0]), Math.fround(scale[1]), Math.fround(scale[2])]
        };
    }
    return result;
}
async function adaptNativeRoomDocument(
    room: NativeRoomDetail['room'],
    references: Map<string, ResourceReference>,
    options: {id: string; native: RoomNativeEvidence; source: NativeRoomDetail}
): Promise<RoomDocument> {
    const document = createRoomDocument(room.name, options.id),
        labels: Record<string, string> = {};
    document.size = structuredClone(room.size);
    document.native = options.native ?? null;
    document.composition.instances = room.items.map(item => {
        requireResource(
            item && Object.keys(item).every(key => ['id', 'assetId', 'position', 'rotation', 'scale', 'geometryTransform'].includes(key)),
            'Unsupported native source room part fields; original data was retained'
        );
        const resource = references.get(item.assetId);
        if (!resource) throw Error('Unresolved native source model: ' + item.assetId);
        labels[item.id] = item.assetId;
        if (item.geometryTransform) document.previewTransforms.matrices[item.id] = structuredClone(item.geometryTransform);
        return {
            id: item.id,
            parent: null,
            resource: structuredClone(resource),
            local: gltfToRoomTransform({position: item.position, rotation: item.rotation, scale: item.scale})
        };
    });
    document.partLabels = labels;
    document.connectors = room.portals.map(portal => {
        requireResource(
            portal && Object.keys(portal).every(key => ['id', 'name', 'side', 'offset', 'sealed', 'height', 'inset', 'sealOrigin'].includes(key)),
            'Unsupported native source connector fields; original data was retained'
        );
        requireResource(
            portal.side in {north: 1, south: 1, east: 1, west: 1} &&
                Number.isFinite(portal.offset) &&
                (portal.height === undefined || Number.isFinite(portal.height)) &&
                (portal.inset === undefined || Number.isFinite(portal.inset)),
            'Invalid native source connector'
        );
        const geometry = connectorGeometry(portal, document.size, 'document'),
            source = options.source?.portalSources?.[portal.id],
            sourceClass = source?.connector?.class;
        return {
            id: portal.id,
            name: portal.name || portal.id,
            position: geometry.position,
            outward: geometry.outward,
            kind: sourceClass === 'AIG_PlugSocket' ? 'external' : sourceClass === 'LG_InternalGate' ? 'internal' : 'unknown',
            sealed: portal.sealed ?? false,
            evidence: options.native ? {kind: 'source', artifact: structuredClone(options.native.detail), sourcePath: source?.path ?? null} : {kind: 'authored'}
        };
    });
    document.layout.areas = (options.source?.areas ?? []).map(area => ({id: area.path, name: area.name, sourcePath: area.path}));
    return nativeRoomPrecision(document);
}
export function mergeRoomArchives(...archives: RoomLibraryArchive[]): RoomLibraryArchive {
    const result = emptyRoomArchive(),
        rooms = new Map<string, RoomDefinitionRecord>(),
        resources = new Map<string, CatalogResourceRecord>(),
        heads = new Map<string, ResourceReference>();
    for (const archive of archives) {
        for (const row of archive.rooms) {
            const key = roomIdentity(row.reference),
                old = rooms.get(key);
            requireResource(
                !old ||
                    canonicalResourceJson(old) === canonicalResourceJson(row) ||
                    (old.resource.source.kind === 'native' && row.resource.source.kind === 'native'),
                'Conflicting immutable room revision'
            );
            rooms.set(key, cloneForgeSnapshot(row));
        }
        for (const row of archive.resources) {
            const key = roomIdentity(row.resource.reference),
                old = resources.get(key);
            requireResource(!old || nativePartJson(old.resource) === nativePartJson(row.resource), 'Conflicting resource source revision');
            resources.set(key, cloneForgeSnapshot(row));
        }
    }
    for (const archive of archives) for (const head of archive.heads) heads.set(head.id, structuredClone(head));
    result.rooms = [...rooms.values()];
    result.resources = [...resources.values()];
    result.heads = [...heads.values()];
    return result;
}
export function portableRoomArchive(
    archive: RoomLibraryArchive,
    references: readonly ResourceReference[],
    base: ContentPackSnapshot = {packages: [], profiles: [], assets: []}
): RoomLibraryArchive {
    const catalog = roomCatalog(archive, base),
        needed = new Set<string>();
    for (const reference of references) {
        const closure = catalog.resolveResourceComposition({
            schemaVersion: formatVersion,
            domain: 'room',
            space: 'unity-left-handed-meters',
            instances: [{id: 'root', parent: null, resource: reference, local: {position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]}}]
        });
        for (const row of closure.definitions) {
            requireResource(row.source.kind !== 'package', 'Package resource export needs the reviewed content package contract');
            needed.add(roomIdentity(row.reference));
        }
    }
    const rooms = archive.rooms.filter(row => needed.has(roomIdentity(row.reference))),
        roomIds = new Set(rooms.map(row => roomIdentity(row.reference)));
    for (const id of roomIds) needed.delete(id);
    const resources = catalog.listResources(undefined, needed).map(row => ({...row, access: 'unavailable' as const}));
    return {...emptyRoomArchive(), rooms, resources, heads: archive.heads.filter(head => roomIds.has(roomIdentity(head)))};
}
/** Shape projection is not authorization. Callers must verify/authorize before displaying assets or exporting. */
export function structuralRoomProjection(
    record: RoomDefinitionRecord,
    getResource: (reference: ResourceReference) => ResourceDefinition
): {id: string; name: string; size: RoomVector; position: RoomVector; items: MapRoomPart[]} {
    const doc = record.document,
        byId = new Map(doc.composition.instances.map(part => [part.id, part])),
        world = new Map<string, Matrix>(),
        resources = new Map<string, ResourceDefinition>();
    const transform = (id: string): Matrix => {
        const cached = world.get(id);
        if (cached) return cached;
        const path: string[] = [],
            seen = new Set<string>();
        let current: string | null = id;
        while (current && !world.has(current)) {
            requireResource(!seen.has(current), 'Room hierarchy cycle');
            seen.add(current);
            const part = byId.get(current);
            requireResource(part, 'Missing room parent');
            path.push(current);
            current = part.parent;
        }
        while (path.length) {
            const key = path.pop();
            if (key === undefined) break;
            const part = byId.get(key);
            if (!part) throw Error('Missing room part');
            const local = roomTransformToGltf(part.local);
            let matrix = composeMatrix(local.position, local.rotation, local.scale);
            if (part.parent) {
                const parent = world.get(part.parent);
                if (!parent) throw Error('Missing room parent transform');
                matrix = multiplyMatrices(parent, matrix);
            }
            world.set(key, matrix);
        }
        const resolved = world.get(id);
        if (!resolved) throw Error('Missing room transform');
        return resolved;
    };
    // 投影矩阵里的 `-0` 与 `0` 数值相同，却过不了 JSON（`JSON.stringify(-0)` 是 `0`），会让同一份房间
    // 在内存里和存盘后逐字段不相等；投影结果因此按 +0 归一，投影一次就与存档形状一致。
    const items = doc.composition.instances.map(part => {
        const key = roomIdentity(part.resource),
            resource = resources.get(key) ?? getResource(part.resource);
        resources.set(key, resource);
        requireResource(
            resource.source.kind === 'native' && resource.preview?.location.kind === 'site',
            'This room part has no supported native preview projection'
        );
        const preview = doc.previewTransforms.matrices[part.id],
            matrix = preview ? multiplyMatrices(transform(part.id), preview) : transform(part.id);
        return {
            id: part.id,
            assetId: resource.source.sourceId,
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            geometryTransform: matrix.map(value => (value === 0 ? 0 : value))
        };
    });
    return {id: doc.id, name: doc.name, size: [...doc.size], position: [0, 0, 0], items};
}
export function roomPreviewProjection(record: RoomDefinitionRecord, catalog: ForgeContentCatalog) {
    return structuralRoomProjection(record, reference => catalog.assertResourceAvailable(reference, 'preview'));
}
export async function trustedRoomSnapshot(sources: RoomSourceContext, archive: RoomLibraryArchive): Promise<ContentPackSnapshot> {
    await verifyRoomArchive(archive);
    const records = [...sources.resourceRecords];
    const trustedLeaves = new Map(records.map(row => [roomIdentity(row.resource.reference), row]));
    for (const record of archive.resources) {
        const trusted = trustedLeaves.get(roomIdentity(record.resource.reference));
        requireResource(trusted, 'Native room part source/revision is not in the trusted catalog');
        const actual = record.resource,
            expected = trusted.resource;
        requireResource(actual.source.kind === 'native' && expected.source.kind === 'native', 'Room parts require native sources');
        // 路径、摘要与字节数都以可信目录为准；只比对身份。
        requireResource(nativePartJson(actual) === nativePartJson(expected), 'Native room part does not match the trusted catalog');
    }
    for (const room of archive.rooms) {
        const source = room.resource.source;
        if (source.kind !== 'native') continue;
        const entry = sources.templates.find(row => row.id === source.sourceId);
        requireResource(entry, 'Native room source is no longer in the trusted catalog');
        const trusted = await sources.loadNative(entry);
        requireResource(room.reference.revision === trusted.reference.revision, t('mapPublication.nativeExportBlocked', {name: room.document.name}));
        records.push({
            label: room.document.name,
            kind: 'geomorph',
            access: 'public',
            resource: {...room.resource, source: {...trusted.resource.source, contentSha256: room.reference.revision} as ResourceDefinition['source']}
        });
    }
    return {packages: [], profiles: [], assets: [], resources: records};
}
