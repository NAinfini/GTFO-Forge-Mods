import {memo, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type RefObject} from 'react';
import {ensureNativeRoomSlots} from '../map-slot-loader.ts';
import {onSignPreviewLanguage, signPreviewLanguage} from '../../../shared/render/sign-preview-language.ts';
import {scanShapeRadius} from '../../../forge/map/map-scan-appearance.ts';
import {roomDecorationModels} from '../../../forge/map/map-placed-model.ts';
import {roomIdentity} from '../../../forge/room/room-library-model.ts';
import {scanPreviewDefaults} from '../../../forge/map/map-scan-preview.ts';
import {Crosshair, Expand, MousePointer2, Move, PanelTop, RotateCw, Scaling} from 'lucide-react';
import {SceneLoadProgress, trackRoomDetails} from '../../../shared/render/load-progress.ts';
import {awaitData} from '../../../forge/lib/await-data.ts';
import {ViewportLoadProgress} from '../../../shared/render/viewport-load-progress.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {MapSelectField as SelectField} from '../inspector/map-select-field.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {ToolbarButton, ToolbarSeparator} from '../../../shared/ui/toolbar.tsx';
import {CanvasToolbar} from '../canvas/map-canvas-toolbar.tsx';
import {MapLayoutSwitch} from '../canvas/map-layout-switch.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../../shared/ui/popover.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {useEditorViewport} from '../../../shared/editor/viewport.tsx';
import {isRecord, isFiniteNumber} from '../../../forge/json.ts';
import {reportWorkCaptureFailure, workCaptures} from '../../../forge/storage/work-captures.ts';
import {mirrorRoomEuler, unityLocalToPublished, type RoomPoseVector} from '../../../forge/map/room-pose.ts';
import {MapGraphView} from '../graph/map-graph-view.tsx';
import {MapPointMenu, roomMenu, zoneMenu} from '../canvas/map-canvas-menus.tsx';
import type {MenuDefinition} from '../../../shared/ui/menu.tsx';
import {MapAddButton} from '../place/map-add-button.tsx';
import {openAdd} from '../place/map-add-context.ts';
import {MapPreviewThumbnail} from './map-preview-thumbnail.tsx';
import {withConsumableModels} from './map-preview-models.ts';
import {MapFogSurface} from './map-fog-surface.tsx';
import {MapDimensionEnvironment} from './map-dimension-environment.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {mountedBehaviorCount} from '../map-behavior-host.ts';
import {TypedPlacement, commitPointPlacement, pendingPointPick} from '../place/map-point-placement.tsx';
import {
    PALETTE_DRAG,
    exitPlacement,
    dropPaletteEntry,
    paletteDrag,
    paletteDropValid,
    paletteRoomIds,
    pendingPalettePlacement,
    setPaletteDrag
} from '../place/map-place-actions.tsx';
import type {MapViewGround} from '../../../shared/render/map-view.ts';
import {authoringFields, useMapStore, type MapState, type MapSelection} from '../state/map-state.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {extractionPoint} from '../../../forge/map/map-extraction.ts';
import {mapGenerationPreviewRooms, type ExpandedRooms} from '../../../forge/map/map-preview-rooms.ts';
import {generationPreviewProject, generationPreviewProfile, generationPreviewExitId} from '../../../forge/map/map-generation-display.ts';
import {nativeRoomCenters} from '../../../forge/map/map-room-locators.ts';
import {roomWorldPlacements} from '../../../forge/map/map-room-layout.ts';
import {resolveMapBoundaries, type RoomBoundary} from '../../../forge/room/room-boundaries.ts';
import {encodeSelection} from '../state/map-selection.ts';
import {doorSelectionAt, focusTargetOf} from './map-selection-focus.ts';
import {isFixedTaskObject} from '../../../forge/map/map-fixed-task-objects.ts';
import {frameMapSelection} from './map-locate-frame.ts';
import {frameWholeLevel} from './map-first-camera.ts';
import {sameEdition} from '../state/edition.ts';
import './map-placement.css';

// 画布区：零模型的真实几何蓝图与可自由飞入的 3D 视口两套舞台。
// 3D 视图由 `shared/render/map-view.ts` 接进舞台；首次按需加载后在 2D/3D 切换间保留，
// 已完成的场景保留相机；切回平面图时尚未完成的加载必须取消。

type MapView = ReturnType<(typeof import('../../../shared/render/map-view.ts'))['createMapView']>;
type ViewCommand = 'frame' | 'top' | 'all';
type Tool = 'select' | 'translate' | 'rotate' | 'scale';

// 浮在视口上的一句话（状态、操作说明）共用一套外壳：够读清楚，又不挡住画面。
const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);
const detailText = (detail: unknown) =>
    typeof detail === 'string'
        ? detail
        : detail instanceof Error
          ? detail.message
          : isRecord(detail) && typeof detail.message === 'string'
            ? detail.message
            : JSON.stringify(detail);
type PreviewPose = {position: number[]; rotation: number[]};
const finiteVector3 = (value: unknown): value is number[] => Array.isArray(value) && value.length === 3 && value.every(item => isFiniteNumber(item));
/** Native room catalogs carry both gameplay spawns and authored preview entries. Keep this read
 * defensive because the compact catalog's public TypeScript shape intentionally omits detail-only fields. */
function previewPoses(value: unknown): PreviewPose[] {
    if (!isRecord(value)) return [];
    // Raw gameplay spawns remain a fallback for rooms with no connector. Normal room entry uses
    // the editor's connector contract below, because lightweight preview geometry can omit the
    // elevator apparatus that surrounds a gameplay spawn.
    const rows = Array.isArray(value.spawns) && value.spawns.length ? value.spawns : Array.isArray(value.previewEntries) ? value.previewEntries : [];
    const coverage = isRecord(value.coverage) ? value.coverage : null,
        footprint = coverage && isRecord(coverage.footprint) ? coverage.footprint : null;
    const footprintCenter = footprint?.center,
        center: RoomPoseVector =
            Array.isArray(footprintCenter) && footprintCenter.length === 2 && footprintCenter.every(item => isFiniteNumber(item))
                ? [footprintCenter[0], 0, footprintCenter[1]]
                : [0, 0, 0];
    return rows.flatMap(row => {
        if (!isRecord(row) || !finiteVector3(row.position) || !finiteVector3(row.rotation)) return [];
        return [{position: unityLocalToPublished(row.position as RoomPoseVector, center), rotation: mirrorRoomEuler(row.rotation as RoomPoseVector)}];
    });
}

