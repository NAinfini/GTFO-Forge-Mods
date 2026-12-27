import type {ResourceDomain} from '../generated/wire.ts';
import {formatVersion} from '../forge-version.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {validateBlankRoomDesign, blankRoomConnectors, type BlankRoomDesign} from './blank-room-design.ts';
import type {ResourceComposition, ResourceDefinition, ResourceReference, ResourceTransform} from '../resource-contracts.ts';
import type {JsonValue} from '../contracts.ts';
import {workOriginSchema, type WorkOrigin} from '../published-project-identity.ts';
import type {CatalogResourceRecord, ContentPackSnapshot} from '../model-library-catalog.ts';
import {ForgeContentCatalog} from '../model-library-catalog.ts';
import {ForgeRegistry} from '../registry.ts';
import {assertForgeJson, freezeForgeJson, isImmutableForgeJson, isRecord, canonicalResourceJson, isFiniteNumber} from '../json.ts';
import {derivedProof, derivedProofAsync} from '../derived-memo.ts';
import {
    hashResourceContent,
    sameResourceContent,
    requireResource,
    resourceHash,
    resourcePath,
    validateResourceComposition,
    validateResourceDefinition,
    validateResourceReference,
    validateResourceTransform
} from '../resource-schema.ts';
import {roomContentRevision} from './room-native-revision.ts';
import {readPublicationPackIdentity, type StoredPackIdentity} from '../content-identity.ts';
import {readModelAttachments, type RoomModelAttachment} from '../model-assembly.ts';
import {verifyComposedModel} from '../composed-model.ts';
import {readGeomorphRoomSource, type GeomorphRoomSource} from './geomorph-room-source.ts';

export type RoomVector = [number, number, number];
export type ConnectorSide = 'north' | 'south' | 'east' | 'west';
/** Compact doorway metadata published with the native room catalog. */
export interface NativeRoomPortal {
    id: string;
    name?: string;
    side: ConnectorSide;
    offset: number;
    height?: number;
    inset?: number;
    sealed?: boolean;
    sealOrigin?: JsonValue;
}
/** The catalog and room-detail readers share this guard so preview code receives one verified shape. */
export function isNativeRoomPortal(value: unknown): value is NativeRoomPortal {
    try {
        assertForgeJson(value, 'native room portal');
    } catch {
        return false;
    }
    return (
        isRecord(value) &&
        typeof value.id === 'string' &&
        value.id.length > 0 &&
        (value.name === undefined || typeof value.name === 'string') &&
        (value.side === 'north' || value.side === 'south' || value.side === 'east' || value.side === 'west') &&
        isFiniteNumber(value.offset) &&
        (value.height === undefined || isFiniteNumber(value.height)) &&
        (value.inset === undefined || isFiniteNumber(value.inset)) &&
        (value.sealed === undefined || typeof value.sealed === 'boolean')
    );
}
interface RoomEvidence {
    path: string;
    sha256: string;
}
export interface RoomConnector {
    id: string;
    name: string;
    position: RoomVector;
    outward: RoomVector;
    /** The door's up, only when it is not the room's up (a tilted door). */
    up?: RoomVector;
    kind: 'external' | 'internal' | 'unknown';
    sealed?: boolean;
    evidence: {kind: 'authored'} | {kind: 'source'; artifact: RoomEvidence; sourcePath: string | null};
}
interface RoomLayout {
    space: 'unity-left-handed-meters';
    areas: {id: string; name: string; sourcePath: string | null}[];
    /** Spatial extraction is separately versioned; neither a room box nor an area name proves a floor. */
    reference: {path: string; sha256: string; sourceRevision: string} | null;
    unknown: string[];
}
export interface RoomNativeEvidence {
    templateId: string;
    sourcePrefab: string | null;
    sourceArea: {prefab: string; path: string} | null;
    geometryHash: string;
    detail: RoomEvidence;
    thumbnail: string | null;
}
export interface RoomDocument {
    /** Decorative model snapshots; they never alter native geometry or carry interactions. */
    modelAttachments?: RoomModelAttachment[];
    packageIdentity?: StoredPackIdentity;
    build?: BlankRoomDesign;
    /** The third-party geomorph package tile this room was converted from (§4.5 Y14), with its functional components. */
    geomorphSource?: GeomorphRoomSource;
    format: 'gtfo-forge-room';
    id: string;
    name: string;
    size: RoomVector;
    composition: ResourceComposition;
    partLabels: Record<string, string>;
    /** Source geometry matrices may contain shear; they are never rewritten as native TRS. */
    previewTransforms: {space: 'gltf-right-handed-meters'; matrices: Record<string, number[]>};
    connectors: RoomConnector[];
    layout: RoomLayout;
    /** 从社区导入时写的署名；不进内容哈希。 */
    origin?: WorkOrigin;
    native: RoomNativeEvidence | null;
}
export interface RoomDefinitionRecord {
    reference: ResourceReference;
    document: RoomDocument;
    resource: ResourceDefinition;
}
/** One portable definition closure per project, never one copy per map instance. */
export interface RoomLibraryArchive {
    format: 'gtfo-forge-room-library';
    rooms: RoomDefinitionRecord[];
    heads: ResourceReference[];
    resources: CatalogResourceRecord[];
}
/** 存档形状：一个大型原版房间有三万多个部件，逐实例写出完整部件 id、资源引用与变换四元数
 *  会让单间房超过 30 MiB。存档只留每个房间真正独有的内容——部件 id 的共同前缀（房间身份）、
 *  资源引用、坐标、旋转、缩放各写一份字典，实例行只留下标；`whole` 收容不共享房间前缀的 id。 */
