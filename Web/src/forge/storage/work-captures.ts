// 本机作品的预览图（U-STORAGE-UI）：保存被本机确认时，从编辑器的 3D 预览截的一张小图。
//
// 它只是作品的派生展示数据：单独一个 IndexedDB 库，按「作品种类 + 作品 id」存，不进作品文档、导出包、
// 内容 hash 或版本号；作品删除时一起删，没有截图的作品在卡片上显示它所基于的原版模板的图。放在 forge/storage 是因为
// 房间库（forge/room/room-library-store.ts）删除房间时也要删它，而 forge 引不到 shared/storage。
import {openDatabase, transactionDone} from './database.ts';
import {isRecord, errorMessage} from '../json.ts';
import {createListeners} from '../lib/listeners.ts';
import type {IDBPObjectStore} from 'idb';
import {settled} from './transaction-settle.ts';

const DATABASE_NAME = 'gtfo-forge-work-captures';
const DATABASE_VERSION = 1;
const STORE_NAME = 'captures';

const listeners = createListeners<[string]>();
/** 本页里有预览图写入或删除时通知：选模板界面据此重读，不必等下次打开。 */
export const onWorkCapturesChanged = listeners.subscribe;
const changed = listeners.emit;

// 截图没成的原因，按作品记在本页内存里：卡片据此在（可能是模板的）图上标出「预览图没截成」和原因。
// 存下一张图或删掉作品时清掉；不进预览图库，刷新页面就没有了——下一次打开编辑器会重截。
const failures = new Map<string, Map<string, string>>();
/** 记下一件作品的截图失败（截图抛错或存不进去），同时写进开发控制台。 */
export function reportWorkCaptureFailure(kind: string, id: string, error: unknown): void {
    console.error(`Work capture failed for ${kind} ${id}:`, error);
    const reasons = failures.get(kind) ?? new Map<string, string>();
    failures.set(kind, reasons);
    reasons.set(id, errorMessage(error));
    changed(kind);
}
/** 这一种作品里上次截图没成的作品，按作品 id 给出原因。 */
export function workCaptureFailures(kind: string): ReadonlyMap<string, string> {
    return new Map(failures.get(kind));
}
const clearFailure = (kind: string, id: string) => {
    failures.get(kind)?.delete(id);
};

type CaptureObjectStore<M extends 'readonly' | 'readwrite'> = IDBPObjectStore<unknown, [typeof STORE_NAME], typeof STORE_NAME, M>;
async function run<R, M extends 'readonly' | 'readwrite'>(mode: M, operation: (store: CaptureObjectStore<M>) => Promise<R>): Promise<R> {
    const database = await openDatabase(DATABASE_NAME, DATABASE_VERSION, {
        upgrade: next => {
            if (!next.objectStoreNames.contains(STORE_NAME)) next.createObjectStore(STORE_NAME);
        },
        unavailable: 'Work preview storage is unavailable'
    });
    try {
        const transaction = database.transaction(STORE_NAME, mode),
            done = transactionDone(transaction, 'Work previews');
        try {
            const result = await operation(transaction.store);
            await done;
            return result;
        } catch (error) {
            await settled(done);
            throw error;
        }
    } finally {
        database.close();
    }
}

/** 这台设备上的预览图库，`kind` 是作品所在的库（weapon / enemy / room …），`id` 是作品在那个库里的身份。
 *  每次读写各开一次连接：截图只在保存与打开选模板界面时发生，不值得常驻一个连接。 */
export const workCaptures = {
    async put(kind: string, id: string, image: Blob): Promise<void> {
        await run('readwrite', async store => {
            await store.put({kind, id, image, capturedAt: Date.now()}, [kind, id]);
        });
        clearFailure(kind, id);
        changed(kind);
    },
    /** 这一种作品的全部预览图，按作品 id。 */
    list: async (kind: string): Promise<Map<string, Blob>> => (await workCaptures.listKinds([kind])).get(kind)!,
    /** 几种作品的全部预览图，按种类再按作品 id；一次连接、一个读事务读完。 */
    listKinds: (kinds: readonly string[]) =>
        run('readonly', async store => {
            const result = new Map<string, Map<string, Blob>>();
            await Promise.all(
                kinds.map(async kind => {
                    // 数组键里字符串排在数组之前，[kind, []] 就是这一种作品全部字符串 id 的上界。
                    const rows = await store.getAll(IDBKeyRange.bound([kind], [kind, []]));
                    const images = new Map<string, Blob>();
                    for (const row of rows)
                        if (isRecord(row) && row.kind === kind && typeof row.id === 'string' && row.image instanceof Blob) images.set(row.id, row.image);
                    result.set(kind, images);
                })
            );
            return result;
        }),
    /** 删掉一件作品的预览图；本来就没有也不报错。 */
    async remove(kind: string, id: string): Promise<void> {
        await run('readwrite', store => store.delete([kind, id]));
        clearFailure(kind, id);
        changed(kind);
    }
};
