import {deepCopyForgeJson} from '../json.ts';
import {
    emptyRoomArchive,
    roomCatalog,
    roomIdentity,
    verifyRoomArchive,
    validateRoomArchiveShape,
    type RoomDefinitionRecord,
    type RoomLibraryArchive
} from '../room/room-library-model.ts';
import {mergeRoomArchives, portableRoomArchive, trustedRoomSnapshot, type RoomSourceContext} from '../room/room-library-sources.ts';
import {authoredRoomReferences, checkStoredRoomInstance, definitionParts, linkMapRoom, materializeMapRoom, type StoredMapRoom} from './map-room-references.ts';
import {requireResource} from '../resource-schema.ts';
import type {ForgeContentCatalog} from '../model-library-catalog.ts';
import type {ResourceReference} from '../resource-contracts.ts';
import {referencedRoom, RoomResolver, roomInstances} from '../room/room-resolution.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {MapRundown} from './map-document.ts';
import type {NativeRoomCatalogTemplate as MapRoomTemplate} from './map-catalog.ts';
import type {MapProject, MapRoom, MapRoomPart} from './map-types.ts';

type RoomDocument = MapProject | MapRundown;

/** open 只解析引用与元数据；部件清单由 expand 在那间房第一次需要时解码。`archive` 是文档之外已经在手上的清单。 */
export interface RoomResolutionOptions {
    archive?: RoomLibraryArchive;
}

/** 定义已解析后才收集；备份、检查、试玩、发布和导出复用这一份闭包校验。 */
async function collectRoomClosure(
    archive: RoomLibraryArchive,
    references: readonly ResourceReference[],
    resources: RoomSourceContext['resourceRecords'] = []
): Promise<RoomLibraryArchive> {
    for (const reference of references)
        requireResource(
            archive.rooms.some(row => roomIdentity(row.reference) === roomIdentity(reference)),
            t('contentPack.roomSource.localMissing')
        );
    const closure = portableRoomArchive(archive, references, {packages: [], profiles: [], assets: [], resources});
    await verifyRoomArchive(closure);
    return closure;
}

/** 打开文档只解析房间引用的元数据；传入的存档或发布载荷原样不动。 */
export async function openMapRoomLibrary<T extends RoomDocument>(
    value: T,
    sources: RoomSourceContext,
    options: RoomResolutionOptions = {}
): Promise<{value: T; resolver: RoomResolver}> {
    const resolver = new RoomResolver(sources);
    resolver.adopt(options.archive);
    return {value: await resolver.open(value), resolver};
}

/** Lock the same verified definition closure before a consumer needs instance parts. */
async function lockRoomDefinitions<T extends RoomDocument>(value: T, resolver: RoomResolver): Promise<RoomLibraryArchive> {
    await resolver.expandDocument(value);
    const rooms: MapRoom[] = roomInstances(value);
    const references = rooms.map(room => {
        requireResource(room.reference, t('contentPack.roomSource.invalid'));
        return room.reference;
    });
    const archive = await collectRoomClosure(resolver.library, references, resolver.sources.resourceRecords);
    value.roomLibrary = archive;
    return archive;
}

/** 展开被引用的房间，校验内容摘要与来源证据，再物化实例。 */
export async function expandMapRoomLibrary<T extends RoomDocument>(value: T, resolver: RoomResolver): Promise<RoomLibraryArchive> {
    const archive = await lockRoomDefinitions(value, resolver);
    for (const room of roomInstances(value)) await materializeResolvedRoom(room, resolver);
    return archive;
}

/** Export transport carries locked definitions and author references, never a second
 * copy of every preview part. The ordinary compiler materializes those references. */
export async function resolveMapRoomDefinitions<T extends RoomDocument>(value: T, sources: RoomSourceContext, options: RoomResolutionOptions = {}) {
    const opened = await openMapRoomLibrary(value, sources, options);
    return {value: opened.value, library: await lockRoomDefinitions(opened.value, opened.resolver)};
}

/** 把一间引用房间展开到部件。已经带部件清单的实例保持不变。 */
export async function materializeResolvedRoom(room: MapRoom, resolver: RoomResolver): Promise<MapRoom> {
    if (Array.isArray(room.items)) return room;
    const reference = room.reference,
        bindings = room.bindings;
    requireResource(reference, 'Room instance has no locked reference: ' + room.id);
    const stored: StoredMapRoom = {
        id: room.id,
        name: room.name,
        zoneId: room.zoneId,
        tags: deepCopyForgeJson(room.tags),
        enemySpawns: deepCopyForgeJson(room.enemySpawns),
        reference: deepCopyForgeJson(reference),
        ...(bindings ? {bindings: deepCopyForgeJson(bindings)} : {}),
        overrides: room.overrides ? deepCopyForgeJson(room.overrides) : {},
        ...(room.fixedItems ? {fixedItems: deepCopyForgeJson(room.fixedItems)} : {}),
        ...(room.tile ? {tile: deepCopyForgeJson(room.tile)} : {}),
        ...(room.origin ? {origin: deepCopyForgeJson(room.origin)} : {})
    };
    if (!resolver.definitionFor(reference)) await resolver.expand(reference, room);
    const resolved = materializeMapRoom(stored, resolver.library);
    for (const field of ['size', 'connectors', 'items', 'sourcePrefab', 'sourceArea', 'overrides']) Reflect.deleteProperty(room, field);
    Object.assign(room, resolved);
    return room;
}

/** 展开整份文档并返回运行态文档与可移植房间闭包。 */
export async function resolveMapRoomParts<T extends RoomDocument>(
    value: T,
    sources: RoomSourceContext,
    options: RoomResolutionOptions = {}
): Promise<{value: T; library: RoomLibraryArchive}> {
    const opened = await openMapRoomLibrary(value, sources, options);
    return {value: opened.value, library: await expandMapRoomLibrary(opened.value, opened.resolver)};
}