interface StoreComposition {
    schemaVersion: string;
    domain: ResourceDomain;
    space: 'unity-left-handed-meters';
    lookup: readonly ResourceReference[];
    /** 部件 id 中房间身份前缀之后的部分（原生房间是 `surface-1` 这类稳定后缀）。 */
    suffixes: readonly string[];
    /** 不以前缀开头的完整部件 id。 */
    whole: readonly string[];
    /** 每行 `[后缀或整体 id 下标, 是否取自 whole, 父部件行下标 (−1 为根), lookup 下标, 位置下标, 旋转下标, 缩放下标]`。 */
    instances: readonly (readonly [number, number, number, number, number, number, number])[];
    positions: readonly (readonly number[])[];
    rotations: readonly (readonly number[])[];
    scales: readonly (readonly number[])[];
}
/** 部件默认名就是资源 id 去掉 `forge.native.preview:` 这类前缀，最多十几个字符；把它写进存档
 *  等于把资源字典抄第二遍，所以只在用户改过名字的部位写一个例外表，其余按同一规则还原。 */
export interface StoreDocument extends Omit<RoomDocument, 'composition' | 'partLabels'> {
    composition: StoreComposition;
    partLabels?: readonly (number | string)[];
}
export interface StoreRoomRecord extends Omit<RoomDefinitionRecord, 'document'> {
    document: StoreDocument;
}
/** 持久化形状的房间档案：房间记录按行写，`resource` 不再重复保存 composition。 */
export interface StoreRoomArchive extends Omit<RoomLibraryArchive, 'rooms'> {
    rooms: StoreRoomRecord[];
}
interface ResolvedRoom {
    reference: ResourceReference;
    name: string;
    sourceIdentity: ResourceDefinition['source'];
    room: {size: RoomVector};
    parts: {id: string; parent: string | null; label: string; sourceRef: ResourceReference; localTRS: ResourceTransform}[];
    portals: RoomConnector[];
    layout: RoomLayout;
    native: RoomNativeEvidence | null;
    runtimeBlockers: string[];
}
export const roomIdentity = (reference: ResourceReference) => reference.id + '@' + reference.revision;
/** The room work a `roomIdentity` belongs to: the id the room workshop gives it. */
export const roomWorkId = (identity: string) => identity.slice(0, identity.lastIndexOf('@'));
/** 部件默认名：资源 id 去掉命名空间前缀（`forge.native.preview:architecture-…` → `architecture-…`）。 */
const defaultPartLabel = (resource: ResourceReference) => resource.id.replace(/^[^:]*:/, '');
/** 部件 id 的房间前缀：原生房间的部件是 `<房间 id 去掉 forge.native.room:>-<后缀>`。 */
const partIdPrefix = (documentId: string) => documentId.replace(/^forge\.native\.room:/, '') + '-';
export const identityRoomTransform = (): ResourceTransform => ({position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]});
export const emptyRoomArchive = (): RoomLibraryArchive => ({format: 'gtfo-forge-room-library', rooms: [], heads: [], resources: []});
const label = (v: unknown, limit = Number.POSITIVE_INFINITY): v is string =>
    typeof v === 'string' && !!v.trim() && v.length <= limit && !/[\x00-\x1f\x7f]/.test(v);
const fields = (value: unknown, allowed: string[], path: string) => {
    const names = new Set(allowed);
    requireResource(isRecord(value) && Object.keys(value).every(key => names.has(key)), 'Unknown or invalid room field: ' + path);
};
const vector = (value: unknown): value is RoomVector => Array.isArray(value) && value.length === 3 && value.every(entry => isFiniteNumber(entry));
const evidence = (v: RoomEvidence) => {
    fields(v, ['path', 'sha256'], 'evidence');
    requireResource(resourcePath(v.path) && resourceHash.test(v.sha256), 'Invalid room source evidence');
};

