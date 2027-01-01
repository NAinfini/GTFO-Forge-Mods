// 本地工坊的回收区：数据目录里的 recycle 文件夹（FORGE-FRAMEWORK §3.7）。与浏览器回收区同一个接口；到期和手动清除送进系统回收站。
import {openBrowserRecycleBin, RECYCLE_MS, type RecycleBin, type RecycleEntry} from '../../forge/storage/recycle-bin.ts';
import type {RecycleRow, WorkRecycle} from '../desktop-host.ts';
import {decodeDocument, encodeDocument} from './desktop-tables.ts';

const entryOf = (row: RecycleRow): RecycleEntry => ({...row, payload: decodeDocument(row.payload)});

export function desktopRecycleBin(recycle: WorkRecycle): RecycleBin {
    /** 现存的行；到期的顺手清掉。 */
    async function rows(): Promise<RecycleRow[]> {
        const all = await recycle.list(),
            expired = all.filter(row => Date.now() - row.deletedAt >= RECYCLE_MS);
        for (const row of expired) await recycle.purge(row.trashId);
        return all.filter(row => !expired.includes(row));
    }
    return {
        list: async kind =>
            (await rows())
                .filter(row => !kind || row.kind === kind)
                .sort((a, b) => b.deletedAt - a.deletedAt)
                .map(entryOf),
        get: async trashId => {
            const row = (await rows()).find(candidate => candidate.trashId === trashId);
            return row && entryOf(row);
        },
        put: async entry => {
            const trashId = entry.trashId ?? crypto.randomUUID();
            await recycle.put({
                trashId,
                kind: entry.kind,
                workId: entry.workId,
                name: entry.name,
                deletedAt: Date.now(),
                payload: encodeDocument(entry.payload)
            });
            return trashId;
        },
        remove: trashId => recycle.remove(trashId),
        purge: trashId => recycle.purge(trashId),
        clear: async () => {
            for (const row of await recycle.list()) await recycle.purge(row.trashId);
        },
        close() {}
    };
}

/** 旧版本的回收区在页面存储里：逐行搬进数据目录，删除时间不变。搬到一半退出，剩下的下次启动接着搬。 */
export async function moveBrowserRecycleBin(recycle: WorkRecycle): Promise<void> {
    if (!(await indexedDB.databases()).some(database => database.name === 'gtfo-forge-recycle-bin')) return;
    const browser = await openBrowserRecycleBin();
    try {
        for (const row of await browser.list()) {
            await recycle.put({...row, payload: encodeDocument(row.payload)});
            await browser.remove(row.trashId);
        }
    } finally {
        browser.close();
    }
}
