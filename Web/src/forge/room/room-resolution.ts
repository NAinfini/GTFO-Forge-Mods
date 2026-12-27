import {migrateDocumentCoordinates, prepareCoordinateMigration} from '../map/map-coordinate-migration.ts';
import {roomRecordPrefab} from './blank-room-recipe.ts';
import type {BlankRoomDesign} from './blank-room-design.ts';
import {
    decodeRoomArchive,
    emptyRoomArchive,
    roomIdentity,
    validateRoomArchiveShape,
    verifyRoomRecord,
    type NativeRoomPortal,
    type RoomConnector,
    type RoomDefinitionRecord,
    type RoomLibraryArchive
} from './room-library-model.ts';
import {requireResource} from '../resource-schema.ts';
import type {ResourceReference} from '../resource-contracts.ts';
import type {RoomSourceContext} from './room-library-sources.ts';
import {assertForgeJson, cloneForgeSnapshot, freezeForgeJson, isImmutableForgeJson} from '../json.ts';
import type {MapRundown} from '../map/map-document.ts';
import type {MapProject, MapRoom} from '../map/map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {fnv1a32} from '../lib/hash.ts';
import {settled} from '../storage/transaction-settle.ts';

/** 打开工程后的房间事实。原版定义在核对当前内容版本时读取；实例部件仍在编辑、渲染或导出时物化。 */
interface RoomFacts {
    build?: BlankRoomDesign;
    name: string;
    size: [number, number, number];
    parts: number;
    connectors: (NativeRoomPortal | RoomConnector)[];
    sourcePrefab?: string;
    sourceArea?: {prefab: string; path: string};
}

type RoomDocument = MapProject | MapRundown;
const isRundown = (value: RoomDocument): value is MapRundown => value.format === 'infini-gtfo-rundown';
function roomProjects(value: RoomDocument): MapProject[] {
    return isRundown(value) ? value.expeditions.map(entry => entry.project) : [value];
}
export function roomInstances(value: RoomDocument): MapRoom[] {
    return roomProjects(value).flatMap(project => project.rooms);
}
/** 打开时把引用解析出的元数据挂到实例上：尺寸与来源身份来自目录或本机记录，覆盖尺寸优先。
 *  这些不是存档字段（`persistMapRoom` 只写存档键），部件清单不在这里解码。 */
function attachFacts(room: MapRoom, facts: RoomFacts) {
    if (facts.sourcePrefab?.startsWith('Assets/Forge/Rooms/'))
        Object.assign(room, {connectors: structuredClone(facts.connectors), build: structuredClone(facts.build)});
    if (!room.size) room.size = [...(room.overrides?.size ?? facts.size)];
    if (!room.sourcePrefab && facts.sourcePrefab) room.sourcePrefab = facts.sourcePrefab;
    if (!room.sourceArea && facts.sourceArea) room.sourceArea = structuredClone(facts.sourceArea);
}
export function referencedRoom(record: RoomDefinitionRecord, zoneId: string): MapRoom {
    const facts = factsFromRecord(record);
    const room: MapRoom = {
        id: 'room-' + crypto.randomUUID(),
        name: facts.name,
        zoneId,
        size: facts.size,
        tags: [],
        enemySpawns: [],
        reference: structuredClone(record.reference),
        overrides: {}
    };
    attachFacts(room, facts);
    return room;
}
/** 实例零件身份的默认值：房间实例身份加上定义零件身份的 64 位摘要，与零件次序无关，原版零件表换代后留下的零件身份不变。
 *  默认身份不写进作品文件（`persistMapRoom` 只写不同于默认的绑定），读时按定义重新算出。 */
