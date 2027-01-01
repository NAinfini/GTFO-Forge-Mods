import {prepareCoordinateMigration} from '../../forge/map/map-coordinate-migration.ts';
import {parseRundown, serializeRundown} from '../../forge/map/map-rundown.ts';
import {t} from '../i18n/i18n.ts';
import {databaseFailure, transactionDone, workConflict, type StoreReads} from '../../forge/storage/database.ts';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {mapEditorFirstScreenDataResources} from '../../forge/lib/data-resource-paths.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {EXPORT_SNAPSHOT_STORE, openRundownDatabase, PARTS_STORE, PROJECT_ID, RUNDOWN_STORE, storedRundownRecord} from './rundown-heads.ts';
import {joinStoredRow, rundownPartRange, storedRundownHead, type PartReads, type StoredRundownHead} from './rundown-parts.ts';
import {splitAgainst} from './text-parts.ts';
import {settled, abortTransaction} from '../../forge/storage/transaction-settle.ts';
import {storedRowProblem} from '../../forge/storage/stored-row.ts';
import {logicalBytes} from './local-records.ts';
import type {RundownLibrary} from '../host-ports.ts';

/** The size a head records: written in the same transaction as its parts, so the library is measured from heads alone. */
const textBytes = (texts: readonly string[]) => texts.reduce((total, text) => total + logicalBytes(text), 0);
/** What a head records for the library card, written with its parts: the list reads heads alone (the workshop's work files keep the same). */
export const cardFields = (rundown: MapRundown): Pick<StoredRundownHead, 'levels' | 'community' | 'menuSlot'> => ({
    levels: rundown.expeditions.length,
    ...(rundown.community ? {community: rundown.community} : {}),
    ...((rundown.packageSettings?.menuMode ?? 'slot') === 'slot' && rundown.packageSettings?.menuSlot !== undefined
        ? {menuSlot: rundown.packageSettings.menuSlot}
        : {})
});
/** A head that carries its card fields; a head saved before they were kept, or any other row, is null. */
function headCard(value: unknown) {
    const head = storedRundownHead(value);
    return head && PROJECT_ID.test(head.id) && isRecord(value) && Number.isInteger(value.levels)
        ? {head, levels: value.levels as number, community: value.community as MapRundown['community'], menuSlot: value.menuSlot as number | undefined}
        : null;
}

function fail(message: string | undefined, cause?: unknown) {
    return new Error(message, cause ? {cause} : undefined);
}

function validProjectId(id: string) {
    if (typeof id !== 'string' || !PROJECT_ID.test(id)) throw new TypeError('Project id must be a stable 1–64 character identifier');
}

export function unreadableRecord(id: string, cause: unknown, parserDetail = false): Error {
    console.error(`Stored Rundown ${id} cannot be opened:`, cause);
    // Parser refusals already carry localized author context. Do not expose a stack,
    // JSON syntax excerpts or arbitrary thrown objects, and keep corrupt envelopes generic.
    const detail = parserDetail && cause instanceof Error && !(cause instanceof SyntaxError) ? cause.message.trim().slice(0, 1024) : '';
    const heading = t('map.damagedRundownUnreadable');
    return fail(detail ? heading + '\n' + detail : heading, cause);
}

const rundownRowProblem = (value: unknown) =>
    storedRowProblem(value, {id: 'string', name: 'string', updatedAt: 'number', json: 'string'}) ??
    (isRecord(value) && typeof value.id === 'string' && !PROJECT_ID.test(value.id)
        ? t('site.worksRowInvalid', {field: t('site.worksRowField.id')})
        : t('authoringMessages.englisherrors.storageCorrupt'));

function recordText(value: unknown, id: string): string {
    const record = storedRundownRecord(value);
    if (!record || record.id !== id) {
        const cause = Error(t('authoringMessages.englisherrors.storageCorrupt'));
        console.error(`Stored Rundown ${id} cannot be opened:`, cause);
        throw fail(t('map.damagedRundownUnreadable') + '\n' + rundownRowProblem(value), cause);
    }
    return record.json;
}
function readRecord(value: unknown, id: string): MapRundown {
    const json = recordText(value, id);
    try {
        return parseRundown(json);
    } catch (error) {
        throw unreadableRecord(id, error, true);
    }
}

/** Opaque rows must compare without JSON.stringify's lossy coercions. Reject data
 * outside the plain finite-value tree domain, including aliases and sparse arrays.
 * Array metadata is compared too; a changed property must never authorize deletion. */
