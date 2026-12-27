import {useLocation, useRouter} from '@tanstack/react-router';
import {parseUrlSearch} from '../../../shared/lib/url-search.ts';
import {mapLocation} from '../../../forge/page-routes.ts';
import {documentKeyId} from '../../../shared/storage/document-store.ts';
import {fixedItemRepairField} from '../review/map-repair-target.ts';
import {useEffect, useLayoutEffect, useRef} from 'react';
import {focusEditorField} from '../../../shared/editor/inspector.tsx';
import {useEditor, useEditorShellInternals} from '../../../shared/editor/use-editor.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {mapLevelRowDialogs, mapLevelRowPanel, mapLevelRows, resolveMapPanel, type MapLevelRow, type MapLibraryPanel} from '../state/map-view.ts';
import {levelDialogs} from '../map-summary-dialog.ts';
import {openLevelGlobals} from '../level/map-level-globals.tsx';
import {levelGlobalFieldId} from '../review/map-problem-navigation.ts';

/** 把地图 state 接到共享外壳上：作品的每一笔改动经外壳的撤销历史回到 state（`attachShell`），外壳的左栏页、
 *  「带到眼前」与撤销也交给 state。`selection` 为真（一关的编辑器）时，地图的选中与外壳的选中双向同步：
 *  地图这边选了什么，外壳就记下它（撤销时连同选中一起恢复）；外壳换了选中（撤销、Esc、问题定位），地图跟上。 */
export function MapShellSync({state, selection}: {state: MapState; selection: boolean}) {
    const editor = useEditor<MapRundown>(),
        internals = useEditorShellInternals();
    const shell = useRef({editor, internals});
    shell.current = {editor, internals};
    useLayoutEffect(
        () =>
            state.attachShell({
                edit: (next, group) => shell.current.editor.edit(() => next, group ? {group} : undefined),
                undo: () => shell.current.internals.undo(),
                redo: () => shell.current.internals.redo(),
                selectionKeys: () => shell.current.editor.selection,
                // 旧的请求名落到 8 页之一；level 等随后那一行决定落到哪一页（LevelRowRouter）。
                showLibrary: panel => {
                    const page = resolveMapPanel(panel);
                    if (page) shell.current.editor.showLibrary(page);
                },
                // 不选中时没有右栏的「触发」页：整关触发在左栏「触发与变量」。
                showPage: page => {
                    if (page === 'triggers' && !state.sel.selection) {
                        shell.current.editor.showLibrary('triggers');
                        return;
                    }
                    shell.current.editor.showPage(page);
                },
                reveal: area => shell.current.editor.reveal(area),
                openBehavior: target => shell.current.editor.openBehavior(target)
            }),
        [state, selection]
    );
    // 社区「分享」带着发布意图过来（`mapPublishUrl`）：打开导出确认并选好「发布到社区」；地址里的意图随即去掉，刷新不再弹。
    const router = useRouter();
    useEffect(() => {
        if (!mapLocation(location.search).publish) return;
        const search = new URLSearchParams(location.search);
        search.delete('intent');
        void router.navigate({to: location.pathname, search: parseUrlSearch('?' + search) as never, replace: true});
        internals.exports.open('community');
    }, []);
    return selection ? (
        <>
            <SelectionSync state={state} />
            <LevelRowRouter state={state} />
        </>
    ) : null;
}

function SelectionSync({state}: {state: MapState}) {
    const editor = useEditor<MapRundown>(),
        router = useRouter();
    useFixedItemLocation(state);
    useMapStore(state, s => [s.sel.selection] as const);
    const mapKey = state.shellSelection(),
        shellKey = editor.selection.at(-1) ?? null;
    const previous = useRef({map: mapKey, shell: shellKey});
    // 挂上时左栏停在地址或 state 记着的那一页；地址里带着整关的一行时（从 Rundown 页的关卡表打开一关的简报）
    // 直接去那一行。子组件的布局效果先于外壳连接，等连接完成后再打开。
    useLayoutEffect(() => {
        const search = new URLSearchParams(location.search),
            requested = search.get('panel'),
            row = search.get('row'),
            edited = search.get('roomEdit');
        let live = true;
        // 从房间工坊改完回来（`editRoomInWorkshop`）：选中那间房、打开升级弹窗，作者点了才换上改过的版本；地址里的这两项随即去掉，刷新不再弹。
        if (edited) {
            const documentId = search.get('roomDocument') ?? undefined;
            search.delete('roomEdit');
            search.delete('roomDocument');
            void router.navigate({to: location.pathname, search: parseUrlSearch('?' + search) as never, replace: true});
            queueMicrotask(() => {
                if (!live || !state.doc.project?.rooms.some(room => room.id === edited)) return;
                void state.setSelection({id: edited, type: 'room', roomId: edited}).then(ok => {
                    if (ok && live) void state.upgradeRoomVersion(edited, documentId);
                });
            });
        }
        const levelRow = row && (mapLevelRows as readonly string[]).includes(row) ? (row as MapLevelRow) : null;
        if (levelRow || resolveMapPanel(requested)) {
            queueMicrotask(() => {
                if (!live) return;
                if (levelRow) void state.openLevelRow(levelRow);
                else void state.openLibrary(requested as MapLibraryPanel);
            });
        } else if (state.view.library !== 'rooms')
            queueMicrotask(() => {
                if (live) void state.openLibrary(state.view.library);
            });
        return () => {
            live = false;
        };
    }, []);
    useEffect(() => {
        const last = previous.current;
        // 两边同时变了（撤销恢复选中的同时作品也换了）以外壳为准：那是撤销要回到的选中。
        if (shellKey !== last.shell) {
            last.shell = shellKey;
            last.map = shellKey;
            if (shellKey !== mapKey) state.adoptShellSelection(shellKey);
        } else if (mapKey !== last.map) {
            last.map = mapKey;
            last.shell = mapKey;
            if (mapKey !== shellKey) editor.select(mapKey);
        }
    });
    return null;
}

