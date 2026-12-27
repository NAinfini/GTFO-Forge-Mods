import type {QueryClient} from '@tanstack/react-query';
import {localDocumentKey} from '../../shared/storage/equipment-heads.ts';
import type {RecentKind} from '../../shared/storage/work-kinds.ts';
import type {RecentWork} from './recent-works.ts';
import {workStorage} from '../../shared/host-ports.ts';

// 首页「继续上次」那一件能不能打开。首页的作品列表只读各库的元数据（名字、时间），读不出原因；这里在
// 卡片画出来之后，用那件作品所在工坊自己的读取再读一遍，得到的原因和工坊作品页、打开时说的是同一句。
// 每种工坊的读取都按需加载，不让首页一开始就带上房间模型、行为图解析器或敌人档案。

type Check = (id: string, client: QueryClient, name: string) => Promise<string | null>;

const checks: Record<RecentKind, Check> = {
    room: async id => {
        const store = await workStorage().rooms.open();
        try {
            return (await store.read()).entries.find(entry => entry.id === id)?.unreadable ?? null;
        } finally {
            store.close();
        }
    },
    // 只读这一件：首页卡片上的名字就是行为库显示的名字。校验行为文档要用行为工坊的数据表，先加载，和工坊打开库时一样。
    behavior: async (id, _client, name) => {
        const [{openGraphDocumentStore}, {logicReadFailureMessage}, {preloadDataResources}, {logicHomeDataResources}] = await Promise.all([
            import('../logic/logic-store.ts'),
            import('../logic/logic-errors.ts'),
            import('../../forge/lib/data-resource.ts'),
            import('../../forge/lib/data-resource-paths.ts')
        ]);
        await preloadDataResources(logicHomeDataResources);
        const store = await openGraphDocumentStore();
        try {
            await store.get(localDocumentKey(id));
            return null;
        } catch (error) {
            return logicReadFailureMessage(error, name);
        } finally {
            store.close();
        }
    },
    rundown: async id => {
        const [{openDocumentStore}, {validateRundown}, {corruptLocalRundown}] = await Promise.all([
            import('../../shared/storage/document-store.ts'),
            import('../../forge/map/map-rundown.ts'),
            import('../../forge/map/map-document.ts')
        ]);
        const local = await workStorage().rundowns.open();
        try {
            const store = await openDocumentStore('rundown', local, data => validateRundown(data));
            try {
                return corruptLocalRundown((await store.list()).find(row => row.id === id));
            } finally {
                store.close();
            }
        } finally {
            local.close();
        }
    },
    enemy: async (id, client) => {
        const workspace = await openHomeEnemyWorkspace(client);
        try {
            return workspace.problems.find(problem => problem.id === id)?.detail ?? null;
        } finally {
            workspace.close();
        }
    },
    weapon: async id => {
        const {brokenEquipmentText, readEquipment} = await import('../../shared/storage/equipment-backup.ts');
        const broken = (await readEquipment()).broken.find(row => row.id === id);
        return broken ? brokenEquipmentText(broken) : null;
    },
    model: async id => {
        const {listComposedModels} = await import('../../shared/storage/composed-models.ts');
        return (await listComposedModels()).unreadable.find(row => row.id === id)?.unreadable ?? null;
    },
    audio: async id => {
        const {listAudioRows} = await import('../../shared/storage/audio-library.ts');
        return (await listAudioRows()).find(row => row.id === id)?.unreadable ?? null;
    }
};

/** 这件作品打不开的原因；打得开返回 null。 */
export function recentWorkUnreadable(work: RecentWork, client: QueryClient): Promise<string | null> {
    return checks[work.kind](work.id, client, work.name);
}

/** The enemy workshop as the home page reads it: its sources, with the data its checks need loaded first. */
export async function openHomeEnemyWorkspace(client: QueryClient) {
    const [{EnemyWorkspace, enemySourcesQuery}, {preloadDataResources}, {enemyHomeDataResources}] = await Promise.all([
        import('../enemy-editor/enemy-workspace.ts'),
        import('../../forge/lib/data-resource.ts'),
        import('../../forge/lib/data-resource-paths.ts')
    ]);
    await preloadDataResources(enemyHomeDataResources);
    return EnemyWorkspace.open(await client.fetchQuery(enemySourcesQuery));
}