export function createRoomDocument(name = 'Untitled room', id = 'forge.room:' + crypto.randomUUID()): RoomDocument {
    return {
        format: 'gtfo-forge-room',
        id,
        name,
        size: [16, 8, 16],
        composition: {schemaVersion: formatVersion, domain: 'room', space: 'unity-left-handed-meters', instances: []},
        partLabels: {},
        previewTransforms: {space: 'gltf-right-handed-meters', matrices: {}},
        connectors: [],
        layout: {space: 'unity-left-handed-meters', areas: [], reference: null, unknown: ['navigation', 'collision', 'floor-levels', 'door-subtype']},
        native: null
    };
}
export function validateRoomDocument(value: RoomDocument): void {
    assertForgeJson(value, 'room');
    requireResource(!isRecord(value) || !Object.hasOwn(value, 'spawnSpace'), t('roomEditorPage.spawnFormatUnsupported'));
    fields(
        value,
        [
            'build',
            'geomorphSource',
            'format',
            'id',
            'name',
            'size',
            'composition',
            'partLabels',
            'previewTransforms',
            'connectors',
            'layout',
            'native',
            'origin',
            'packageIdentity',
            'modelAttachments'
        ],
        'document'
    );
    // 作者的房间都由零件清单搭成；没有清单的旧房间不读不转，读不出的那一行照常进回收区、原样恢复或清除。
    requireResource(value.build !== undefined || value.id.startsWith('forge.native.room:'), t('roomEditorPage.oldRoomUnsupported'));
    if (value.geomorphSource !== undefined) readGeomorphRoomSource(value.geomorphSource);
    if (value.modelAttachments !== undefined) {
        readModelAttachments(value.modelAttachments, 'room');
        requireResource(!value.id.startsWith('forge.native.room:') || value.modelAttachments.length === 0, 'Native room cannot acquire authored decorations');
    }
    if (value.packageIdentity !== undefined) readPublicationPackIdentity(value.packageIdentity);
    if (value.build !== undefined) {
        validateBlankRoomDesign(value.build);
        requireResource(/^forge\.room:[a-zA-Z0-9._-]{1,256}$/.test(value.id), 'Invalid blank room identity');
        // The box follows from the pieces' bounds and tops (blank-room-document.ts); reading it needs the component catalog, which opening a document does not load.
        requireResource(value.native === null && value.composition.instances.length === 0, 'Blank room geometry differs from its pieces');
        requireResource(
            canonicalResourceJson(value.connectors) === canonicalResourceJson(blankRoomConnectors(value.build)),
            'Blank room connector differs from its recipe'
        );
    }
    if (value.origin !== undefined) workOriginSchema.parse(value.origin);
    requireResource(value.format === 'gtfo-forge-room', 'Unsupported room document');
    requireResource(label(value.id, 512) && !/[\s/\\]/.test(value.id) && label(value.name), 'Invalid room identity/name');
    requireResource(vector(value.size) && value.size.every(n => n > 0 && n <= 10000), 'Invalid room bounds');
    validateResourceComposition(value.composition);
    requireResource(value.composition.domain === 'room', 'Room composition domain mismatch');
    const ids = new Set(value.composition.instances.map(part => part.id));
    fields(value.partLabels, [...ids], 'part labels');
    requireResource(Object.keys(value.partLabels).length === ids.size && Object.values(value.partLabels).every(v => label(v, 512)), 'Missing room part labels');
    // 部件名只有两种：资源 id 推导出的默认名，或作者改过的名字。其余写法会让存档无法按行还原。
    for (const part of value.composition.instances)
        requireResource(
            value.partLabels[part.id] === defaultPartLabel(part.resource) || label(value.partLabels[part.id], 512),
            'Invalid room part label: ' + part.id
        );
    fields(value.previewTransforms, ['space', 'matrices'], 'preview transforms');
    requireResource(value.previewTransforms.space === 'gltf-right-handed-meters', 'Unknown preview transform space');
    fields(value.previewTransforms.matrices, [...ids], 'preview matrices');
    for (const matrix of Object.values(value.previewTransforms.matrices))
        requireResource(
            Array.isArray(matrix) &&
                matrix.length === 16 &&
                matrix.every(Number.isFinite) &&
                matrix[3] === 0 &&
                matrix[7] === 0 &&
                matrix[11] === 0 &&
                matrix[15] === 1,
            'Invalid affine room preview matrix'
        );
    requireResource(Array.isArray(value.connectors) && value.connectors.length <= 1024, 'Room connector budget exceeded');
    const portals = new Set<string>();
    for (const portal of value.connectors) {
        fields(portal, ['id', 'name', 'position', 'outward', 'up', 'kind', 'evidence', 'sealed'], 'connector');
        requireResource(portal.sealed === undefined || typeof portal.sealed === 'boolean', 'Invalid connector seal');
        requireResource(portal.up === undefined || (vector(portal.up) && Math.abs(Math.hypot(...portal.up) - 1) < 0.0001), 'Invalid connector up');
        requireResource(label(portal.id, 512) && !portals.has(portal.id) && !ids.has(portal.id) && label(portal.name), 'Duplicate/invalid room connector');
        portals.add(portal.id);
        requireResource(
            vector(portal.position) &&
                vector(portal.outward) &&
                Math.abs(Math.hypot(...portal.outward) - 1) < 0.0001 &&
                ['external', 'internal', 'unknown'].includes(portal.kind),
            'Invalid room connector transform'
        );
        if (portal.evidence?.kind === 'authored') fields(portal.evidence, ['kind'], 'connector evidence');
        else {
            fields(portal.evidence, ['kind', 'artifact', 'sourcePath'], 'connector evidence');
            requireResource(
                portal.evidence?.kind === 'source' && (portal.evidence.sourcePath === null || label(portal.evidence.sourcePath, 2048)),
                'Invalid connector evidence'
            );
            evidence(portal.evidence.artifact);
        }
    }
    fields(value.layout, ['space', 'areas', 'reference', 'unknown'], 'layout');
    requireResource(
        value.layout.space === 'unity-left-handed-meters' &&
            Array.isArray(value.layout.areas) &&
            value.layout.areas.length <= 4096 &&
            Array.isArray(value.layout.unknown) &&
            value.layout.unknown.every(v => label(v, 120)),
        'Invalid room layout'
    );
    const areas = new Set<string>();
    for (const area of value.layout.areas) {
        fields(area, ['id', 'name', 'sourcePath'], 'area');
        requireResource(
            label(area.id, 2048) && !areas.has(area.id) && label(area.name, 512) && (area.sourcePath === null || label(area.sourcePath, 2048)),
            'Invalid room area identity'
        );
        areas.add(area.id);
    }
    if (value.layout.reference !== null) {
        fields(value.layout.reference, ['path', 'sha256', 'sourceRevision'], 'layout reference');
        requireResource(
            resourcePath(value.layout.reference.path) &&
                resourceHash.test(value.layout.reference.sha256) &&
                resourceHash.test(value.layout.reference.sourceRevision),
            'Invalid layout reference'
        );
    }
    if (value.native !== null) {
        fields(value.native, ['templateId', 'sourcePrefab', 'sourceArea', 'geometryHash', 'detail', 'thumbnail'], 'native evidence');
        requireResource(
            label(value.native.templateId, 512) &&
                resourceHash.test(value.native.geometryHash) &&
                (value.native.sourcePrefab === null || resourcePath(value.native.sourcePrefab)) &&
                (value.native.thumbnail === null || resourcePath(value.native.thumbnail)),
            'Invalid native room evidence'
        );
        if (value.native.sourceArea !== null) {
            fields(value.native.sourceArea, ['prefab', 'path'], 'source area');
            requireResource(resourcePath(value.native.sourceArea.prefab) && label(value.native.sourceArea.path, 2048), 'Invalid native source area');
        }
        evidence(value.native.detail);
    }
}
/** 房间文档在写入与解码两处共用的一次数字归一：`-0` 与 `0` 数值相同，`Object.is` 却不等，
 *  JSON 里又只写得出 `0`。门口位置、尺寸、预览矩阵、部件向量等文档里所有数值都由这一处负责。 */
