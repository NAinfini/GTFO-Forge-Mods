// Enemy editor drafts on this device: one IndexedDB table, one record per draft, behind the shared
// document coordinator (debounce, recovery journal, save state live in document-store.ts).
import {openDatabase, transactionDone, databaseFailure, workConflict, WORK_CONFLICT, type StoreReads, type TableOpener} from '../../forge/storage/database.ts';
import {workStorage} from '../host-ports.ts';
import type {LocalDocuments} from './document-store.ts';
import {isRecord} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import {sameContentProjectRecord} from './content-project-restore.ts';
import {settled, abortTransaction} from '../../forge/storage/transaction-settle.ts';
import {StoredRowError, storedRowProblem} from '../../forge/storage/stored-row.ts';

const ENEMY_DRAFT_DATABASE = 'gtfo-forge-enemy-drafts';
const VERSION = 1,
    STORE = 'drafts',
    CONTEXT = 'Enemy drafts';

export interface DraftFormat {
    format: string;
    version: string;
}
interface CreatedEnemyDraft {
    verify(): Promise<void>;
    remove(): Promise<void>;
}
interface PreparedEnemyDraft {
    find(): Promise<CreatedEnemyDraft | undefined>;
    add(): Promise<CreatedEnemyDraft>;
}
export interface EnemyDraftDocuments extends LocalDocuments {
    snapshotRows(): Promise<unknown[]>;
    restoreRaw(row: unknown): Promise<void>;
    add(id: string, draft: unknown): Promise<CreatedEnemyDraft>;
    prepareAdd(id: string, draft: unknown, revision: string): PreparedEnemyDraft;
}
interface DraftRecord {
    id: string;
    name: string;
    updatedAt: number;
    revision: string;
    draft: Record<string, unknown> & {format: string; version: string; name?: string; updatedAt?: number};
}

// 玩家在保存状态里看到的是消息；损坏和冲突都靠 `code` 认，不靠消息。
export const DRAFT_CORRUPT = 'DRAFT_STORAGE_CORRUPT';
const corrupt = () => Object.assign(Error(t('authoringMessages.englisherrors.storageCorrupt')), {code: DRAFT_CORRUPT});
const invalidDraft = () => Error(t('authoringMessages.englisherrors.enemyData'));
/** 这一行为什么读不出：外壳缺哪一项，或草稿的格式与版本不是现行的。 */
function recordProblem(record: unknown): string {
    const shell = storedRowProblem(record, {id: 'string', name: 'string', updatedAt: 'number', revision: 'string'});
    if (shell !== null) return shell;
    const draft = (record as {draft?: unknown}).draft;
    if (!isRecord(draft)) return t('site.worksRowMissing', {field: t('site.worksRowField.data')});
    return t('enemy.unreadable.draftFormat', {format: String(draft.format), version: String(draft.version)});
}
function checked(record: unknown, expected: DraftFormat): DraftRecord | undefined {
    if (record === undefined) return undefined;
    if (
        !isRecord(record) ||
        typeof record.id !== 'string' ||
        typeof record.name !== 'string' ||
        typeof record.updatedAt !== 'number' ||
        typeof record.revision !== 'string' ||
        !isRecord(record.draft) ||
        record.draft.format !== expected.format ||
        record.draft.version !== expected.version
    )
        throw new StoredRowError(recordProblem(record));
    return {
        id: record.id,
        name: record.name,
        updatedAt: record.updatedAt,
        revision: record.revision,
        draft: {...record.draft, format: expected.format, version: expected.version}
    };
}

/** The enemy drafts' IndexedDB database. */
export const openEnemyDraftDatabase: TableOpener = onVersionChange =>
    openDatabase(ENEMY_DRAFT_DATABASE, VERSION, {
        upgrade: next => {
            if (!next.objectStoreNames.contains(STORE)) next.createObjectStore(STORE, {keyPath: 'id'});
        },
        blocked: 'Close the other tab using an older enemy draft storage version',
        unavailable: 'Enemy draft storage is unavailable',
        onVersionChange
    });
/** The current-format draft table for openDocumentStore, over IndexedDB in the browser and work files in the local workshop
 *  (`open`). Old localStorage tables are not read. */
