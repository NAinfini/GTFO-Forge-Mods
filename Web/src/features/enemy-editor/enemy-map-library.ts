import {workOriginOf} from '../../forge/published-project-identity.ts';
import {useCallback, useEffect} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {enemySourceStamp} from '../../forge/enemy/enemy-source.ts';
import {EnemyWorkspace, enemySourcesQuery, type EnemySources, type EnemyStorageProblem, type EnemyWorkRow} from './enemy-workspace.ts';
import type {EnemySourceStamp} from '../../forge/map/map-types.ts';
import {onWorkshopSaved} from '../../shared/lib/workshop-change.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {isPublishedProjectId} from '../../forge/published-project-id.ts';
import type {PublishedProjectSelection} from '../../shared/api/published-projects.ts';

interface EnemyMapWork extends EnemyWorkRow {
    stamp: EnemySourceStamp;
}
export interface EnemyMapLibrary {
    sources: EnemySources;
    works: EnemyMapWork[];
    problems: EnemyStorageProblem[];
}
export interface EnemyMapLibraryState {
    library?: EnemyMapLibrary;
    loading: boolean;
    error?: unknown;
}
export interface EnemyMapLibraryReader extends EnemyMapLibraryState {
    refresh: () => Promise<EnemyMapLibrary>;
}

/** 每次读取新开作品存储，避免另一页签保存后仍使用旧 DocumentStore 的内存副本。 */
export async function readEnemyMapLibrary(sources: EnemySources): Promise<EnemyMapLibrary> {
    const workspace = await EnemyWorkspace.open(sources);
    try {
        return {
            sources,
            works: await Promise.all(workspace.rows.map(async row => ({...row, stamp: await enemySourceStamp(row.draft)}))),
            problems: workspace.problems
        };
    } finally {
        workspace.close();
    }
}

/** 这是作品库读取结果，工程里只保存放入时的来源标记，不另存版本表。 */
export function useEnemyMapLibrary(): EnemyMapLibraryReader {
    const client = useQueryClient();
    const query = useQuery({
        queryKey: ['enemy-map-library'],
        queryFn: async () => readEnemyMapLibrary(await client.ensureQueryData(enemySourcesQuery)),
        staleTime: 0,
        refetchOnMount: 'always',
        refetchOnWindowFocus: 'always',
        retry: false
    });
    // 共用存储的保存通知包含跨页签广播；没有选中敌人时，顶栏检查也能收到新内容。
    useEffect(
        () =>
            onWorkshopSaved(() => {
                void query.refetch();
            }),
        [query.refetch]
    );
    const refresh = useCallback(async () => {
        // refetch 的观察者结果在被另一订阅者取消时可能仍带旧 data。显式核对必须得到本次读取或失败。
        try {
            await client.cancelQueries({queryKey: ['enemy-map-library'], exact: true});
            return await client.fetchQuery({
                queryKey: ['enemy-map-library'],
                queryFn: async () => readEnemyMapLibrary(await client.ensureQueryData(enemySourcesQuery)),
                staleTime: 0,
                retry: false
            });
        } catch (error) {
            throw Error(t('enemy.mapLibraryUnavailable'), {cause: error});
        }
    }, [client]);
    return {library: query.data, loading: query.isFetching, error: query.error ?? undefined, refresh};
}

/** One of the author's enemy works, ready to go into a level: the map's enemy picker and the map's `enemy.useWork` command load it here.
 *  `key` is the work's storage key: the id the enemy workshop, site_open and catalog/enemies give it. */
export async function loadEnemyWorkVariant(library: EnemyMapLibrary, key: string, signal?: AbortSignal) {
    const work = library.works.find(row => row.key === key);
    if (!work || library.problems.some(row => row.id === work.draft.id)) throw Error(t('enemy.mapWorkUnavailable'));
    const draft = work.draft,
        {prototypeById} = await import('../../forge/enemy/enemy-editor-model.ts'),
        prototype = prototypeById(library.sources.profile, draft.prototypeId);
    if (!prototype) throw Error(t('enemy.mapWorkUnavailable'));
    const {loadEnemyMapVariant} = await import('./enemy-map-variant.ts');
    return loadEnemyMapVariant(draft, prototype, signal);
}
/** The author's enemy works as the map's reader lists them. */
export async function readEnemyWorks(signal: AbortSignal) {
    return readEnemyMapLibrary(await enemySourcesQuery.queryFn({signal}));
}
/** A community enemy as one of the author's works (its storage key): the copy already in the library, else a new copy imported from it. */
export async function communityEnemyWork(library: EnemyMapLibrary, picked: PublishedProjectSelection, signal: AbortSignal): Promise<string> {
    const existing = library.works.find(row => row.draft.origin?.id === picked.source.id)?.key;
    if (existing) return existing;
    const workspace = await EnemyWorkspace.open(library.sources);
    try {
        return await workspace.import(picked.item.project, workOriginOf(picked.metadata), signal);
    } finally {
        workspace.close();
    }
}
/** One of the author's enemy works, or a community enemy by its publication id (copied into the works first), ready for a level. */
export async function enemyWorkVariant(id: string, signal: AbortSignal) {
    const library = await readEnemyWorks(signal);
    if (!isPublishedProjectId(id)) return loadEnemyWorkVariant(library, id, signal);
    const {loadPublishedProject} = await import('../../shared/api/published-projects.ts');
    const key = await communityEnemyWork(library, await loadPublishedProject(id, 'enemy', signal), signal);
    return loadEnemyWorkVariant(await readEnemyWorks(signal), key, signal);
}