function normalizeRoomNumbers<T>(value: T): T {
    if (typeof value === 'number') return (value === 0 ? 0 : value) as T;
    if (Array.isArray(value)) return value.map(normalizeRoomNumbers) as T;
    if (value && typeof value === 'object') {
        const result: Record<string, unknown> = {};
        for (const [key, child] of Object.entries(value)) result[key] = normalizeRoomNumbers(child);
        return result as T;
    }
    return value;
}
/** q 与 −q 是同一个旋转：存盘与哈希前只保留唯一符号，w > 0；w 为 0 时第一个非零分量为正。 */
function roomRotationSign(rotation: readonly number[]): 1 | -1 {
    const w = rotation[3]!;
    if (w !== 0) return w > 0 ? 1 : -1;
    for (let index = 0; index < 3; index++) {
        const value = rotation[index]!;
        if (value !== 0) return value > 0 ? 1 : -1;
    }
    return 1;
}
export function canonicalRoomRotation(rotation: readonly number[]): [number, number, number, number] {
    return roomRotationSign(rotation) < 0
        ? [-rotation[0]!, -rotation[1]!, -rotation[2]!, -rotation[3]!]
        : [rotation[0]!, rotation[1]!, rotation[2]!, rotation[3]!];
}
function canonicalRoomRotations(document: RoomDocument): RoomDocument {
    let changed = false;
    const instances = document.composition.instances.map(part => {
        if (roomRotationSign(part.local.rotation) > 0) return part;
        changed = true;
        return {...part, local: {...part.local, rotation: canonicalRoomRotation(part.local.rotation)}};
    });
    return changed ? {...document, composition: {...document.composition, instances}} : document;
}
/** 存档写入：部件 id、资源引用、坐标、旋转、缩放各自去重成房间内的字典，实例行只留下标；
 *  标签只在用户改过默认名时写例外；`resource.composition` 由文档派生，不再存第二份。 */
export function writeRoomDocument(document: RoomDocument): StoreDocument {
    requireResource(!Object.hasOwn(document, 'spawnSpace'), t('roomEditorPage.spawnFormatUnsupported'));
    const {composition, partLabels, ...rest} = document;
    const positions: number[][] = [],
        rotations: number[][] = [],
        scales: number[][] = [],
        lookup: ResourceReference[] = [],
        suffixes: string[] = [],
        whole: string[] = [],
        rows: StoreComposition['instances'][number][] = [];
    // `-0` 过不了 JSON（写出来就是 `0`）：字典里存 `-0` 会让内存里的规范形状与落盘、读回的不相等，
    // 所以归一在字典这一处，位置、旋转、缩放三张表共用。
    const vectors = (list: number[][]) => {
        const seen = new Map<string, number>();
        return (value: readonly number[]) => {
            const key = JSON.stringify(value);
            const found = seen.get(key);
            if (found !== undefined) return found;
            seen.set(key, list.length);
            list.push(normalizeRoomNumbers([...value]) as number[]);
            return list.length - 1;
        };
    };
    const names = (list: string[]) => {
        const seen = new Map<string, number>();
        return (value: string) => {
            const found = seen.get(value);
            if (found !== undefined) return found;
            seen.set(value, list.length);
            list.push(value);
            return list.length - 1;
        };
    };
    const internPosition = vectors(positions),
        internRotation = vectors(rotations),
        internScale = vectors(scales),
        internSuffix = names(suffixes),
        internWhole = names(whole);
    const prefix = partIdPrefix(document.id),
        references = new Map<string, number>(),
        order = new Map<string, number>();
    composition.instances.forEach((part, index) => {
        const key = roomIdentity(part.resource);
        let reference = references.get(key);
        if (reference === undefined) {
            reference = lookup.length;
            references.set(key, reference);
            lookup.push(structuredClone(part.resource));
        }
        requireResource(part.parent === null || order.has(part.parent), 'Room part parent is not an earlier part: ' + part.id);
        const suffix = part.id.startsWith(prefix) ? part.id.slice(prefix.length) : null;
        const parentIndex = part.parent === null ? -1 : order.get(part.parent);
        requireResource(parentIndex !== undefined, 'Room part parent is not an earlier part: ' + part.id);
        rows.push([
            suffix === null ? internWhole(part.id) : internSuffix(suffix),
            suffix === null ? 1 : 0,
            parentIndex,
            reference,
            internPosition(part.local.position),
            internRotation(part.local.rotation),
            internScale(part.local.scale)
        ]);
        order.set(part.id, index);
    });
    const stored: StoreDocument = {
        ...rest,
        composition: {
            schemaVersion: formatVersion,
            domain: composition.domain,
            space: composition.space,
            lookup,
            suffixes,
            whole,
            instances: rows,
            positions,
            rotations,
            scales
        }
    };
    // 标签表按例外存：默认名（资源 id 推导）写 `0`，只有作者改过名的部位才写字符串；全部是
    // 默认名时整张表都不写，三万多部件的默认名不再各占一行。
    const derived = composition.instances.map(part => defaultPartLabel(part.resource));
    if (composition.instances.some((part, index) => partLabels[part.id] !== derived[index]))
        stored.partLabels = composition.instances.map((part, index) => (partLabels[part.id] === derived[index] ? 0 : partLabels[part.id]));
    return normalizeRoomNumbers(stored);
}
export function writeRoomRecord(record: RoomDefinitionRecord): StoreRoomRecord {
    const {composition, ...resource} = record.resource;
    return {reference: structuredClone(record.reference), document: writeRoomDocument(record.document), resource};
}
function isStoreRoomRecord(value: unknown): value is StoreRoomRecord {
    if (!isRecord(value) || !isRecord(value.reference) || !isRecord(value.document) || !isRecord(value.resource) || !isRecord(value.document.composition))
        return false;
    const composition = value.document.composition;
    return (
        Array.isArray(composition.lookup) &&
        Array.isArray(composition.suffixes) &&
        composition.suffixes.every(item => typeof item === 'string') &&
        Array.isArray(composition.whole) &&
        composition.whole.every(item => typeof item === 'string') &&
        Array.isArray(composition.instances) &&
        composition.instances.every(item => Array.isArray(item) && item.length === 7 && item.every(Number.isInteger)) &&
        Array.isArray(composition.positions) &&
        composition.positions.every(item => Array.isArray(item)) &&
        Array.isArray(composition.rotations) &&
        composition.rotations.every(item => Array.isArray(item)) &&
        Array.isArray(composition.scales) &&
        composition.scales.every(item => Array.isArray(item))
    );
}
/** 存档读取：重建部件 id、标签表与 `resource.composition`。越界的行下标是坏存档，不静默取默认值。
 *  数字与写入边界共用同一次归一，`-0` 因此不会只在读回后变成 `0`。
 *  旧版存档（逐实例对象、整张标签表、`resource.composition` 第二份）不在这里兼容：它无法在不改
 *  内容摘要的前提下转成新形状，而改摘要会让所有 `reference.revision` 失配，只能从原文件重导。
 *  未知或已退役的字段原样留下，由 `validateRoomDocument` 明确拒绝，不丢掉后接着读。 */