function sameOpaqueRecord(left: unknown, right: unknown): boolean {
    const leftSeen = new Set<object>(),
        rightSeen = new Set<object>();
    function equal(a: unknown, b: unknown, depth: number): boolean {
        if (a === null || typeof a === 'string' || typeof a === 'boolean') return Object.is(a, b);
        if (typeof a === 'number') return Number.isFinite(a) && isFiniteNumber(b) && Object.is(a, b);
        if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null || depth >= 64) return false;
        if (leftSeen.has(a) || rightSeen.has(b)) return false;
        leftSeen.add(a);
        rightSeen.add(b);
        const array = Array.isArray(a);
        if (array !== Array.isArray(b)) return false;
        for (const value of [a, b]) {
            const prototype = Object.getPrototypeOf(value);
            if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) return false;
        }
        const aKeys = Reflect.ownKeys(a),
            bKeys = Reflect.ownKeys(b);
        if (aKeys.length !== bKeys.length) return false;
        const aProperties = Object.getOwnPropertyDescriptors(a),
            bProperties = Object.getOwnPropertyDescriptors(b);
        if (array) {
            const length = aProperties.length?.value;
            if (length !== bProperties.length?.value || length > aKeys.length - 1) return false;
            for (let index = 0; index < length; index++)
                if (!Object.hasOwn(aProperties, String(index)) || !Object.hasOwn(bProperties, String(index))) return false;
        }
        for (const key of aKeys) {
            if (typeof key !== 'string' || !Object.hasOwn(bProperties, key)) return false;
            if (array && key === 'length') continue;
            const x = aProperties[key],
                y = bProperties[key];
            if (!x.enumerable || !y.enumerable || !('value' in x) || !('value' in y) || !equal(x.value, y.value, depth + 1)) return false;
        }
        return true;
    }
    try {
        return equal(left, right, 0);
    } catch {
        return false;
    }
}

function uncomparableRecord(): Error & {code: string} {
    return Object.assign(fail(t('map.damagedRundownUnreadable')), {code: 'RUNDOWN_RAW_UNCOMPARABLE'});
}