/** 截一张这一关的 3D 预览存成 Rundown 作品卡片的图；截不成只记下原因，不打断编辑。 */
async function captureRundownPreview(store: MapState, view: MapView): Promise<void> {
    const record = store.doc.savedProjects.find(row => row.key === store.doc.documentId);
    if (!record) return;
    try {
        const image = await view.capture();
        if (image) await workCaptures.put('rundown', record.id, image);
    } catch (error) {
        reportWorkCaptureFailure('rundown', record.id, error);
    }
}

/** 结构图舞台：区域连接图。只看 3D 时藏在 3D 底下（保持原尺寸、不可见、不卸载——图靠尺寸测量卡片，display:none 会让它回来时一片空白）；
 *  并排时它在左、3D 在右，两边选中同步。 */
// Both stages follow the store themselves; the editor shell re-rendering (each check result after an edit) does not reach them.
export const PlanStage = memo(function PlanStage({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.view.layout, s.view.narrow, s.view.roomTool] as const);
    if (!store.doc.project) return null;
    return (
        <div
            id="map-layout-stage"
            className={
                'flex min-h-0 flex-col overflow-hidden ' + (store.view.shown === '3d' ? 'invisible pointer-events-none absolute inset-0' : 'relative flex-1')
            }
        >
            <MapGraphView store={store} />
        </div>
    );
});

