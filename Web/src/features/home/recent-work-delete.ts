import type {QueryClient} from '@tanstack/react-query';
import {t} from '../../shared/i18n/i18n.ts';
import {confirm} from '../../shared/ui/alert-dialog.tsx';
import {confirmDeleteUnreadable, deleteWork, type RecycleBinSource} from '../../shared/ui/recycle-bin.tsx';
import type {RecentKind} from '../../shared/storage/work-kinds.ts';
import type {RecentWork} from './recent-works.ts';
import {openHomeEnemyWorkspace} from './recent-work-check.ts';
import {workStorage} from '../../shared/host-ports.ts';

// 首页上删一件作品：和它所在工坊一样按身份走本机的删除路径，进回收区、可撤销。打不开的作品不读内容、不转换：
// 各库的存储对读不出来的那一行直接按原始字节放进回收区。首页还不知道哪些作品打不开（只有「继续上次」那一件查过），
// 所以这里不区分——能读的和不能读的走同一条删除，打不开的先确认。

interface Target {
    remove: () => Promise<string | null>;
    source: RecycleBinSource;
    close: () => void;
}
/** work 为 null 时只打开存储（撤销放回用），不查这件作品。 */
type Open = (work: RecentWork | null, client: QueryClient) => Promise<Target>;

const opens: Partial<Record<RecentKind, Open>> = {
    room: async work => {
        const store = await workStorage().rooms.open();
        return {remove: () => store.remove(work!.id), source: store, close: () => store.close()};
    },
    // 按身份删这一件，不读整个行为库；读不出来的那一行由存储原样放进回收区。
    behavior: async work => {
        const [{openGraphDocumentStore}, {localDocumentKey}] = await Promise.all([
            import('../logic/logic-store.ts'),
            import('../../shared/storage/equipment-heads.ts')
        ]);
        const store = await openGraphDocumentStore();
        const remove = async () => (await store.remove(localDocumentKey(work!.id))) ?? Promise.reject(Error(t('documents.missing')));
        return {remove, source: store, close: () => store.close()};
    },
    rundown: async work => {
        const [{openDocumentStore}, {validateRundown}, {corruptLocalRundown}, {recycleUnreadableRundown, rundownRecycleSource}] = await Promise.all([
            import('../../shared/storage/document-store.ts'),
            import('../../forge/map/map-rundown.ts'),
            import('../../forge/map/map-document.ts'),
            import('../../shared/storage/unreadable-rundown.ts')
        ]);
        const local = await workStorage().rundowns.open();
        let store: Awaited<ReturnType<typeof openDocumentStore<ReturnType<typeof validateRundown>>>>;
        try {
            store = await openDocumentStore('rundown', local, data => validateRundown(data));
        } catch (error) {
            local.close();
            throw error;
        }
        try {
            const row = work ? (await store.list()).find(entry => entry.id === work.id) : undefined;
            if (work && !row) throw Error(t('documents.missing'));
            const remove = () => (corruptLocalRundown(row) ? recycleUnreadableRundown(row!.id, row!.name) : store.remove(row!.key));
            return {
                remove,
                source: rundownRecycleSource(store),
                close: () => {
                    store.close();
                    local.close();
                }
            };
        } catch (error) {
            store.close();
            local.close();
            throw error;
        }
    },
    enemy: async (work, client) => {
        const workspace = await openHomeEnemyWorkspace(client);
        const key = work && (workspace.problems.find(problem => problem.id === work.id) ?? workspace.rows.find(row => row.draft.id === work.id))?.key;
        if (work && !key) {
            workspace.close();
            throw Error(t('documents.missing'));
        }
        return {remove: () => workspace.store.remove(key!), source: workspace.store, close: () => workspace.close()};
    },
    model: async work => {
        const {recycleModelWork, modelRecycleBin} = await import('../model-workshop/model-workshop-works.ts');
        return {remove: () => recycleModelWork(work!.id), source: modelRecycleBin, close: () => {}};
    },
    weapon: async work => {
        const [{openLibraryDocuments}, {localDocumentKey}] = await Promise.all([
            import('../../shared/storage/document-library.ts'),
            import('../../shared/storage/equipment-heads.ts')
        ]);
        const store = await openLibraryDocuments('weapon');
        return {remove: () => store.remove(localDocumentKey(work!.id)), source: store, close: () => store.close()};
    }
};

export const canDeleteRecentWork = (kind: RecentKind) => kind in opens || kind === 'audio';

/** 音频库没有回收区，删除就是永久的（和音频页同一句确认），读得出来的和读不出来的一样。 */
async function deleteAudioWork(work: RecentWork): Promise<boolean> {
    const {removeFromAudioLibrary} = await import('../../shared/storage/audio-library.ts');
    if (
        !(await confirm({
            title: t('customAudio.removeTitle'),
            message: t('customAudio.removeBody', {name: work.name}),
            confirmLabel: t('customAudio.deletePermanently'),
            danger: true
        }))
    )
        return false;
    await removeFromAudioLibrary(work.id);
    return true;
}

/** 删一件首页上的作品。`unreadable` 为真时先确认（和工坊里删打不开的作品同一句）。返回是否真的删掉了。 */
export async function deleteRecentWork(work: RecentWork, client: QueryClient, unreadable: boolean): Promise<boolean> {
    if (work.kind === 'audio') return deleteAudioWork(work);
    const open = opens[work.kind];
    if (!open) return false;
    if (unreadable && !(await confirmDeleteUnreadable(work.name, t('common.action.delete')))) return false;
    const target = await open(work, client);
    let removed: boolean;
    try {
        removed = await deleteWork({
            name: work.name,
            remove: target.remove,
            source: {
                // 撤销发生在这次删除结束之后：重新打开一次存储再放回。
                restoreTrash: async trashId => {
                    const again = await open(null, client);
                    try {
                        return await again.source.restoreTrash(trashId);
                    } finally {
                        again.close();
                    }
                }
            },
            onRestored: () => void client.invalidateQueries({queryKey: ['home']})
        });
    } finally {
        target.close();
    }
    return removed;
}
