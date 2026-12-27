import {t} from '../i18n/i18n.ts';
import {isRecord} from '../../forge/json.ts';
import {keepInRecycleBin, openRecycleBin, RecycleBinUnavailableError} from '../../forge/storage/recycle-bin.ts';
import type {RecycleBinSource} from '../ui/recycle-bin.tsx';
import {workStorage} from '../host-ports.ts';

// 读不出来的 Rundown 不解析、不转换：回收区原样保存 IndexedDB 那一行，放回时也原样写回。
// 地图作品库和首页共用这一份，所以两处的删除、撤销行为一致。

const tr = (key: string) => t(('map.' + key) as 'map.projectMissing');
const UNREADABLE_PAYLOAD = 'unreadableStoredRundown';

/** Rundown 的回收区：读不出来的那一行用原始字节放回，其余走存储自己的放回。 */
export function rundownRecycleSource(store: Pick<RecycleBinSource, 'listTrash' | 'purgeTrash' | 'restoreTrash'>): RecycleBinSource {
    return {
        listTrash: () => store.listTrash(),
        purgeTrash: id => store.purgeTrash(id),
        restoreTrash: async trashId => {
            const bin = await openRecycleBin();
            try {
                const row = await bin.get(trashId);
                if (row?.kind !== 'rundown' || !isRecord(row.payload) || !(UNREADABLE_PAYLOAD in row.payload)) return store.restoreTrash(trashId);
                const local = await workStorage().rundowns.open();
                try {
                    const id = await local.restoreUnreadableRecord(row.payload[UNREADABLE_PAYLOAD]);
                    await bin.remove(trashId);
                    return JSON.stringify([null, id]);
                } finally {
                    local.close();
                }
            } catch (error) {
                console.error('Cannot restore unreadable Rundown:', error);
                throw Error(tr('restoreUnreadableFailed'));
            } finally {
                bin.close();
            }
        }
    };
}

/** 把一份读不出来的 Rundown 按 id 原样放进回收区，再从本机删掉；返回回收区那一行的 id。 */
export async function recycleUnreadableRundown(id: string, name: string): Promise<string> {
    const local = await workStorage().rundowns.open();
    const bin: {current: Awaited<ReturnType<typeof openRecycleBin>> | null} = {current: null};
    try {
        const raw = await local.getUnreadableRecord(id);
        if (raw === null) throw Error(tr('projectMissing'));
        const open = async () => (bin.current ??= await openRecycleBin());
        const trashId = await keepInRecycleBin(open, {kind: 'rundown', workId: id, name, payload: {[UNREADABLE_PAYLOAD]: raw}});
        try {
            await local.removeUnreadableRecord(id, raw);
        } catch (error) {
            try {
                await bin.current?.remove(trashId);
            } catch (rollbackError) {
                console.error('Cannot roll back recycle entry:', rollbackError);
            }
            throw error;
        }
        return trashId;
    } catch (error) {
        if (error instanceof RecycleBinUnavailableError) throw error;
        console.error('Cannot delete unreadable Rundown:', error);
        throw Error(tr('deleteUnreadableFailed'));
    } finally {
        bin.current?.close();
        local.close();
    }
}
