import {openDatabase, transactionDone, workConflict, type TableOpener, type UpgradeTransaction} from '../../forge/storage/database.ts';
import {isRecord, isFiniteNumber} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import type {IDBPObjectStore} from 'idb';
import {sameContentProjectRecord} from './content-project-restore.ts';
import {settled, abortTransaction} from '../../forge/storage/transaction-settle.ts';
import {StoredRowError, storedRowProblem} from '../../forge/storage/stored-row.ts';
import {workStorage} from '../host-ports.ts';

// 工坊装备草稿、伤害计算器敌人预设和作者音频库的本机库。前两者以前各是 localStorage 里的一整张表；
// 现在每条草稿一行，id 就是 openDocumentStore 的文档 id（本机文档键 JSON.stringify([null,id]) 不变）。
// 音频库每段音频一行，id 是音频自己的 `audio:<uuid>`。导入模型库每个导入模型一行，id 是 `imported:<uuid>`。
export type LocalRecordKind = 'weapon' | 'enemy-preset' | 'audio' | 'model' | 'imported-model' | 'animation';
/** The source of these bytes, distinct from the device where the work is saved. Old rows have no invented origin. */
export interface EquipmentRecordOrigin {
    kind: 'file';
    name: string;
    importedAt: number;
}
export interface LocalRecord<T = unknown> {
    id: string;
    data: T;
    updatedAt: number;
    origin?: EquipmentRecordOrigin;
}
/** 一个仓库上的读写；测试用内存实现代替 IndexedDB。 */
export interface LocalRecords<T = unknown> {
    list(): Promise<LocalRecord<T>[]>;
    get(id: string): Promise<LocalRecord<T> | undefined>;
    /** Whether a row with this id is stored, without reading it. */
    has(id: string): Promise<boolean>;
    /** One catalog entry per stored row, readable or not, without reading the rows. */
    catalog(): Promise<CatalogEntry[]>;
    put(record: LocalRecord<T>): Promise<void>;
    /** Compare the observed row and write/delete in one transaction; a missing observation only permits creation. */
    compareAndSet(
        id: string,
        expected: LocalRecord<T> | undefined,
        next: LocalRecord<T> | null,
        signal?: AbortSignal,
        expectedLibrary?: readonly LocalRecord<T>[]
    ): Promise<void>;
    /** Replace/create these exact rows only while the entire reviewed library still matches; all writes are one transaction. */
    compareAndSetMany(expected: readonly unknown[], next: readonly LocalRecord<T>[], signal?: AbortSignal): Promise<void>;
    /** 批量写入，已有同 id 的行保持不动（迁移旧草稿时不覆盖别的标签页已经迁入的内容）。 */
    add(records: LocalRecord<T>[]): Promise<void>;
    /** Delete selected rows only if the complete observed library still matches, in one transaction. */
    compareAndDelete(expected: readonly unknown[], ids: readonly string[]): Promise<void>;
    remove(id: string): Promise<void>;
    close(): void;
}

/** What the device library lists without reading a row: its id, logical size and save time. */
export interface CatalogEntry {
    id: string;
    bytes: number;
    updatedAt: number;
}
const encoder = new TextEncoder();
/** A stored value's logical size: binary views count their bytes, text its UTF-8 bytes, keys their length. */
export function logicalBytes(value: unknown): number {
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value.byteLength;
    if (typeof value === 'string') return encoder.encode(value).byteLength;
    if (Array.isArray(value)) return value.reduce<number>((total, item) => total + logicalBytes(item), 0);
    if (value !== null && typeof value === 'object')
        return Object.entries(value).reduce<number>((total, [key, item]) => total + key.length + logicalBytes(item), 0);
    return String(value).length;
}
export const catalogEntry = (value: unknown): Omit<CatalogEntry, 'id'> => ({
    bytes: logicalBytes(value),
    updatedAt: isRecord(value) && isFiniteNumber(value.updatedAt) ? value.updatedAt : 0
});

// Version 7 adds the catalog: one row per stored row, keyed [kind, id] and written in the same transaction as the row,
// so another tab's write, a restore after deletion or a damaged row cannot leave it out of step with the rows.
const DATABASE_NAME = 'gtfo-forge-local-documents',
    DATABASE_VERSION = 7,
    CATALOG = 'catalog',
    STORES: LocalRecordKind[] = ['weapon', 'enemy-preset', 'audio', 'model', 'imported-model', 'animation'];