export function readRoomDocument(stored: StoreDocument): RoomDocument {
    requireResource(isRecord(stored), 'Unknown room store format; re-import the original file');
    requireResource(!Object.hasOwn(stored, 'spawnSpace'), t('roomEditorPage.spawnFormatUnsupported'));
    const {composition, partLabels, ...rest} = stored;
    requireResource(
        composition && typeof composition === 'object' && Array.isArray(composition.instances),
        'Unknown room store composition; re-import the original file'
    );
    const {lookup, suffixes, whole, instances, positions, rotations, scales} = composition;
    requireResource(
        [lookup, suffixes, whole, positions, rotations, scales].every(rows => Array.isArray(rows)),
        'Unknown room store layout; re-import the original file'
    );
    const rows = <T>(values: readonly T[], index: number, what: string): T => {
        requireResource(Number.isInteger(index) && index >= 0 && index < values.length, 'Invalid stored room ' + what + ' index');
        return values[index];
    };
    const prefix = partIdPrefix(String((stored as StoreDocument).id ?? ''));
    const ids = instances.map(part => (part[1] === 1 ? rows(whole, part[0], 'part identity') : prefix + rows(suffixes, part[0], 'part suffix')));
    requireResource(new Set(ids).size === ids.length, 'Duplicate stored room part identity');
    requireResource(
        partLabels === undefined ||
            (Array.isArray(partLabels) && partLabels.length === instances.length && partLabels.every(value => value === 0 || label(value, 512))),
        'Invalid stored room part labels'
    );
    const labels: Record<string, string> = {};
    const parts = instances.map((part, index) => {
        requireResource(
            part[2] === -1 || (Number.isInteger(part[2]) && part[2] >= 0 && part[2] < index),
            'Invalid stored room part parent: the parent is not an earlier part'
        );
        const resource = rows(lookup, part[3], 'resource'),
            position = rows(positions, part[4], 'position'),
            rotation = rows(rotations, part[5], 'rotation'),
            scale = rows(scales, part[6], 'scale');
        requireResource(position.length === 3 && rotation.length === 4 && scale.length === 3, 'Invalid stored room transform width');
        const local: ResourceTransform = {
            position: [position[0], position[1], position[2]],
            rotation: [rotation[0], rotation[1], rotation[2], rotation[3]],
            scale: [scale[0], scale[1], scale[2]]
        };
        validateResourceReference(resource);
        validateResourceTransform(local);
        labels[ids[index]] = partLabels?.[index] || defaultPartLabel(resource);
        return {id: ids[index], parent: part[2] === -1 ? null : ids[part[2]], resource: structuredClone(resource), local};
    });
    return normalizeRoomNumbers({
        ...structuredClone(rest),
        composition: {schemaVersion: formatVersion, domain: composition.domain, space: composition.space, instances: parts},
        partLabels: labels
    });
}
/** `freeze`: the caller keeps the decoded document read-only anyway, so it is locked by the one walk that
 *  validates it and every later validation of the same document is a lookup instead of another walk. */
function decodeRoomRecord(stored: StoreRoomRecord, freeze: boolean): RoomDefinitionRecord {
    const document = readRoomDocument(stored.document);
    if (freeze) freezeForgeJson(document);
    validateRoomDocument(document);
    return {reference: structuredClone(stored.reference), document, resource: {...structuredClone(stored.resource), composition: document.composition}};
}
export function writeRoomArchiveValue(archive: RoomLibraryArchive): StoreRoomArchive {
    return {...archive, rooms: archive.rooms.map(writeRoomRecord)};
}
/** 存档行写法的档案读回内存写法。
 *  存档行的文档同样带 `composition`，区别在部件按属性字典加下标行写（`lookup` + `instances` 元组）；内存写法是部件对象本身。 */
const hasRoomRows = (value: unknown): value is {rooms: unknown[]} => isRecord(value) && Array.isArray(value.rooms);
const isStoredRoomArchive = (value: {rooms: unknown[]}): value is StoreRoomArchive =>
    value.rooms.every(row => isRecord(row) && isRecord(row.document) && isRecord(row.document.composition) && Array.isArray(row.document.composition.lookup));
const isDecodedRoomArchive = (value: {rooms: unknown[]}): value is RoomLibraryArchive =>
    value.rooms.every(
        row =>
            isRecord(row) &&
            isRecord(row.document) &&
            isRecord(row.document.composition) &&
            Array.isArray(row.document.composition.instances) &&
            row.document.composition.instances.every(part => isRecord(part))
    );
