/** 官方攻略的关卡摆放发布格式：每关一个定点二进制文件 props/<关>.bin。
 *  文件头：魔数 GFPL、格式版本（三个 uint16，只认 guidePropsBinaryVersion）、gameRevision、sourceSha256、generationId；随后是带标签的分段：
 *  字符串表、元数据、模型绑定、实例列（位置 1 mm、旋转 1e-5、缩放 1e-4 的 int32 定点）、容器、房间、缺口、门，
 *  以及不属于摆放的字典（JSON：房间模型身份、材质）。房间只存引用：模板编号、几何哈希和要跳过的库条目下标，房间的固定结构一律来自房间库；
 *  实例只含这一关自己的功能物件（容器、终端、发电机等）及其装配子件。
 *  只认这个结构；其他字节一律报错并提示重新生成，读取不改动原字节。 */
export const guidePropsBinaryVersion = [1, 0, 0] as const;
export const guidePropsBinaryMagic = 'GFPL';
import {toPosix} from '../lib/posix-path.ts';
import {errorMessage} from '../json.ts';
/** 定点倍率：位置 1 mm，旋转/朝向 1e-5，缩放 1e-4。 */
const POSITION = 1000,
    ROTATION = 100000,
    SCALE = 10000;
const NULL = -1;
const regenerate = '；攻略摆放成品需要修正';

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
type Part = {assetId: string; modelId: string; revision: string; geometryTransform: number[]; geometryBounds?: [Vec3, Vec3]; materials?: string[]};
export type GuidePropsResolvedModel = Part & {status: 'resolved'; parts?: Part[]; missing?: number};
/** 摆放文件的逻辑内容；读写两端各自再用自己的 schema 校验。 */
export type GuidePlacement = {
    format: 'gtfo-forge-guide-spawned-props';
    gameRevision: number;
    level: string;
    gameBuild: string;
    generationId: string;
    sourceSha256: string | null;
    seed: number | null;
    capturedAtUtc: string | null;
    kinds: string[];
    zones: string[];
    prefabs: {name: string | null; model: GuidePropsResolvedModel}[];
    sources: {
        origin: 'capture' | 'export';
        status: 'observed' | 'unknown';
        prefab: string | null;
        source: string | null;
        reason: string | null;
        relation: 'direct' | 'descendant' | null;
        relativePath: string | null;
    }[];
    /** templateId 与 geometryHash 同为 null：房间库里没有这个预制体。skipped：升序的库条目下标，被本关功能物件覆盖或属于内部门，不画。 */
    roomParts: {pieceId: string; zoneId: string; prefab: string; templateId: string | null; geometryHash: string | null; skipped: number[]}[];
    /** 房间库里各模板用到的模型身份（素材号 -> [模型编号, 修订]）：房间条目本身只带素材号，读取端据此核对模型存在且修订一致。 */
    roomModels: Record<string, [string, string]>;
    nativeMaterials: Record<string, unknown>;
    materialModels: Record<string, string[]>;
    modelBounds?: Record<string, [Vec3, Vec3]>;
    nonvisual: number;
    textureBudget: {bytes: number};
    instances: [number, number, number, number | null, number | null, Vec3, Quat, Vec3, number | null][];
    containers: {
        objectId: string;
        instanceIndex: number;
        rootInstanceIndex: number | null;
        roomPartIndex: number | null;
        zoneIndex: number | null;
        isLocker: boolean;
        position: Vec3;
        rotation: Quat;
        scale: Vec3;
    }[];
    gaps: {roomPartIndex: number | null; zoneIndex: number | null; prefab: string | null; count: number; reason: string}[];
    doors: {id: string; zoneIds: [string | null, string | null]; position: Vec3; rotation: Quat; scale: Vec3; facing: Vec3}[];
};