export function defaultRoomPartIdentity(roomId: string, partId: string): string {
    const half = (seed: string) =>
        fnv1a32(seed + partId)
            .toString(16)
            .padStart(8, '0');
    return roomId + '.' + half('a') + half('b');
}
/** 定义的每个零件一个实例身份：`known` 给出的保留，其余取默认值；默认值超长、不合格式或已被占用时给随机身份（于是照旧写进文件）。 */
export function roomPartBindings(
    roomId: string,
    record: RoomDefinitionRecord,
    known: (partId: string, index: number) => string | undefined = () => undefined
): {parts: Record<string, string>} {
    const parts = record.document.composition.instances,
        kept = parts.map((part, index) => known(part.id, index)),
        taken = new Set(kept.filter(Boolean));
    return {
        parts: Object.fromEntries(
            parts.map((part, index) => {
                let id = kept[index];
                if (!id) {
                    const value = defaultRoomPartIdentity(roomId, part.id);
                    id = partIdentityPattern.test(value) && !taken.has(value) ? value : 'item:' + crypto.randomUUID();
                    taken.add(id);
                }
                return [part.id, id];
            })
        )
    };
}
/** 读存档的绑定：文件里只有不同于默认值的条目，其余按默认规则补齐（`roomPartBindings`）；已经完整的原样返回。 */
export function completeRoomPartBindings(
    roomId: string,
    record: RoomDefinitionRecord,
    stored: {parts: Record<string, string>} | undefined
): {parts: Record<string, string>} {
    const parts = record.document.composition.instances;
    if (stored && Object.keys(stored.parts).length === parts.length && parts.every(part => stored.parts[part.id])) return stored;
    return roomPartBindings(roomId, record, id => stored?.parts[id]);
}
/** 写存档的绑定：只留不同于默认值的条目，全是默认值时不写。读时由 `completeRoomPartBindings` 补回。 */
export function sparseRoomPartBindings(roomId: string, bindings: {parts: Record<string, string>}): {parts: Record<string, string>} | undefined {
    const parts = Object.fromEntries(Object.entries(bindings.parts).filter(([part, id]) => id !== defaultRoomPartIdentity(roomId, part)));
    return Object.keys(parts).length ? {parts} : undefined;
}
/** 绑定是否全是默认值：是则作品文件里不写它。 */
export function defaultRoomPartBindings(roomId: string, record: RoomDefinitionRecord, bindings: {parts: Record<string, string>}): boolean {
    const parts = record.document.composition.instances;
    return (
        Object.keys(bindings.parts).length === parts.length &&
        parts.every(part => bindings.parts[part.id] === defaultRoomPartIdentity(roomId, part.id)) &&
        new Set(Object.values(bindings.parts)).size === parts.length
    );
}
export const partIdentityPattern = /^[A-Za-z0-9][\w.:-]{0,63}$/;
/** 原版房间按当前的零件表重新接上：零件身份（绑定）按零件保留，新零件给新身份，已经没有的零件上的覆盖一起丢掉。
 *  原版没有版本，地图里的引用永远指向当前这一份。 */
function relinkNativeRoom(room: MapRoom, record: RoomDefinitionRecord): void {
    const parts = new Set(record.document.composition.instances.map(part => part.id)),
        bindings = room.bindings?.parts;
    // 存档只带不同于默认值的绑定，缺的条目在物化时补；只有零件表换代（版本不同或绑定指向已经没有的零件）才重接。
    if (room.reference?.revision === record.reference.revision && (!bindings || Object.keys(bindings).every(id => parts.has(id)))) return;
    room.reference = structuredClone(record.reference);
    room.bindings = roomPartBindings(room.id, record, id => bindings?.[id]);
    const edits = room.overrides?.items;
    if (!edits) return;
    const retained = new Set(Object.values(room.bindings.parts));
    edits.changed = Object.fromEntries(Object.entries(edits.changed).filter(([id]) => retained.has(id)));
    edits.removed = edits.removed.filter(id => retained.has(id));
}

