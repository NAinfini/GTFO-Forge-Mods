// Rundown 工程库的库定义（库名、版本、建表）和只读元数据读取。地图工程库的读写（map-storage.ts）
// 从这里打开同一个库；只要列表的地方（首页「继续工作」）只引这个文件，不连带 Rundown 解析器。
import {openDatabase} from '../../forge/storage/database.ts';
import {isRecord} from '../../forge/json.ts';
import {logicalBytes} from './local-records.ts';
import {rundownPartRange, storedRundownHead} from './rundown-parts.ts';

const DATABASE_NAME = 'infini-gtfo-map-workshop';
const DATABASE_VERSION = 3;
export const RUNDOWN_STORE = 'rundowns';
/** The document text of each saved Rundown, in parts keyed `[id, index]` (rundown-parts.ts). */
export const PARTS_STORE = 'rundown-parts';
/** 每份 Rundown 最近一次导出的快照（地图「改动」页的比较基准），按 Rundown id；删作品时一起删。 */
export const EXPORT_SNAPSHOT_STORE = 'export-snapshots';
export const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export interface StoredRundownRecord {
    id: string;
    name: string;
    updatedAt: number;
    revision?: string;
    json: string;
}
export interface RundownHead {
    id: string;
    name: string;
    updatedAt: number;
}

export function storedRundownRecord(value: unknown): StoredRundownRecord | null {
    if (
        !isRecord(value) ||
        typeof value.id !== 'string' ||
        typeof value.name !== 'string' ||
        !value.name.trim() ||
        typeof value.updatedAt !== 'number' ||
        !Number.isFinite(value.updatedAt) ||
        typeof value.json !== 'string' ||
        (value.revision !== undefined && typeof value.revision !== 'string')
    )
        return null;
    return {
        id: value.id,
        name: value.name,
        updatedAt: value.updatedAt,
        json: value.json,
        ...(typeof value.revision === 'string' ? {revision: value.revision} : {})
    };
}

export function openRundownDatabase(onVersionChange?: () => void) {
    return openDatabase(DATABASE_NAME, DATABASE_VERSION, {
        upgrade: next => {
            if (!next.objectStoreNames.contains(RUNDOWN_STORE)) next.createObjectStore(RUNDOWN_STORE, {keyPath: 'id'});
            if (!next.objectStoreNames.contains(PARTS_STORE)) next.createObjectStore(PARTS_STORE);
            if (!next.objectStoreNames.contains(EXPORT_SNAPSHOT_STORE)) next.createObjectStore(EXPORT_SNAPSHOT_STORE);
        },
        blocked: 'Cannot open project storage: database upgrade is blocked by another window',
        onVersionChange
    });
}

/** The stored Rundown rows as they are, readable or not; their text parts stay in their own table. */
export async function readRundownRows(): Promise<unknown[]> {
    const database = await openRundownDatabase();
    try {
        return await database.getAll(RUNDOWN_STORE);
    } finally {
        database.close();
    }
}

/** 库里每份形状完整的 Rundown 的 id、名字和保存时间，不解析内容；形状不对的行不列出。 */
export async function listRundownHeads(): Promise<RundownHead[]> {
    return (await readRundownRows()).flatMap(value => {
        const record = storedRundownRecord(value) ?? storedRundownHead(value);
        return record && PROJECT_ID.test(record.id) ? [{id: record.id, name: record.name, updatedAt: record.updatedAt}] : [];
    });
}

/** 每份存着的正文大小，只读头表与分片表（缺 `bytes` 的旧分片和单行旧存档按原文算，损坏行按自身算），不解析 Rundown。 */
export async function listRundownSizes(): Promise<{id: string; name: string; bytes: number}[]> {
    const database = await openRundownDatabase();
    try {
        const transaction = database.transaction([RUNDOWN_STORE, PARTS_STORE], 'readonly');
        const rows = await transaction.objectStore(RUNDOWN_STORE).getAll();
        const parts = transaction.objectStore(PARTS_STORE);
        return await Promise.all(
            rows.map(async row => {
                const head = storedRundownHead(row);
                if (head) {
                    const recorded = isRecord(row) && typeof row.bytes === 'number' && Number.isFinite(row.bytes) ? row.bytes : null;
                    if (recorded !== null) return {id: head.id, name: head.name, bytes: recorded};
                    const texts = await parts.getAll(rundownPartRange(head.id));
                    const bytes = texts.reduce<number>((sum, item) => sum + logicalBytes(item), 0);
                    return {id: head.id, name: head.name, bytes};
                }
                const record = storedRundownRecord(row);
                if (record) return {id: record.id, name: record.name, bytes: logicalBytes(record.json)};
                const id = isRecord(row) && typeof row.id === 'string' ? row.id : '';
                const name = isRecord(row) && typeof row.name === 'string' && row.name.trim() ? row.name : '';
                return {id, name, bytes: logicalBytes(row)};
            })
        );
    } finally {
        database.close();
    }
}