const tag = (text: string) => text.charCodeAt(0) | (text.charCodeAt(1) << 8) | (text.charCodeAt(2) << 16) | (text.charCodeAt(3) << 24);
const SECTIONS = {
    strings: tag('STRS'),
    meta: tag('META'),
    lists: tag('LIST'),
    sources: tag('SRCS'),
    models: tag('MODL'),
    prefabs: tag('PREF'),
    rooms: tag('ROOM'),
    instances: tag('INST'),
    containers: tag('CONT'),
    gaps: tag('GAPS'),
    doors: tag('DOOR'),
    materials: tag('MATS')
} as const;

class Reader {
    private view: DataView;
    position = 0;
    constructor(bytes: Uint8Array) {
        this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    get words() {
        return this.view.byteLength / 4;
    }
    i32() {
        if (this.position * 4 >= this.view.byteLength) throw Error('摆放分段提前结束');
        return this.view.getInt32(this.position++ * 4, true);
    }
    f64() {
        if ((this.position + 2) * 4 > this.view.byteLength) throw Error('摆放分段提前结束');
        const value = this.view.getFloat64(this.position * 4, true);
        this.position += 2;
        return value;
    }
    count(limit = this.words) {
        const value = this.i32();
        if (value < 0 || value > limit) throw Error('摆放数量无效：' + value);
        return value;
    }
    index(limit: number): number;
    index(limit: number, nullable: boolean): number | null;
    index(limit: number, nullable = false): number | null {
        const value = this.i32();
        if (value === NULL && nullable) return null;
        if (value < 0 || value >= limit) throw Error('摆放引用越界：' + value);
        return value;
    }
}
// 除以倍率得到最短十进制表示，已按该精度取整的输入可无损还原。
const decimal = (value: number, scale: number) => value / scale;

function readVec<T extends number[]>(reader: Reader, length: number, scale: number) {
    return Array.from({length}, () => decimal(reader.i32(), scale)) as T;
}

function readPart(reader: Reader, strings: readonly string[]): Part {
    const text = () => strings[reader.index(strings.length)]!;
    const part: Part = {assetId: text(), modelId: text(), revision: text(), geometryTransform: Array.from({length: 16}, () => reader.f64())};
    if (reader.i32()) part.geometryBounds = [Array.from({length: 3}, () => reader.f64()) as Vec3, Array.from({length: 3}, () => reader.f64()) as Vec3];
    const materials = reader.count();
    if (materials) part.materials = Array.from({length: materials - 1}, text);
    return part;
}
function readModel(reader: Reader, strings: readonly string[]): GuidePropsResolvedModel {
    const model: GuidePropsResolvedModel = {...readPart(reader, strings), status: 'resolved'};
    const parts = reader.count();
    if (parts) model.parts = Array.from({length: parts - 1}, () => readPart(reader, strings));
    const missing = reader.i32();
    if (missing !== NULL) model.missing = missing;
    return model;
}

/** 只认当前结构；其他内容抛出带“重新生成”提示的错误。 */
export function decodeGuidePlacement(input: Uint8Array): GuidePlacement {
    try {
        return decode(input);
    } catch (error) {
        throw Error('摆放文件无效：' + errorMessage(error) + regenerate);
    }
}
function decode(bytes: Uint8Array): GuidePlacement {
    if (bytes.length < 54) throw Error('文件过短');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!) !== guidePropsBinaryMagic) throw Error('不是 GFPL 摆放文件');
    const version = [view.getUint16(4, true), view.getUint16(6, true), view.getUint16(8, true)];
    if (version.join('.') !== guidePropsBinaryVersion.join('.')) throw Error('不支持的版本 ' + version.join('.'));
    const gameRevision = view.getUint32(10, true),
        hasSha = view.getUint32(46, true),
        idLength = view.getUint32(50, true);
    if (hasSha > 1 || 54 + idLength > bytes.length) throw Error('文件头损坏');
    const decoder = new TextDecoder('utf-8', {fatal: true});
    const generationId = decoder.decode(bytes.subarray(54, 54 + idLength));
    let sourceSha256: string | null = null;
    if (hasSha) {
        sourceSha256 = '';
        for (let i = 0; i < 32; i++) sourceSha256 += bytes[14 + i]!.toString(16).padStart(2, '0');
    }
    let at = 54 + idLength + ((4 - (idLength % 4)) % 4);
    const count = view.getUint32(at, true);
    at += 4;
    if (count !== 12) throw Error('分段数量不符');
    const table: {id: number; length: number}[] = [];
    for (let i = 0; i < count; i++) {
        table.push({id: view.getInt32(at, true), length: view.getUint32(at + 4, true)});
        at += 8;
    }
    const bodies = new Map<number, Uint8Array>();
    for (const {id, length} of table) {
        if (at + length > bytes.length) throw Error('分段越界');
        bodies.set(id, bytes.slice(at, at + length));
        at += Math.ceil(length / 4) * 4;
    }
    if (at !== bytes.length) throw Error('文件尾部有多余字节');
    const section = (id: number) => {
        const body = bodies.get(id);
        if (!body) throw Error('缺少分段');
        return body;
    };
    const readerOf = (id: number) => new Reader(section(id));
    const stringReader = readerOf(SECTIONS.strings),
        stringCount = stringReader.count();
    const lengths = Array.from({length: stringCount}, () => stringReader.count(bytes.length));
    const stringBody = section(SECTIONS.strings);
    let offset = (1 + stringCount) * 4;
    const strings = lengths.map(length => {
        const text = decoder.decode(stringBody.subarray(offset, offset + length));
        offset += length;
        return text;
    });
    if (offset !== stringBody.length) throw Error('字符串表长度不符');
    const text = (reader: Reader) => strings[reader.index(strings.length)]!;
    const nullableText = (reader: Reader) => {
        const index = reader.index(strings.length, true);
        return index === null ? null : strings[index]!;
    };
    const meta = readerOf(SECTIONS.meta);
    const level = text(meta),
        gameBuild = text(meta),
        seed = meta.index(2147483647, true),
        capturedAtUtc = nullableText(meta),
        nonvisual = meta.i32(),
        textureBytes = meta.i32();
    const lists = readerOf(SECTIONS.lists),
        listOf = () => Array.from({length: lists.count()}, () => text(lists));
    const kinds = listOf(),
        zones = listOf();
    const sourceReader = readerOf(SECTIONS.sources);
    const sources: GuidePlacement['sources'] = Array.from({length: sourceReader.count()}, () => {
        const flags = sourceReader.i32(),
            origin = flags & 255,
            status = (flags >> 8) & 255,
            relation = (flags >> 16) & 255;
        if (origin > 1 || status > 1 || relation > 2) throw Error('来源标记无效');
        return {
            origin: origin ? 'export' : 'capture',
            status: status ? 'unknown' : 'observed',
            prefab: nullableText(sourceReader),
            source: nullableText(sourceReader),
            reason: nullableText(sourceReader),
            relation: relation === 0 ? null : relation === 1 ? 'direct' : 'descendant',
            relativePath: nullableText(sourceReader)
        };
    });
    const modelReader = readerOf(SECTIONS.models);
    const bindings = Array.from({length: modelReader.count()}, () => readModel(modelReader, strings));
    const prefabReader = readerOf(SECTIONS.prefabs);
    const prefabs = Array.from({length: prefabReader.count()}, () => ({
        name: nullableText(prefabReader),
        model: bindings[prefabReader.index(bindings.length)]!
    }));
    const roomReader = readerOf(SECTIONS.rooms);
    const roomParts: GuidePlacement['roomParts'] = Array.from({length: roomReader.count()}, () => {
        const pieceId = text(roomReader),
            zoneId = text(roomReader),
            prefab = text(roomReader),
            templateId = nullableText(roomReader),
            geometryHash = nullableText(roomReader);
        if ((templateId === null) !== (geometryHash === null)) throw Error('房间模板编号与几何哈希不配对');
        let previous = -1;
        const skipped = Array.from({length: roomReader.count()}, () => (previous += roomReader.count(2147483647) + 1));
        return {pieceId, zoneId, prefab, templateId, geometryHash, skipped};
    });
    const instanceReader = readerOf(SECTIONS.instances),
        instanceCount = instanceReader.count();
    const col = (limit: number, nullable: boolean) => Array.from({length: instanceCount}, () => instanceReader.index(limit, nullable));
    const kindCol = col(kinds.length, false) as number[],
        prefabCol = col(prefabs.length, false) as number[],
        sourceCol = col(sources.length, false) as number[];
    const roomCol = col(roomParts.length, true),
        zoneCol = col(zones.length, true),
        rootCol = col(instanceCount, true);
    const axisCols = (axes: number, inverse: number) =>
        Array.from({length: axes}, () => Array.from({length: instanceCount}, () => decimal(instanceReader.i32(), inverse)));
    const position = axisCols(3, POSITION),
        rotation = axisCols(4, ROTATION),
        scale = axisCols(3, SCALE);
    const instances: GuidePlacement['instances'] = [];
    for (let i = 0; i < instanceCount; i++) {
        instances.push([
            kindCol[i]!,
            prefabCol[i]!,
            sourceCol[i]!,
            roomCol[i]!,
            zoneCol[i]!,
            position.map(c => c[i]!) as Vec3,
            rotation.map(c => c[i]!) as Quat,
            scale.map(c => c[i]!) as Vec3,
            rootCol[i]!
        ]);
    }
    const containerReader = readerOf(SECTIONS.containers);
    const containers: GuidePlacement['containers'] = Array.from({length: containerReader.count()}, () => ({
        objectId: text(containerReader),
        instanceIndex: containerReader.index(instanceCount),
        rootInstanceIndex: containerReader.index(instanceCount, true),
        roomPartIndex: containerReader.index(roomParts.length, true),
        zoneIndex: containerReader.index(zones.length, true),
        isLocker: containerReader.i32() === 1,
        position: readVec(containerReader, 3, POSITION),
        rotation: readVec(containerReader, 4, ROTATION),
        scale: readVec(containerReader, 3, SCALE)
    }));
    const gapReader = readerOf(SECTIONS.gaps);
    const gaps: GuidePlacement['gaps'] = Array.from({length: gapReader.count()}, () => ({
        roomPartIndex: gapReader.index(roomParts.length, true),
        zoneIndex: gapReader.index(zones.length, true),
        prefab: nullableText(gapReader),
        count: gapReader.i32(),
        reason: text(gapReader)
    }));
    const doorReader = readerOf(SECTIONS.doors);
    const doors: GuidePlacement['doors'] = Array.from({length: doorReader.count()}, () => ({
        id: text(doorReader),
        zoneIds: [nullableText(doorReader), nullableText(doorReader)],
        position: readVec(doorReader, 3, POSITION),
        rotation: readVec(doorReader, 4, ROTATION),
        scale: readVec(doorReader, 3, SCALE),
        facing: readVec(doorReader, 3, ROTATION)
    }));
    const materialBytes = section(SECTIONS.materials);
    const dictionary = JSON.parse(decoder.decode(materialBytes)) as {
        roomModels: Record<string, [string, string]>;
        nativeMaterials: Record<string, unknown>;
        materialModels: Record<string, string[]>;
        modelBounds?: Record<string, [Vec3, Vec3]>;
    };
    for (const [name, reader] of [
        ['meta', meta],
        ['lists', lists],
        ['sources', sourceReader],
        ['models', modelReader],
        ['prefabs', prefabReader],
        ['rooms', roomReader],
        ['instances', instanceReader],
        ['containers', containerReader],
        ['gaps', gapReader],
        ['doors', doorReader]
    ] as const)
        if (reader.position !== reader.words) throw Error('分段含多余数据：' + name);
    return {
        format: 'gtfo-forge-guide-spawned-props',
        gameRevision,
        level,
        gameBuild,
        generationId,
        sourceSha256,
        seed,
        capturedAtUtc,
        kinds,
        zones,
        prefabs,
        sources,
        roomParts,
        roomModels: dictionary.roomModels,
        nativeMaterials: dictionary.nativeMaterials,
        materialModels: dictionary.materialModels,
        ...(dictionary.modelBounds ? {modelBounds: dictionary.modelBounds} : {}),
        nonvisual,
        textureBudget: {bytes: textureBytes},
        instances,
        containers,
        gaps,
        doors
    };
}