/** 刚写出的存档行和它的内存写法是同一份内容：同一进程里读回不用再解一遍。 */
const decodedArchives = new WeakMap<object, RoomLibraryArchive>();
export function linkStoredRoomArchive(stored: StoreRoomArchive, archive: RoomLibraryArchive): void {
    decodedArchives.set(stored, archive);
}
/** `freezeRooms`: the caller keeps the decoded rooms read-only (they are locked while they are validated, once). */
export function decodeRoomArchive(value: unknown, freezeRooms = false): RoomLibraryArchive {
    requireResource(hasRoomRows(value), 'Unknown room archive layout; re-import the original file');
    const known = decodedArchives.get(value);
    if (known) return known;
    const stored = isStoredRoomArchive(value),
        decoded = isDecodedRoomArchive(value);
    requireResource(stored || decoded, 'Room archive mixes stored and decoded rows');
    if (!stored) {
        validateRoomArchiveShape(value);
        return value;
    }
    const archive = readRoomArchiveValue(value, freezeRooms);
    validateRoomArchiveShape(archive);
    return archive;
}
/** 作品文件读进来时，自带的房间清单还是存档行写法；换成内存写法（已经是的原样返回）。 */
export function withDecodedRoomLibrary<T>(value: T): T {
    if (!isRecord(value) || !hasRoomRows(value.roomLibrary) || !value.roomLibrary.rooms.length || !isStoredRoomArchive(value.roomLibrary)) return value;
    return {...value, roomLibrary: decodeRoomArchive(value.roomLibrary)};
}
/** 存档里的一行房间版本：存档形状核对后经记录编解码读回；不核内容摘要（`verifyRoomRecord` 做）。 */
function readStoredRoomRow(value: unknown, freeze: boolean): RoomDefinitionRecord {
    requireResource(isStoreRoomRecord(value), 'Invalid stored room record; re-import the original file');
    return decodeRoomRecord(value, freeze);
}
export function readStoredRoomRecord(value: unknown): RoomDefinitionRecord {
    return readStoredRoomRow(value, false);
}
function readArchiveResource(value: unknown): CatalogResourceRecord {
    requireResource(
        isRecord(value) &&
            typeof value.label === 'string' &&
            (value.kind === 'geomorph' || value.kind === 'mapPart' || value.kind === 'enemy' || value.kind === 'weaponPart') &&
            (value.access === 'local' || value.access === 'public' || value.access === 'unavailable'),
        'Invalid stored room resource'
    );
    const resource = value.resource as CatalogResourceRecord['resource'];
    validateResourceDefinition(resource);
    return {label: value.label, kind: value.kind, access: value.access, resource: structuredClone(resource)};
}
function checkArchiveResource(row: CatalogResourceRecord): void {
    fields(row, ['label', 'kind', 'access', 'resource'], 'resource record');
    validateResourceDefinition(row.resource);
    requireResource(
        label(row.label, 512) &&
            ['geomorph', 'mapPart', 'enemy', 'weaponPart'].includes(row.kind) &&
            row.resource.source.kind === 'native' &&
            row.access === 'unavailable',
        'Imported evidence cannot grant public resource access'
    );
}
/** 本机房间库里的一行零件资源：读回并按档案规则核对（只收原版零件的出处证据）。 */
export function readStoredRoomResource(value: unknown): CatalogResourceRecord {
    const row = readArchiveResource(value);
    checkArchiveResource(row);
    return row;
}
export function readRoomArchiveValue(stored: unknown, freezeRooms = false): RoomLibraryArchive {
    assertForgeJson(stored, 'room library');
    requireResource(
        isRecord(stored) &&
            stored.format === 'gtfo-forge-room-library' &&
            Array.isArray(stored.rooms) &&
            Array.isArray(stored.heads) &&
            Array.isArray(stored.resources),
        'Unknown room store format; re-import the original file'
    );
    const rooms = stored.rooms.map(row => readStoredRoomRow(row, freezeRooms));
    const heads = stored.heads.map(value => {
        validateResourceReference(value);
        return structuredClone(value);
    });
    const resources = stored.resources.map(readArchiveResource);
    return {format: 'gtfo-forge-room-library', rooms, heads, resources};
}
/** `lockDocument`: the caller keeps the record read-only, so its stored document is locked before the digest and
 *  record checks and each of them is a lookup instead of another walk of the same parts. */
export async function makeRoomRecord(document: RoomDocument, nativeSource?: ResourceDefinition['source'], lockDocument = false): Promise<RoomDefinitionRecord> {
    validateRoomDocument(document);
    document = canonicalRoomRotations(document);
    await verifyRoomModelAttachments(document);
    // 存档形状是唯一的持久化形状：先把文档过一遍存档编解码，内存里的规范形状、落盘字节和
    // 内容摘要因此始终指同一份内容。
    const stored = readRoomDocument(writeRoomDocument(document));
    if (lockDocument) freezeForgeJson(stored);
    const revision = await roomContentRevision(stored),
        reference = {id: stored.id, revision};
    const source: ResourceDefinition['source'] = nativeSource ?? {kind: 'author', documentId: stored.id, contentSha256: revision};
    requireResource(source.kind !== 'package', 'Room documents cannot manufacture package sources');
    requireResource(source.contentSha256 === revision, 'Room source content digest mismatch');
    const resource = roomResource(stored, reference, source);
    validateResourceDefinition(resource);
    const record = {reference, document: stored, resource};
    validateRoomRecordShape(record);
    return record;
}
function roomResource(document: RoomDocument, reference: ResourceReference, source: ResourceDefinition['source']): ResourceDefinition {
    return {
        schemaVersion: formatVersion,
        reference: structuredClone(reference),
        source: structuredClone(source),
        domains: ['room', 'map'],
        dependencies: [],
        preview: null,
        hierarchy: null,
        previewParts: null,
        blockers: {preview: [], runtime: ['native-resource-binding-unverified']},
        composition: document.composition
    };
}
// These proofs cover unchanged, deeply frozen record bytes only. Source availability,
// dependency closure and native publication reconciliation still run at each consumer.
const validatedRoomRecords = new WeakSet<RoomDefinitionRecord>(),
    verifiedRoomRecords = new WeakSet<RoomDefinitionRecord>();
