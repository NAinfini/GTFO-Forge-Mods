// 网站和本地地图工坊共用同一份编辑器代码，两边只在这三个接口上不同（FORGE-FRAMEWORK「本地地图工坊」）：
// 已保存的作品存在哪（作品库）、模型资源从哪取、导出包交到哪。网站永远用这里的浏览器实现；本地程序在自己的
// 启动入口、页面读到任何接口之前调用一次 `installHostPorts` 换上它的实现（工作线程里同样各装一次）。
// 草稿日志、回收区、作品截图和模型缓存是设备上的临时数据，不经过这里，照旧直接用浏览器存储。
import type {MapRundown} from '../forge/map/map-document.ts';
import type {RoomLibraryStore} from '../forge/room/room-library-store.ts';
import type {RoomLibraryEntry} from '../forge/room/room-library-heads.ts';
import type {LocalDocuments, StoredRows} from './storage/document-store.ts';
import type {EnemyDraftDocuments} from './storage/enemy-drafts.ts';
import {openLocalRecords, openLocalRecordsDatabase, type LocalRecordKind, type RecordLibrary} from './storage/local-records.ts';
import type {TableOpener} from '../forge/storage/database.ts';
import type {IDBPDatabase} from 'idb';
import type {RundownHead} from './storage/rundown-heads.ts';
import {fetchWithRetry} from '../forge/lib/fetch-retry.ts';

/** 作品库列表的一行：卡片要的元数据；读不出来的作品带着 `error` 照样列出。 */
export type RundownListRow = {
    id: string;
    name: string;
    updatedAt: number;
    community?: MapRundown['community'];
    levels?: number;
    menuSlot?: number;
    /** 这件作品在存储里占的字节（本机作品大小统计）。 */
    bytes?: number;
    error?: string;
};

/** 地图（Rundown）作品库。比较后写入：`put`/`remove` 只在库里还是这一处上次读到或写下的那一版时才写，否则抛出带
 *  `code: 'DOCUMENT_CONFLICT'` 的错误（`WORK_CONFLICT`），什么都不改；从没读到过的 id 只允许新建。 */
export interface RundownLibrary extends LocalDocuments {
    list(): Promise<RundownListRow[]>;
    get(id: string): Promise<MapRundown | null>;
    text(id: string): Promise<string | null>;
    /** `json` 是文档库这次保存已经序列化并核对过的字节，原样落盘。改名就是存一份换了名字的文档。 */
    put(id: string, rundown: MapRundown, json: string): Promise<{id: string; name: string; updatedAt: number}>;
    remove(id: string): Promise<void>;
    rows: StoredRows;
    /** 全部存着的行，读得出与否都在（整库备份用）。 */
    snapshotRows(): Promise<unknown[]>;
    /** 把一份恢复出来的 Rundown 加成一件新作品。 */
    /** Returns the new work's id. */
    restore(rundown: MapRundown): Promise<string>;
    getUnreadableRecord(id: string): Promise<unknown>;
    removeUnreadableRecord(id: string, expected: unknown, signal?: AbortSignal): Promise<void>;
    restoreUnreadableRecord(value: unknown, options?: {mode?: 'strict-original'}): Promise<string>;
    /** 最近一次导出的快照（派生数据，不进作品文档）。 */
    exportSnapshot: {get(id: string): Promise<unknown>; put(id: string, snapshot: unknown): Promise<void>};
    close(): void;
}

/** 按作品种类的作品库。每个 `open` 打开一个连接，用完 `close`。 */
export interface WorkStorage {
    rundowns: {
        open(): Promise<RundownLibrary>;
        /** 只读名字与时间，不解析作品（首页、「我的作品」）。 */
        heads(): Promise<RundownHead[]>;
        /** 只读每份 Rundown 的 id、名字与存储字节，不解析正文与坐标迁移（首页用量卡片）。 */
        sizes(): Promise<{id: string; name: string; bytes: number}[]>;
    };
    /** 房间库：草稿按 `RoomDraftBase` 比较后写入，版本不可变。 */
    rooms: {
        open(): Promise<RoomLibraryStore>;
        heads(): Promise<RoomLibraryEntry[]>;
        /** 库底下的表原样（整库备份与本机用量按存着的行读）。 */
        database(): Promise<IDBPDatabase>;
    };
    behaviors: {
        open(): Promise<LocalDocuments>;
        /** 存着的行原样（`LocalGraphRecord` 的形状），读不出来的也在。 */
        rows(): Promise<unknown[]>;
        database(): Promise<IDBPDatabase>;
    };
    enemies: {open(): Promise<EnemyDraftDocuments>; database(): Promise<IDBPDatabase>};
    /** 装备、敌人预设、音频、组合模型、导入模型、动作：每种一张记录表。 */
    records(kind: LocalRecordKind): Promise<RecordLibrary>;
}