const migrations = Array.from({length: DATABASE_VERSION}, (_, index) => ({
    to: index + 1,
    migrate:
        index + 1 < DATABASE_VERSION
            ? () => {}
            : async (transaction: UpgradeTransaction) => {
                  const catalog = transaction.objectStore(CATALOG);
                  for (const kind of STORES)
                      for (let cursor = await transaction.objectStore(kind).openCursor(); cursor; cursor = await cursor.continue())
                          await catalog.put(catalogEntry(cursor.value), [kind, cursor.primaryKey]);
              }
}));
type LocalObjectStore<M extends 'readonly' | 'readwrite'> = IDBPObjectStore<unknown, [LocalRecordKind], LocalRecordKind, M>;
export function readEquipmentRecordOrigin(value: unknown): EquipmentRecordOrigin {
    if (
        !isRecord(value) ||
        Object.keys(value).sort().join(',') !== 'importedAt,kind,name' ||
        value.kind !== 'file' ||
        typeof value.name !== 'string' ||
        !value.name.trim() ||
        value.name.length > 1024 ||
        /[\u0000-\u001f\u007f]/.test(value.name) ||
        typeof value.importedAt !== 'number' ||
        !Number.isFinite(value.importedAt) ||
        value.importedAt < 0
    )
        throw Error(t('documents.recordInvalid'));
    return {kind: 'file', name: value.name, importedAt: value.importedAt};
}
/** 一行的外壳：id 必须是文字；保存时间缺了或不是数字时按 0 算（排在最后），不让一行缺项挡住整个库。
 *  不复制：IndexedDB 读出来的行本来就是新的，调用方交来要写的行由 IndexedDB 写入时复制。 */
export function readLocalRecord(value: unknown): LocalRecord {
    const problem = storedRowProblem(value, {id: 'string'});
    if (problem !== null) throw new StoredRowError(problem);
    const row = value as Record<string, unknown>;
    return {
        ...row,
        id: row.id as string,
        data: row.data,
        updatedAt: isFiniteNumber(row.updatedAt) ? row.updatedAt : 0,
        ...(Object.hasOwn(row, 'origin') ? {origin: readEquipmentRecordOrigin(row.origin)} : {})
    };
}
/** Every row of one library, read in one go. */
export async function listLocalRecords(kind: LocalRecordKind): Promise<LocalRecord[]> {
    const records = await workStorage().records(kind);
    try {
        return await records.list();
    } finally {
        records.close();
    }
}
/** One record library as the work storage port hands it out: the rows plus raw backup reads and restores. */
export type RecordLibrary = LocalRecords & {snapshotRows(): Promise<unknown[]>; restoreRaw(row: unknown): Promise<void>};
/** The record libraries' IndexedDB database (one table per kind plus the catalog). */
export const openLocalRecordsDatabase: TableOpener = onVersionChange =>
    openDatabase(DATABASE_NAME, DATABASE_VERSION, {
        upgrade: next => {
            for (const name of STORES) if (!next.objectStoreNames.contains(name)) next.createObjectStore(name, {keyPath: 'id'});
            if (!next.objectStoreNames.contains(CATALOG)) next.createObjectStore(CATALOG);
        },
        migrations,
        blocked: 'Cannot open local documents: database upgrade is blocked by another window',
        onVersionChange
    });
/** The implementation behind `workStorage().records`, over IndexedDB in the browser and work files in the local workshop
 *  (`open`); callers open a library through the port. */