/** 按"定义 × 覆盖"核对：每个被引用的定义解码并核对一次（内容摘要、来源证据、零件闭包与预览可用），每个实例只按
 *  引用、零件身份绑定与覆盖的键核对，不展开成零件。实例的部件清单只在真正要用时（导出、编辑、绘制）才物化。
 *  文档的房间清单被换成锁定的定义闭包；实例本身不变。 */
export async function verifyMapRoomLibrary<T extends RoomDocument>(
    value: T,
    sources: RoomSourceContext,
    options: RoomResolutionOptions = {}
): Promise<ForgeContentCatalog> {
    const rooms: MapRoom[] = roomInstances(value);
    for (const room of rooms) requireResource(room.reference, 'This document uses unsupported inline rooms. Its original file has not been changed.');
    const resolver = new RoomResolver(sources),
        attached = value.roomLibrary;
    resolver.adopt(options.archive);
    resolver.adopt(attached);
    for (const archive of [options.archive, attached]) if (archive) await verifyRoomArchive(archive);
    const archive = await lockRoomDefinitions(value, resolver),
        library = resolver.library;
    // A definition's parts are projected once however many instances use it; overrides may bring in only models the
    // trusted vanilla sources or the locked definitions hold.
    const parts = new Map<RoomDefinitionRecord, readonly MapRoomPart[]>();
    const projected = (record: RoomDefinitionRecord) => {
        let rows = parts.get(record);
        if (!rows) {
            rows = definitionParts(record, library);
            parts.set(record, rows);
        }
        return rows;
    };
    let models: Set<string> | undefined;
    const knownModel = (assetId: string) =>
        (models ??= new Set([...sources.modelReferences.keys(), ...library.rooms.flatMap(row => projected(row).map(part => part.assetId))])).has(assetId);
    for (const room of rooms) checkStoredRoomInstance(room, library, record => projected(record).map(part => part.id), knownModel);
    const base = await trustedRoomSnapshot(sources, archive),
        catalog = roomCatalog(archive, base),
        closed = new Set<string>();
    for (const room of rooms) {
        const reference = room.reference;
        requireResource(reference, 'Room instance has no locked reference: ' + room.id);
        catalog.assertResourceAvailable(reference, 'preview');
        const identity = roomIdentity(reference);
        if (closed.has(identity)) continue;
        closed.add(identity);
        const record = archive.rooms.find(row => roomIdentity(row.reference) === identity);
        requireResource(record, 'Room definition is missing: ' + identity);
        for (const resource of catalog.resolveResourceComposition(record.document.composition).definitions) {
            catalog.assertResourceAvailable(resource.reference, 'preview');
        }
    }
    return catalog;
}

export async function nativeMapRoom(
    template: Pick<MapRoomTemplate, 'id'>,
    zoneId: string,
    sources: RoomSourceContext,
    options: {roomId?: string; deferParts?: false} | {deferParts: true} = {}
): Promise<{room: MapRoom; roomLibrary: RoomLibraryArchive}> {
    const entry = sources.templates.find(row => row.id === template.id);
    requireResource(entry, 'Room is missing from the current library');
    const record = await sources.loadNative(entry);
    const archive = portableRoomArchive({...emptyRoomArchive(), rooms: [record]}, [record.reference], {
        packages: [],
        profiles: [],
        assets: [],
        resources: sources.resourceRecords
    });
    const room = options.deferParts ? referencedRoom(record, zoneId) : instantiateRoom(record, archive, zoneId, options.roomId);
    return {room, roomLibrary: archive};
}

/** 给了 `roomId` 的是导出时临时补进工程的房间（例如电梯井）：房间号用它，零件绑定也从它推出，不取随机数——
 *  临时房间不推进作品的 ID 序列，同一份工程每次导出结果一致。 */
export function instantiateRoom(record: RoomDefinitionRecord, archive: RoomLibraryArchive, zoneId: string, roomId?: string): MapRoom {
    const bindings = roomId
        ? {parts: Object.fromEntries(record.document.composition.instances.map((part, index) => [part.id, 'item:' + roomId + '.' + index]))}
        : undefined;
    return linkMapRoom({id: roomId ?? 'room-' + crypto.randomUUID(), name: record.document.name, zoneId, tags: [], enemySpawns: []}, record, archive, bindings);
}

/** A project carries one portable closure of its author rooms (the same set a saved file carries); vanilla rooms stay
 *  references into the vanilla catalogue. Instances never carry their own definition copies. */
export function mapRoomClosure(rundown: MapRundown | null, expeditionIds?: string[]): RoomLibraryArchive | undefined {
    if (!rundown?.roomLibrary) return undefined;
    validateRoomArchiveShape(rundown.roomLibrary);
    const levels = expeditionIds ? rundown.expeditions.filter(entry => expeditionIds.includes(entry.id)) : rundown.expeditions;
    const archive = portableRoomArchive(rundown.roomLibrary, authoredRoomReferences(levels.flatMap(entry => entry.project.rooms)));
    validateRoomArchiveShape(archive);
    return archive;
}

export function mergeProjectRoomLibrary(rundown: MapRundown, project: MapProject): void {
    if (project.roomLibrary) {
        rundown.roomLibrary = mergeRoomArchives(rundown.roomLibrary ?? emptyRoomArchive(), project.roomLibrary);
        delete project.roomLibrary;
    }
}

/** 一次放置提交之后工程指向的档案。 */
export function commitRoomArchive(current: RoomLibraryArchive | undefined, closure: RoomLibraryArchive): RoomLibraryArchive {
    return mergeRoomArchives(current ?? emptyRoomArchive(), closure);
}
