import './map.css';
import './map-workbench.css';
import './map-redesign.css';
import {lazy, Suspense, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter, useSearch} from '@tanstack/react-router';
import {t} from '../../shared/i18n/i18n.ts';
import {parseUrlSearch, stringifyUrlSearch} from '../../shared/lib/url-search.ts';
import {PageLoading} from '../../shared/ui/loading-state.tsx';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import {localDocumentKey} from '../../shared/storage/equipment-heads.ts';
import {useEditorCommands, type EditorCommand} from '../../shared/editor/commands.ts';
import {mapLocation} from '../../forge/page-routes.ts';
import {MapState, useMapStore} from './state/map-state.ts';
import type {NativeEditorController} from './inspector/map-native-editor.tsx';
import {WorkLibraryPage, NewRundownDialog} from './library/work-library.tsx';

// 地图页：地址决定画面——作品库（`/map`）、一份 Rundown 的 Rundown 页（`?rundown=`）、其中一关（`&expedition=`）。
// 作品、选中与视图都在 MapState；Rundown 页与一关各是共享外壳上的一份编辑器定义。

const NEW_RUNDOWN = 'Alt+Shift+N';
const MapUseInLevel = lazy(() => import('./map-use-in-level.tsx').then(module => ({default: module.MapUseInLevel})));

export function MapPage() {
    const router = useRouter();
    const [state, setState] = useState<MapState | null>(null);
    const lifetime = useRef<{
        router: typeof router;
        state: MapState;
        native: NativeEditorController | null;
        live: boolean;
        disposed: boolean;
    } | null>(null);
    useEffect(() => {
        const dispose = (entry: NonNullable<typeof lifetime.current>) => {
            if (entry.disposed) return;
            entry.disposed = true;
            entry.native?.dispose();
            entry.state.dispose();
        };
        let current = lifetime.current;
        if (!current || current.router !== router || current.disposed) {
            if (current) dispose(current);
            const created = new MapState({
                navigate: (href, replace = false) => {
                    const url = new URL(href, location.origin);
                    return router.navigate({to: url.pathname, search: parseUrlSearch(url.search) as never, hash: url.hash.slice(1) || undefined, replace});
                },
                location: () => ({href: location.href, pathname: location.pathname, search: location.search})
            });
            const entry = {router, state: created, native: null, live: true, disposed: false};
            current = entry;
            lifetime.current = entry;
            void created.initialize().catch(error => {
                if (entry.live && !created.closed) created.report(error);
            });
        }
        const entry = current;
        entry.live = true;
        setState(entry.state);
        return () => {
            entry.live = false;
            // Fast Refresh/StrictMode replays this effect synchronously. Keep the
            // mounted owner alive through replay, but dispose on real departure.
            queueMicrotask(() => {
                if (!entry.live) dispose(entry);
            });
        };
    }, [router]);
    return (
        <div className="flex h-full min-h-0 flex-col" data-page="map" data-router-page="map">
            {state ? <MapScreens state={state} owner={lifetime.current!} /> : null}
        </div>
    );
}

// 离开拦截只有编辑器外壳那一处（Rundown 页与一关各是一个外壳）：换地址前先交出字段草稿并等存盘，存不上才问一次。
function MapScreens({state, owner}: {state: MapState; owner: {native: NativeEditorController | null}}) {
    const MapEditorScreens = useMemo(
        () =>
            lazy(async () => {
                const [, module] = await Promise.all([state.prepareEditor(), import('./map-editor-screens.tsx')]);
                return {default: module.MapEditorScreens};
            }),
        [state]
    );
    // 画面只跟随已经加载完成的那次导航：路由状态里的当前地址在根路由 beforeLoad 预载新页面数据期间就已换成目标地址，
    // 此时按它挂编辑器会在数据就绪前求值编辑器模块。当前匹配的 search 要到加载完成才更新。
    const searchStr = useSearch({from: '/map', select: stringifyUrlSearch});
    const location = mapLocation(searchStr);
    const [layout] = useMapStore(state, s => [s.view.shown] as const);
    // `?share=`：社区里的一份地图或 Rundown，开成本机副本。
    const share = new URLSearchParams(searchStr).get('share');
    useEffect(() => {
        if (share) void state.openSharedProject(share);
    }, [share, state]);
    // 回到作品库时关掉打开着的作品：列表里不再标出它，下一次打开从存档重新读。
    const closed = useRef(false);
    useEffect(() => {
        if (location.screen !== 'projects') {
            closed.current = false;
            return;
        }
        if (closed.current || !state.doc.documentId) return;
        closed.current = true;
        void state.beforeLeave().then(ok => {
            if (ok && !state.closed) state.closeDocument();
        });
    }, [location.screen, state]);
    useEditorCommands(
        useMemo<EditorCommand[]>(
            () => [
                {
                    id: 'map.newRundown',
                    label: t('map.newRundown'),
                    group: t('mapShell.groupCreate'),
                    shortcuts: [NEW_RUNDOWN],
                    run: () => state.view.setCreatingRundown(true)
                }
            ],
            [state]
        )
    );
    const {screen} = location;
    const documentId = location.documentId ? localDocumentKey(documentKeyId(location.documentId)) : null;
    return (
        <main id="map-app" className="flex min-h-0 flex-1 flex-col" data-screen={screen} data-view={layout}>
            {new URLSearchParams(searchStr).has('useInLevel') && (
                <Suspense fallback={null}>
                    <MapUseInLevel state={state} />
                </Suspense>
            )}
            {screen === 'projects' || !documentId ? (
                <WorkLibraryPage state={state} />
            ) : (
                <Suspense fallback={<PageLoading editor label={t('loading.opening')} />}>
                    <MapEditorScreens state={state} owner={owner} documentKey={documentId} location={location} />
                </Suspense>
            )}
            <NewRundownDialog state={state} />
        </main>
    );
}
