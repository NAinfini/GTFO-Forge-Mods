import {formatVersion} from '../forge-version.ts';
import {
    emptyRoomArchive,
    nativePartJson,
    readRoomArchiveValue,
    readStoredRoomRecord,
    readStoredRoomResource,
    readStoredRoomRows,
    roomCatalog,
    roomDraftCheck,
    roomIdentity,
    verifyRoomArchive,
    readRoomDocument,
    writeRoomDocument,
    writeRoomArchiveValue,
    writeRoomRecord,
    validateRoomDocument,
    makeRoomRecord,
    identityRoomTransform,
    type RoomDefinitionRecord,
    type RoomDocument,
    type RoomLibraryArchive,
    type StoreDocument
} from './room-library-model.ts';
import {portableRoomArchive} from './room-library-sources.ts';
import type {ResourceReference} from '../resource-contracts.ts';
import {requireResource, validateResourceReference} from '../resource-schema.ts';
import {canonicalResourceJson, assertForgeJson, errorMessage, freezeForgeJson, isRecord} from '../json.ts';
import {transactionDone, workConflict, type TableOpener} from '../storage/database.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {
    isRoomDraftHead,
    isRoomLibraryHead,
    newestRoomFirst,
    openRoomLibraryDatabase,
    readKeyedRows,
    roomLibraryEntries,
    storedRoomName,
    ROOM_DRAFT_STORES,
    ROOM_LIBRARY_STORES,
    type RoomDraftHead,
    type RoomLibraryEntry
} from './room-library-heads.ts';
import {discardKept, keepInRecycleBin, openRecycleBin, type RecycleBin} from '../storage/recycle-bin.ts';
import {reportWorkCaptureFailure, workCaptures} from '../storage/work-captures.ts';
import {settled, abortTransaction} from '../storage/transaction-settle.ts';

// 本机房间库（FORGE-FRAMEWORK §3.6、§4.5 W3）。房间内容按 id + revision 不可变存储；编辑中的房间只有一份
// 自动保存的草稿，原地覆盖，不产生版本。放进地图（`snapshot`）、发布与导出（`freeze`）才把草稿固定成一个
// 不可变版本。删除只摘掉这间房的入口并放进回收区；不再被任何东西用到的旧版本由 `prune` 清掉。
//
// 库按行读：一行版本、零件、入口或草稿读不出来（1.0 之前的旧格式不读也不转换，或者损坏），只有用到它的那间房
// 读不出来——它照样列在「我的房间」里、带着原因，只能删除；别的房间、档案与放进地图都不受影响。