/** 摆放文件里的实例只有这一关自己的功能物件，其余都由房间库的固定变体取代。 */
export const guideFunctionKinds = ['container', 'terminal', 'hsu', 'hsuActivator', 'generator', 'reactor', 'extraction'] as const;

/** 每个实例要么是功能物件，要么是某个功能物件所在的装配根（画整件用）。返回问题列表，空表示一致。 */
export function guidePlacementKindIssues(placement: Pick<GuidePlacement, 'kinds' | 'instances'>): string[] {
    const functional = new Set<string>(guideFunctionKinds),
        owners = new Set<number>(),
        issues: string[] = [];
    placement.instances.forEach((row, index) => {
        if (functional.has(placement.kinds[row[0]] ?? '')) owners.add(row[8] ?? index);
    });
    placement.instances.forEach((row, index) => {
        if (!functional.has(placement.kinds[row[0]] ?? '') && !owners.has(index)) issues.push('实例不是功能物件也不是功能物件的装配根：' + index);
    });
    return issues;
}

/** 摆放、实机地形与 2D 布局合同的身份逐项核对。返回问题列表，空表示一致。 */
export function guidePlacementIdentityIssues(
    placement: Pick<GuidePlacement, 'zones' | 'roomParts' | 'doors' | 'level' | 'generationId'>,
    terrain: {
        level: string;
        generationId: string;
        zones: readonly {id: string}[];
        pieces: readonly {id: string; zoneId: string; prefab: string}[];
        doors: readonly {id: string; zoneIds: readonly (string | null)[]}[];
    },
    layoutZones?: readonly string[]
): string[] {
    const issues: string[] = [];
    const path = (value: string) =>
        toPosix(value)
            .replace(/\.prefab$/i, '')
            .toLowerCase();
    if (placement.level !== terrain.level) issues.push('关卡不一致');
    if (placement.generationId !== terrain.generationId) issues.push('生成代不一致');
    const zoneIds = new Set(terrain.zones.map(zone => zone.id));
    for (const zone of placement.zones) if (!zoneIds.has(zone)) issues.push('摆放区域不在实机地形中：' + zone);
    if (layoutZones) {
        const declared = new Set(layoutZones);
        for (const zone of terrain.zones) if (!declared.has(zone.id)) issues.push('实机区域不在 2D 布局中：' + zone.id);
    }
    const pieces = new Map(terrain.pieces.map(piece => [piece.id, piece]));
    if (placement.roomParts.length !== pieces.size || new Set(placement.roomParts.map(room => room.pieceId)).size !== pieces.size)
        issues.push('房间数量与实机地形块不一致');
    for (const room of placement.roomParts) {
        const piece = pieces.get(room.pieceId);
        if (!piece || piece.zoneId !== room.zoneId || path(piece.prefab) !== path(room.prefab)) issues.push('房间身份不一致：' + room.pieceId);
        else if (layoutZones && !layoutZones.includes(room.zoneId)) issues.push('房间区域不在 2D 布局中：' + room.pieceId);
    }
    const doors = new Map(terrain.doors.map(door => [door.id, door]));
    if (placement.doors.length !== doors.size || new Set(placement.doors.map(door => door.id)).size !== doors.size) issues.push('门数量与实机地形不一致');
    for (const door of placement.doors) {
        const source = doors.get(door.id);
        if (!source || source.zoneIds[0] !== door.zoneIds[0] || source.zoneIds[1] !== door.zoneIds[1]) issues.push('门身份不一致：' + door.id);
        else
            for (const zone of door.zoneIds)
                if (zone !== null && layoutZones && !layoutZones.includes(zone)) issues.push('门所连区域不在 2D 布局中：' + door.id);
    }
    return issues;
}
