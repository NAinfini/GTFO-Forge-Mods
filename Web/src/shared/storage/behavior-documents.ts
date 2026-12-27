// 行为作品库的浏览器实现（`workStorage().behaviors`）：一张 IndexedDB 表，每件行为一行，交给共用的文档协调器
// （防抖、草稿日志、保存状态在 document-store.ts）。列表只要元数据的地方引 behavior-heads.ts，不连带行为图解析器。
import type {LocalDocuments} from './document-store.ts';
import {parseGraphDocument, readGraphDocument} from '../../forge/graph-document.ts';
import {transactionDone, workConflict, type StoreReads, type TableOpener} from '../../forge/storage/database.ts';
import {BEHAVIOR_STORE, behaviorHeads, graphRecord, openBehaviorDatabase, type LocalGraphRecord} from './behavior-heads.ts';
import {isRecord} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import {settled, abortTransaction} from '../../forge/storage/transaction-settle.ts';
const optionalGraphRecord = (value: unknown): LocalGraphRecord | undefined => (value === undefined ? undefined : graphRecord(value));

/** The behavior table behind the shared document coordinator: IndexedDB in the browser, work files in the local workshop (`open`). */
export async function openLocalGraphDocuments(open: TableOpener = openBehaviorDatabase): Promise<LocalDocuments> {
    let closed = false;
    const database = await open(() => {
        closed = true;
    });
    const observed = new Map<string, string | null>();
    const close = () => {
        closed = true;
        database.close();
    };
    const transaction = (mode: IDBTransactionMode) => {
        if (closed) throw Error(t('documents.storeClosed'));
        return database.transaction(BEHAVIOR_STORE, mode);
    };
    async function read<T>(operation: (store: StoreReads) => Promise<T>): Promise<T> {
        const tx = transaction('readonly'),
            complete = transactionDone(tx, 'Behavior storage');
        try {
            const value = await operation(tx.store);
            await complete;
            return value;
        } catch (error) {
            await settled(complete);
            throw error;
        }
    }
    async function write(id: string, data: unknown, remove = false) {
        const checked = remove ? null : readGraphDocument(data),
            json = checked ? JSON.stringify(checked) : '';
        const expected = observed.get(id) ?? null,
            tx = transaction('readwrite'),
            complete = transactionDone(tx, 'Behavior storage'),
            store = tx.objectStore(BEHAVIOR_STORE);
        const revision = crypto.randomUUID();
        try {
            const current = optionalGraphRecord(await store.get(id));
            if ((current?.revision ?? null) !== expected) throw workConflict();
            if (typeof store.delete !== 'function' || typeof store.put !== 'function') throw Error('Behavior storage is read-only');
            if (remove) await store.delete(id);
            else if (checked) await store.put({id, name: checked.name, updatedAt: Date.now(), revision, json});
            await complete;
        } catch (error) {
            abortTransaction(tx);
            await settled(complete);
            throw error;
        }
        observed.set(id, remove ? null : revision);
    }
    /** One read-write transaction over the raw row with this id; the stored bytes are never parsed as a behavior. */
    async function rawWrite(
        operation: (store: {get(id: string): Promise<unknown>; delete(id: string): Promise<unknown>; add(row: unknown): Promise<unknown>}) => Promise<void>
    ) {
        const tx = transaction('readwrite'),
            complete = transactionDone(tx, 'Behavior storage');
        try {
            const store = tx.objectStore(BEHAVIOR_STORE),
                remove = store.delete,
                add = store.add;
            if (typeof remove !== 'function' || typeof add !== 'function') throw Error('Behavior storage is read-only');
            await operation({get: id => store.get(id), delete: id => remove.call(store, id), add: row => add.call(store, row)});
            await complete;
        } catch (error) {
            abortTransaction(tx);
            await settled(complete);
            throw error;
        }
    }
    const revisionOf = (row: unknown) => (isRecord(row) && typeof row.revision === 'string' ? row.revision : null);
    return {
        async list() {
            const heads = behaviorHeads(await read(store => store.getAll()));
            for (const head of heads) if (!observed.has(head.id)) observed.set(head.id, head.revision);
            return heads;
        },
        async get(id) {
            const row = optionalGraphRecord(await read(store => store.get(id)));
            observed.set(id, row?.revision ?? null);
            return row ? parseGraphDocument(row.json) : null;
        },
        put: (id, data) => write(id, data),
        remove: id => write(id, null, true),
        close,
        rows: {
            async get(id) {
                const row: unknown = await read(store => store.get(id));
                if (row === undefined) return undefined;
                return {row, name: isRecord(row) && typeof row.name === 'string' && row.name.trim() ? row.name : id};
            },
            async remove(id, row) {
                await rawWrite(async store => {
                    if (JSON.stringify(await store.get(id)) !== JSON.stringify(row)) throw workConflict();
                    await store.delete(id);
                });
                observed.set(id, null);
            },
            async restore(row) {
                if (!isRecord(row) || typeof row.id !== 'string' || !row.id) throw Error(t('documents.corrupt'));
                let id = row.id;
                await rawWrite(async store => {
                    if ((await store.get(id)) !== undefined) id = crypto.randomUUID();
                    await store.add({...row, id});
                });
                observed.set(id, revisionOf(row));
                return id;
            }
        }
    };
}