/** 接住「打开整关的一项」（`openLevelRow`）：左栏翻到那一项所在的页；字段多的几项（`mapLevelRowDialogs`）点开那一行的
 *  弹窗；整关变量打开它自己的弹窗；其余直接摆在页上，滚到眼前。带着字段时再把那个字段滚到眼前并聚焦。
 *  页刚挂上时逐帧等那一行出现。宽弹窗换正文时这里不变：行名就是两边的约定。 */
function LevelRowRouter({state}: {state: MapState}) {
    const editor = useEditor<MapRundown>();
    const [request] = useMapStore(state, s => [s.view.levelRow] as const);
    useEffect(() => {
        if (!request) return;
        const row = request.row;
        editor.showLibrary(mapLevelRowPanel[row]);
        if (row === 'globals') {
            state.view.levelRow = null;
            openLevelGlobals(state, levelGlobalFieldId(request.field));
            return;
        }
        const dialog = mapLevelRowDialogs.has(row);
        let frame = 0,
            tries = 0,
            opened = !dialog;
        const attempt = () => {
            if (state.view.levelRow !== request) return;
            if (!opened) opened = levelDialogs.open(row);
            const root = opened ? document.querySelector<HTMLElement>(`[data-level-dialog="${CSS.escape(row)}"]`) : null;
            if (root) {
                const group = root.closest('details');
                if (group) group.open = true;
                if (!request.field) {
                    if (!dialog) root.scrollIntoView({block: 'nearest'});
                    state.view.levelRow = null;
                    return;
                }
                const target = levelDialogs.field(row, request.field);
                if (target) {
                    const field = target.getAttribute('data-editor-field');
                    if (!field || !focusEditorField(target.parentElement, field)) {
                        target.scrollIntoView({block: 'center'});
                        target.querySelector<HTMLElement>('input,textarea,[role=combobox],button')?.focus({preventScroll: true});
                    }
                    state.view.levelRow = null;
                    return;
                }
            }
            if (++tries < 60) frame = requestAnimationFrame(attempt);
        };
        frame = requestAnimationFrame(attempt);
        return () => cancelAnimationFrame(frame);
    }, [state, request, editor.showLibrary]);
    return null;
}
/** A repair URL names the exact level, room and placement. Never search by the native Item number. */
function useFixedItemLocation(state: MapState): void {
    const editor = useEditor<MapRundown>(),
        here = useLocation();
    const [documentId, expeditionId, project] = useMapStore(state, s => [s.doc.documentId, s.doc.expeditionId, s.doc.project] as const);
    const attempt = useRef<{search: string; cancelled: boolean; done: boolean}>({search: '', cancelled: false, done: false});
    useLayoutEffect(() => {
        const current = {search: here.searchStr, cancelled: false, done: false};
        attempt.current = current;
        const cancel = () => {
            current.cancelled = true;
        };
        window.addEventListener('pointerdown', cancel, true);
        window.addEventListener('keydown', cancel, true);
        return () => {
            current.cancelled = true;
            window.removeEventListener('pointerdown', cancel, true);
            window.removeEventListener('keydown', cancel, true);
        };
    }, [here.searchStr]);
    useLayoutEffect(() => {
        const current = attempt.current,
            target = mapLocation(here.searchStr);
        if (
            current.cancelled ||
            current.done ||
            current.search !== here.searchStr ||
            !target.repairTarget ||
            !project ||
            !documentId ||
            documentKeyId(documentId) !== target.documentId ||
            expeditionId !== target.expeditionId
        )
            return;
        current.done = true;
        const field = fixedItemRepairField(project, target.repairTarget);
        if (!field) return;
        // Shell connection and selection synchronization finish before using the existing locator.
        queueMicrotask(() => {
            if (current.cancelled || attempt.current !== current || state.closed) return;
            state.adoptShellSelection(field.object);
            editor.locate(field);
        });
    }, [state, here.searchStr, documentId, expeditionId, project, editor.locate]);
}
