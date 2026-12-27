// 房间库的库定义（库名、版本、建表）、条目形状和只读元数据读取。房间库的读写（room-library-store.ts）
// 从这里打开同一个库；只要列表的地方（首页「继续工作」）只引这个文件，不连带房间档案模型与资源校验。
//
// 「我的房间」一行是一个房间 id：`heads` 是它最近一次固定下来的不可变版本，`draftHeads` + `drafts` 是它此后
// 自动保存的那一份草稿（FORGE-FRAMEWORK §4.5 W3）。草稿只有一份、原地覆盖；只在放进地图、发布、导出时
// 才固定成新版本。只有草稿、还没固定过的房间（刚从模板复制出来）也是一行。
import type {IDBPDatabase} from 'idb';
import {openDatabase, transactionDone, type TableOpener} from '../storage/database.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {storedRowProblem} from '../storage/stored-row.ts';
import {settled} from '../storage/transaction-settle.ts';

interface RoomLibraryHead {
    id: string;
    name: string;
    revision: string;
    updatedAt: number;
}
/** 草稿的元数据：列表只读这一小行，不把整份房间文档读进来。 */
export interface RoomDraftHead {
    id: string;
    name: string;
    updatedAt: number;
}
/** 「我的房间」里的一行：`revision` 是最近固定的版本，还没固定过是 null；`draft` 说它此后有没有自动保存的改动。
 *  `unreadable` 是这间房读不出来的原因（旧格式、损坏）：它照样列出来，但打不开，只能删除。 */
export interface RoomLibraryEntry {
    id: string;
    name: string;
    updatedAt: number;
    revision: string | null;
    draft: boolean;
    unreadable?: string;
    sourcePublication?: string;
}
/** 不可变版本的三张表；草稿的两张表不进版本写入的事务。 */
export const ROOM_LIBRARY_STORES = ['rooms', 'resources', 'heads'];
export const ROOM_DRAFT_STORES = ['drafts', 'draftHeads'];
/** 一张表的全部行，连同各自的存储键。 */
type KeyedRows = [string, unknown][];

export const isRoomLibraryHead = (value: unknown): value is RoomLibraryHead =>
    isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.revision === 'string' && isFiniteNumber(value.updatedAt);
export const isRoomDraftHead = (value: unknown): value is RoomDraftHead =>
    isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string' && isFiniteNumber(value.updatedAt);

/** 一行的外壳哪里不对：缺项或无效项，或这一行写着别的房间的 id。 */
const rowProblem = (value: unknown, id: string, fields: Parameters<typeof storedRowProblem>[1], fallback = t('site.worksUnreadableFormat')) =>
    storedRowProblem(value, fields) ?? (isRecord(value) && value.id !== id ? t('site.worksRowInvalid', {field: t('site.worksRowField.id')}) : fallback);

/** 最近改过的在前，同一时间按名字。 */
export const newestRoomFirst = (a: RoomLibraryEntry, b: RoomLibraryEntry) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name);
/** 读不出来的行给卡片用的名字：行里有像样的名字就用它，否则用存储键。 */
export const storedRoomName = (value: unknown, fallback: string) =>
    isRecord(value) && typeof value.name === 'string' && value.name.trim() ? value.name : fallback;
const storedTime = (value: unknown) => (isRecord(value) && isFiniteNumber(value.updatedAt) ? value.updatedAt : 0);

/** 版本与草稿合成「我的房间」：有草稿时名字和时间取草稿。形状不对的一行只让它自己那间房读不出来，不连累别的房间。 */
export function roomLibraryEntries(heads: KeyedRows, drafts: KeyedRows): RoomLibraryEntry[] {
    const entries = new Map<string, RoomLibraryEntry>();
    for (const [id, value] of heads) {
        if (isRoomLibraryHead(value) && value.id === id)
            entries.set(id, {id, name: value.name, updatedAt: value.updatedAt, revision: value.revision, draft: false});
        else
            entries.set(id, {
                id,
                name: storedRoomName(value, id),
                updatedAt: storedTime(value),
                revision: null,
                draft: false,
                unreadable: rowProblem(value, id, {id: 'string', name: 'string', revision: 'string', updatedAt: 'number'})
            });
    }
    for (const [id, value] of drafts) {
        const head = entries.get(id),
            valid = isRoomDraftHead(value) && value.id === id,
            unreadable = head?.unreadable ?? (valid ? undefined : rowProblem(value, id, {id: 'string', name: 'string', updatedAt: 'number'}));
        entries.set(id, {
            id,
            name: valid ? value.name : storedRoomName(value, head?.name ?? id),
            updatedAt: valid ? value.updatedAt : storedTime(value) || head?.updatedAt || 0,
            revision: head?.revision ?? null,
            draft: true,
            ...(unreadable === undefined ? {} : {unreadable})
        });
    }
    return [...entries.values()].sort(newestRoomFirst);
}

export function openRoomLibraryDatabase(onVersionChange?: () => void) {
    return openDatabase('gtfo-forge-room-library', 2, {
        upgrade: next => {
            for (const name of [...ROOM_LIBRARY_STORES, ...ROOM_DRAFT_STORES]) if (!next.objectStoreNames.contains(name)) next.createObjectStore(name);
        },
        blocked: 'Room storage is open in an incompatible tab. Close that tab and retry.',
        unavailable: 'Room storage is unavailable in this browser',
        onVersionChange
    });
}

/** 几张表在一个只读事务里连同存储键读出：读不出来的行也留着它的键，作者才能把它删掉。 */
export async function readKeyedRows(database: IDBPDatabase, names: readonly string[]): Promise<KeyedRows[]> {
    const transaction = database.transaction([...names], 'readonly'),
        done = transactionDone(transaction, 'Room storage');
    try {
        const rows = await Promise.all(
            names.map(async name => {
                const store = transaction.objectStore(name),
                    [keys, values] = await Promise.all([store.getAllKeys(), store.getAll()]);
                return keys.map((key, index): [string, unknown] => [String(key), values[index]]);
            })
        );
        await done;
        return rows;
    } catch (error) {
        await settled(done);
        throw error;
    }
}

export async function listRoomLibraryHeads(open: TableOpener = openRoomLibraryDatabase): Promise<RoomLibraryEntry[]> {
    const database = await open();
    try {
        const [heads, drafts] = await readKeyedRows(database, ['heads', 'draftHeads']);
        return roomLibraryEntries(heads, drafts);
    } finally {
        database.close();
    }
}