export async function openLocalRecords(kind: LocalRecordKind, open: TableOpener = openLocalRecordsDatabase): Promise<RecordLibrary> {
    let closed = false;
    const database = await open(() => {
        closed = true;
    });
    async function run<R, M extends 'readonly' | 'readwrite'>(
        mode: M,
        operation: (store: LocalObjectStore<M>) => Promise<R>,
        signal?: AbortSignal
    ): Promise<R> {
        if (closed) throw new DOMException(t('documents.storeClosed'), 'AbortError');
        signal?.throwIfAborted();
        const transaction = database.transaction([kind, CATALOG], mode),
            done = transactionDone(transaction, 'Local documents');
        const abort = () => {
            abortTransaction(transaction);
        };
        signal?.addEventListener('abort', abort, {once: true});
        const raw = transaction.objectStore(kind),
            catalog = transaction.objectStore(CATALOG);
        // Every write passes here, so a catalog row changes with its row in the same transaction.
        const store =
            mode === 'readonly'
                ? raw
                : {
                      get: (id: string) => raw.get(id),
                      getAll: () => raw.getAll(),
                      getKey: (id: string) => raw.getKey(id),
                      put: async (value: unknown) => {
                          const id = await raw.put!(value);
                          await catalog.put!(catalogEntry(value), [kind, id]);
                          return id;
                      },
                      add: async (value: unknown) => {
                          const id = await raw.add!(value);
                          await catalog.put!(catalogEntry(value), [kind, id]);
                          return id;
                      },
                      delete: async (id: string) => {
                          await raw.delete!(id);
                          await catalog.delete!([kind, id]);
                      }
                  };
        let result: R;
        try {
            result = await operation(store as unknown as LocalObjectStore<M>);
        } catch (error) {
            // A thrown handler must not let earlier requests commit a partial batch.
            abortTransaction(transaction);
            await settled(done);
            signal?.removeEventListener('abort', abort);
            throw error;
        }
        try {
            await done;
            return result;
        } finally {
            signal?.removeEventListener('abort', abort);
        }
    }
    return {
        snapshotRows: () => run('readonly', store => store.getAll()),
        restoreRaw: async row => {
            if (!isRecord(row) || typeof row.id !== 'string' || !row.id) throw Error(t('documents.recordInvalid'));
            const id = row.id;
            await run('readwrite', async store => {
                const current = await store.get(id);
                if (current === undefined) await store.add(row);
                else if (!sameContentProjectRecord(current, row)) throw workConflict();
            });
        },
        list: () => run('readonly', async store => (await store.getAll()).map(readLocalRecord)),
        get: id =>
            run('readonly', async store => {
                const value = await store.get(id);
                return value === undefined ? undefined : readLocalRecord(value);
            }),
        has: id => run('readonly', async store => (await store.getKey(id)) !== undefined),
        catalog: async () => {
            if (closed) throw new DOMException(t('documents.storeClosed'), 'AbortError');
            const transaction = database.transaction(CATALOG, 'readonly'),
                range = IDBKeyRange.bound([kind], [kind, []]);
            const [keys, values] = await Promise.all([transaction.store.getAllKeys(range), transaction.store.getAll(range), transaction.done]);
            return keys.map((key, index) => ({id: String((key as [string, string])[1]), ...(values[index] as Omit<CatalogEntry, 'id'>)}));
        },
        put: async record => {
            await run('readwrite', store => store.put(record));
        },
        compareAndSet: async (id, expected, next, signal, expectedLibrary) => {
            if ((next && next.id !== id) || (expected && expected.id !== id)) throw TypeError('Local record identity mismatch');
            const ordered = (rows: readonly LocalRecord[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
            const library = expectedLibrary === undefined ? undefined : JSON.stringify(ordered(expectedLibrary.map(readLocalRecord)));
            await run(
                'readwrite',
                async store => {
                    const raw = await store.get(id),
                        current = raw === undefined ? undefined : readLocalRecord(raw);
                    if (JSON.stringify(current) !== JSON.stringify(expected)) throw workConflict();
                    // Optional multi-row invariant: checking block-number availability and writing the chosen row must share this transaction.
                    if (library !== undefined && JSON.stringify(ordered((await store.getAll()).map(readLocalRecord))) !== library) throw workConflict();
                    if (next) await store.put(next);
                    else await store.delete(id);
                },
                signal
            );
        },
        compareAndSetMany: async (expected, next, signal) => {
            const ordered = (rows: readonly unknown[]) =>
                structuredClone([...rows])
                    .map(row => {
                        if (!isRecord(row) || typeof row.id !== 'string' || !row.id) throw TypeError('Local record batch identity mismatch');
                        return row as Record<string, unknown> & {id: string};
                    })
                    .sort((a, b) => a.id.localeCompare(b.id));
            const snapshot = ordered(expected),
                writes = next.map(readLocalRecord);
            if (new Set(snapshot.map(row => row.id)).size !== snapshot.length || new Set(writes.map(row => row.id)).size !== writes.length)
                throw TypeError('Local record batch identity mismatch');
            await run(
                'readwrite',
                async store => {
                    if (!sameContentProjectRecord(ordered(await store.getAll()), snapshot)) throw workConflict();
                    for (const row of writes) await store.put(row);
                },
                signal
            );
        },
        add: async records => {
            await run('readwrite', async store => {
                for (const record of records) if ((await store.getKey(record.id)) === undefined) await store.put(record);
            });
        },
        compareAndDelete: async (expected, ids) => {
            const ordered = (rows: readonly unknown[]) =>
                structuredClone([...rows])
                    .map(row => {
                        if (!isRecord(row) || typeof row.id !== 'string' || !row.id) throw TypeError('Local record deletion identity mismatch');
                        return row as Record<string, unknown> & {id: string};
                    })
                    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
            const snapshot = ordered(expected),
                selected = [...ids];
            const keys = new Set(snapshot.map(row => row.id));
            if (keys.size !== snapshot.length || new Set(selected).size !== selected.length || selected.some(id => typeof id !== 'string' || !keys.has(id)))
                throw TypeError('Local record deletion identity mismatch');
            await run('readwrite', async store => {
                const current = ordered(await store.getAll());
                if (!sameContentProjectRecord(current, snapshot)) throw workConflict();
                for (const id of selected) await store.delete(id);
            });
        },
        remove: async id => {
            await run('readwrite', store => store.delete(id));
        },
        close() {
            if (!closed) {
                closed = true;
                database.close();
            }
        }
    };
}