/** 房间、行为、敌人与记录库底下的表。库代码只有一份，浏览器给它 IndexedDB 库，本地地图工坊给它同样几张表的作品文件。 */
export interface WorkTables {
    rooms: TableOpener;
    behaviors: TableOpener;
    enemies: TableOpener;
    records: TableOpener;
}
const browserTables: WorkTables = {
    rooms: async onVersionChange => (await import('../forge/room/room-library-heads.ts')).openRoomLibraryDatabase(onVersionChange),
    behaviors: async onVersionChange => (await import('./storage/behavior-heads.ts')).openBehaviorDatabase(onVersionChange),
    enemies: async onVersionChange => (await import('./storage/enemy-drafts.ts')).openEnemyDraftDatabase(onVersionChange),
    records: onVersionChange => openLocalRecordsDatabase(onVersionChange)
};
/** 房间、行为、敌人与记录库，开在给定的表上（Rundown 另有实现）。 */
export function worksOver(tables: WorkTables): Omit<WorkStorage, 'rundowns'> {
    return {
        rooms: {
            open: async () => (await import('../forge/room/room-library-store.ts')).openRoomLibraryStore(tables.rooms),
            heads: async () => (await import('../forge/room/room-library-heads.ts')).listRoomLibraryHeads(tables.rooms),
            database: () => tables.rooms()
        },
        behaviors: {
            open: async () => (await import('./storage/behavior-documents.ts')).openLocalGraphDocuments(tables.behaviors),
            rows: async () => (await import('./storage/behavior-heads.ts')).readBehaviorRows(tables.behaviors),
            database: () => tables.behaviors()
        },
        enemies: {
            open: async () => {
                const [{openEnemyDraftDocuments}, {DRAFT_FORMAT, DRAFT_VERSION}] = await Promise.all([
                    import('./storage/enemy-drafts.ts'),
                    import('../forge/enemy/enemy-draft-format.ts')
                ]);
                return openEnemyDraftDocuments({format: DRAFT_FORMAT, version: DRAFT_VERSION}, tables.enemies);
            },
            database: () => tables.enemies()
        },
        // 记录库很小、到处都静态引着，不单独分块。local-records.ts 的 listLocalRecords 反过来经这里开库，两边都只在调用时取对方。
        records: kind => openLocalRecords(kind, tables.records)
    };
}

/** 导出包交到哪：网站是浏览器下载。完成（或失败）后才返回。 */
export type ExportTarget = (archive: Uint8Array<ArrayBuffer>, filename: string) => Promise<void>;

/** 模型资源从哪取（`model-cache.ts` 取网络字节的唯一出口）。`retry` 为真时按网络抖动重试。 */
export type ResourceFetch = (url: string, init: RequestInit, options: {retry: boolean}) => Promise<Response>;

/** 内容包身份的存放处（键是 `forge-content-pack-identity:` 加种类与作品键）。同步读写：编辑器在渲染时就要身份。 */
export interface IdentityStorage {
    getItem(name: string): string | null;
    setItem(name: string, value: string): void;
    removeItem(name: string): void;
    /** 现存的全部键名与内容：查包名占用时一次读完。 */
    entries(): [name: string, value: string][];
}

const pageStorage = (): Storage => {
    const storage = globalThis.localStorage;
    if (!storage) throw Error('Local storage unavailable');
    return storage;
};
const browserIdentities: IdentityStorage = {
    getItem: name => pageStorage().getItem(name),
    setItem: (name, value) => pageStorage().setItem(name, value),
    removeItem: name => pageStorage().removeItem(name),
    entries: () => {
        const storage = pageStorage(),
            count = storage.length;
        if (!Number.isSafeInteger(count) || count < 0) throw Error('Local storage unavailable');
        return Array.from({length: count}, (_, index) => storage.key(index))
            .filter(name => name !== null)
            .map(name => [name, storage.getItem(name) ?? '']);
    }
};

export interface HostPorts {
    works: WorkStorage;
    identities: IdentityStorage;
    exportTarget: ExportTarget;
    fetchResource: ResourceFetch;
}

/** 浏览器的作品库实现。 */
const browserWorks: WorkStorage = {
    rundowns: {
        open: async () => (await import('./storage/map-storage.ts')).openProjectStore(),
        heads: async () => (await import('./storage/rundown-heads.ts')).listRundownHeads(),
        sizes: async () => (await import('./storage/rundown-heads.ts')).listRundownSizes()
    },
    ...worksOver(browserTables)
};

const browserPorts: HostPorts = {
    works: browserWorks,
    identities: browserIdentities,
    // 只读作品的页面（首页、作品库）也引这个文件：ZIP 编码与下载只在真导出时加载。
    exportTarget: async (archive, filename) => {
        const [{downloadBlob}, {zipBlob}] = await Promise.all([import('./lib/download-blob.ts'), import('../forge/lib/zip.ts')]);
        downloadBlob(zipBlob(archive), filename);
    },
    fetchResource: (url, init, {retry}) => (retry ? fetchWithRetry(url, init) : fetch(url, init))
};

let ports: HostPorts | null = null;
/** 本地程序在启动入口调用一次，换上它的实现（没给的接口沿用浏览器实现）。任何接口被读过之后再装会报错：
 *  一个页面里不会有两套实现混用。 */
export function installHostPorts(replacement: Partial<HostPorts>): void {
    if (ports) throw Error('Host ports are already in use; install them once at startup, before the first read');
    ports = Object.freeze({...browserPorts, ...replacement});
}
const current = (): HostPorts => (ports ??= Object.freeze(browserPorts));

/** 已保存作品的作品库。 */
export const workStorage = (): WorkStorage => current().works;
/** 内容包身份。浏览器里在页面存储；本地工坊里跟着作品文件走。 */
export const identityStorage = (): IdentityStorage => current().identities;
/** 交出一个导出包。 */
export const exportTarget = (archive: Uint8Array<ArrayBuffer>, filename: string): Promise<void> => current().exportTarget(archive, filename);
/** 取一份模型资源的网络字节。 */
export const fetchResource: ResourceFetch = (url, init, options) => current().fetchResource(url, init, options);