export async function openEnemyDraftDocuments(expected: DraftFormat, open: TableOpener = openEnemyDraftDatabase): Promise<EnemyDraftDocuments> {
    let closed = false;
    const database = await open(() => {
        closed = true;
    });
    // The revision each draft had when this tab last read or wrote it: a write over a newer one from another tab is refused.
    const observed = new Map<string, string | null>();
    const close = () => {
        closed = true;
        database.close();
    };
    const transaction = (mode: IDBTransactionMode) => {
        if (closed) throw Error(t('documents.storeClosed'));
        return database.transaction(STORE, mode);
    };
    async function read<T>(operation: (store: StoreReads) => Promise<T>): Promise<T> {
        const tx = transaction('readonly'),
            complete = transactionDone(tx, CONTEXT);
        try {
            const value = await operation(tx.store);
            await complete;
            return value;
        } catch (error) {
            await settled(complete);
            throw error;
        }
    }
    async function write(id: string, draft: unknown, remove = false) {
        if (!remove && (!isRecord(draft) || draft.format !== expected.format || draft.version !== expected.version)) throw invalidDraft();
        const expectedRevision = observed.get(id) ?? null,
            tx = transaction('readwrite'),
            complete = transactionDone(tx, CONTEXT),
            revision = crypto.randomUUID(),
            store = tx.objectStore(STORE);
        try {
            // 删除只比较存着的版本号，不按现行格式读这一行：读不出来的草稿也要删得掉。
            const row: unknown = await store.get(id),
                currentRevision = remove
                    ? isRecord(row) && typeof row.revision === 'string'
                        ? row.revision
                        : null
                    : (checked(row, expected)?.revision ?? null);
            if (currentRevision !== expectedRevision) throw workConflict();
            if (typeof store.delete !== 'function' || typeof store.put !== 'function') throw Error('Enemy draft storage is read-only');
            if (remove) await store.delete(id);
            else if (isRecord(draft))
                await store.put({
                    id,
                    name: typeof draft.name === 'string' ? draft.name : '',
                    updatedAt: typeof draft.updatedAt === 'number' ? draft.updatedAt : 0,
                    revision,
                    draft: {...draft, format: expected.format, version: expected.version}
                } satisfies DraftRecord);
            await complete;
        } catch (error) {
            abortTransaction(tx);
            await settled(complete);
            throw isRecord(error) && error.code === WORK_CONFLICT ? error : databaseFailure(CONTEXT, error);
        }
        observed.set(id, remove ? null : revision);
    }
    /** Recovery is create-only. A prepared revision lets a durable restore prove a lost add response. */
    function prepareAdd(id: string, draft: unknown, revision: string): PreparedEnemyDraft {
        if (!isRecord(draft) || draft.format !== expected.format || draft.version !== expected.version) throw invalidDraft();
        const record: DraftRecord = {
            id,
            name: typeof draft.name === 'string' ? draft.name : '',
            updatedAt: typeof draft.updatedAt === 'number' ? draft.updatedAt : 0,
            revision,
            draft: {...structuredClone(draft), format: expected.format, version: expected.version}
        };
        // Compare raw records: projecting through checked() would silently discard a concurrent writer's fields.
        const matches = (value: unknown) => sameContentProjectRecord(value, record);
        const receipt: CreatedEnemyDraft = {
            async verify() {
                if (!matches(await read(store => store.get(id)))) throw Error(t('workshop.backup.saveFailed'));
            },
            async remove() {
                const tx = transaction('readwrite'),
                    complete = transactionDone(tx, CONTEXT),
                    store = tx.objectStore(STORE);
                try {
                    if (typeof store.delete !== 'function') throw Error('Enemy draft storage is read-only');
                    if (!matches(await store.get(id))) throw Error(t('workshop.backup.saveFailed'));
                    await store.delete(id);
                    await complete;
                } catch (error) {
                    abortTransaction(tx);
                    await settled(complete);
                    throw error;
                }
            }
        };
        return {
            async find() {
                const row = await read(store => store.get(id));
                if (row === undefined) return undefined;
                if (!matches(row)) throw Error(t('workshop.backup.saveFailed'));
                return receipt;
            },
            async add() {
                const tx = transaction('readwrite'),
                    complete = transactionDone(tx, CONTEXT),
                    store = tx.objectStore(STORE);
                try {
                    if (typeof store.add !== 'function') throw Error('Enemy draft storage is read-only');
                    await store.add(record);
                    await complete;
                } catch (error) {
                    abortTransaction(tx);
                    await settled(complete);
                    throw error;
                }
                return receipt;
            }
        };
    }
    return {
        snapshotRows: () => read(store => store.getAll()),
        async restoreRaw(row) {
            if (!isRecord(row) || typeof row.id !== 'string' || !row.id) throw corrupt();
            const tx = transaction('readwrite'),
                complete = transactionDone(tx, CONTEXT),
                store = tx.objectStore(STORE);
            try {
                const current = await store.get(row.id);
                if (current === undefined) {
                    if (typeof store.add !== 'function') throw Error('Enemy draft storage is read-only');
                    await store.add(row);
                } else if (!sameContentProjectRecord(current, row)) throw workConflict();
                await complete;
            } catch (error) {
                abortTransaction(tx);
                await settled(complete);
                throw error;
            }
        },
        add: async (id, draft) => prepareAdd(id, draft, crypto.randomUUID()).add(),
        prepareAdd,
        async list() {
            // 一行读不出来（旧格式、损坏）只是它自己打不开：它照样列出来，作品页读它时说明原因并能删掉它。
            return (await read<unknown[]>(store => store.getAll())).flatMap(value => {
                let row: DraftRecord | undefined;
                try {
                    row = checked(value, expected);
                } catch {
                    if (!isRecord(value) || typeof value.id !== 'string') return [];
                    if (!observed.has(value.id)) observed.set(value.id, typeof value.revision === 'string' ? value.revision : null);
                    return [
                        {
                            id: value.id,
                            name: typeof value.name === 'string' ? value.name : '',
                            updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0
                        }
                    ];
                }
                if (!row) return [];
                if (!observed.has(row.id)) observed.set(row.id, row.revision);
                return [{id: row.id, name: row.name, updatedAt: row.updatedAt}];
            });
        },
        async get(id) {
            const row = checked(await read(store => store.get(id)), expected);
            observed.set(id, row?.revision ?? null);
            return row?.draft;
        },
        put: (id, draft) => write(id, draft),
        remove: id => write(id, null, true),
        // 读不出来的草稿按行删除与放回：原样，不按当前草稿格式读。
        rows: {
            async get(id) {
                const row: unknown = await read(store => store.get(id));
                if (row === undefined) return undefined;
                return {row, name: isRecord(row) && typeof row.name === 'string' && row.name.trim() ? row.name : id};
            },
            async remove(id, row) {
                const tx = transaction('readwrite'),
                    complete = transactionDone(tx, CONTEXT),
                    store = tx.objectStore(STORE);
                try {
                    if (typeof store.delete !== 'function') throw Error('Enemy draft storage is read-only');
                    if (JSON.stringify(await store.get(id)) !== JSON.stringify(row)) throw workConflict();
                    await store.delete(id);
                    await complete;
                } catch (error) {
                    abortTransaction(tx);
                    await settled(complete);
                    throw error;
                }
                observed.set(id, null);
            },
            async restore(row) {
                if (!isRecord(row) || typeof row.id !== 'string' || !row.id) throw corrupt();
                let id = row.id;
                const tx = transaction('readwrite'),
                    complete = transactionDone(tx, CONTEXT),
                    store = tx.objectStore(STORE);
                try {
                    if (typeof store.add !== 'function') throw Error('Enemy draft storage is read-only');
                    if ((await store.get(id)) !== undefined) id = crypto.randomUUID();
                    await store.add({...row, id});
                    await complete;
                } catch (error) {
                    abortTransaction(tx);
                    await settled(complete);
                    throw error;
                }
                observed.set(id, typeof row.revision === 'string' ? row.revision : null);
                return id;
            }
        },
        close
    };
}

/** Ids of the enemy projects saved on this device, read without opening a draft. The Gear workshop calculator
 *  offers only the presets whose id is one of these. */
export async function enemyProjectIds(): Promise<Set<string>> {
    const database = await workStorage().enemies.database();
    try {
        return new Set((await database.getAllKeys(STORE)).filter((key): key is string => typeof key === 'string'));
    } finally {
        database.close();
    }
}