function validateRoomRecordShape(record: RoomDefinitionRecord): void {
    if (validatedRoomRecords.has(record) && isImmutableForgeJson(record)) return;
    fields(record, ['reference', 'document', 'resource'], 'record');
    validateResourceReference(record.reference);
    validateRoomDocument(record.document);
    validateResourceDefinition(record.resource);
    requireResource(record.document.id === record.reference.id && sameResourceContent(record.reference, record.resource.reference), 'Room reference mismatch');
    requireResource(
        record.document.composition === record.resource.composition || sameResourceContent(record.document.composition, record.resource.composition),
        'Room composition mismatch'
    );
    requireResource(record.resource.source.kind !== 'package', 'Package data is not an authored room document');
    const {composition: _composition, ...metadata} = record.resource,
        {composition: _expectedComposition, ...expected} = roomResource(record.document, record.reference, record.resource.source);
    requireResource(sameResourceContent(metadata, expected), 'Room resource metadata differs from its authored document');
    if (record.resource.source.kind === 'native') {
        requireResource(record.document.native !== null, 'Native room requires its original catalog evidence');
        requireResource(record.document.id === 'forge.native.room:' + record.resource.source.sourceId, 'Native room identity does not match its source');
        requireResource(
            record.resource.source.sourceId === record.document.native.templateId &&
                canonicalResourceJson(record.resource.source.evidence) === canonicalResourceJson(record.document.native.detail) &&
                record.resource.source.assetPath === (record.document.native.sourcePrefab ?? record.document.native.detail.path),
            'Native room source evidence mismatch'
        );
    }
    // An authored room never carries vanilla room evidence: a copy of a vanilla room is a part-list room of its own.
    if (record.resource.source.kind === 'author')
        requireResource(
            record.document.id.startsWith('forge.room:') && record.document.native === null,
            'Authored room must keep its own identity and no vanilla room evidence'
        );
    if (isImmutableForgeJson(record)) validatedRoomRecords.add(record);
}
/** One room record's verification. The content digest is always recomputed and must equal the record's revision; the shape
 *  and attachment checks are a proof kept, by a host-installed memo, under that digest and the record's small metadata (the
 *  memo's own identity is the validator's code). So a room whose content changed is checked again, never passed on an old proof. */
export async function verifyRoomRecord(record: RoomDefinitionRecord): Promise<void> {
    if (verifiedRoomRecords.has(record) && isImmutableForgeJson(record)) return;
    const revision = await roomContentRevision(record.document);
    requireResource(revision === record.reference.revision, 'Room content digest mismatch: ' + record.reference.id);
    const {composition, ...metadata} = record.resource;
    requireResource(record.document.composition === composition || sameResourceContent(record.document.composition, composition), 'Room composition mismatch');
    // An authored revision covers the whole document except its origin; a vanilla room's revision is its game identity only,
    // so its content gets a digest of its own. Either way the proof's key covers every byte of the record.
    const content = record.document.id.startsWith('forge.native.room:') ? await hashResourceContent(record.document) : revision;
    await derivedProofAsync(
        'room-record-verified',
        [],
        () => [content, record.document.origin ?? null, record.reference, metadata],
        async () => {
            validateRoomRecordShape(record);
            await verifyRoomModelAttachments(record.document);
        }
    );
    if (isImmutableForgeJson(record)) {
        verifiedRoomRecords.add(record);
        validatedRoomRecords.add(record);
    }
}
async function verifyRoomModelAttachments(document: RoomDocument): Promise<void> {
    for (const row of document.modelAttachments ?? []) if (row.source.kind === 'composed') await verifyComposedModel(row.source.snapshot);
}
export function validateRoomArchiveShape(archive: RoomLibraryArchive): void {
    if (!isImmutableForgeJson(archive)) return checkRoomArchiveShape(archive);
    // An immutable archive has one content identity: its shape check is kept across runs, and each of its
    // immutable rows is then as validated as a row the check itself had walked.
    derivedProof(
        'room-archive-shape',
        [archive],
        () => '',
        () => checkRoomArchiveShape(archive)
    );
    for (const row of archive.rooms) if (isImmutableForgeJson(row)) validatedRoomRecords.add(row);
}
function checkRoomArchiveShape(archive: RoomLibraryArchive): void {
    assertForgeJson(archive, 'room library');
    fields(archive, ['format', 'rooms', 'heads', 'resources'], 'archive');
    requireResource(
        archive.format === 'gtfo-forge-room-library' &&
            Array.isArray(archive.rooms) &&
            archive.rooms.length <= 2048 &&
            Array.isArray(archive.heads) &&
            archive.heads.length <= 2048 &&
            Array.isArray(archive.resources) &&
            archive.resources.length <= 16384,
        'Invalid room archive'
    );
    const ids = new Set<string>();
    for (const row of archive.rooms) {
        validateRoomRecordShape(row);
        const id = roomIdentity(row.reference);
        requireResource(!ids.has(id), 'Duplicate room revision in archive');
        ids.add(id);
    }
    for (const row of archive.resources) {
        checkArchiveResource(row);
        const id = roomIdentity(row.resource.reference);
        requireResource(!ids.has(id), 'Duplicate resource revision in archive');
        ids.add(id);
    }
    const heads = new Set<string>();
    for (const head of archive.heads) {
        validateResourceReference(head);
        requireResource(
            !heads.has(head.id) && archive.rooms.some(row => roomIdentity(row.reference) === roomIdentity(head) && row.resource.source.kind === 'author'),
            'Invalid/duplicate room head'
        );
        heads.add(head.id);
    }
}
/** 一个版本在这份档案里用得上：零件闭包解析得出。 */
function checkRoomInArchive(catalog: ForgeContentCatalog, row: RoomDefinitionRecord): void {
    catalog.resolveResourceComposition({
        schemaVersion: formatVersion,
        domain: 'room',
        space: 'unity-left-handed-meters',
        instances: [{id: 'root', parent: null, resource: row.reference, local: identityRoomTransform()}]
    });
}
export async function verifyRoomArchive(archive: RoomLibraryArchive): Promise<void> {
    // Rows first: each verified frozen row is then already validated when the archive's own shape is checked.
    requireResource(isRecord(archive) && Array.isArray(archive.rooms) && archive.rooms.length <= 2048, 'Invalid room archive');
    for (const row of archive.rooms) await verifyRoomRecord(row);
    checkRoomArchiveShape(archive);
    const catalog = roomCatalog(archive);
    for (const row of archive.rooms) checkRoomInArchive(catalog, row);
}
/** 本机房间库按行读出的结果：`archive` 只有读得出、核得过的版本与零件（没有入口），`unreadable` 是其余各行的存储键与原因。 */
interface StoredRoomRows {
    archive: RoomLibraryArchive;
    unreadable: ReadonlyMap<string, unknown>;
}
/**
 * 本机房间库逐行读：每一行版本、每一行零件单独读、单独核，读不出的一行（旧格式、损坏、摘要对不上）只让它自己和依赖它的版本
 * 退出，别的房间照常可用。档案规则与 `verifyRoomArchive` 相同；依赖退出可能牵连别的版本，所以一直核到不再有新的退出。
 */
