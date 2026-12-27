import {workOriginOf} from '../../forge/published-project-identity.ts';
import * as React from 'react';
import {useLocation, useNavigate} from '@tanstack/react-router';
import {useQuery} from '@tanstack/react-query';
import {ArrowLeft, RefreshCw} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {loadPublishedProject} from '../../shared/api/published-projects.ts';
import {Button} from '../../shared/ui/button.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {PageLoading} from '../../shared/ui/loading-state.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {sharedRoomRoot, validateAuthoringProject} from '../../forge/authoring-projects.ts';
import {createRoomDocument} from '../../forge/room/room-library-model.ts';
import {loadRoomSources, type RoomSourceContext} from '../../forge/room/room-library-sources.ts';
import type {RoomLibraryStore} from '../../forge/room/room-library-store.ts';
import {RoomHome} from './room-home.tsx';
import {roomErrorText} from './room-editor-library.ts';
import type {RoomSession} from './room-session.ts';
import {createRoomPreparation, type RoomPreparation} from './room-preparation.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {roomEditorDataResources} from '../../forge/lib/data-resource-paths.ts';
import {workStorage} from '../../shared/host-ports.ts';

// 房间编辑器页（FORGE-FRAMEWORK §4.5 W3）：`/room-editor` 是首页，`?document=` 打开一间房，`?share=` 把社区里的
// 一间复制成自己的再打开。打开后的编辑器是共享外壳（room-editor.tsx）。

/** Room sources are the locked catalog of this build: read once and shared by every visit. */
const roomSourcesQuery = {queryKey: ['room-sources'], queryFn: () => loadRoomSources(), staleTime: Infinity, gcTime: Infinity} as const;
const documentOf = (search: string) => new URLSearchParams(search).get('document');
const RoomEditor = React.lazy(async () => {
    await preloadDataResources(roomEditorDataResources);
    return import('./room-editor.tsx').then(module => ({default: module.RoomEditor}));
});
export function RoomEditorPage() {
    React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    // 离开时地址已经是下一页的了，那个查询不属于这一页。
    const routerNavigate = useNavigate(),
        search = useLocation({select: value => (value.pathname === '/room-editor' ? value.searchStr : null)});
    const navigate = React.useCallback(
        (next: Record<string, string>, replace = false) => routerNavigate({to: '/room-editor', search: next, replace} as never),
        [routerNavigate]
    );
    const sources = useQuery(roomSourcesQuery);
    // 本机房间库与这一页的寿命一起开关；热更新或重新挂载时换一份新的，旧的关掉。
    const [opened, setOpened] = React.useState<{store: RoomLibraryStore; signal: AbortSignal; work: RoomPreparation} | null>(null);
    const [failure, setFailure] = React.useState<string | null>(null);
    React.useEffect(() => {
        const lifetime = new AbortController();
        let store: RoomLibraryStore | null = null;
        workStorage()
            .rooms.open()
            .then(
                value => {
                    if (lifetime.signal.aborted) {
                        value.close();
                        return;
                    }
                    store = value;
                    setOpened({store: value, signal: lifetime.signal, work: createRoomPreparation(lifetime.signal)});
                },
                error => {
                    if (!lifetime.signal.aborted) setFailure(roomErrorText(error, 'roomEditorPage.libraryFailed'));
                }
            );
        return () => {
            lifetime.abort();
            setOpened(null);
            store?.close();
        };
    }, []);
    const id = search === null ? null : documentOf(search),
        share = search === null ? null : new URLSearchParams(search).get('share'),
        returnTo = search === null ? null : new URLSearchParams(search).get('return');
    // `?return=` 是从地图「在房间工坊中编辑」跳来时回去的站内地址：返回按钮回到那里（和模型工坊同一个约定）。
    const back = returnTo && /^\/(?!\/)/.test(returnTo) ? returnTo : null;
    // 社区里的一间：复制成自己的一份草稿再打开，文件里写上署名。
    React.useEffect(() => {
        if (!opened || !share || !sources.data) return;
        const {store, signal} = opened,
            trusted = sources.data;
        void (async () => {
            const published = await loadPublishedProject(share, 'room', signal);
            const project = await validateAuthoringProject('room', published.item.project, {roomSources: async () => trusted}),
                upstream = sharedRoomRoot(project);
            const copy = structuredClone(upstream.document);
            copy.id = createRoomDocument().id;
            copy.origin = workOriginOf(published.metadata);
            await store.adopt(project, copy);
            if (!signal.aborted) await navigate({document: copy.id}, true);
        })().catch(error => {
            if (!signal.aborted) {
                notify(roomErrorText(error, 'roomEditorPage.shareFailed'), {id: 'room-editor-error'});
                void navigate({}, true);
            }
        });
    }, [opened, share, sources.data, navigate]);
    const failed = failure ?? (sources.error ? roomErrorText(sources.error, 'roomEditorPage.sourcesFailed') : null);
    if (failed)
        return (
            <main className="flex size-full" data-room-editor-page="true" data-room-mode="library">
                <StatusPage
                    size="area"
                    kind="failed"
                    title={t('editorShell.loadFailed')}
                    body={failed}
                    actions={
                        <Button onClick={() => window.location.reload()}>
                            <RefreshCw />
                            {t('status.client.reload')}
                        </Button>
                    }
                />
            </main>
        );
    if (!opened || share)
        return (
            <main className="flex size-full min-h-0 flex-col" data-room-editor-page="true" data-room-mode="library" aria-busy="true">
                <PageLoading label={t('roomEditorPage.loading')} />
            </main>
        );
    if (id) {
        if (!sources.data)
            return (
                <main className="flex size-full min-h-0 flex-col" data-room-editor-page="true" data-room-mode="editor" aria-busy="true">
                    <PageLoading editor label={t('roomEditorPage.readingRoomSources')} />
                </main>
            );
        return (
            <OpenRoom
                key={id}
                work={opened.work}
                store={opened.store}
                sources={sources.data}
                id={id}
                onBack={back ? () => void routerNavigate({href: back} as never) : () => void navigate({})}
                backLabel={back?.startsWith('/map') ? t('roomEditorPage.backToMap') : undefined}
            />
        );
    }
    return (
        <RoomHome
            work={opened.work}
            store={opened.store}
            sources={sources.data ?? null}
            signal={opened.signal}
            onOpen={next => void navigate({document: next})}
            onShare={next => void navigate({share: next})}
        />
    );
}