/** 3D 工具条：选择、变换、吸附与俯视。 */
function ViewTools({
    tool,
    setTool,
    snap,
    setSnap,
    command,
    teleport
}: {
    tool: Tool;
    setTool: (tool: Tool) => void;
    snap: string;
    setSnap: (value: string) => void;
    command: (action: ViewCommand) => void;
    teleport: () => void;
}) {
    const tools: [Tool, string, typeof Move][] = [
        ['select', 'select', MousePointer2],
        ['translate', 'move', Move],
        ['rotate', 'rotate', RotateCw],
        ['scale', 'scale', Scaling]
    ];
    const snaps: [string, string][] = [
        ['0', tr('off')],
        ['0.25', '0.25 m'],
        ['1', '1 m'],
        ['4', '4 m']
    ];
    return (
        <>
            <ToggleGroup
                size="sm"
                aria-label={tr('tools')}
                value={[tool]}
                onValueChange={next => {
                    const value = next[0];
                    if (value) setTool(value as Tool);
                }}
            >
                {tools.map(([value, key, Icon]) => (
                    <ToggleGroupItem
                        key={value}
                        id={'tool-' + value}
                        value={value}
                        aria-label={key === 'select' ? t('editorShell.viewportRow.toolSelect') : tr(key)}
                    >
                        <Icon aria-hidden="true" />
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
            <ToolbarButton
                render={<IconButton id="teleport-here" size="icon-sm" label={tr('teleportHere')} icon={<Crosshair aria-hidden="true" />} onClick={teleport} />}
            />
            <ToolbarSeparator />
            <span className="px-1 text-ui-sm text-fg-3">{tr('snap')}</span>
            <SelectField
                id="snap"
                label={tr('snap')}
                value={snap}
                onValueChange={setSnap}
                className="w-24"
                items={snaps.map(([value, label]) => ({value, label}))}
            />
            <ToolbarSeparator />
            <ToolbarButton
                render={<IconButton id="top-view" size="icon-sm" label={tr('top')} icon={<PanelTop aria-hidden="true" />} onClick={() => command('top')} />}
            />
            <ToolbarButton
                render={
                    <IconButton
                        id="frame-all"
                        size="icon-sm"
                        label={t('mapCanvas.menu.frameAll')}
                        icon={<Expand aria-hidden="true" />}
                        onClick={() => command('all')}
                    />
                }
            />
        </>
    );
}

/**
 * 3D 视口，只在 store 里有当前关时挂载。编辑器外壳换上一份新的 store（开发时热更新会重建页面的 MapState）时，
 * 外壳在重新读作品之前还会用旧的「已读完」状态渲染一次：那时新 store 里还没有当前关，舞台和它的放置落点都等读完再挂。
 */
export const ViewStage = memo(function ViewStage({store}: {store: MapState}) {
    useMapStore(store, s => [s.doc.project] as const);
    const project = store.doc.project;
    return project ? <LoadedViewStage store={store} project={project} /> : null;
});

/**
 * 3D 视口。视图只在 store 要求预览时创建（`previewRequested`），`viewGeneration` 变了就丢掉；
 * 视图的回调改 store，store 的变化再同步进视图（工程、选中、悬停、适配、跳房间）。
 */
/** 拖动定点任务物和选点摆放时的实时位姿框。每帧都在变的状态留在这个小组件里，视口的大组件不跟着每帧重渲染。
 *  只观察现有地面拖动与变换手柄的场景值；松手后由同一个 onTransform 写回工程。 */
function LivePoseBox({
    store,
    stage,
    view,
    wanted,
    generation,
    showYaw,
    groundSink
}: {
    store: MapState;
    stage: RefObject<HTMLDivElement | null>;
    view: RefObject<MapView | null>;
    wanted: boolean;
    generation: number;
    showYaw: boolean;
    groundSink: RefObject<((ground: MapViewGround | null) => void) | null>;
}) {
    const [livePose, setLivePose] = useState<{position: number[]; yaw: number} | null>(null);
    const [ground, setGround] = useState<MapViewGround | null>(null);
    useEffect(() => {
        groundSink.current = setGround;
        return () => {
            groundSink.current = null;
        };
    }, [groundSink]);
    useEffect(() => {
        const host = stage.current;
        if (!host || !wanted) return;
        let pressed = false,
            frame = 0;
        // 选中的是不是定点任务物：只在选中或工程换了的时候查一遍。
        let task: {id: string; project: unknown; value: boolean} | null = null;
        const readPose = () => {
            frame = 0;
            const selected = store.sel.pointPlacement ?? store.sel.selection,
                current = view.current,
                project = store.doc.project;
            if (selected && (task?.id !== selected.id || task.project !== project)) {
                const item =
                    selected.type === 'fixed-item' ? project?.rooms.flatMap(room => room.fixedItems ?? []).find(row => row.id === selected.id) : undefined;
                task = {id: selected.id, project, value: !!item && isFixedTaskObject(item)};
            }
            if (!current || !selected || (!store.sel.pointPlacement && !task?.value)) {
                setLivePose(null);
                return;
            }
            const pose = current.livePose(selected.id);
            if (pose) setLivePose(pose);
        };
        const move = () => {
            if ((pressed || store.sel.pointPlacement) && !frame) frame = requestAnimationFrame(readPose);
        };
        const down = (event: PointerEvent) => {
            if (event.button === 0) {
                pressed = true;
                move();
            }
        };
        const end = () => {
            pressed = false;
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            setLivePose(null);
        };
        const cancel = (event: KeyboardEvent) => {
            if (event.key === 'Escape') end();
        };
        host.addEventListener('pointerdown', down, true);
        host.addEventListener('pointermove', move, true);
        document.addEventListener('pointerup', end, true);
        document.addEventListener('pointercancel', end, true);
        document.addEventListener('keydown', cancel, true);
        window.addEventListener('blur', end);
        return () => {
            end();
            host.removeEventListener('pointerdown', down, true);
            host.removeEventListener('pointermove', move, true);
            document.removeEventListener('pointerup', end, true);
            document.removeEventListener('pointercancel', end, true);
            window.removeEventListener('blur', end);
            document.removeEventListener('keydown', cancel, true);
        };
    }, [wanted, generation, store]);
    const pose = store.sel.pointPlacement ? (ground?.kind === 'ground' ? {position: ground.position, yaw: livePose?.yaw ?? 0} : null) : livePose;
    if (!pose) return null;
    return (
        <div
            data-placement-pose=""
            className="pointer-events-none absolute start-3 bottom-16 z-(--ui-z-floating) grid max-w-[calc(100%-1.5rem)] gap-1.5 rounded-control bg-menu p-2 text-ui-sm text-fg-1"
        >
            <span className="font-medium">{t(store.sel.pointPlacement ? 'mapPlacement.previewPosition' : 'mapShell.place.livePose')}</span>
            <div aria-label={t('mapShell.place.livePosition')} className="flex min-w-0 flex-wrap gap-1.5">
                {pose.position.map((value, index) => (
                    <label key={index} className="flex min-w-0 items-center gap-1 font-mono tabular-nums">
                        {'XYZ'[index]}
                        <input
                            readOnly
                            tabIndex={-1}
                            aria-label={'XYZ'[index]}
                            value={String(value)}
                            className="w-20 min-w-0 rounded-key border border-line bg-raised px-1 py-0.5 font-mono text-ui-sm text-fg-1"
                        />
                    </label>
                ))}
            </div>
            {showYaw ? (
                <label className="flex min-w-0 items-center gap-2">
                    {t('mapShell.place.liveYaw')}
                    <input
                        readOnly
                        tabIndex={-1}
                        aria-label={t('mapShell.place.liveYaw')}
                        value={String(pose.yaw)}
                        className="w-24 rounded-key border border-line bg-raised px-1 py-0.5 font-mono text-ui-sm text-fg-1"
                    />
                </label>
            ) : null}
        </div>
    );
}
function LoadedViewStage({store, project}: {store: MapState; project: MapProject}) {
    const mediaLanguage = useLanguage(),
        signLanguage = useSyncExternalStore(onSignPreviewLanguage, signPreviewLanguage, signPreviewLanguage);
    // 原生视图每次重建、检查每次回来都会通知；这里只等它换生成预览（`generationBundle`），别的通知不重新同步整关。
    useSyncExternalStore(
        listener => store.doc.native?.subscribe(listener) ?? (() => {}),
        () => store.doc.native?.getSnapshot() ?? 0
    );
    // 每次改动后生成预览要重算约一秒。房间没增减时先沿用上一份，否则 3D 视图会先跳回未生成的摆位、整关重画两遍。
    const preview = store.doc.native?.generationPreview(),
        roomIds = project.rooms.map(room => room.id).join(),
        held = useRef({bundle: preview?.bundle, roomIds});
    if (!preview?.pending || held.current.roomIds !== roomIds) held.current = {bundle: preview?.bundle, roomIds};
    const generationBundle = held.current.bundle;
    // 悬停只到这里：它把悬停同步进 3D 视图，别的面板不读它。
    useMapStore(
        store,
        s =>
            [
                ...authoringFields(s),
                s.view.layout,
                s.view.narrow,
                s.view.roomTool,
                s.view.previewRequested,
                s.view.viewGeneration,
                s.sel.hover,
                s.sel.pointPlacement,
                s.view.frameToken,
                s.view.roomJump,
                s.extractionRadiusDraft,
                s.scanRadiusDraft
            ] as const
    );
    const lastScanDraft = useRef<{puzzle: string; component: number; radius: number} | null>(null);
    const [fogView, setFogView] = useState<MapView | null>(null);
    const stage = useRef<HTMLDivElement>(null),
        dropPoint = useRef<HTMLDivElement>(null);
    const view = useRef<MapView | null>(null),
        pending = useRef<Promise<MapView | null> | null>(null),
        queued = useRef<((view: MapView) => void)[]>([]),
        synced = useRef(false),
        hasScene = useRef(false);
    const owner = useRef<AbortController | null>(null);
    // 地面预览每个指针事件都变：这里只留「有没有地面」，落点交给位姿框自己画（见 LivePoseBox）。
    const [groundKind, setGroundKind] = useState<MapViewGround['kind'] | null>(null);
    const groundSink = useRef<((ground: MapViewGround | null) => void) | null>(null);
    const setGroundPreview = (next: MapViewGround | null) => {
        setGroundKind(next?.kind ?? null);
        groundSink.current?.(next);
    };
    const pendingPlacement = pendingPalettePlacement(store),
        pointPick = pendingPointPick(store),
        placingNew = !!pendingPlacement || !!pointPick || store.placingCreated();
    // 视口里按的撤销、重做、保存交回编辑器外壳，与顶栏按钮是同一份历史。
    const input = useEditorViewport({
        mode: '3d',
        boxSelect: false,
        hitTest: () => {
            const gizmo = view.current?.transform;
            return gizmo?.axis && gizmo.object ? {kind: 'handle', id: gizmo.object.uuid, axis: gizmo.axis} : {kind: 'empty'};
        },
        hasSelection: () => !!store.sel.selection,
        onAction: action => {
            const current = view.current;
            if (!current) return;
            if (action.type === 'tool') {
                setTool(action.tool === 'move' ? 'translate' : action.tool);
                return;
            }
            if (action.type === 'focus') {
                if (action.target === 'all') current.frame();
                else store.view.frameView();
                return;
            }
            current.handleInput(action);
            // Wheel zoom moves the camera before its next render; picking must use that pose now.
            current.camera.updateMatrixWorld();
        }
    });
    const [tool, setTool] = useState<Tool>('translate'),
        [snap, setSnap] = useState('1');
    const settings = useRef({tool, snap});
    settings.current = {tool, snap};
    const generation = store.view.viewGeneration;
    const loadProgress = useMemo(() => new SceneLoadProgress(), [store, generation]);
    const placeable = useMemo(() => paletteRoomIds(project), [project]);
    const shown = store.view.shown !== '2d',
        wanted = shown && store.view.previewRequested;
    // 联动高亮依据的门口数据：与 3D 场景同一份，定位门口时用它，不另算一遍。
    const boundaries = useRef<readonly RoomBoundary[]>([]),
        picked = useRef<string | null>(null);
    // 3D 刚被显示出来：场景同步完以后，选中的对象若在画面外就带进来（编辑工程引起的重同步不动相机）。
    const wasWanted = useRef(false),
        justShown = useRef(false);
    useEffect(() => {
        justShown.current = wanted && !wasWanted.current;
        wasWanted.current = wanted;
    }, [wanted]);

    // 从素材栏拖进来的落点标记：拖放结束（不论落在哪）就收起。
    useEffect(() => {
        const host = stage.current;
        if (!host || !wanted) return;
        const endDrop = () => {
            host.removeAttribute('data-drop-valid');
            if (dropPoint.current) dropPoint.current.hidden = true;
            view.current?.setHover(null);
        };
        document.addEventListener('dragend', endDrop, true);
        return () => {
            document.removeEventListener('dragend', endDrop, true);
            endDrop();
        };
    }, [wanted, generation, store]);

    // 丢弃：store 换了一代视图（换关卡、取消加载、视图失败）或者页面卸载。
    // 已完成的场景在 2D/3D 间保留；未完成的场景由下面的可见性分支取消。
    useEffect(
        () => () => {
            owner.current?.abort();
            owner.current = null;
            loadProgress.cancel();
            pending.current = null;
            queued.current = [];
            synced.current = false;
            hasScene.current = false;
            const current = view.current;
            view.current = null;
            setFogView(null);
            if (current) {
                input.viewportRef(null);
                current.dispose();
            }
        },
        [generation, store]
    );
    // 视图桥只供漫游定位；雾参考由只读视口组件持有。
    useEffect(() => {
        store.view.viewBridge = {
            currentRoomId: () => view.current?.currentRoomId() ?? null,
            teleport: targets => view.current?.teleport(targets),
            scene: () => (synced.current ? view.current : null),
            focusTarget: selection => store.doc.project && focusTargetOf(selection, store.doc.project, store.sel.zoneId, boundaries.current)
        };
        return () => {
            store.view.viewBridge = null;
        };
    }, [store]);

    const ensure = (): Promise<MapView | null> => {
        if (view.current) return Promise.resolve(view.current);
        if (pending.current) return pending.current;
        const ticket = generation,
            controller = (owner.current ??= new AbortController()),
            signal = controller.signal;
        const ownsView = () => !signal.aborted && owner.current === controller && ticket === store.view.viewGeneration && !store.closed;
        const task = (async () => {
            const {createMapView} = await awaitData(import('../../../shared/render/map-view.ts'), signal);
            await awaitData(store.doc.loadItemCatalog(), signal);
            if (!ownsView() || store.view.shown === '2d' || !store.view.previewRequested || !stage.current) return null;
            const created = createMapView(stage.current, {
                externalInput: true,
                loadProgress,
                models: withConsumableModels(
                    store.doc.catalog,
                    store.doc.consumables.map(row => row.state)
                ),
                onSelect: selection => {
                    if (selection.type === 'item') return;
                    // A picked doorway reports its connector; select the door it stands for on the plan.
                    const value: MapSelection | null =
                        selection.type === 'connector'
                            ? selection.doorwayId && selection.roomId && store.doc.project
                                ? doorSelectionAt(store.doc.project, selection.roomId, selection.doorwayId)
                                : null
                            : {id: selection.id, type: selection.type, ...(selection.roomId ? {roomId: selection.roomId} : {})};
                    if (!value) return;
                    picked.current = encodeSelection(value);
                    void store.setSelection(value);
                },
                onHover: target => store.sel.setHover(target),
                onPlace: (roomId, position) => void commitPointPlacement(store, roomId, position),
                onPlacementPreview: setGroundPreview,
                onTransform: transform => store.applyTransform(transform),
                onStatus: (next: {key: string; detail?: unknown; active?: boolean; flying?: boolean; loading?: number; total?: number; failed?: number}) => {
                    if (!ownsView()) return;
                    if (next.key === 'contextLost') {
                        // GPU 进程丢了这个上下文：当成创建失败，丢掉视图回到预览按钮，不留一块死画布。
                        notify(t('webgl.unavailable'), {id: 'map-error'});
                        store.viewFailed(null);
                        return;
                    }
                    if (next.key === 'loadError' || next.key === 'catalogError') {
                        store.message(next.key === 'loadError' ? 'objectLoadError' : 'fetchError', {detail: detailText(next.detail)});
                        return;
                    }
                    if (next.key === 'roomBlocked') {
                        store.message('roomBlocked');
                        return;
                    }
                    if (next.key === 'placementSurfaceMissing') {
                        setGroundPreview({kind: 'missing', reason: 'no-ground'});
                        notify(t('mapPlacement.groundMissing'), {id: 'map-place-result'});
                        return;
                    }
                }
            });
            created.setTool(settings.current.tool);
            created.setSnap(Number(settings.current.snap) || 0);
            view.current = created;
            setFogView(created);
            input.viewportRef(created.renderer.domElement);
            return created;
        })()
            .catch(error => {
                if (ownsView()) store.viewFailed('loadError', detailText(error));
                return null;
            })
            .finally(() => {
                if (pending.current === task) pending.current = null;
            });
        pending.current = task;
        return task;
    };
    /** 视图准备好以后再做：还没建好就排队，建好并第一次同步完工程后立刻做。 */
    const withView = (run: (view: MapView) => void) => {
        if (view.current && synced.current) run(view.current);
        else queued.current.push(run);
    };
    /** 对准当前选中：指认不出实际几何时说明原因，保持相机。 */
    const frameStage = (current: MapView, selection: MapSelection | null, source: MapProject, keepZoomedView = false) => {
        frameMapSelection(current, selection, source, store, boundaries.current, keepZoomedView);
    };
    /** 联动高亮：2D、3D、检查器里选中的任何对象都走这一条——门口、区域、定点物都先变成同一种聚焦目标，
     *  3D 里画发光框并以它为轨道和缩放的中心。`reveal` 时对象若不在画面里就带进画面（带着周围的房间），已经看得见则相机不动。 */
    const link = (reveal: boolean) => {
        const current = view.current;
        if (!current || !synced.current) return;
        const selection = store.sel.selection,
            target = focusTargetOf(selection, project, store.sel.zoneId, boundaries.current);
        const seen = current.highlight(target);
        stage.current?.toggleAttribute('data-linked', seen.drawn);
        if (reveal && selection && seen.drawn && !seen.inView && !store.sel.pointPlacement && !current.transform.dragging)
            frameStage(current, selection, project);
    };
    /** 相机命令等到视图就绪并第一次同步完工程；工程换代或选中被换掉时放弃，不动一台已经不属于当前目标的相机。 */
    const withCurrentView = (run: (current: MapView, source: MapProject) => void) => {
        const source = project,
            selection = store.sel.selection;
        withView(current => {
            if (!sameEdition(store.doc.project, source) || generation !== store.view.viewGeneration || store.sel.selection !== selection) return;
            run(current, source);
        });
    };

    // 工程、选中与房间变了就重画视图；视图还没要求预览时什么也不做。
    const selectedId = store.sel.selection?.id,
        revision = store.doc.revision,
        scope = store.sel.scope,
        dimensionId = store.dimensionId;
    const scopeRoom = scope === 'room' ? store.sel.roomId : null,
        scopeZone = scope === 'zone' ? store.sel.zoneId : null;
    const expandedRooms = useRef<ExpandedRooms>(new Map());
    useEffect(() => {
        if (!wanted) {
            // Hiding an unfinished viewport is a cancellation, not a background load.
            // Advancing the existing view generation also gives retry fresh progress.
            if (owner.current && !synced.current && store.view.shown === '2d') store.cancelPreview();
            return;
        }
        const firstScene = !hasScene.current;
        if (firstScene && !loadProgress.isActive()) loadProgress.begin();
        synced.current = false;
        let cancelled = false;
        void ensure()
            .then(async current => {
                if (cancelled || !current || generation !== store.view.viewGeneration) return;
                current.renderer.domElement.hidden = false;
                // Scope keeps author identities; geometry, frozen-grid bounds and settled poses share one plan.
                const projected = generationPreviewProject(store.doc.grid() ?? project, generationBundle, store.doc.nativeTemplates);
                const scoped = new Set(store.scopedProject()?.rooms.map(room => room.id) ?? []);
                const visibleRooms = projected.rooms.filter(room => scoped.has(room.id) && (scope !== 'room' || room.id === scopeRoom));
                const placements = roomWorldPlacements(visibleRooms, nativeRoomCenters(store.doc.nativeTemplates));
                loadProgress.scene(
                    visibleRooms.reduce(
                        (count, room) =>
                            count +
                            (room.items?.length ?? store.doc.roomResolver?.factsFor(room.reference)?.parts ?? 0) +
                            (room.enemySpawns?.length ?? 0) +
                            (room.fixedItems?.length ?? 0) +
                            (project.placedModels?.filter(model => model.roomId === room.id).length ?? 0),
                        0
                    ),
                    0,
                    0
                );
                // Resolve the visible geometry without turning a read-only preview into an
                // author-document change (and rechecking every part in the whole level).
                await ensureNativeRoomSlots(project, store.doc.nativeTemplates);
                const previewRooms = await trackRoomDetails(
                    loadProgress,
                    () =>
                        mapGenerationPreviewRooms(
                            visibleRooms.filter(room => placements.has(room.id)),
                            generationBundle,
                            store.doc.roomResolver ?? undefined,
                            store.doc.roomSources,
                            owner.current!.signal,
                            expandedRooms.current
                        ),
                    owner.current!.signal
                );
                if (cancelled || view.current !== current || generation !== store.view.viewGeneration) return;
                const context = await store.doc.native!.context();
                if (cancelled || view.current !== current || generation !== store.view.viewGeneration) return;
                // Display names belong to the render projection; never persist a translated template name.
                const displayRooms = previewRooms.map(room => ({...room, name: roomTitle(project, room, store.doc.nativeTemplates)}));
                const previewProject = {...projected, rooms: displayRooms};
                const profileOf = (room: MapProject['rooms'][number]) =>
                    generationPreviewProfile(room, generationBundle, store.doc.nativeTemplates, store.doc.roomProfile);
                const profiles = new Map(previewRooms.map(room => [room.id, profileOf(room)]));
                const connectors = new Map(
                    [...store.doc.roomDoorwaysByRoom(previewProject)].map(([id, rows]) => [
                        id,
                        rows
                            .map(row => ({...row, id: generationPreviewExitId(generationBundle, id, row.id)}))
                            .filter(row => profiles.get(id)?.doors.some(door => door.id === row.id))
                    ])
                );
                // The decorations a room's definition carries; export builds the same rows with the same function.
                const library = store.doc.roomResolver?.library ?? store.doc.rundown?.roomLibrary;
                const decorations = roomDecorationModels(
                    displayRooms,
                    reference =>
                        (
                            store.doc.roomResolver?.definitionFor(reference) ??
                            library?.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference))
                        )?.document.modelAttachments
                );
                boundaries.current = resolveMapBoundaries(projected, profileOf, context.data);
                await current.sync(previewProject, {
                    placements,
                    selectedId,
                    connectors,
                    profiles,
                    generationBundle,
                    generationTemplates: store.doc.nativeTemplates,
                    decorations,
                    boundaries: boundaries.current
                });
                // 排队的相机命令（适配、俯视、进房间）等场景里有了这一关再做，否则适配的是一块空地。
                if (cancelled || view.current !== current) return;
                store.view.setConnectorIssues(project, current.getConnectorIssues());
                // 首次显示：有选中对准选中；没有就斜俯视整关（站在房间中心常落进墙里）。切换视图保留作者的相机。
                if (firstScene && !store.sel.pointPlacement) {
                    if (store.sel.selection) frameStage(current, store.sel.selection, project);
                    else frameWholeLevel(current, loadProgress);
                }
                // Publish lightweight render evidence for regression checks and support diagnostics.
                // This is scene metadata only; it does not expose authored content.
                await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
                if (cancelled || view.current !== current || !stage.current) return;
                const stats = current.stats;
                stage.current.dataset.sceneObjects = String(stats.objects);
                stage.current.dataset.sceneTriangles = String(stats.triangles);
                stage.current.dataset.sceneFailed = String(stats.failed);
                current.select(store.sel.selection?.id ?? null);
                synced.current = true;
                hasScene.current = true;
                link(justShown.current && !firstScene);
                justShown.current = false;
                loadProgress.finish();
                // 作品库卡片的预览图：这一关第一次在 3D 里画完时截一张（Rundown 卡片显示最近在 3D 里看过的那一关）。
                if (firstScene) void captureRundownPreview(store, current);
                current.setPlacement(!!store.sel.pointPlacement);
                for (const run of queued.current.splice(0)) run(current);
            })
            .catch(error => {
                if (!cancelled && generation === store.view.viewGeneration) {
                    loadProgress.finish(true);
                    store.viewFailed('loadError', detailText(error));
                }
            });
        return () => {
            cancelled = true;
        };
    }, [wanted, generation, project, revision, scope, scopeRoom, scopeZone, dimensionId, mediaLanguage, signLanguage, generationBundle]);
    // Selection is not scene loading. Re-selecting during a download must not reset
    // its progress or abandon the only continuation that can mark it ready.
    useEffect(() => {
        if (synced.current) view.current?.select(selectedId ?? null);
    }, [selectedId]);
    // 选中变了（在 2D、3D 或检查器里）：3D 里高亮同一个对象，看不见就带进画面。
    const selectionKey = store.sel.selection ? encodeSelection(store.sel.selection) : null;
    useEffect(() => {
        // 在 3D 里点中的对象本来就在画面里，相机不用动。
        const fromPick = picked.current === selectionKey;
        picked.current = null;
        if (shown) link(!fromPick);
    }, [selectionKey, shown]);
    useEffect(() => {
        if (view.current) view.current.renderer.domElement.hidden = !store.view.previewRequested;
    }, [store.view.previewRequested]);
    useEffect(() => {
        view.current?.setHover(store.sel.hover);
    }, [store.sel.hover]);
    // 挂了行为的定点对象：和 2D 方块图、左栏大纲同一份计数。
    const behaviorMarks = useMemo(() => {
        const rows: MapSelection[] = project.rooms.flatMap(room => [
            ...room.enemySpawns.map(enemy => ({type: 'enemy', id: enemy.id, roomId: room.id}) as const),
            ...(room.fixedItems ?? []).map(item => ({type: 'fixed-item', id: item.id, roomId: room.id}) as const)
        ]);
        for (const zone of project.triggerZones ?? []) rows.push({type: 'trigger-zone', id: zone.id, roomId: zone.roomId});
        for (const point of project.interactionPoints ?? []) rows.push({type: 'interaction-point', id: point.id, roomId: point.roomId});
        for (const model of project.placedModels ?? []) rows.push({type: 'model', id: model.id, roomId: model.roomId});
        return new Set(
            rows
                .filter(row => {
                    const spec = store.selectionSpec(row);
                    return !!spec && mountedBehaviorCount(project, spec.category, spec.target) > 0;
                })
                .map(row => row.id)
        );
    }, [project]);
    useEffect(() => {
        fogView?.setMarked(behaviorMarks);
    }, [fogView, behaviorMarks]);
    useEffect(() => {
        view.current?.setTool(tool);
    }, [tool]);
    useEffect(() => {
        view.current?.setSnap(Number(snap) || 0);
    }, [snap]);
    useEffect(() => {
        setGroundPreview(null);
        view.current?.setPlacement(!!store.sel.pointPlacement);
    }, [store.sel.pointPlacement]);
    // 撤离点侧栏拖半径滑块时，3D 里的半径圈跟着变；松手或取消后回到工程里的半径。
    useEffect(() => {
        view.current?.setExtractionRadius(store.extractionRadiusDraft ?? (store.doc.project ? extractionPoint(store.doc.project)?.radius : undefined));
    }, [store.extractionRadiusDraft]);
    // 扫描覆盖半径输入框正在填的数：3D 里那个扫描圈按比例跟着变；清掉后回到工程里的大小。
    const scanDraft = store.scanRadiusDraft;
    useEffect(() => {
        const current = view.current;
        if (!current) return;
        const draft = scanDraft ?? lastScanDraft.current;
        lastScanDraft.current = scanDraft;
        if (!draft) return;
        const id = JSON.stringify([draft.puzzle, draft.component, -1]);
        if (!scanDraft) {
            current.setScanRadiusPreview(id, null);
            return;
        }
        const row = store.doc.project?.scanCoverage?.find(entry => entry.puzzle === draft.puzzle)?.rows.find(item => item.component === draft.component);
        const base = row?.shape
            ? scanShapeRadius(row.shape)
            : (row?.radius ?? scanPreviewDefaults(project, draft.puzzle, draft.component)?.scanners[0]?.radius ?? 4);
        current.setScanRadiusPreview(id, draft.radius / base);
    }, [scanDraft]);
    // 摆放需要看房间里的空地；物品包围盒只用于普通的「定位所选」。作者已经把相机推到这间房里（先找到位置再选道具）就不动；
    // 3D 视图是这次摆放才第一次画出来的，相机还没有作者的位置，照常对准。
    useEffect(() => {
        if (!store.sel.pointPlacement) return;
        const keepZoomedView = hasScene.current;
        withCurrentView((current, source) => frameStage(current, store.sel.selection, source, keepZoomedView));
    }, [store.sel.pointPlacement]);
    useEffect(() => {
        if (!store.sel.pointPlacement) return;
        const cancel = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
            if (event.target instanceof Element && event.target.closest('input,textarea,[contenteditable="true"],[role="dialog"],[role="menu"]')) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            exitPlacement(store);
        };
        window.addEventListener('keydown', cancel, true);
        return () => window.removeEventListener('keydown', cancel, true);
    }, [store, store.sel.pointPlacement]);
    // 3D 里的右键（方案 §7）：按住右键拖动是转视角（鼠标锁定由共享的视口输入负责），拖过 4 px 不弹菜单；
    // 按下后几乎没动就松开算点击，在松开处弹菜单：按下时鼠标停在哪间房（或哪个区域）上就是它的菜单，停在空处是 3D 视图的菜单。
    const [menu3d, setMenu3d] = useState<{x: number; y: number; target: {type: 'room' | 'zone'; id: string} | null} | null>(null);
    useEffect(() => {
        const host = stage.current;
        if (!host || !wanted) return;
        let press: {x: number; y: number; target: {type: 'room' | 'zone'; id: string} | null; travel: number; dragged: boolean} | null = null;
        const canvas = () => view.current?.renderer.domElement ?? null;
        const down = (event: PointerEvent) => {
            if (event.button !== 2 || event.pointerType !== 'mouse' || event.target !== canvas()) return;
            press = {x: event.clientX, y: event.clientY, target: store.sel.hover ? {...store.sel.hover} : null, travel: 0, dragged: false};
        };
        const move = (event: PointerEvent) => {
            if (!press || press.dragged) return;
            // 拖动中共享的视口输入会锁定鼠标，锁定后 clientX/Y 不再变，所以累加 movementX/Y。
            press.travel += Math.hypot(event.movementX, event.movementY);
            if (press.travel >= 4) press.dragged = true;
        };
        const up = (event: PointerEvent) => {
            if (event.button !== 2 || !press) return;
            const current = press;
            press = null;
            if (!current.dragged) setMenu3d({x: event.clientX, y: event.clientY, target: current.target});
        };
        host.addEventListener('pointerdown', down, true);
        host.addEventListener('pointermove', move, true);
        document.addEventListener('pointerup', up, true);
        return () => {
            host.removeEventListener('pointerdown', down, true);
            host.removeEventListener('pointermove', move, true);
            document.removeEventListener('pointerup', up, true);
        };
    }, [wanted, generation, store]);
    const viewMenu = (): MenuDefinition => {
        const target = menu3d?.target;
        if (target?.type === 'room') return roomMenu(store, target.id);
        if (target?.type === 'zone') return zoneMenu(store, target.id);
        return {
            entries: [
                {id: 'add', label: t('mapCanvas.menu.add'), run: () => openAdd(store)},
                {id: 'frame-all', label: t('mapCanvas.menu.frameAll'), run: () => view.current?.frame()}
            ]
        };
    };
    // 适配：frameToken 一变，3D 画布上的视图就对到当前选中对象上（房间用 `frame(room)`，
    // 定点对象与区域用 `focus`）；选中指认不出实际几何时说明原因，不悄悄退回整关。
    // 只认 3D 显示以后的定位请求：只看结构图时按过的「定位」不在切到 3D 时重放，首帧镜头由同步时决定（选中对象，没有选中就斜俯视整关）。
    const frameToken = store.view.frameToken,
        framed = useRef(frameToken);
    useEffect(() => {
        if (!shown) {
            framed.current = frameToken;
            return;
        }
        if (framed.current === frameToken) return;
        withCurrentView((current, source) => {
            frameStage(current, store.sel.selection, source);
            framed.current = frameToken;
        });
    }, [frameToken, shown]);
    // 跳进房间：等视图建好，再把相机放到这间房的出生点上。没上网格的房间视口里没有它（平面图会报缺格），
    // 所以点名说清，而不是把相机留在一块空地上。
    const jump = store.view.roomJump;
    useEffect(() => {
        if (!jump) return;
        let cancelled = false;
        const room = project.rooms.find(row => row.id === jump.id);
        if (!room) return;
        if (!store.viewPlacements(project).has(room.id)) {
            notify(t('mapViewport.roomNotPlaced'), {id: 'map-room-not-placed'});
            return;
        }
        withView(
            current =>
                void import('../../../shared/render/map-room-viewer.ts').then(({roomDoorways, roomPreviewEntry}) => {
                    if (cancelled || view.current !== current || !sameEdition(store.doc.project, project)) return;
                    const source = store.doc.nativeTemplates.find(row => row.sourcePrefab === room.sourcePrefab);
                    const previewRoom = source?.room ?? room;
                    const entry = roomPreviewEntry(previewRoom, roomDoorways(previewRoom).length ? [] : previewPoses(source));
                    current.enterRoom(room, entry.position, entry.rotation);
                })
        );
        return () => {
            cancelled = true;
        };
    }, [jump?.token]);
    /** 3D 工具条上的相机按钮，只在 3D 显示时存在：「对准所选」与 `frameToken` 走同一条对准路径，
     *  选中指认不出实际几何时才退回整关；「整关」把整关斜俯视并把轨道中心放回整关中央。视图没建好就等它建好再做。 */
    const command = (action: ViewCommand) => {
        if (!store.view.previewRequested) store.view.requestPreview();
        if (action === 'frame') {
            withCurrentView((current, source) => frameStage(current, store.sel.selection, source));
            return;
        }
        withView(current => current[action === 'all' ? 'frame' : action]());
    };
    const room = store.currentRoom(),
        template = store.doc.nativeTemplates.find(row => row.sourcePrefab === room?.sourcePrefab);
    // 画布工具条和平面图同一条、同一位置（右上）；只在 3D 显示时渲染。操作说明只有视口右下角视图自己挂的那一个入口。
    return (
        <div id="map-3d-stage" className={'relative min-h-0 flex-1 flex-col ' + (shown ? 'flex' : 'hidden')}>
            {shown ? (
                <CanvasToolbar
                    canvas="3d"
                    frameLabel={t('map.frame')}
                    onFrame={() => command('frame')}
                    start={store.view.shown === '3d' && !store.sel.pointPlacement ? <MapAddButton store={store} /> : undefined}
                    pinned={<MapLayoutSwitch store={store} />}
                >
                    <ViewTools tool={tool} setTool={setTool} snap={snap} setSnap={setSnap} command={command} teleport={store.teleportSelected} />
                </CanvasToolbar>
            ) : null}
            <MapFogSurface store={store} project={project} view={fogView} />
            <MapDimensionEnvironment store={store} project={project} view={fogView} />
            <div
                id="map-stage"
                ref={stage}
                tabIndex={0}
                aria-label={tr('viewport')}
                className="relative min-h-0 flex-1 overflow-hidden bg-stage-3d"
                onDragOver={(event: DragEvent) => {
                    if (!event.dataTransfer.types.includes(PALETTE_DRAG)) return;
                    event.preventDefault();
                    const hit = view.current?.floorAt(event.clientX, event.clientY),
                        at = hit?.kind === 'ground' && paletteDropValid(paletteDrag(), '3d', placeable, hit.roomId) ? hit : null;
                    event.currentTarget.setAttribute('data-drop-valid', String(!!at));
                    const mark = dropPoint.current;
                    if (mark) {
                        mark.hidden = false;
                        mark.dataset.valid = String(!!at);
                        const bounds = event.currentTarget.getBoundingClientRect();
                        mark.style.left = `${event.clientX - bounds.left}px`;
                        mark.style.top = `${event.clientY - bounds.top}px`;
                        const room = at && project.rooms.find(room => room.id === at.roomId);
                        mark.querySelector('span')!.textContent = at
                            ? t('mapShell.place.dropPoint', {
                                  room: room ? roomTitle(project, room, store.doc.nativeTemplates) : '',
                                  x: at.position[0]!.toFixed(2),
                                  y: at.position[1]!.toFixed(2),
                                  z: at.position[2]!.toFixed(2)
                              })
                            : t('mapShell.place.dropOnFloor');
                    }
                    view.current?.setHover(at ? {type: 'room', id: at.roomId} : null);
                    event.dataTransfer.dropEffect = at ? 'copy' : 'none';
                }}
                onDragLeave={event => {
                    event.currentTarget.removeAttribute('data-drop-valid');
                    if (dropPoint.current) dropPoint.current.hidden = true;
                    view.current?.setHover(null);
                }}
                onDrop={(event: DragEvent) => {
                    // 只接受射线命中的房间地面；未加载或无地面的地方明确拒绝。
                    if (!event.dataTransfer.types.includes(PALETTE_DRAG)) return;
                    event.preventDefault();
                    event.currentTarget.removeAttribute('data-drop-valid');
                    view.current?.setHover(null);
                    if (dropPoint.current) dropPoint.current.hidden = true;
                    const drag = paletteDrag();
                    setPaletteDrag(null);
                    if (!drag) return;
                    const current = view.current;
                    if (!current || !store.view.previewRequested) {
                        notify(t('mapShell.place.dropOnFloor'), {id: 'map-drop-floor'});
                        return;
                    }
                    const hit = current.floorAt(event.clientX, event.clientY),
                        at = hit.kind === 'ground' && paletteDropValid(drag, '3d', placeable, hit.roomId) ? hit : null;
                    if (!at) {
                        notify(t('mapPlacement.groundMissing'), {id: 'map-drop-floor'});
                        return;
                    }
                    const {zoneId} = project.rooms.find(room => room.id === at.roomId)!;
                    void dropPaletteEntry(store, drag, '3d', {roomId: at.roomId, zoneId, position: at.position}).catch(store.report);
                }}
            >
                <div className="map-placement-drop-target" aria-hidden="true" />
                <div ref={dropPoint} className="map-drop-floor-point" hidden aria-hidden="true">
                    <span />
                </div>
                <LivePoseBox
                    store={store}
                    stage={stage}
                    view={view}
                    wanted={wanted}
                    generation={generation}
                    showYaw={!pendingPlacement}
                    groundSink={groundSink}
                />
                {/* 选点模式：顶部一条提示（放什么、怎么放、Esc 取消），不压住底部的地面和加载进度。 */}
                <div className="pointer-events-none absolute inset-x-3 top-14 z-(--ui-z-floating) flex items-start gap-2">
                    {store.sel.pointPlacement ? (
                        <div
                            role="status"
                            data-placement-bar=""
                            className="pointer-events-auto flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2 rounded-control border border-accent-ink bg-menu p-2 text-ui text-fg-1 shadow-e2"
                        >
                            {pendingPlacement || pointPick ? (
                                <span className="text-ui-sm font-medium">{pendingPlacement?.entry.title ?? pointPick?.title}</span>
                            ) : null}
                            {store.sel.pointPlacement.type === 'extraction-point' ? (
                                <span className="text-ui-sm font-medium">{t('mapExtraction.placingTitle')}</span>
                            ) : null}
                            <span data-placement-ground={groundKind ?? 'waiting'} className="min-w-0 flex-1 text-ui-sm">
                                {groundKind === 'missing'
                                    ? t('mapPlacement.groundMissing')
                                    : t(placingNew ? 'mapPlacement.addPointHelp' : 'mapPlacement.movePointHelp')}
                            </span>
                            <span className="text-ui-sm text-fg-3">{t('mapCanvas.pickEscHint')}</span>
                            <Popover>
                                <PopoverTrigger
                                    render={
                                        <Button size="sm" variant="secondary" data-placement-typed-open="">
                                            {t('map.placeTypedOpen')}
                                        </Button>
                                    }
                                />
                                <PopoverContent align="center" className="grid w-96 gap-2">
                                    <TypedPlacement key={store.sel.pointPlacement.id} store={store} />
                                </PopoverContent>
                            </Popover>
                            <Button size="sm" variant="secondary" data-placement-exit="" onClick={() => exitPlacement(store)}>
                                {t(placingNew ? 'mapPlacement.cancelNew' : 'mapPlacement.exitPlacement')}
                            </Button>
                        </div>
                    ) : null}
                </div>
                <ViewportLoadProgress progress={loadProgress} onCancel={store.cancelPreview} />
                <MapPointMenu point={menu3d} onClose={() => setMenu3d(null)} menu={menu3d ? viewMenu : null} />
                {store.view.previewRequested ? null : (
                    <div className="absolute inset-0 z-1 flex flex-col items-center justify-center gap-4 overflow-auto bg-stage-3d p-6">
                        <div className="w-full max-w-[640px]">
                            <MapPreviewThumbnail template={template || {}} />
                        </div>
                        <Button onClick={() => store.view.requestPreview()}>{t('community.preview')}</Button>
                    </div>
                )}
            </div>
        </div>
    );
}