export async function readStoredRoomRows(
    rooms: readonly (readonly [string, unknown])[],
    resources: readonly (readonly [string, unknown])[]
): Promise<StoredRoomRows> {
    const unreadable = new Map<string, unknown>(),
        parts: CatalogResourceRecord[] = [];
    let readable: RoomDefinitionRecord[] = [];
    for (const [key, value] of resources)
        try {
            const row = readStoredRoomResource(value);
            requireResource(roomIdentity(row.resource.reference) === key, 'Room resource is stored under another identity: ' + key);
            parts.push(row);
        } catch (error) {
            unreadable.set(key, error);
        }
    for (const [key, value] of rooms)
        try {
            const row = readStoredRoomRecord(value);
            await verifyRoomRecord(row);
            requireResource(roomIdentity(row.reference) === key, 'Room revision is stored under another identity: ' + key);
            readable.push(row);
        } catch (error) {
            unreadable.set(key, error);
        }
    for (;;) {
        const catalog = roomCatalog({...emptyRoomArchive(), rooms: readable, resources: parts});
        const failed = new Set<RoomDefinitionRecord>();
        for (const row of readable)
            try {
                checkRoomInArchive(catalog, row);
            } catch (error) {
                unreadable.set(roomIdentity(row.reference), error);
                failed.add(row);
            }
        if (!failed.size) break;
        readable = readable.filter(row => !failed.has(row));
    }
    return {archive: {...emptyRoomArchive(), rooms: readable, resources: parts}, unreadable};
}
/** 草稿放在这份档案上打得开、固定得了：零件闭包解析得出。档案只建一次目录，逐份草稿核。 */
export function roomDraftCheck(archive: RoomLibraryArchive): (document: RoomDocument) => void {
    const catalog = roomCatalog(archive);
    return document => {
        catalog.resolveResourceComposition(document.composition);
    };
}
/** 原版零件只比对身份；路径、摘要、预览与缺口由可信发布目录给出。 */
export function nativePartJson(resource: ResourceDefinition): string {
    const {evidence: _evidence, assetPath: _path, ...source} = resource.source as ResourceDefinition['source'] & {evidence?: unknown; assetPath?: unknown};
    return canonicalResourceJson({reference: resource.reference, source, domains: resource.domains});
}
export function roomCatalog(archive: RoomLibraryArchive, base: ContentPackSnapshot = {packages: [], profiles: [], assets: []}): ForgeContentCatalog {
    const records = new Map<string, CatalogResourceRecord>();
    // Existing trusted sources win over portable author evidence; imported data grants no new access.
    for (const record of archive.resources) records.set(roomIdentity(record.resource.reference), record);
    for (const row of archive.rooms)
        records.set(roomIdentity(row.reference), {
            label: row.document.name,
            kind: 'geomorph',
            access: row.resource.source.kind === 'author' ? 'local' : 'unavailable',
            resource: row.resource
        });
    for (const record of base.resources ?? []) records.set(roomIdentity(record.resource.reference), record);
    return new ForgeContentCatalog({...base, resources: [...records.values()]}, new ForgeRegistry({providers: [], capabilities: [], bindings: []}));
}
export function resolveRoomRecord(record: RoomDefinitionRecord, catalog: ForgeContentCatalog): ResolvedRoom {
    validateRoomRecordShape(record);
    catalog.assertResourceAvailable(record.reference, 'preview');
    const closure = catalog.resolveResourceComposition({
        schemaVersion: formatVersion,
        domain: 'room',
        space: 'unity-left-handed-meters',
        instances: [{id: 'room', parent: null, resource: record.reference, local: identityRoomTransform()}]
    });
    for (const resource of closure.definitions) catalog.assertResourceAvailable(resource.reference, 'preview');
    return {
        reference: structuredClone(record.reference),
        name: record.document.name,
        sourceIdentity: structuredClone(record.resource.source),
        room: {size: [...record.document.size]},
        parts: record.document.composition.instances.map(part => ({
            id: part.id,
            parent: part.parent,
            label: record.document.partLabels[part.id],
            sourceRef: structuredClone(part.resource),
            localTRS: structuredClone(part.local)
        })),
        portals: structuredClone(record.document.connectors),
        layout: structuredClone(record.document.layout),
        native: structuredClone(record.document.native),
        runtimeBlockers: [...new Set(closure.blockers.flatMap(blocker => blocker.reasons))]
    };
}