/** 一个会话里按引用打开工程的解析器。原版房间读当前目录，作者房间读文档自带的清单；定义按版本缓存。 */
export class RoomResolver {
    readonly sources: RoomSourceContext;
    /** 来源对这份文档的承诺：已展开的房间在这里，尚未展开的房间只有元数据（`factsFor`）。 */
    private archive: RoomLibraryArchive = emptyRoomArchive();
    get library(): RoomLibraryArchive {
        return this.archive;
    }
    // Only this resolver's structurally admitted, deeply immutable archives can skip adoption.
    // A borrowed object (even one frozen by its caller) must still cross the full boundary.
    private readonly snapshots = new WeakSet<RoomLibraryArchive>();
    private readonly facts = new Map<string, RoomFacts>();
    private readonly definitions = new Map<string, RoomDefinitionRecord>();
    private readonly pending = new Map<string, Promise<RoomDefinitionRecord>>();
    private readonly verified = new Set<string>();
    private readonly verifying = new Map<string, Promise<void>>();
    private readonly publishedNative = new Set<string>();
    private readonly sourceResources: Map<string, RoomSourceContext['resourceRecords'][number]>;
    private readonly resourceKeys = new Set<string>();
    expandedRooms = 0;
    expandedParts = 0;
    constructor(sources: RoomSourceContext) {
        this.sources = sources;
        // 部件清单里的原版模型就来自这一份目录：展开房间时要按引用取到它们，档案里因此在场。
        // 导入证据不授予新的公开访问权（`validateRoomArchiveShape`），所以这里按 unavailable 记。
        this.archive.resources = cloneForgeSnapshot(sources.resourceRecords.map(row => ({...row, access: 'unavailable' as const})));
        freezeForgeJson(this.archive);
        validateRoomArchiveShape(this.archive);
        this.publishArchive(this.archive);
        this.sourceResources = new Map(this.archive.resources.map(row => [roomIdentity(row.resource.reference), row]));
        for (const row of this.archive.resources) this.resourceKeys.add(roomIdentity(row.resource.reference));
    }
    /** Publishing never freezes mutable caller data. Admission isolates editable branches
     * and shares proven frozen JSON; later snapshots replace changed containers. */
    private publishArchive(archive: RoomLibraryArchive): void {
        this.archive = freezeForgeJson(archive);
        this.snapshots.add(this.archive);
    }
    /** 已经在手上的不可变定义（导入的自建房间、收窄过的闭包）按同一 revision 计入缓存。 */
    adopt(input: RoomLibraryArchive | undefined) {
        if (!input || (this.snapshots.has(input) && isImmutableForgeJson(input))) return;
        const archive = decodeRoomArchive(input);
        // First admission owns all room rows. Freeze their JSON-valid clones before the
        // structural checks to avoid repeatedly walking mutable metadata. The cache proves
        // only JSON validity: structure, references and source evidence are still checked.
        if (!this.definitions.size) {
            assertForgeJson(archive, 'room library');
            const stable = freezeForgeJson(cloneForgeSnapshot(archive));
            validateRoomArchiveShape(stable);
            this.appendRecords(stable.rooms, stable.resources, true);
            return;
        }
        validateRoomArchiveShape(archive);
        this.appendRecords(archive.rooms, archive.resources);
    }
    /** 按锁定版本保存定义。撤销历史仍可能引用旧版，因此换版时不改写已交给历史的档案。 */
    adoptRecord(record: RoomDefinitionRecord) {
        if (this.definitions.get(roomIdentity(record.reference)) === record && isImmutableForgeJson(record)) return;
        const input = {...emptyRoomArchive(), rooms: [record]};
        assertForgeJson(input, 'room library');
        const stable = freezeForgeJson(cloneForgeSnapshot(input));
        validateRoomArchiveShape(stable);
        this.appendRecords(stable.rooms, [], true);
    }
    /** Inputs have passed the structural boundary. Digest, dependency and publication checks
     * still run at their existing expand/export boundaries; immutability grants no trust.
     * clonedInputs is private admission provenance, never inferred from caller freezing. */
    private appendRecords(records: RoomDefinitionRecord[], resources: RoomLibraryArchive['resources'] = [], clonedInputs = false) {
        const added: RoomDefinitionRecord[] = [],
            incoming: RoomLibraryArchive['resources'] = [],
            aliases: RoomLibraryArchive['resources'] = [];
        const keys = new Set(this.resourceKeys),
            roomKeys = new Set(this.definitions.keys());
        for (const record of records) {
            const key = roomIdentity(record.reference);
            if (roomKeys.has(key)) continue;
            requireResource(!keys.has(key), 'Duplicate resource revision in archive');
            roomKeys.add(key);
            added.push(clonedInputs ? record : freezeForgeJson(cloneForgeSnapshot(record)));
            // Authored records keep their model locks; a locked native model still in the
            // current catalog brings that catalog's publication evidence under the same lock.
            for (const part of record.document.composition.instances) {
                const reference = part.resource,
                    key = roomIdentity(reference);
                if (keys.has(key)) continue;
                const current = this.sourceResources.get(key);
                if (!current || current.resource.source.kind !== 'native') continue;
                keys.add(key);
                const resource = structuredClone(current.resource);
                if (resource.source.kind === 'native') resource.source.contentSha256 = reference.revision;
                resource.reference = structuredClone(reference);
                aliases.push({...current, access: 'unavailable', resource});
            }
        }
        if (aliases.length) validateRoomArchiveShape({...emptyRoomArchive(), resources: aliases});
        const incomingKeys = new Set(this.resourceKeys);
        for (const row of [...aliases, ...resources]) {
            const key = roomIdentity(row.resource.reference);
            requireResource(!roomKeys.has(key), 'Duplicate resource revision in archive');
            if (incomingKeys.has(key)) continue;
            incomingKeys.add(key);
            incoming.push(clonedInputs && isImmutableForgeJson(row) ? row : freezeForgeJson(cloneForgeSnapshot(row)));
        }
        requireResource(this.archive.rooms.length + added.length <= 2048, 'Room archive has too many revisions');
        requireResource(this.archive.resources.length + incoming.length <= 16384, 'Invalid room archive');
        if (!added.length && !incoming.length) return;
        for (const row of added) {
            const key = roomIdentity(row.reference);
            this.definitions.set(key, row);
            this.facts.set(key, factsFromRecord(row));
        }
        for (const row of incoming) this.resourceKeys.add(roomIdentity(row.resource.reference));
        this.publishArchive({
            ...this.archive,
            rooms: added.length ? [...this.archive.rooms, ...added] : this.archive.rooms,
            resources: incoming.length ? [...this.archive.resources, ...incoming] : this.archive.resources
        });
    }
    /** A published content version can refresh its evidence. Keep saved snapshots
     * untouched; only this session's native cache receives the current source bytes. */
    private adoptPublishedNative(record: RoomDefinitionRecord) {
        const key = roomIdentity(record.reference);
        if (this.publishedNative.has(key)) return;
        if (!this.definitions.has(key)) this.adoptRecord(record);
        else {
            validateRoomArchiveShape({...emptyRoomArchive(), rooms: [record]});
            const stable = freezeForgeJson(cloneForgeSnapshot(record));
            this.definitions.set(key, stable);
            this.facts.set(key, factsFromRecord(stable));
            this.verified.delete(key);
            this.publishArchive({...this.archive, rooms: this.archive.rooms.map(row => (roomIdentity(row.reference) === key ? stable : row))});
        }
        this.publishedNative.add(key);
    }
    factsFor(reference: ResourceReference | undefined) {
        return reference ? this.facts.get(roomIdentity(reference)) : undefined;
    }
    definitionFor(reference: ResourceReference | undefined) {
        return reference ? this.definitions.get(roomIdentity(reference)) : undefined;
    }
    /** 打开文档：原版房间接到当前目录，作者房间的定义必须在文档自带的清单里；原存档不被改写。 */
    async open<T extends RoomDocument>(value: T): Promise<T> {
        const existing = value.roomLibrary;
        if (existing) this.adopt(existing);
        const runtime = cloneForgeSnapshot(value);
        const rooms = roomInstances(runtime);
        // 用到的原版房间先一起要：读取与解码在房间来源那边接着做，不等上一间核完再要下一间。下面仍按顺序核对与收进档案。
        for (const room of rooms) {
            const entry = room.reference?.id.startsWith('forge.native.room:')
                ? this.sources.templates.find(row => 'forge.native.room:' + row.id === room.reference!.id)
                : undefined;
            if (entry) void settled(this.sources.loadNative(entry));
        }
        for (const room of rooms) {
            if (!room.reference) throw Error('This document uses unsupported inline rooms. Its original file has not been changed.');
            if (room.reference.id.startsWith('forge.native.room:')) relinkNativeRoom(room, await this.reconcileNative(room.reference, room.name));
            else this.ownRecord(room.reference, room.name);
        }
        for (const room of rooms) {
            const facts = this.factsFor(room.reference);
            if (facts) attachFacts(room, facts);
        }
        runtime.roomLibrary = this.library;
        // 读档时已迁过的原样通过；没经过读档的旧工程在这里迁（map-coordinate-migration.ts）。
        await prepareCoordinateMigration(runtime);
        return migrateDocumentCoordinates(runtime);
    }
    /** 展开到部件：解码定义、校验内容摘要与来源证据，并把它的资源闭包并入同一份档案。 */
    async expand(reference: ResourceReference, instance?: MapRoom): Promise<RoomDefinitionRecord> {
        const record = await this.decode(reference, instance);
        if (instance && !instance.size) instance.size = [...record.document.size];
        return record;
    }
    /** 展开整份文档引用到的房间；导出、发布前校验与按模型计数都走这里。 */
    async expandDocument<T extends RoomDocument>(value: T): Promise<T> {
        for (const room of roomInstances(value))
            if (room.reference?.id.startsWith('forge.native.room:')) {
                const current = await this.reconcileNative(room.reference, room.name);
                requireResource(current.reference.revision === room.reference.revision, t('mapPublication.nativeExportBlocked', {name: room.name}));
            }
        for (const room of roomInstances(value)) {
            if (!room.reference) throw Error('Room instance has no locked reference: ' + room.id);
            await this.expand(room.reference, room);
        }
        return value;
    }
    /** 原版房间的当前定义进缓存；手上同一版本的定义要先过校验。 */
    private async reconcileNative(reference: ResourceReference, name: string): Promise<RoomDefinitionRecord> {
        const entry = this.sources.templates.find(row => 'forge.native.room:' + row.id === reference.id);
        requireResource(entry, t('mapPublication.nativeMissing', {name: name || reference.id}));
        const current = await this.sources.loadNative(entry),
            known = this.definitions.get(roomIdentity(current.reference));
        if (known) await this.verify(known);
        this.adoptPublishedNative(current);
        return current;
    }
    /** 作者房间只认文档自带的清单：取不回就点名，不去别的地方找。 */
    private ownRecord(reference: ResourceReference, name?: string): RoomDefinitionRecord {
        const key = roomIdentity(reference),
            record = this.definitions.get(key);
        requireResource(record, 'Room revision is not available: ' + key + (name ? ' (' + name + ')' : ''));
        return record;
    }
    /** 部件解码：核对尚未校验的记录。 */
    private decode(reference: ResourceReference, instance?: MapRoom): Promise<RoomDefinitionRecord> {
        const key = roomIdentity(reference),
            known = this.definitions.get(key);
        if (known) return this.verify(known);
        const pending = this.pending.get(key);
        if (pending) return pending;
        const work = (async () => {
            const record = await this.read(reference, instance);
            await this.verify(record);
            return record;
        })().then(
            record => {
                this.pending.delete(key);
                this.adoptRecord(record);
                this.expandedRooms++;
                this.expandedParts += record.document.composition.instances.length;
                return record;
            },
            error => {
                this.pending.delete(key);
                throw error;
            }
        );
        this.pending.set(key, work);
        return work;
    }
    /** 内容摘要与锁定 revision 的核对：只在那间房第一次展开时做一次，同一 revision 不重复算。
     *  打开工程不算摘要——已经在手上的定义（导入的、收窄过的闭包）也一样，展开时才证明它没被改过。 */
    private verify(record: RoomDefinitionRecord): Promise<RoomDefinitionRecord> {
        const key = roomIdentity(record.reference);
        if (this.verified.has(key)) return Promise.resolve(record);
        const pending = this.verifying.get(key);
        if (pending) return pending.then(() => record);
        const work = verifyRoomRecord(record).then(
            () => {
                this.verifying.delete(key);
                this.verified.add(key);
            },
            error => {
                this.verifying.delete(key);
                throw error;
            }
        );
        this.verifying.set(key, work);
        return work.then(() => record);
    }
    private async read(reference: ResourceReference, instance?: MapRoom): Promise<RoomDefinitionRecord> {
        if (!reference.id.startsWith('forge.native.room:')) return this.ownRecord(reference, instance?.name);
        const entry = this.sources.templates.find(row => row.id === reference.id.slice('forge.native.room:'.length));
        requireResource(entry, 'Room revision is not available: ' + roomIdentity(reference) + (instance?.name ? ' (' + instance.name + ')' : ''));
        const record = await this.sources.loadNative(entry);
        requireResource(record.reference.revision === reference.revision, t('mapPublication.nativeExportBlocked', {name: instance?.name ?? entry.name}));
        return record;
    }
}
function factsFromRecord(record: RoomDefinitionRecord): RoomFacts {
    const document = record.document,
        native = document.native;
    return {
        ...(document.build ? {build: structuredClone(document.build)} : {}),
        name: document.name,
        size: [...document.size],
        parts: document.composition.instances.length,
        connectors: structuredClone(document.connectors),
        ...(roomRecordPrefab(record) ? {sourcePrefab: roomRecordPrefab(record)} : {}),
        ...(native?.sourceArea ? {sourceArea: structuredClone(native.sourceArea)} : {})
    };
}
