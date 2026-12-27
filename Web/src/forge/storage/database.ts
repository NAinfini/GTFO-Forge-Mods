import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
// IndexedDB 的统一入口：库名、版本、仓库名和键路径仍由调用方给，打开、升级、挡住、版本变化、
// 事务结尾和报错文案只有这一份实现。
//
// 这个模块放在 forge/ 而不是 shared/storage，是因为 dependency-rules.json 的 forge-not-shared
// 只给 shared/i18n 开了口子：forge/room/room-library-store.ts 引不到 shared/storage。shared/ 引用
// forge/ 是既有方向（map-storage、document-store 都这样引用 forge 的编解码），所以共用模块落在
// 两边都够得着的位置，而不是让 forge 自己再写一套。
import {openDB, type IDBPDatabase, type IDBPTransaction} from 'idb';
import {applyMigrations, migrationPath, type MigrationStep} from '../migration.ts';

/** 升级事务：迁移步骤在它里面读写旧数据，只能 await 它自己的请求，否则浏览器会提前提交。 */
export type UpgradeTransaction = IDBPTransaction<unknown, string[], 'versionchange'>;

/** 浏览器是否提供 IndexedDB。没有它，任何本机库都读不了也写不了。 */
export const indexedDbAvailable = (): boolean => !!globalThis.indexedDB;

/** 统一的存储报错：`<上下文>: <原因>`，原始 DOMException 留在 cause 链上（容量判断要顺着链读）。 */
export function databaseFailure(context: string, reason: unknown): Error {
    const detail = reason instanceof Error ? reason.message : String(reason || 'Unknown IndexedDB error');
    return new Error(`${context}: ${detail}`, reason instanceof Error ? {cause: reason} : undefined);
}

interface DatabaseOptions {
    /** 升级建表；只在磁盘上的版本低于 `version` 时运行，必须只建缺失的仓库。 */
    upgrade: (database: IDBPDatabase) => void;
    /**
     * 读旧写新的迁移链（forge/migration.ts）：库从旧版本打开时，在升级事务里顺序执行，事务内任何一步失败都会中止升级，
     * 浏览器把库原样留在旧版本（这就是迁移前快照）。没传表示本库还没有公开格式要迁移。
     */
    migrations?: readonly MigrationStep<UpgradeTransaction>[];
    /** 别的标签页占着旧版本时的报错文案；不传就按浏览器默认一直等下去。 */
    blocked?: string;
    /** 浏览器没有 IndexedDB 时的报错文案。 */
    unavailable?: string;
    /** 别的标签页要升级时先关掉这个连接；调用方在这里把自己的状态一起置为关闭。 */
    onVersionChange?: () => void;
}

/** 打开库。被挡住时立刻按 `blocked` 报错，并把随后才开成的连接关掉，不占着旧版本。 */
export async function openDatabase(name: string, version: number, options: DatabaseOptions): Promise<IDBPDatabase> {
    if (!indexedDbAvailable()) throw Error(options.unavailable ?? englishErrorText('authoringMessages.englisherrors.storageUnavailable'));
    let rejectBlocked: (reason: unknown) => void = () => {};
    const blocked = new Promise<never>((_, reject) => {
        rejectBlocked = reject;
    });
    let migrationFailure: unknown,
        migrated: Promise<void> = Promise.resolve();
    // 失败时中止升级；事务可能已被浏览器提前提交（步骤 await 了不属于它的 promise），abort 会抛错，失败原因仍以 migrationFailure 为准。
    const failMigration = (error: unknown, transaction: UpgradeTransaction) => {
        migrationFailure = error;
        try {
            transaction.abort();
        } catch {
            /* 事务已结束 */
        }
    };
    const opening = openDB(name, version, {
        upgrade: (database, oldVersion, _newVersion, transaction) => {
            options.upgrade(database);
            if (!options.migrations || oldVersion === 0) return;
            try {
                const path = migrationPath(options.migrations, oldVersion, version);
                if (!path) throw Error(`${name}: no migration path from version ${oldVersion} to ${version}`);
                migrated = applyMigrations(path, transaction).then(
                    () => {},
                    error => failMigration(error, transaction)
                );
            } catch (error) {
                failMigration(error, transaction);
            }
        },
        ...(options.blocked ? {blocked: () => rejectBlocked(Error(options.blocked))} : {})
    });
    let database: IDBPDatabase;
    try {
        database = await Promise.race([opening, blocked]);
    } catch (error) {
        void opening.then(
            opened => opened.close(),
            () => {}
        );
        throw migrationFailure ?? error;
    }
    await migrated;
    if (migrationFailure !== undefined) {
        database.close();
        throw migrationFailure;
    }
    database.addEventListener('versionchange', () => {
        database.close();
        options.onVersionChange?.();
    });
    return database;
}

/** 比较后写入时库里已经不是调用方读到或写下的那一版：什么都不写，抛出带这个 `code` 的错误，消息给作者看。 */
export const WORK_CONFLICT = 'DOCUMENT_CONFLICT';
export const workConflict = (message = englishErrorText('documents.changedElsewhere')): Error & {code: string} =>
    Object.assign(new Error(message), {code: WORK_CONFLICT});

/** 只读事务里调用方用到的方法；结构类型，免得被 idb 的仓库名元组参数钉死。 */
export interface StoreReads {
    getAll(): Promise<unknown[]>;
    get(key: string): Promise<unknown>;
}

/** 打开一个作品库底下的表：浏览器是 IndexedDB 库，本地地图工坊是同样几张表的作品文件（shared/storage/desktop-tables.ts）。
 *  作品库代码经它拿库，`onVersionChange` 同 {@link openDatabase}。 */
export type TableOpener = (onVersionChange?: () => void) => Promise<IDBPDatabase>;

/** 事务结尾需要的东西：完成信号和浏览器给的原因。 */
export interface CompletingTransaction {
    readonly done: Promise<void>;
    readonly error: DOMException | null;
    readonly mode?: IDBTransactionMode;
}

const persistenceKey = 'gtfo-forge-persistence-denied';
let persistenceRequested = false;
/** Ask once on the first device write; a refusal stays visible until the browser grants persistence. */
function requestPersistentStorage(): void {
    if (persistenceRequested || typeof navigator === 'undefined') return;
    persistenceRequested = true;
    void (async () => {
        try {
            const storage = navigator.storage;
            const granted = !!storage?.persist && ((await storage.persisted?.()) || (await storage.persist()));
            if (granted) localStorage.removeItem(persistenceKey);
            else localStorage.setItem(persistenceKey, '1');
        } catch {
            try {
                localStorage.setItem(persistenceKey, '1');
            } catch {
                /* Settings still reports unavailable storage. */
            }
        }
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('forge-persistence-changed'));
    })();
}
export async function persistentStorageStatus(): Promise<'granted' | 'denied' | 'pending'> {
    try {
        if (await navigator.storage?.persisted?.()) return 'granted';
        return localStorage.getItem(persistenceKey) === '1' ? 'denied' : 'pending';
    } catch {
        return 'denied';
    }
}

/** 事务结尾：成功 resolve，失败或中止按 `<上下文>: <原因>` 报错；浏览器没给原因时保留原来的文案。 */
export function transactionDone(transaction: CompletingTransaction, context: string): Promise<void> {
    if (transaction.mode === 'readwrite') requestPersistentStorage();
    return transaction.done.catch(error => {
        if (transaction.error) throw databaseFailure(context, transaction.error);
        if (error instanceof DOMException && error.name === 'AbortError') throw databaseFailure(context, 'transaction aborted');
        throw databaseFailure(context, error);
    });
}