/** 回收区一行：恢复放回的是删除那一刻拍下的最小自包含档案（自己的几何闭包），或读不出的房间那几行原样。 */
interface RoomTrashRow {
    trashId: string;
    id: string;
    name: string;
    deletedAt: number;
}
/** 「我的房间」与可用的版本档案，一次读出。 */
export interface RoomLibraryRead {
    entries: RoomLibraryEntry[];
    archive: RoomLibraryArchive;
}
export interface OpaqueRoomRow {
    table: 'rooms' | 'resources' | 'heads' | 'draftHeads' | 'drafts';
    key: string;
    value: unknown;
}
export interface RoomLibraryStore {
    /** Old/unreadable rows outside the current archive, never converted to room documents. */
    backupRows(): Promise<OpaqueRoomRow[]>;
    storedRow(table: OpaqueRoomRow['table'], key: string): Promise<unknown>;
    restoreRows(rows: readonly OpaqueRoomRow[]): Promise<void>;
    /** 只读入口元数据；不展开房间、固定草稿或加载资源。 */
    heads(): Promise<RoomLibraryEntry[]>;
    /** 只固定并读取所选房间的版本与资源闭包。 */
    snapshotOne(id: string): Promise<RoomLibraryArchive>;
    /** 「我的房间」：每个房间 id 一行，含只有草稿、还没固定过的房间；读不出来的带着 `unreadable`。 */
    list(): Promise<RoomLibraryEntry[]>;
    /** 「我的房间」连同 `archive()`，同一次读出。 */
    read(): Promise<RoomLibraryRead>;
    /** 放进地图时读的全部房间：先把每份读得出的草稿固定成版本，读到的就是作者现在看到的样子。 */
    snapshot(): Promise<RoomLibraryArchive>;
    /** 已固定、读得出的全部版本，草稿原样不动；入口只有读得出的房间。 */
    archive(): Promise<RoomLibraryArchive>;
    /** 这间房要用的来源链与零件闭包；只按锁定 identity 读行，不扫描整库。返回的来源记录已经完整验证并冻结。 */
    archiveFor(document: RoomDocument): Promise<RoomLibraryArchive>;
    get(reference: ResourceReference): Promise<RoomDefinitionRecord>;
    /** 同 `get`，但这个版本不在库里时返回 undefined；读不出来的损坏行仍然抛出。 */
    find(reference: ResourceReference): Promise<RoomDefinitionRecord | undefined>;
    /** 这间房现在的样子：有草稿读草稿，没有就读最近固定的版本。 */
    open(id: string): Promise<RoomDocument>;
    /** 这间房在库里现在的草稿时间与固定版本：打开时记下，写草稿时用来核对没有别处改过。 */
    draftState(id: string): Promise<RoomDraftState>;
    /** 自动保存：覆盖这间房唯一的草稿，返回新草稿的时间。给了 `expected`（这个页面上次读到或写下的样子）时，库里的草稿或
     *  固定版本已经被别的标签页或地图改过就不写，抛出「已在别处改过」。 */
    writeDraft(document: RoomDocument, expected?: RoomDraftBase): Promise<number>;
    /** 把草稿固定成不可变版本并返回它；没有草稿就是最近固定的那一版。 */
    freeze(id: string): Promise<RoomDefinitionRecord>;
    /** 复制成自己的房间：来源档案按不可变语义入库（不建入口），副本只存成草稿。 */
    adopt(source: RoomLibraryArchive, copy: RoomDocument): Promise<void>;
    /** 删除：先固定草稿，把这间房的最小档案写进回收区，再摘掉它的入口与草稿。读不出来的房间不读不固定，
     *  它的入口、草稿元数据与草稿三行原样进回收区再删。返回回收区那一行的 id。 */
    remove(id: string): Promise<string>;
    /** 版本清理：保留全部入口与草稿、它们的来源链、`keep`（本机 Rundown 的房间引用）与回收区内容，其余版本与
     *  不再被引用的零件资源删掉。返回删掉的行数；清理期间库被别处改过就什么都不删，返回 0。 */
    prune(keep: readonly ResourceReference[]): Promise<number>;
    import(archive: RoomLibraryArchive): Promise<void>;
    listTrash(): Promise<RoomTrashRow[]>;
    /** 按不可变写入语义把档案放回库里，重新建一个入口；读不出的房间那几行原样放回，放回后仍然读不出来。 */
    restoreTrash(trashId: string): Promise<void>;
    /** 永久清除回收区里的一行；不可撤销，由调用方的界面再问一遍。 */
    purgeTrash(trashId: string): Promise<void>;
    close(): void;
}
/** 库里一间房的草稿时间（没有草稿是 null）与固定版本（没固定过是 null）。 */
export interface RoomDraftState {
    updatedAt: number | null;
    revision: string | null;
}
/** 一个编辑页面知道的库里那一份：它写下或读到的草稿时间，和那份内容的版本。 */
export interface RoomDraftBase {
    updatedAt: number | null;
    revision: string;
}
/** 库里还是这个页面知道的那一份：有草稿就比草稿时间；草稿已经固定掉（本页或别处固定）就比固定下来的内容是不是本页的内容。 */
export const roomDraftCurrent = (base: RoomDraftBase, state: RoomDraftState) =>
    state.updatedAt !== null ? state.updatedAt === base.updatedAt : state.revision === base.revision;
const isStoredDocument = (value: unknown): value is StoreDocument => isRecord(value) && isRecord(value.composition) && Array.isArray(value.composition.lookup);
/** 作品库里写给作者的原因：校验器自己写成中文的原样给，开发用的英文报错换成一句说得清的话。 */
const readableFailure = (error: unknown) => {
    const message = errorMessage(error);
    return /[㐀-鿿]/.test(message) ? message : t('roomEditorPage.unreadableContent');
};
const readable = (read: (value: unknown) => unknown, value: unknown) => {
    try {
        read(value);
        return true;
    } catch {
        return false;
    }
};

/** 一间房自己的三行：入口、草稿元数据、草稿。读不出来的房间删除与恢复都按这三行原样走。 */
const WORK_STORES = ['heads', 'draftHeads', 'drafts'] as const;
type WorkRows = Partial<Record<(typeof WORK_STORES)[number], unknown>>;
/** 回收区里一间读不出来的房间：它那几行原样（键是房间 id），恢复时原样放回，不读、不转换。 */
const STORED_ROWS_PAYLOAD = 'unreadableStoredRow';
const trashedRows = (payload: unknown): WorkRows | null =>
    isRecord(payload) && Object.hasOwn(payload, STORED_ROWS_PAYLOAD) && isRecord(payload[STORED_ROWS_PAYLOAD])
        ? (payload[STORED_ROWS_PAYLOAD] as WorkRows)
        : null;

/** 一次读库：「我的房间」（含读不出的）、读得出的档案，以及版本与零件两张表的全部键（清理要连读不出的行一起看）。 */
interface LibraryState extends RoomLibraryRead {
    unreadable: ReadonlyMap<string, unknown>;
    keys: {rooms: string[]; resources: string[]};
}