/** 读这间房（草稿或最近的版本、来源闭包与可信目录）；读不出来写出原因并给「重试」。 */
function OpenRoom({
    store,
    sources,
    id,
    onBack,
    backLabel,
    work
}: {
    store: RoomLibraryStore;
    sources: RoomSourceContext;
    id: string;
    onBack: () => void;
    backLabel?: string;
    work: RoomPreparation;
}) {
    const [attempt, setAttempt] = React.useState(0);
    const [state, setState] = React.useState<{session: RoomSession} | {error: string} | null>(null);
    React.useEffect(() => {
        const operation = new AbortController();
        let live = true;
        setState(null);
        work.open(id, operation.signal).then(
            data => {
                if (live) setState({session: {...data, store, sources}});
            },
            error => {
                if (!live) return;
                const message = roomErrorText(error, 'roomEditorPage.openFailed');
                setState({error: message});
                notify(message, {id: 'room-editor-error'});
            }
        );
        return () => {
            live = false;
            operation.abort();
        };
    }, [store, sources, id, attempt, work]);
    if (state && 'session' in state)
        return (
            <React.Suspense fallback={<PageLoading editor label={t('loading.opening')} />}>
                <RoomEditor session={state.session} onBack={onBack} backLabel={backLabel} />
            </React.Suspense>
        );
    return (
        <main className="flex size-full min-h-0 flex-col" data-room-editor-page="true" data-room-mode="editor" aria-busy={!state}>
            {!state ? (
                <PageLoading editor label={t('loading.opening')} />
            ) : (
                <StatusPage
                    size="area"
                    kind="failed"
                    title={t('roomEditorPage.missingRoom')}
                    body={state.error}
                    actions={
                        <>
                            <Button onClick={() => setAttempt(value => value + 1)}>
                                <RefreshCw />
                                {t('common.action.retry')}
                            </Button>
                            <Button variant="outline" onClick={onBack}>
                                <ArrowLeft />
                                {t('roomEditorPage.backToLibrary')}
                            </Button>
                        </>
                    }
                />
            )}
        </main>
    );
}
