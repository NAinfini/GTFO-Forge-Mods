// 本机作品的回收区：删除先进这里，可以恢复，永久清除要调用方自己再问一遍（§3.6、§4.5 W1）。
//
// 独立的一个 IndexedDB 库，不改动任何既有库的 schema——现有草稿、工程和预设的存储完全不受影响；
// 这个库读不到不影响正常保存与读取，只是删除会被取消（`keepInRecycleBin`）。分区键就是作品种类
// （编辑器定义的 WorkKind）。地图、敌人、工坊、行为经 document-store.ts 统一接入；房间经 room-library-store.ts 接入（房间内容按 id+revision 不可变存储，回收区存的是
// `portableRoomArchive` 给出的最小自包含档案，恢复时按不可变写入语义原样放回）。
import {openDatabase, transactionDone} from './database.ts';
import {isRecord} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {IDBPObjectStore} from 'idb';
import {settled} from './transaction-settle.ts';

const DATABASE_NAME = 'gtfo-forge-recycle-bin';
const DATABASE_VERSION = 1;
const STORE_NAME = 'entries';
export const RECYCLE_DAYS = 30;
export const RECYCLE_MS = RECYCLE_DAYS * 86400000;
type BinObjectStore<M extends 'readonly' | 'readwrite'> = IDBPObjectStore<unknown, [typeof STORE_NAME], typeof STORE_NAME, M>;

/** 回收区一行：`kind` 区分五类作品各自的命名空间，`workId` 是它在原本储存里的身份（恢复时尽量用
 *  回这个 id），`payload` 是删除那一刻的落盘形状，原样放回即可，不再重新编码。 */
export interface RecycleEntry {
    trashId: string;
    kind: string;
    workId: string;
    name: string;
    deletedAt: number;
    payload: unknown;
}

function readEntry(value: unknown): RecycleEntry {
    if (
        !isRecord(value) ||
        typeof value.trashId !== 'string' ||
        typeof value.kind !== 'string' ||
        typeof value.workId !== 'string' ||
        typeof value.name !== 'string' ||
        typeof value.deletedAt !== 'number' ||
        !Number.isFinite(value.deletedAt)
    )
        throw Error(t('authoringMessages.englisherrors.recycleCorrupt'));
    return {trashId: value.trashId, kind: value.kind, workId: value.workId, name: value.name, deletedAt: value.deletedAt, payload: value.payload};
}

export interface RecycleBin {
    /** 不传 `kind` 列出全部；按最近删除在前排序。 */
    list(kind?: string): Promise<RecycleEntry[]>;
    get(trashId: string): Promise<RecycleEntry | undefined>;
    /** 写入一行，`trashId` 不传就新生成一个；返回实际写入的 `trashId`。 */
    put(entry: {trashId?: string; kind: string; workId: string; name: string; payload: unknown}): Promise<string>;
    /** 这一行不再需要：内容已经放回去了，或删除没做成撤回。不存在不报错。 */
    remove(trashId: string): Promise<void>;
    /** 用户永久清除这一行。本地工坊里送进系统回收站，网站直接删。 */
    purge(trashId: string): Promise<void>;
    clear?(): Promise<void>;
    close(): void;
}

/** 回收区写不进去（打不开、配额满、被浏览器拦下）。删除因此取消：原件一个字节都没动。 */
export class RecycleBinUnavailableError extends Error {
    constructor(cause: unknown) {
        super(t('editorShell.recycleUnavailable'), {cause});
        this.name = 'RecycleBinUnavailableError';
    }
}

/**
 * 删除的第一步：先把作品写进回收区，返回那一行的 `trashId`。写不进去就抛 `RecycleBinUnavailableError`，
 * 调用方不能再往下删——回收区不可用时宁可不删，也不留下一份不能恢复的删除（§3.6、§4.5 W1）。
 */