/** The browser implementation of the Rundown work library (workStorage().rundowns); callers open it through the port. */
export async function openProjectStore(): Promise<RundownLibrary> {
    let closed = false;
    const database = await openRundownDatabase(() => {
        closed = true;
    });
    const observed = new Map<string, string | null>();
    // The parts last read or written for a Rundown, valid while its head still has the version they came with:
    // a save writes only the parts whose text differs from these.
    const known = new Map<string, {version: string; texts: string[]}>();
    // Rows saved before parts existed acquire a compact revision on their next write.
    const version = (value: unknown) => {
        const record = storedRundownRecord(value);
        return record ? (record.revision ?? record.json) : (storedRundownHead(value)?.revision ?? null);
    };
    const STORES = [RUNDOWN_STORE, PARTS_STORE, EXPORT_SNAPSHOT_STORE];
    const joinAll = (rows: unknown[], parts: PartReads) => Promise.all(rows.map(async row => (await joinStoredRow(row, parts)).row));

    const transact = async <T>(mode: IDBTransactionMode, operation: (store: StoreReads, parts: PartReads) => Promise<T>, context: string) => {
        if (closed) throw fail(t('documents.storeClosed'));
        const transaction = database.transaction(STORES, mode);
        const done = transactionDone(transaction, context);
        let result: T;
        try {
            result = await operation(transaction.objectStore(RUNDOWN_STORE), transaction.objectStore(PARTS_STORE));
        } catch (error) {
            // Preserve the request error, which identifies the failed operation.
            await settled(done);
            throw databaseFailure(context, error);
        }
        await done;
        return result;
    };

    /** Saves the Rundown's head and only the parts that differ from the ones this store last saw under the same head; `null` deletes it. */
    async function writeChecked(id: string, next: {head: StoredRundownHead; texts: string[]} | null) {
        if (closed) throw fail(t('documents.storeClosed'));
        const transaction = database.transaction(STORES, 'readwrite'),
            store = transaction.objectStore(RUNDOWN_STORE),
            parts = transaction.objectStore(PARTS_STORE);
        const done = transactionDone(transaction, 'Cannot save project');
        try {
            const current = await store.get(id),
                currentVersion = version(current);
            if (currentVersion !== (observed.get(id) ?? null)) {
                transaction.abort();
                throw workConflict(t('mapStorage.thisRundownWasChangedOrDeletedInAnotherTabYourDr'));
            }
            if (typeof store.put !== 'function' || typeof store.delete !== 'function') throw fail('Project store is read-only');
            const writes: Promise<unknown>[] = [];
            if (next) {
                const seen = known.get(id),
                    before = seen && seen.version === currentVersion ? seen.texts : null;
                next.texts.forEach((text, index) => {
                    if (before?.[index] !== text) writes.push(parts.put(text, [id, index]));
                });
                if (!before || before.length > next.texts.length) writes.push(parts.delete(rundownPartRange(id, next.texts.length)));
                writes.push(store.put(next.head));
            } else writes.push(store.delete(id), parts.delete(rundownPartRange(id)), transaction.objectStore(EXPORT_SNAPSHOT_STORE).delete(id));
            await Promise.all(writes);
            await done;
        } catch (error) {
            await settled(done);
            throw error;
        }
        observed.set(id, next?.head.revision ?? null);
        if (next) known.set(id, {version: next.head.revision, texts: next.texts});
        else known.delete(id);
    }

    const readRow = (id: string) => {
        validProjectId(id);
        return transact('readonly', async (store, parts) => joinStoredRow(await store.get(id), parts), `Cannot read project "${id}"`);
    };
    const observe = (id: string, record: unknown, texts: string[] | undefined) => {
        const current = version(record);
        observed.set(id, current);
        if (texts && current !== null) known.set(id, {version: current, texts});
        else known.delete(id);
    };
    const projects = {
        snapshotRows: () => transact('readonly', async (store, parts) => joinAll(await store.getAll(), parts), 'Cannot back up stored Rundowns'),
        /** Adds one restored Rundown as a new work: the backup's stored text as `parseRundown` read it (the restore validates
         *  every final document before its first write and hands over that reading instead of the text read again here). */
        async restore(rundown: MapRundown) {
            await preloadDataResources(mapEditorFirstScreenDataResources);
            if (closed) throw fail(t('documents.storeClosed'));
            const transaction = database.transaction(STORES, 'readwrite'),
                done = transactionDone(transaction, 'Cannot restore projects'),
                store = transaction.objectStore(RUNDOWN_STORE),
                parts = transaction.objectStore(PARTS_STORE);
            try {
                const id = 'rundown-' + crypto.randomUUID(),
                    texts = splitAgainst(serializeRundown(rundown), null);
                await Promise.all([
                    ...texts.map((text, index) => parts.put(text, [id, index])),
                    store.add({
                        id,
                        name: rundown.name,
                        updatedAt: Date.now(),
                        revision: crypto.randomUUID(),
                        parts: texts.length,
                        bytes: textBytes(texts),
                        ...cardFields(rundown)
                    } satisfies StoredRundownHead)
                ]);
                await done;
                return id;
            } catch (error) {
                abortTransaction(transaction);
                await settled(done);
                throw error;
            }
        },
        async list() {
            // 头里带着卡片字段的只读头；之前存下的头和单行旧存档拼回正文再取。
            const records = await transact(
                'readonly',
                async (store, parts) => Promise.all((await store.getAll()).map(async row => (headCard(row) ? row : (await joinStoredRow(row, parts)).row))),
                'Cannot list projects'
            );
            const metadata = records.map(record => {
                const card = headCard(record);
                if (card) {
                    if (!observed.has(card.head.id)) observed.set(card.head.id, card.head.revision);
                    return {
                        id: card.head.id,
                        name: card.head.name,
                        updatedAt: card.head.updatedAt,
                        community: card.community,
                        levels: card.levels,
                        menuSlot: card.menuSlot,
                        bytes: card.head.bytes ?? logicalBytes(record)
                    };
                }
                const checked = storedRundownRecord(record);
                if (!checked || !PROJECT_ID.test(checked.id)) {
                    console.error('Invalid stored Rundown record:', record);
                    return {
                        id: isRecord(record) && typeof record.id === 'string' ? record.id : 'unknown',
                        name: isRecord(record) && typeof record.name === 'string' && record.name.trim() ? record.name : t('map.unreadableRundownName'),
                        updatedAt: isRecord(record) && isFiniteNumber(record.updatedAt) ? record.updatedAt : 0,
                        bytes: logicalBytes(record),
                        error: t('map.damagedRundownUnreadable') + '\n' + rundownRowProblem(record)
                    };
                }
                // Refreshing the list must not bless a concurrent overwrite of an open draft.
                if (!observed.has(checked.id)) observed.set(checked.id, version(checked));
                // 列表只投影卡片元数据；打开作品时才解析房间、行为与原生字段。
                try {
                    const value: unknown = JSON.parse(checked.json);
                    if (!isRecord(value) || value.format !== 'infini-gtfo-rundown' || !Array.isArray(value.expeditions))
                        throw Error(t('authoringMessages.englisherrors.rundownInvalid'));
                    const community = value.community;
                    if (
                        community !== undefined &&
                        (!isRecord(community) ||
                            Object.keys(community).some(key => !['publicationId', 'shared'].includes(key)) ||
                            (community.publicationId !== undefined && (typeof community.publicationId !== 'string' || community.publicationId.length > 128)) ||
                            (community.shared !== undefined && community.shared !== true))
                    )
                        throw Error(t('authoringMessages.englisherrors.rundownInvalid'));
                    // 主菜单位置只给「找空位置」看别的作品占了哪一格；读不出来就当没占，不拦列表。
                    const settings = isRecord(value.packageSettings) ? value.packageSettings : {};
                    const menuSlot = (settings.menuMode ?? 'slot') === 'slot' && Number.isInteger(settings.menuSlot) ? Number(settings.menuSlot) : undefined;
                    return {
                        id: checked.id,
                        name: checked.name,
                        updatedAt: checked.updatedAt,
                        community: community as MapRundown['community'],
                        levels: value.expeditions.length,
                        bytes: logicalBytes(record),
                        ...(menuSlot === undefined ? {} : {menuSlot})
                    };
                } catch (error) {
                    return {
                        id: checked.id,
                        name: checked.name,
                        updatedAt: checked.updatedAt,
                        bytes: logicalBytes(record),
                        error: unreadableRecord(checked.id, error, true).message
                    };
                }
            });
            return metadata.sort((left, right) => right.updatedAt - left.updatedAt || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
        },

        async get(id: string) {
            const {row: record, texts} = await readRow(id);
            if (record !== undefined)
                await Promise.all([preloadDataResources(mapEditorFirstScreenDataResources), prepareCoordinateMigration(recordText(record, id))]);
            // 记录里只有房间引用；定义由调用方按引用解析（`verifyMapRoomLibrary`）。
            const value = record === undefined ? null : readRecord(record, id);
            observe(id, record, texts);
            return value;
        },
        /** 存着的字节，不读不核（`LocalDocuments.text`）；与 `get` 一样记下所读的版本，作下一次保存的比较基准。 */
        async text(id: string) {
            const {row: record, texts} = await readRow(id);
            const json = record === undefined ? null : recordText(record, id);
            observe(id, record, texts);
            return json;
        },
        /** Preserve an unreadable row byte-for-byte when moving it to the recycle bin. */
        async getUnreadableRecord(id: string) {
            if (typeof id !== 'string' || !id) throw fail(t('map.damagedRundownUnreadable'));
            const {row} = await transact('readonly', async (store, parts) => joinStoredRow(await store.get(id), parts), 'Cannot read stored Rundown');
            return row === undefined ? null : row;
        },
        /** The opaque delete checks the entire row, including damaged metadata, before removing it. */
        async removeUnreadableRecord(id: string, expected: unknown, signal?: AbortSignal) {
            if (typeof id !== 'string' || !id) throw fail(t('map.damagedRundownUnreadable'));
            if (closed) throw fail(t('documents.storeClosed'));
            const cancellation = () => signal?.reason ?? new DOMException('Operation aborted', 'AbortError');
            if (signal?.aborted) throw cancellation();
            const transaction = database.transaction(STORES, 'readwrite'),
                store = transaction.objectStore(RUNDOWN_STORE),
                parts = transaction.objectStore(PARTS_STORE);
            const done = transactionDone(transaction, 'Cannot delete stored Rundown');
            // Abort must reach IndexedDB while get/delete/commit is pending, not just
            // be noticed after the next request resolves and the write may commit.
            void settled(done);
            const abort = () => {
                abortTransaction(transaction);
            };
            signal?.addEventListener('abort', abort, {once: true});
            try {
                if (signal?.aborted) throw cancellation();
                const {row: current} = await joinStoredRow(await store.get(id), parts);
                if (signal?.aborted) throw cancellation();
                if (current !== undefined && expected !== undefined && (!sameOpaqueRecord(current, current) || !sameOpaqueRecord(expected, expected)))
                    throw uncomparableRecord();
                if (!sameOpaqueRecord(current, expected)) {
                    throw workConflict(t('mapStorage.thisRundownWasChangedOrDeletedInAnotherTabYourDr'));
                }
                await Promise.all([store.delete(id), parts.delete(rundownPartRange(id)), transaction.objectStore(EXPORT_SNAPSHOT_STORE).delete(id)]);
                await done;
                observed.delete(id);
                known.delete(id);
            } catch (error) {
                abort();
                await settled(done);
                throw signal?.aborted ? cancellation() : error;
            } finally {
                signal?.removeEventListener('abort', abort);
            }
        },
        /** Reinstates opaque data from the recycle bin without parsing or migrating it. */
        async restoreUnreadableRecord(value: unknown, options: {mode?: 'strict-original'} = {}) {
            if (!isRecord(value) || typeof value.id !== 'string' || !value.id) throw fail(t('map.damagedRundownUnreadable'));
            if (closed) throw fail(t('documents.storeClosed'));
            const transaction = database.transaction(STORES, 'readwrite'),
                store = transaction.objectStore(RUNDOWN_STORE),
                parts = transaction.objectStore(PARTS_STORE);
            const done = transactionDone(transaction, 'Cannot restore stored Rundown');
            try {
                if (options.mode === 'strict-original') {
                    if (!sameOpaqueRecord(value, value)) throw uncomparableRecord();
                    const {row: current} = await joinStoredRow(await store.get(value.id), parts);
                    if (current === undefined) await store.add(value);
                    else if (!sameOpaqueRecord(current, current)) throw uncomparableRecord();
                    else if (!sameOpaqueRecord(current, value))
                        throw Object.assign(fail(t('mapStorage.thisRundownWasChangedOrDeletedInAnotherTabYourDr')), {code: 'RUNDOWN_RESTORE_CONFLICT'});
                    await done;
                    observed.set(value.id, version(value));
                    return value.id;
                }
                const id = (await store.get(value.id)) === undefined ? value.id : 'rundown-' + crypto.randomUUID();
                await store.add({...value, id});
                await done;
                observed.set(id, version({...value, id}));
                return id;
            } catch (error) {
                abortTransaction(transaction);
                await settled(done);
                throw error;
            }
        },

        /** `json` is the stored rundown's bytes as the document store serialized and re-parsed them for this save
         *  (`openDocumentStore` checks exactly these bytes before it writes); the record keeps them as they are. */
        async put(id: string, rundown: MapRundown, json: string) {
            validProjectId(id);
            const texts = splitAgainst(json, known.get(id)?.texts),
                head: StoredRundownHead = {
                    id,
                    name: rundown.name,
                    updatedAt: Date.now(),
                    revision: crypto.randomUUID(),
                    parts: texts.length,
                    bytes: textBytes(texts),
                    ...cardFields(rundown)
                };
            await writeChecked(id, {head, texts});
            return {id: head.id, name: head.name, updatedAt: head.updatedAt};
        },

        async remove(id: string) {
            validProjectId(id);
            await writeChecked(id, null);
        },

        /** 这份 Rundown 最近一次导出的快照（派生数据，不进作品文档）：每份只留一条，写入即替换。 */
        exportSnapshot: {
            async get(id: string): Promise<unknown> {
                if (closed) throw fail(t('documents.storeClosed'));
                return database.get(EXPORT_SNAPSHOT_STORE, id);
            },
            async put(id: string, snapshot: unknown): Promise<void> {
                validProjectId(id);
                if (closed) throw fail(t('documents.storeClosed'));
                await database.put(EXPORT_SNAPSHOT_STORE, snapshot, id);
            }
        },

        close() {
            if (closed) return;
            closed = true;
            database.close();
        }
    };
    // 读不出来的 Rundown（旧格式、行为读不了）按行原样进回收区再删除，不解析内容，也不去查它引用了什么。
    const rows = {
        async get(id: string) {
            const row = await projects.getUnreadableRecord(id);
            return row === null ? undefined : {row, name: isRecord(row) && typeof row.name === 'string' && row.name.trim() ? row.name : id};
        },
        remove: (id: string, row: unknown) => projects.removeUnreadableRecord(id, row),
        restore: (row: unknown) => projects.restoreUnreadableRecord(row)
    };
    return {...projects, rows};
}