/** Atomic immutable revisions plus a compare-and-swap head; other tabs cannot overwrite an open draft. */
export async function openRoomLibraryStore(open: TableOpener = openRoomLibraryDatabase): Promise<RoomLibraryStore> {
    let closed = false;
    const database = await open(() => {
        closed = true;
    });
    const assertOpen = () => requireResource(!closed, 'Room library is closed');
    // 回收区是独立的一个库，惰性打开：不删除、不恢复、不清理就不用碰它。
    let binPromise: Promise<RecycleBin> | null = null;
    const bin = () => (binPromise ??= openRecycleBin());
    const close = () => {
        closed = true;
        database.close();
        if (binPromise)
            void binPromise.then(
                opened => opened.close(),
                () => {}
            );
    };
    async function readAll(storeNames: string[]): Promise<unknown[][]> {
        assertOpen();
        const transaction = database.transaction(storeNames, 'readonly'),
            done = transactionDone(transaction, 'Room storage');
        try {
            const rows = await Promise.all(storeNames.map(name => transaction.objectStore(name).getAll()));
            await done;
            return rows;
        } catch (error) {
            await settled(done);
            throw error;
        }
    }
    async function readKeys(storeName: string, keys: string[]): Promise<unknown[]> {
        assertOpen();
        const transaction = database.transaction(storeName, 'readonly'),
            done = transactionDone(transaction, 'Room storage');
        try {
            const rows = await Promise.all(keys.map(key => transaction.store.get(key)));
            await done;
            return rows;
        } catch (error) {
            await settled(done);
            throw error;
        }
    }
    async function readDefinitionKeys(keys: string[]): Promise<[unknown, unknown][]> {
        assertOpen();
        const transaction = database.transaction(['rooms', 'resources'], 'readonly'),
            done = transactionDone(transaction, 'Room storage');
        try {
            const rooms = transaction.objectStore('rooms'),
                resources = transaction.objectStore('resources');
            const rows = await Promise.all(keys.map(key => Promise.all([rooms.get(key), resources.get(key)]) as Promise<[unknown, unknown]>));
            await done;
            return rows;
        } catch (error) {
            await settled(done);
            throw error;
        }
    }
    /** 房间记录以存档写法落盘（部件按行、标签按需）；读回时过同一个记录编解码。 */
    async function write(archive: RoomLibraryArchive, target?: {reference: ResourceReference; expected: string | null}): Promise<void> {
        await verifyRoomArchive(archive);
        assertOpen();
        if (target) {
            validateResourceReference(target.reference);
            requireResource(
                archive.rooms.some(row => roomIdentity(row.reference) === roomIdentity(target.reference) && row.resource.source.kind === 'author'),
                'Save requires an authored room in the archive'
            );
        }
        const transaction = database.transaction(ROOM_LIBRARY_STORES, 'readwrite'),
            done = transactionDone(transaction, 'Room storage');
        try {
            // 不可变 revision：同一个键只写入一次，内容不同的重放直接失败。读不出来的同键旧行保留原样，
            // 普通导入没有覆盖或修复它的权限。
            const rooms = transaction.objectStore('rooms');
            for (const row of archive.rooms) {
                const key = roomIdentity(row.reference),
                    value = writeRoomRecord(row),
                    existing = await rooms.get(key);
                if (existing === undefined) {
                    await rooms.add(value, key);
                    continue;
                }
                requireResource(
                    readable(readStoredRoomRecord, existing),
                    'Room import conflicts with unreadable local data; the local copy was left unchanged'
                );
                const sameNative = existing.resource.source.kind === 'native' && value.resource.source.kind === 'native';
                requireResource(
                    sameNative || canonicalResourceJson(existing) === canonicalResourceJson(value),
                    'Immutable room revision already has different content: ' + key
                );
            }
            // 原生零件的出处由可信目录在使用时给出，已有行只比对出处以外的内容（`nativePartJson`）。
            const parts = transaction.objectStore('resources');
            for (const row of archive.resources) {
                const key = roomIdentity(row.resource.reference),
                    existing = await parts.get(key);
                if (existing === undefined) await parts.add(row, key);
                else {
                    requireResource(
                        readable(readStoredRoomResource, existing),
                        'Room import conflicts with unreadable local data; the local copy was left unchanged'
                    );
                    requireResource(
                        nativePartJson(existing.resource) === nativePartJson(row.resource),
                        'Immutable room revision already has different content: ' + key
                    );
                }
            }
            const heads = transaction.objectStore('heads');
            const desired = new Map(archive.heads.map(reference => [reference.id, reference]));
            if (target) desired.set(target.reference.id, target.reference);
            for (const reference of desired.values()) {
                const row = archive.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
                requireResource(row, 'Room head points to a missing revision');
                const current = await heads.get(reference.id);
                if (target?.reference.id === row.reference.id && target.reference.revision === row.reference.revision) {
                    requireResource((current?.revision ?? null) === target.expected, t('documents.changedElsewhere'));
                    await heads.put({id: row.reference.id, name: row.document.name, revision: row.reference.revision, updatedAt: Date.now()}, row.reference.id);
                } else if (current === undefined)
                    await heads.put({id: row.reference.id, name: row.document.name, revision: row.reference.revision, updatedAt: Date.now()}, row.reference.id);
            }
            await done;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            throw error;
        }
    }
    async function readLibrary(): Promise<LibraryState> {
        assertOpen();
        const [rooms, resources, heads, draftHeads, drafts] = await readKeyedRows(database, ['rooms', 'resources', 'heads', 'draftHeads', 'drafts']);
        const stored = await readStoredRoomRows(rooms, resources);
        const revisions = new Map(stored.archive.rooms.map(row => [roomIdentity(row.reference), row])),
            documents = new Map(drafts),
            checkDraft = roomDraftCheck(stored.archive);
        const revision = (reference: ResourceReference) => {
            const identity = roomIdentity(reference),
                row = revisions.get(identity),
                failure = stored.unreadable.get(identity);
            requireResource(row, failure === undefined ? 'Room revision is missing: ' + identity : errorMessage(failure));
            return row;
        };
        // 一间房读不出来的原因只写在它自己这一行上：入口版本、草稿，凡是打开或固定它要用到的都要读得出。
        const entries = roomLibraryEntries(heads, draftHeads).map(entry => {
            if (entry.unreadable !== undefined) return entry;
            try {
                if (entry.revision !== null)
                    requireResource(
                        revision({id: entry.id, revision: entry.revision}).resource.source.kind === 'author',
                        'Room head points to a non-authored revision: ' + entry.id
                    );
                if (entry.draft) {
                    const value = documents.get(entry.id);
                    requireResource(isStoredDocument(value), t('site.worksRowMissing', {field: t('site.worksRowField.data')}));
                    const document = readRoomDocument(value);
                    validateRoomDocument(document);
                    requireResource(document.id === entry.id, t('site.worksRowInvalid', {field: t('site.worksRowField.id')}));
                    checkDraft(document);
                    return {...entry, sourcePublication: document.origin?.id};
                }
                return entry;
            } catch (error) {
                return {...entry, unreadable: readableFailure(error)};
            }
        });
        // 只有草稿内容、没有草稿元数据的一行也是一间房：读不出来，但要能删掉。
        const listed = new Set(entries.map(entry => entry.id));
        for (const [id, value] of drafts)
            if (!listed.has(id))
                entries.push({
                    id,
                    name: storedRoomName(value, id),
                    updatedAt: 0,
                    revision: null,
                    draft: true,
                    unreadable: t('site.worksRowMissing', {field: t('site.worksRowField.draftHead')})
                });
        entries.sort(newestRoomFirst);
        const archive = {
            ...stored.archive,
            heads: entries.flatMap(entry => (entry.unreadable === undefined && entry.revision !== null ? [{id: entry.id, revision: entry.revision}] : []))
        };
        return {entries, archive, unreadable: stored.unreadable, keys: {rooms: rooms.map(([key]) => key), resources: resources.map(([key]) => key)}};
    }
    const currentArchive = async () => (await readLibrary()).archive;
    async function backupRows(): Promise<OpaqueRoomRow[]> {
        const {entries, archive, unreadable: failures} = await readLibrary(),
            unreadable = new Set(entries.filter(row => row.unreadable !== undefined).map(row => row.id));
        const included = {
            rooms: new Set(archive.rooms.map(row => roomIdentity(row.reference))),
            resources: new Set(archive.resources.map(row => roomIdentity(row.resource.reference)))
        };
        const tables = ['rooms', 'resources', 'heads', 'draftHeads', 'drafts'] as const;
        const stored = await readKeyedRows(database, tables);
        return tables.flatMap((table, index) =>
            stored[index].flatMap(([key, value]) => {
                const opaque = table === 'rooms' || table === 'resources' ? !included[table].has(key) : unreadable.has(key);
                if (opaque && (table === 'rooms' || table === 'resources')) {
                    let current = false;
                    try {
                        if (table === 'rooms') readStoredRoomRecord(value);
                        else readStoredRoomResource(value);
                        current = true;
                    } catch {
                        /* 读不出才是要收进不透明行的旧数据 */
                    }
                    // Current resource integrity, identity and closure failures remain failures.
                    if (current) throw failures.get(key) ?? Error('Cannot back up an invalid current room resource: ' + key);
                }
                return opaque ? [{table, key, value}] : [];
            })
        );
    }
    async function restoreRows(rows: readonly OpaqueRoomRow[]): Promise<void> {
        assertOpen();
        const tables = ['rooms', 'resources', 'heads', 'draftHeads', 'drafts'];
        for (const row of rows) {
            requireResource(tables.includes(row.table) && typeof row.key === 'string' && !!row.key, 'Invalid opaque room row');
            assertForgeJson(row.value, 'opaque room row');
        }
        const transaction = database.transaction(tables, 'readwrite'),
            done = transactionDone(transaction, 'Room storage');
        try {
            for (const row of rows) {
                const table = transaction.objectStore(row.table),
                    current = await table.get(row.key);
                if (current === undefined) await table.add(row.value, row.key);
                else {
                    assertForgeJson(current, 'opaque room row');
                    requireResource(JSON.stringify(current) === JSON.stringify(row.value), 'Stored room recovery conflicts with a local row: ' + row.key);
                }
            }
            await done;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            throw error;
        }
    }
    async function selectedArchive(root: RoomDefinitionRecord, includeHead = false): Promise<RoomLibraryArchive> {
        const rooms = new Map([[roomIdentity(root.reference), root]]),
            resources = new Map<string, RoomLibraryArchive['resources'][number]>();
        const pending = new Map<string, ResourceReference>(),
            add = (reference: ResourceReference) => {
                const key = roomIdentity(reference);
                if (!rooms.has(key) && !resources.has(key)) pending.set(key, reference);
            };
        const include = (composition: RoomDefinitionRecord['document']['composition']) => composition.instances.forEach(part => add(part.resource));
        include(root.document.composition);
        while (pending.size) {
            const batch = [...pending];
            pending.clear();
            const storedRooms = await readKeys(
                    'rooms',
                    batch.map(([key]) => key)
                ),
                missing: typeof batch = [];
            for (let index = 0; index < batch.length; index++) {
                const [key] = batch[index],
                    value = storedRooms[index];
                if (value === undefined) {
                    missing.push(batch[index]);
                    continue;
                }
                const row = readStoredRoomRecord(value);
                requireResource(roomIdentity(row.reference) === key, 'Room revision is stored under another identity: ' + key);
                rooms.set(key, row);
                include(row.document.composition);
            }
            const storedResources = await readKeys(
                'resources',
                missing.map(([key]) => key)
            );
            for (let index = 0; index < missing.length; index++) {
                const [key] = missing[index],
                    value = storedResources[index];
                requireResource(value !== undefined, 'Room resource is missing: ' + key);
                const row = readStoredRoomResource(value);
                requireResource(roomIdentity(row.resource.reference) === key, 'Room resource is stored under another identity: ' + key);
                resources.set(key, row);
                if (row.resource.composition) include(row.resource.composition);
            }
        }
        const archive = {...emptyRoomArchive(), rooms: [...rooms.values()], resources: [...resources.values()], heads: includeHead ? [root.reference] : []};
        await verifyRoomArchive(archive);
        return archive;
    }
    async function head(id: string): Promise<ResourceReference | null> {
        const [value] = await readKeys('heads', [id]);
        if (value === undefined) return null;
        requireResource(isRoomLibraryHead(value), 'Corrupt room storage head');
        return {id: value.id, revision: value.revision};
    }
    async function draft(id: string): Promise<{head: RoomDraftHead; document: StoreDocument} | null> {
        assertOpen();
        const transaction = database.transaction(ROOM_DRAFT_STORES, 'readonly'),
            done = transactionDone(transaction, 'Room storage');
        let pair: [unknown, unknown];
        try {
            pair = await Promise.all([transaction.objectStore('draftHeads').get(id), transaction.objectStore('drafts').get(id)]);
            await done;
        } catch (error) {
            await settled(done);
            throw error;
        }
        const [meta, document] = pair;
        if (meta === undefined) return null;
        requireResource(isRoomDraftHead(meta) && isStoredDocument(document), 'Corrupt room draft: ' + id);
        return {head: meta, document};
    }
    /** 一间房自己的三行，原样；没有的那张表不出现。 */
    async function workRows(id: string): Promise<WorkRows> {
        assertOpen();
        const transaction = database.transaction([...WORK_STORES], 'readonly'),
            done = transactionDone(transaction, 'Room storage');
        let values: unknown[];
        try {
            values = await Promise.all(WORK_STORES.map(name => transaction.objectStore(name).get(id)));
            await done;
        } catch (error) {
            await settled(done);
            throw error;
        }
        const rows: WorkRows = {};
        WORK_STORES.forEach((name, index) => {
            if (values[index] !== undefined) rows[name] = values[index];
        });
        return rows;
    }
    /** 固定之后把草稿去掉——只在它从读出以后没被改过时（别的标签页可能刚写了一份更新的）。 */
    async function dropDraft(id: string, updatedAt: number): Promise<void> {
        assertOpen();
        const transaction = database.transaction(ROOM_DRAFT_STORES, 'readwrite'),
            done = transactionDone(transaction, 'Room storage');
        try {
            const heads = transaction.objectStore('draftHeads'),
                current = await heads.get(id);
            if (isRoomDraftHead(current) && current.updatedAt === updatedAt) {
                await heads.delete(id);
                await transaction.objectStore('drafts').delete(id);
            }
            await done;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            throw error;
        }
    }
    /** 这个版本不在库里是 undefined；在库里却读不出来（损坏）照常抛出原因，不当作“不在”。 */
    async function find(reference: ResourceReference): Promise<RoomDefinitionRecord | undefined> {
        validateResourceReference(reference);
        const [row] = await readKeys('rooms', [roomIdentity(reference)]);
        return row === undefined ? undefined : readStoredRoomRecord(structuredClone(row));
    }
    async function get(reference: ResourceReference): Promise<RoomDefinitionRecord> {
        const record = await find(reference);
        requireResource(record !== undefined, 'Room revision is missing or corrupt: ' + roomIdentity(reference));
        return record;
    }
    async function archiveFor(document: RoomDocument): Promise<RoomLibraryArchive> {
        validateRoomDocument(document);
        const rooms: RoomDefinitionRecord[] = [],
            resources: RoomLibraryArchive['resources'][number][] = [],
            pending = new Set<string>(),
            seen = new Set<string>();
        const enqueue = (reference: ResourceReference) => {
            validateResourceReference(reference);
            const identity = roomIdentity(reference);
            if (!seen.has(identity)) {
                seen.add(identity);
                pending.add(identity);
            }
        };
        for (const part of document.composition.instances) enqueue(part.resource);
        while (pending.size) {
            const identities = [...pending];
            pending.clear();
            const rows = await readDefinitionKeys(identities);
            for (let index = 0; index < identities.length; index++) {
                const identity = identities[index]!,
                    [storedRoom, storedResource] = rows[index]!;
                requireResource(
                    storedRoom === undefined || storedResource === undefined,
                    'Room dependency is stored as both a room and a resource: ' + identity
                );
                requireResource(storedRoom !== undefined || storedResource !== undefined, 'Room dependency is missing: ' + identity);
                if (storedRoom !== undefined) {
                    const row = freezeForgeJson(readStoredRoomRecord(storedRoom));
                    requireResource(roomIdentity(row.reference) === identity, 'Room revision is stored under another identity: ' + identity);
                    rooms.push(row);
                    for (const part of row.document.composition.instances) enqueue(part.resource);
                } else {
                    const row = freezeForgeJson(readStoredRoomResource(storedResource));
                    requireResource(roomIdentity(row.resource.reference) === identity, 'Room resource is stored under another identity: ' + identity);
                    resources.push(row);
                    for (const part of row.resource.composition?.instances ?? []) enqueue(part.resource);
                }
            }
        }
        const archive: RoomLibraryArchive = {...emptyRoomArchive(), rooms, resources};
        await verifyRoomArchive(archive);
        return archive;
    }
    async function draftState(id: string): Promise<RoomDraftState> {
        const [pending, current] = await Promise.all([readKeys('draftHeads', [id]), head(id)]);
        return {updatedAt: isRoomDraftHead(pending[0]) ? pending[0].updatedAt : null, revision: current?.revision ?? null};
    }
    async function writeDraft(document: RoomDocument, expected?: RoomDraftBase): Promise<number> {
        validateRoomDocument(document);
        const stored = writeRoomDocument(document);
        assertOpen();
        const transaction = database.transaction(['heads', ...ROOM_DRAFT_STORES], 'readwrite'),
            done = transactionDone(transaction, 'Room storage');
        try {
            const heads = transaction.objectStore('draftHeads'),
                [previous, saved] = await Promise.all([heads.get(document.id), transaction.objectStore('heads').get(document.id)]);
            const state = {updatedAt: isRoomDraftHead(previous) ? previous.updatedAt : null, revision: isRoomLibraryHead(saved) ? saved.revision : null};
            if (expected && !roomDraftCurrent(expected, state)) throw workConflict();
            // 时间戳严格递增：固定草稿时按它判断「读出之后有没有被改过」，同一毫秒的两次保存不能撞在一起。
            const updatedAt = Math.max(Date.now(), state.updatedAt === null ? 0 : state.updatedAt + 1);
            const row: RoomDraftHead = {id: document.id, name: document.name, updatedAt};
            await heads.put(row, document.id);
            await transaction.objectStore('drafts').put(stored, document.id);
            await done;
            return updatedAt;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            throw error;
        }
    }
    async function freeze(id: string): Promise<RoomDefinitionRecord> {
        const [pending, current] = await Promise.all([draft(id), head(id)]);
        if (!pending) {
            requireResource(current, 'Room is missing: ' + id);
            return get(current);
        }
        const saved = await makeRoomRecord(readRoomDocument(pending.document));
        requireResource(saved.reference.id === id, 'Room draft identity mismatch: ' + id);
        if (current?.revision !== saved.reference.revision) {
            const all = await selectedArchive(saved);
            await write(all, {reference: saved.reference, expected: current?.revision ?? null});
        }
        await dropDraft(id, pending.head.updatedAt);
        return saved;
    }
    async function remove(id: string): Promise<string> {
        assertOpen();
        const entry = (await readLibrary()).entries.find(row => row.id === id);
        requireResource(entry, 'Room is missing: ' + id);
        if (entry.unreadable !== undefined) return removeStoredRows(id, entry.name);
        const record = await freeze(id),
            before = await currentArchive();
        // 先写回收区再删；回收区写不进去就抛出，不删。
        // 回收区存的是房间库的存储形（与房间表同一口径），恢复时经 readRoomArchiveValue 读回并校验。
        const payload = portableRoomArchive(before, [record.reference]);
        payload.heads = [structuredClone(record.reference)];
        const trashId = await keepInRecycleBin(bin, {kind: 'room', workId: id, name: record.document.name, payload: writeRoomArchiveValue(payload)});
        const transaction = database.transaction(['heads', ...ROOM_DRAFT_STORES], 'readwrite'),
            done = transactionDone(transaction, 'Room storage'),
            heads = transaction.objectStore('heads');
        try {
            const current = await heads.get(id);
            requireResource(current === undefined || isRoomLibraryHead(current), 'Corrupt room storage head');
            requireResource(current?.revision === record.reference.revision, t('documents.changedElsewhere'));
            await heads.delete(id);
            await transaction.objectStore('draftHeads').delete(id);
            await transaction.objectStore('drafts').delete(id);
            await done;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            await discardKept(await bin(), trashId);
            throw error;
        }
        return trashId;
    }
    /** 删除一间读不出来的房间：它那三行原样先进回收区，再按 id 删掉——只在它们仍是读出时那样时（别的标签页刚写过就是冲突，
     *  不删）。回收区写不进去就抛出，不删；删除失败撤回刚写的回收区行。 */
    async function removeStoredRows(id: string, name: string): Promise<string> {
        const rows = await workRows(id);
        requireResource(Object.keys(rows).length, 'Room is missing: ' + id);
        const trashId = await keepInRecycleBin(bin, {kind: 'room', workId: id, name, payload: {[STORED_ROWS_PAYLOAD]: rows}});
        const transaction = database.transaction([...WORK_STORES], 'readwrite'),
            done = transactionDone(transaction, 'Room storage');
        try {
            for (const store of WORK_STORES) {
                const table = transaction.objectStore(store),
                    current = await table.get(id);
                requireResource(JSON.stringify(current) === JSON.stringify(rows[store]), t('documents.changedElsewhere'));
                if (current !== undefined) await table.delete(id);
            }
            await done;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            await discardKept(await bin(), trashId);
            throw error;
        }
        return trashId;
    }
    /** 读不出来的房间那几行原样放回原来的 id；这个 id 上已经又有一间房时不覆盖它，报冲突。 */
    async function restoreStoredRows(id: string, rows: WorkRows): Promise<void> {
        assertOpen();
        const transaction = database.transaction([...WORK_STORES], 'readwrite'),
            done = transactionDone(transaction, 'Room storage');
        try {
            for (const store of WORK_STORES)
                requireResource(
                    (await transaction.objectStore(store).get(id)) === undefined,
                    'A room with this id is in the library again, so the deleted one cannot be restored over it: ' + id
                );
            for (const store of WORK_STORES) if (rows[store] !== undefined) await transaction.objectStore(store).put(rows[store], id);
            await done;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            throw error;
        }
    }
    async function prune(keep: readonly ResourceReference[]): Promise<number> {
        assertOpen();
        const [headValues, draftValues] = await readAll(['heads', 'draftHeads']),
            before = JSON.stringify([headValues, draftValues]);
        // 每间房的根：入口版本（草稿用到的零件另算）。入口或草稿元数据读不出来就不知道它要留哪些版本：这一次整个不清理，宁可多留也不误删。
        const roots: ResourceReference[] = [...keep];
        const rootsOf = (heads: readonly unknown[], drafts: readonly unknown[]) => {
            for (const value of heads) {
                if (!isRoomLibraryHead(value)) return false;
                roots.push({id: value.id, revision: value.revision});
            }
            for (const value of drafts) if (!isRoomDraftHead(value)) return false;
            return true;
        };
        if (!rootsOf(headValues, draftValues)) return 0;
        // 回收区里的房间恢复时会原样放回：它们的版本也留在库里。
        for (const row of await (await bin()).list('room')) {
            const stored = trashedRows(row.payload);
            if (stored) {
                if (!rootsOf(stored.heads === undefined ? [] : [stored.heads], stored.draftHeads === undefined ? [] : [stored.draftHeads])) return 0;
                continue;
            }
            try {
                roots.push(...readRoomArchiveValue(row.payload).rooms.map(room => room.reference));
            } catch {
                return 0;
            }
        }
        const {archive, unreadable, keys} = await readLibrary();
        const rooms = new Map(archive.rooms.map(row => [roomIdentity(row.reference), row])),
            kept = new Set<string>();
        for (const root of roots) {
            const identity = roomIdentity(root);
            // 用到的版本读不出来：不知道它还连着哪些零件，这一次整个不清理。
            if (unreadable.has(identity)) return 0;
            if (rooms.has(identity)) kept.add(identity);
        }
        // 保留下来的每间房连同它用到的零件资源：与导出同一个组成解析。读不出、用不到的版本与零件行一起清掉。
        const catalog = roomCatalog(archive),
            needed = new Set<string>();
        for (const identity of kept) {
            const closure = catalog.resolveResourceComposition({
                schemaVersion: formatVersion,
                domain: 'room',
                space: 'unity-left-handed-meters',
                instances: [{id: 'root', parent: null, resource: rooms.get(identity)!.reference, local: identityRoomTransform()}]
            });
            for (const row of closure.definitions) needed.add(roomIdentity(row.reference));
        }
        // 草稿还没固定成版本，它用到的零件也得留着；读不出来的草稿说不清用到什么，这一次整个不清理。
        for (const [, value] of (await readKeyedRows(database, ['drafts']))[0]) {
            try {
                for (const row of catalog.resolveResourceComposition(readRoomDocument(value as StoreDocument).composition).definitions)
                    needed.add(roomIdentity(row.reference));
            } catch {
                return 0;
            }
        }
        const roomKeys = keys.rooms.filter(key => !needed.has(key)),
            resourceKeys = keys.resources.filter(key => !needed.has(key));
        if (!roomKeys.length && !resourceKeys.length) return 0;
        const transaction = database.transaction([...ROOM_LIBRARY_STORES, 'draftHeads'], 'readwrite'),
            done = transactionDone(transaction, 'Room storage');
        try {
            const [nextHeads, nextDrafts] = await Promise.all([transaction.objectStore('heads').getAll(), transaction.objectStore('draftHeads').getAll()]);
            if (JSON.stringify([nextHeads, nextDrafts]) !== before) {
                transaction.abort();
                await settled(done);
                return 0;
            }
            for (const key of roomKeys) await transaction.objectStore('rooms').delete(key);
            for (const key of resourceKeys) await transaction.objectStore('resources').delete(key);
            await done;
        } catch (error) {
            abortTransaction(transaction);
            await settled(done);
            throw error;
        }
        return roomKeys.length + resourceKeys.length;
    }
    async function listTrash(): Promise<RoomTrashRow[]> {
        assertOpen();
        const rows = await (await bin()).list('room');
        return rows.map(row => ({trashId: row.trashId, id: row.workId, name: row.name, deletedAt: row.deletedAt}));
    }
    async function restoreTrash(trashId: string): Promise<void> {
        assertOpen();
        const row = await (await bin()).get(trashId);
        requireResource(row !== undefined && row.kind === 'room', 'Recycle bin entry not found');
        const stored = trashedRows(row.payload);
        if (stored) await restoreStoredRows(row.workId, stored);
        else await write(readRoomArchiveValue(row.payload));
        await (await bin()).remove(trashId);
    }
    async function purgeTrash(trashId: string): Promise<void> {
        assertOpen();
        const row = await (await bin()).get(trashId);
        if (row && row.kind !== 'room') return;
        await (await bin()).remove(trashId);
        // 卡片预览图跟着房间走：房间彻底没了（没有入口、没有草稿）才删。它只是展示数据，删不掉不拦住清除。
        if (row && !Object.keys(await workRows(row.workId)).length)
            try {
                await workCaptures.remove('room', row.workId);
            } catch (error) {
                reportWorkCaptureFailure('room', row.workId, error);
            }
    }
    return {
        backupRows,
        storedRow: async (table, key) => (await readKeys(table, [key]))[0],
        restoreRows,
        heads: async () => {
            const [heads, drafts] = await readKeyedRows(database, ['heads', 'draftHeads']);
            return roomLibraryEntries(heads, drafts);
        },
        snapshotOne: async id => selectedArchive(await freeze(id), true),
        list: async () => (await readLibrary()).entries,
        read: async () => {
            const {entries, archive} = await readLibrary();
            return {entries, archive};
        },
        snapshot: async () => {
            for (const entry of (await readLibrary()).entries) if (entry.draft && entry.unreadable === undefined) await freeze(entry.id);
            return currentArchive();
        },
        archive: currentArchive,
        archiveFor,
        get: reference => {
            assertOpen();
            return get(reference);
        },
        find: reference => {
            assertOpen();
            return find(reference);
        },
        open: async id => {
            const pending = await draft(id);
            if (pending) {
                const document = readRoomDocument(pending.document);
                validateRoomDocument(document);
                return document;
            }
            const current = await head(id);
            requireResource(current, 'Room is missing: ' + id);
            return (await get(current)).document;
        },
        draftState: id => {
            assertOpen();
            return draftState(id);
        },
        writeDraft,
        freeze,
        adopt: async (source, copy) => {
            validateRoomDocument(copy);
            await write({...source, heads: []});
            await writeDraft(copy);
        },
        remove,
        prune,
        import: archive => write(archive),
        listTrash,
        restoreTrash,
        purgeTrash,
        close
    };
}
