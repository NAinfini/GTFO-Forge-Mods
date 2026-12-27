import {recentWorkLocation} from '../../shared/storage/recent-work-location.ts';
import {listLocalWorks, type LocalWorkHead} from '../../shared/storage/local-works.ts';
import type {RecentKind} from '../../shared/storage/work-kinds.ts';
import {mapLocationUrl, pageRoutes} from '../../forge/page-routes.ts';

export interface RecentWork extends LocalWorkHead {
    /** 跨类别唯一，作为列表的 key。 */
    key: string;
    /** 在它自己的编辑器里打开这份作品的站内地址。 */
    href: string;
}

const editorHref: Record<RecentKind, (id: string) => string> = {
    rundown: id => mapLocationUrl('rundown', id),
    weapon: id => '/workshop?project=' + encodeURIComponent(id),
    behavior: id => '/logic?document=' + encodeURIComponent(id),
    enemy: id => '/enemy-editor?project=' + encodeURIComponent(id),
    room: id => '/room-editor?document=' + encodeURIComponent(id),
    audio: id => '/audio?local=' + encodeURIComponent(id),
    model: id => pageRoutes.find(page => page.id === 'model-workshop')!.path + '?model=' + encodeURIComponent(id)
};

/** 本机作品库的一次只读快照，按最近保存排序；读不出来的库按类别报出。 */
export async function loadRecentWorks(): Promise<{works: RecentWork[]; failures: RecentKind[]}> {
    const {works, failures} = await listLocalWorks();
    return {
        works: works.map(work => {
            // 模型的 id 自带「model:」前缀，直接作 key。
            const key = work.kind === 'model' ? work.id : work.kind + ':' + work.id;
            return {...work, key, href: recentWorkLocation(work.kind, key, editorHref[work.kind](work.id))};
        }),
        failures
    };
}

export const recentWorksQueryKey = ['home', 'recent-works'] as const;