export async function keepInRecycleBin(bin: () => Promise<RecycleBin>, entry: {kind: string; workId: string; name: string; payload: unknown}): Promise<string> {
    try {
        return await (await bin()).put(entry);
    } catch (error) {
        throw new RecycleBinUnavailableError(error);
    }
}

/** 删除没做成时撤回 `keepInRecycleBin` 刚放进去的那一行；撤回也失败就留下它（由用户在回收站处理），调用方随后抛出原错误。 */
export function discardKept(bin: RecycleBin, trashId: string): Promise<void> {
    return settled(bin.remove(trashId));
}

let replacement: (() => Promise<RecycleBin>) | null = null;
/** 本地工坊在启动入口换上它自己的回收区（数据目录里的文件）；网站不换。 */
export function installRecycleBin(open: () => Promise<RecycleBin>): void {
    replacement = open;
}
export const openRecycleBin = (): Promise<RecycleBin> => (replacement ?? openBrowserRecycleBin)();

/** 浏览器里的回收区。工坊只在搬走旧内容时用它。 */
export async function openBrowserRecycleBin(): Promise<RecycleBin> {
    let closed = false;
    const database = await openDatabase(DATABASE_NAME, DATABASE_VERSION, {
        upgrade: next => {
            if (!next.objectStoreNames.contains(STORE_NAME)) next.createObjectStore(STORE_NAME, {keyPath: 'trashId'});
        },
        blocked: 'Cannot open the recycle bin: database upgrade is blocked by another window',
        onVersionChange: () => {
            closed = true;
        }
    });
    async function run<R, M extends 'readonly' | 'readwrite'>(mode: M, operation: (store: BinObjectStore<M>) => Promise<R>): Promise<R> {
        if (closed) throw new DOMException('Recycle bin is closed', 'AbortError');
        const transaction = database.transaction(STORE_NAME, mode),
            done = transactionDone(transaction, 'Recycle bin');
        let result: R;
        try {
            result = await operation(transaction.store);
        } catch (error) {
            void settled(done);
            throw error;
        }
        await done;
        return result;
    }
    return {
        list: async kind => {
            // 一条读不出的坏行不挡住其余的回收区条目：跳过它并写进控制台，行本身留在库里。
            const rows = await run('readonly', async store =>
                (await store.getAll()).flatMap(value => {
                    try {
                        return [readEntry(value)];
                    } catch (error) {
                        console.error('Skipped an unreadable recycle bin row:', error);
                        return [];
                    }
                })
            );
            const expired = rows.filter(row => Date.now() - row.deletedAt >= RECYCLE_MS);
            if (expired.length)
                await run('readwrite', async store => {
                    for (const row of expired) await store.delete(row.trashId);
                });
            return rows.filter(row => Date.now() - row.deletedAt < RECYCLE_MS && (!kind || row.kind === kind)).sort((a, b) => b.deletedAt - a.deletedAt);
        },
        get: async trashId => {
            const value = await run('readonly', store => store.get(trashId));
            if (value === undefined) return undefined;
            const row = readEntry(value);
            if (Date.now() - row.deletedAt < RECYCLE_MS) return row;
            await run('readwrite', async store => {
                await store.delete(trashId);
            });
            return undefined;
        },
        put: async entry => {
            const row: RecycleEntry = {
                trashId: entry.trashId ?? crypto.randomUUID(),
                kind: entry.kind,
                workId: entry.workId,
                name: entry.name,
                deletedAt: Date.now(),
                payload: entry.payload
            };
            await run('readwrite', store => store.put(row));
            return row.trashId;
        },
        remove: trashId =>
            run('readwrite', async store => {
                await store.delete(trashId);
            }),
        purge: trashId =>
            run('readwrite', async store => {
                await store.delete(trashId);
            }),
        clear: () =>
            run('readwrite', async store => {
                await store.clear();
            }),
        close() {
            if (!closed) {
                closed = true;
                database.close();
            }
        }
    };
}
