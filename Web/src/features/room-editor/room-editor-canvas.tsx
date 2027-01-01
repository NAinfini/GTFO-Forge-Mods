import {mapControl, mapControlText} from '../../forge/map/map-fields.ts';
import {roomDesignBounds} from './room-design-bounds.ts';
import {setRoomLiveTransforms} from './room-live-transform.ts';
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject} from 'react';
import * as THREE from 'three';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import {blankRoomBounds} from '../../forge/room/blank-room-design.ts';
import type {RoomSourceContext} from '../../forge/room/room-library-sources.ts';
import {
    createRoomScene,
    type RoomBlankGuides,
    type RoomSceneGrab,
    type RoomSceneHandle,
    type RoomSceneMode,
    type RoomSceneModel,
    type RoomScenePart,
    type RoomSceneSnap,
    type RoomSceneSpace,
    type RoomSceneStatus,
    type RoomSceneView
} from './room-editor-scene.ts';
import {SceneLoadProgress} from '../../shared/render/load-progress.ts';
import {ViewportLoadProgress} from '../../shared/render/viewport-load-progress.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {Button} from '../../shared/ui/button.tsx';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {ToolbarButton} from '../../shared/ui/toolbar.tsx';
import {ViewportTools, ViewportViewBar} from '../../shared/ui/viewport-toolbar.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {ViewportGizmo, type AxisDirection} from './room-viewport-widgets.tsx';
import {blankRoomSceneParts} from './blank-room-scene.ts';
import {blankRoomPieceEntry} from '../../forge/room/blank-room-parts.ts';
import {loadRoomComponentDraws, roomComponentDrawsReady} from '../../forge/room/room-component-draws.ts';
import {blankRoomRotateSteps, blankRoomStructureSteps, type BlankRoomSnapSettings} from './blank-room-edit.ts';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger
} from '../../shared/ui/menu.tsx';
import {useRoomModelPreview} from './room-model-preview.ts';
import {Slider} from '../../shared/ui/slider.tsx';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {Eye, Grid3X3, Hand, Layers, MousePointer2, Move, Navigation, RotateCw, Scaling} from 'lucide-react';
import type {RoomDoorProfile} from '../../forge/room/room-door-match.ts';
import {resolveRoomBoundaries, type RoomBoundaryPreview} from '../../forge/room/room-boundaries.ts';
import {useEditorViewport} from '../../shared/editor/viewport.tsx';
import type {ViewportAction} from '../../shared/ui/viewport-input/actions.ts';
import {RoomPlacementPins, type RoomPin} from './room-placement-pins.tsx';
import {roomErrorText} from './room-editor-library.ts';

export interface RoomCanvasApi {
    scene(): RoomSceneHandle | null;
    refresh(): Promise<void>;
    goTo(foot: [number, number, number], direction?: [number, number, number]): void;
    /** The view buttons and the section slider, as they stand now. */
    controls(): RoomCanvasControls;
}
export interface RoomCanvasControls {
    view: RoomSceneView;
    setView(view: RoomSceneView): void;
    /** The height the room is cut at, or null when it is whole. */
    section: number | null;
    floor: number;
    ceiling: number;
    /** Cuts the room at this height (null shows it whole); without one, at the height the button cuts at. */
    setSection(height?: number | null): void;
}
/** What the status bar reads from the canvas. */
export interface RoomCanvasTelemetry {
    snapDisabled: boolean;
}
export interface RoomCanvasProps {
    document: RoomDocument;
    sources: RoomSourceContext;
    language: string;
    editable: boolean;
    boundaryProfile: RoomDoorProfile;
    boundaryPreviews: ReadonlyMap<string, RoomBoundaryPreview>;
    hiddenParts: ReadonlySet<string>;
    onShowAll: () => void;
    lockedParts: ReadonlySet<string>;
    selection: {kind: 'room'} | {kind: 'part' | 'connector'; id: string};
    tool: RoomSceneMode;
    space: RoomSceneSpace;
    /** The gizmo's snap now. A blank room derives it from `blank.snap` and the selected piece. */
    snap: RoomSceneSnap;
    /** A blank room's own canvas: walkable cells and exit slots, its snap settings, and the part being placed. */
    blank?: {guides: RoomBlankGuides; snap: BlankRoomSnapSettings; onSnap: (next: BlankRoomSnapSettings) => void; placing: RoomPlacing | null};
    /** `toggle` (Shift or Ctrl click) adds the part to the selection or takes it out. */
    onSelect: (value: {kind: 'room'} | {kind: 'part'; id: string}, mode?: 'replace' | 'toggle') => void;
    /** Every selected scene part, the primary one included; the canvas outlines them all. */
    selectedIds?: readonly string[];
    onCommit: (id: string, next: ResourceTransform) => boolean;
    /** The parts of the document that several selected together move as one, and the write of one such move (null: it cannot be written). */
    groupable?: ReadonlySet<string>;
    onCommitMany?: (entries: readonly {id: string; local: ResourceTransform}[] | null) => boolean;
    onTool: (tool: RoomSceneMode) => void;
    onSpace: (space: RoomSceneSpace) => void;
    /** How much of the room is really on screen; the status bar is the only place that says so. */
    onStatus: (status: RoomSceneStatus) => void;
    /** Every part that could not be shown, one line each, for the problem list; the viewport itself only counts them. */
    onLoadIssues?: (issues: readonly string[]) => void;
    onTelemetry: (telemetry: RoomCanvasTelemetry) => void;
    /** 指针在场景里停到了哪个零件上（null 是没停在零件上），让结构树跟着标出来。 */
    onHover?: (id: string | null) => void;
    /** 视图菜单由页面给：它管面板开合与隔离显示，画布只把它摆在视角工具条旁边，并交给它画布自己的几项（剖切）。 */
    viewMenu?: (canvasActions: MenuAction[]) => React.ReactNode;
    api: React.RefObject<RoomCanvasApi | null>;
    /** 空白房的摆放位图钉：点中选它，拖动贴着地面挪。 */
    pins?: readonly RoomPin[];
    selectedPin?: string | null;
    onPinSelect?: (id: string) => void;
    onPinMove?: (id: string, position: [number, number, number]) => void;
    /** 手机宽度：只看不改，不画编辑工具条。 */
    readOnly?: boolean;
    /** 摆放模式、选中或点放摆放位时：没开剖切就自动剖到最底层地面上方，地面和图钉直接看得见。 */
    floorView?: boolean;
}
/** 放置中（空白房间）：选好的组件跟着指针走，点一下放一件、可以连续放，Esc 结束；从添加对话框拖出来的只放一件。 */
export interface RoomPlacing {
    /** 「墙 4×6」：提示条上念的名字。 */
    label: string;
    /** Where the "place at room centre" button puts a piece (no pointer needed). */
    centre: [number, number, number];
    /** Room-space box the piece would take at this point and turn. */
    ghost(position: [number, number, number], yaw: number): {min: readonly number[]; max: readonly number[]};
    step: {horizontal: number; vertical: number};
    /** R turns the piece by this many degrees. */
    rotate: number;
    /** Started by dragging a card out of the add dialog: the release places one piece and ends placing. */
    drag: boolean;
    /** `select` also selects the new piece (the centre button does, so its numbers can be edited next). */
    place(position: [number, number, number], yaw: number, select?: boolean): void;
    end(): void;
}
const initialStatus: RoomSceneStatus = {parts: 0, loaded: 0, loading: 0, failed: 0, unavailable: 0, sources: 0};
const statusKeys = ['parts', 'loaded', 'loading', 'failed', 'unavailable', 'sources'] as const;
const typingTarget = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,textarea,select,[contenteditable="true"],dialog');
const toolIcons: Record<RoomSceneMode, React.ReactNode> = {
    select: <MousePointer2 />,
    translate: <Move />,
    grab: <Hand />,
    rotate: <RotateCw />,
    scale: <Scaling />
};
const toolKeys: Record<RoomSceneMode, string> = {select: 'Q', translate: 'W', grab: 'G', rotate: 'E', scale: 'R'};
/** 方位小控件的六个端点就是六个正交视角：相机坐在这个方向上朝房间看。 */
const emptyAttachments: NonNullable<RoomDocument['modelAttachments']> = [];
const axisViews: Record<AxisDirection, RoomSceneView> = {y: 'top', '-y': 'bottom', z: 'front', '-z': 'back', x: 'right', '-x': 'left'};

export function RoomEditorCanvas(props: RoomCanvasProps) {
    const {document, sources, language, selection, tool, space, snap, editable, api, boundaryProfile, boundaryPreviews} = props;
    const latest = useRef(props);
    latest.current = props;
    // Stable, so the pins (hundreds in a vanilla copy) skip the canvas re-renders a camera turn causes.
    const selectPin = useCallback((id: string) => latest.current.onPinSelect?.(id), []);
    const loadProgress = useMemo(() => new SceneLoadProgress(), []);
    const host = useRef<HTMLDivElement>(null),
        scene = useRef<RoomSceneHandle | null>(null);
    const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null),
        [status, setStatus] = useState(initialStatus),
        [failure, setFailure] = useState('');
    const [view, setView] = useState<RoomSceneView>('perspective');
    const [hovered, setHovered] = useState<string | null>(null);
    const [section, setSection] = useState<number | null>(null),
        [holding, setHolding] = useState(false);
    const followCamera = useRef<((yaw: number, pitch: number) => void) | null>(null);
    const [designBounds, setDesignBounds] = useState(() => roomDesignBounds(document.size, null));
    const floor = designBounds.min[1],
        ceiling = Math.max(floor + 0.25, designBounds.max[1]);
    const [projection, setProjection] = useState('perspective'),
        [navigating, setNavigating] = useState(false);
    const pinLayout = useRef<(() => void) | null>(null);
    const controls = useRef<RoomCanvasControls>(null!);
    const viewRef = useRef(view),
        sectionRef = useRef(section);
    viewRef.current = view;
    sectionRef.current = section;
    // 抓在手里的零件：original 是抓起前的位置，没落地就按它放回去。
    const carry = useRef<RoomSceneGrab | null>(null),
        carryLocal = useRef<ResourceTransform | null>(null),
        shift = useRef(false),
        surfaceHeld = useRef(false);
    const suppressSelectionClear = useRef(false);
    // 放置中：最后一次指针所在点（画布坐标）与当前转角。
    const placePoint = useRef<{x: number; y: number} | null>(null),
        placeYaw = useRef(0);
    const decorations = useRoomModelPreview(document.modelAttachments ?? emptyAttachments);
    const models = useMemo<RoomSceneModel[]>(
        () => [
            ...sources.models
                .filter(model => typeof model.id === 'string' && model.id.endsWith('-low'))
                .map(model => ({
                    id: model.id,
                    assetId: model.assetId,
                    name: model.name,
                    lowId: model.id,
                    revision: model.revision ?? model.sha256,
                    available: model.available !== false
                })),
            ...decorations.models
        ],
        [sources, decorations.models]
    );
    // A placed prefab's drawn meshes are read on demand; until they arrive it shows as its measured box, then the scene redraws.
    const [drawsLoaded, setDrawsLoaded] = useState(0);
    useEffect(() => {
        const entries = document.build?.parts.map(blankRoomPieceEntry) ?? [];
        if (roomComponentDrawsReady(entries)) return;
        const abort = new AbortController();
        loadRoomComponentDraws(entries, abort.signal).then(
            () => setDrawsLoaded(value => value + 1),
            error => {
                if (!abort.signal.aborted) notify(roomErrorText(error, 'roomEditorPage.viewportFailed'));
            }
        );
        return () => abort.abort();
    }, [document.build]);
    const assembly = useMemo(() => {
        // The room's parts are what the game builds from its part list.
        const decorationError = decorations.missingParts ? t('roomEditorPage.modelAttachment.previewMissing', {count: decorations.missingParts}) : '';
        return {
            parts: [...(document.build ? blankRoomSceneParts(document.build, models) : []), ...decorations.parts] as RoomScenePart[],
            errors: decorationError ? [decorationError] : []
        };
        // A title or author note is not a geometry change. Keep the scene's part
        // projection until one of the fields it actually reads changes.
    }, [document.build, models, language, decorations, drawsLoaded]);
    // A workshop-built room closes an unused doorway with flat wall panels unless its author named a cap (or left it open).
    const boundaries = useMemo(
        () =>
            resolveRoomBoundaries(
                document.id,
                boundaryProfile,
                boundaryPreviews,
                document.build
                    ? {flat: true, choice: new Map(document.build.exits.flatMap(exit => (exit.seal ? [[exit.id, exit.seal] as const] : [])))}
                    : undefined
            ),
        [document.id, boundaryProfile, boundaryPreviews, document.build]
    );
    const source = useRef({parts: assembly.parts, models});
    source.current = {parts: assembly.parts, models};
    function reportTelemetry() {
        const handle = scene.current;
        if (!handle) return;
        const euler = new THREE.Euler().setFromQuaternion(handle.camera.quaternion, 'YXZ');
        const pitch = THREE.MathUtils.radToDeg(euler.x),
            yaw = THREE.MathUtils.radToDeg(euler.y);
        latest.current.onTelemetry({snapDisabled: snapBypassed() && isEditingTransform()});
        setProjection(handle.camera instanceof THREE.OrthographicCamera ? 'orthographic' : 'perspective');
        pinLayout.current?.();
        followCamera.current?.(yaw, pitch);
    }
    function isEditingTransform() {
        return !!carry.current || latest.current.tool === 'translate' || latest.current.tool === 'rotate' || latest.current.tool === 'scale';
    }
    function snapBypassed() {
        return shift.current && !scene.current?.cameraControl.isNavigating;
    }
    function syncSnap() {
        scene.current?.setSnap(snapBypassed() ? {translate: 0, rotate: 0, scale: 0} : latest.current.snap);
    }
    /** 抓在手里的零件跟到当前视线落点。 */
    function updateFollow(surface = surfaceHeld.current) {
        const handle = scene.current;
        if (!handle) return;
        const bypass = snapBypassed(),
            snapValue = bypass ? 0 : latest.current.snap.translate;
        const held = carry.current;
        if (!held) return;
        const local = handle.placement(snapValue, surface && !bypass, held);
        carryLocal.current = local;
        if (local) handle.applyLocal(held.id, local);
        reportTelemetry();
    }
    const placing = () => latest.current.blank?.placing ?? null;
    function placingTarget(point: {x: number; y: number}) {
        const handle = scene.current,
            current = placing();
        if (!handle || !current) return null;
        return handle.placementAt(point, shift.current ? {horizontal: 0, vertical: 0} : current.step, true);
    }
    /** 幽灵框跟到指针下的落点；不在放置中或指针不在画布上时收起。 */
    function updateGhost(point = placePoint.current) {
        const handle = scene.current,
            current = placing();
        if (!handle) return;
        const position = current && point ? placingTarget(point) : null;
        handle.setGhost(current && position ? current.ghost(position, placeYaw.current) : null);
    }
    function placeAt(point: {x: number; y: number}) {
        const current = placing();
        if (!current) return;
        const position = placingTarget(point);
        if (position) current.place(position, placeYaw.current);
        if (current.drag) current.end();
        else updateGhost(point);
    }
    /** 左键单击和 Enter 是同一个确认：放下手里的零件。手上什么都没有时返回 false。 */
    function confirmHeld() {
        const handle = scene.current,
            held = carry.current;
        if (!handle || !held) return false;
        updateFollow();
        const local = carryLocal.current;
        carry.current = null;
        carryLocal.current = null;
        if (!local || !latest.current.onCommit(held.id, local)) handle.applyLocal(held.id, held.original);
        if (!local) notify(t('roomEditorPage.grabTransformUnsupported'), {id: 'room-grab-transform'});
        setHolding(false);
        latest.current.onTool('select');
        return true;
    }
    function handleViewportAction(action: ViewportAction) {
        const handle = scene.current;
        if (!handle) return;
        const cameraHandled = handle.cameraControl.handleAction(action);
        if (action.type === 'navigate') {
            if (action.active && viewRef.current !== 'perspective') {
                viewRef.current = 'perspective';
                setView('perspective');
                handle.setView('perspective');
            }
            setNavigating(action.active);
            syncSnap();
            updateFollow();
            reportTelemetry();
            return;
        }
        if (action.type === 'fly') {
            reportTelemetry();
            return;
        }
        if (action.type === 'flySpeed') {
            reportTelemetry();
            return;
        }
        if (action.type === 'focus') {
            if (action.target === 'selection' && latest.current.selection.kind !== 'part') window.dispatchEvent(new KeyboardEvent('keydown', {key: 'f'}));
            return;
        }
        if (action.type === 'move') {
            if (!action.handle) return;
            shift.current = action.modifiers.shift;
            syncSnap();
            if (action.phase === 'start') {
                const x = action.at.x - action.totalDx,
                    y = action.at.y - action.totalDy;
                if (handle.beginTransform(x, y)) handle.moveTransform(action.at.x, action.at.y);
            } else if (action.phase === 'update') handle.moveTransform(action.at.x, action.at.y);
            else {
                if (action.phase === 'end') handle.moveTransform(action.at.x, action.at.y);
                handle.endTransform(action.phase === 'end');
            }
            if (action.phase === 'end' || action.phase === 'cancel') syncSnap();
            return;
        }
        if (cameraHandled) return;
        switch (action.type) {
            case 'select':
                // A drag out of the add dialog places on release (window listener below), not on this click.
                if (placing()) {
                    if (!placing()!.drag && action.at) placeAt(action.at);
                    return;
                }
                if (confirmHeld()) return;
                if (action.id === null && suppressSelectionClear.current) {
                    suppressSelectionClear.current = false;
                    return;
                }
                latest.current.onSelect(action.id ? {kind: 'part', id: action.id} : {kind: 'room'}, action.mode);
                return;
            case 'tool':
                latest.current.onTool(action.tool === 'move' ? 'translate' : action.tool);
                return;
            case 'cancel': {
                if (placing()) {
                    suppressSelectionClear.current = true;
                    placing()!.end();
                    return;
                }
                const consumed = !!carry.current || latest.current.tool !== 'select';
                if (consumed) {
                    suppressSelectionClear.current = true;
                    latest.current.onTool('select');
                }
                return;
            }
            default:
                return;
        }
    }
    const viewportInput = useEditorViewport({
        mode: '3d',
        camera: 'scene',
        boxSelect: false,
        hitTest: point => (carry.current || placing() ? {kind: 'empty'} : (scene.current?.hitTest(point) ?? {kind: 'empty'})),
        hasSelection: () => latest.current.selection.kind !== 'room',
        onAction: handleViewportAction
    });
    useEffect(() => {
        const element = host.current;
        if (!element) return;
        let alive = true;
        let handle: RoomSceneHandle;
        try {
            handle = createRoomScene(element, {
                loadProgress,
                onCommit: (id, next) => latest.current.onCommit(id, next),
                onCommitMany: entries => latest.current.onCommitMany?.(entries) ?? false,
                onLive: setRoomLiveTransforms,
                onStatus: next => {
                    if (alive) setStatus(previous => (statusKeys.every(key => next[key] === previous[key]) ? previous : next));
                },
                onDesignBounds: bounds => {
                    if (alive) setDesignBounds(bounds);
                },
                onCameraChange: () => {
                    if (alive) {
                        updateFollow();
                        reportTelemetry();
                    }
                },
                onHover: id => {
                    if (alive) {
                        setHovered(id);
                        latest.current.onHover?.(id);
                    }
                },
                // The GPU process can drop the context after creation; treat that the same as a failed
                // creation instead of leaving a dead, unresponsive canvas.
                onContextLost: () => {
                    if (alive) setFailure(t('webgl.unavailable'));
                }
            });
        } catch (error) {
            setFailure(roomErrorText(error, 'roomEditorPage.viewportFailed'));
            return;
        }
        scene.current = handle;
        setCanvas(handle.canvas());
        viewportInput.viewportRef(handle.canvas());
        api.current = {
            scene: () => handle,
            refresh: () => handle.refresh(source.current.parts, source.current.models, true),
            goTo: (foot, direction) => {
                setView('perspective');
                viewRef.current = 'perspective';
                handle.goTo(foot, direction);
                reportTelemetry();
            },
            controls: () => controls.current
        };
        return () => {
            alive = false;
            viewportInput.viewportRef(null);
            api.current = null;
            scene.current = null;
            handle.dispose();
        };
    }, [api]);
    useEffect(() => {
        let alive = true;
        // A scene that could not be created keeps its own reason on screen.
        if (scene.current) setFailure('');
        void scene.current
            ?.refresh(assembly.parts, models)
            .then(() => {
                if (!alive) return;
                updateFollow(false);
                reportTelemetry();
            })
            .catch(error => {
                if (alive) setFailure(roomErrorText(error, 'roomEditorPage.viewportFailed'));
            });
        return () => {
            alive = false;
        };
    }, [assembly.parts, models, document.id]);
    useEffect(() => {
        scene.current?.setBoundaries(boundaries, models, new Map(document.connectors.map(connector => [connector.id, connector.name])));
    }, [boundaries, models, document.connectors]);
    useEffect(() => {
        canvas?.setAttribute('aria-label', t('mapRoomViewer.interactive3dRoomPreview'));
    }, [canvas, language]);
    useEffect(() => {
        setView('perspective');
        setSection(null);
    }, [document.id]);
    useEffect(() => {
        scene.current?.setEditable(editable);
    }, [editable]);
    useEffect(() => {
        scene.current?.setMode(tool);
    }, [tool]);
    useEffect(() => {
        scene.current?.setSpace(tool === 'scale' ? 'local' : space);
    }, [space, tool]);
    useEffect(() => {
        syncSnap();
        updateFollow();
    }, [snap]);
    useEffect(() => {
        scene.current?.setHidden(props.hiddenParts);
    }, [props.hiddenParts]);
    useEffect(() => {
        scene.current?.setLocked(props.lockedParts);
    }, [props.lockedParts]);
    useEffect(() => {
        scene.current?.setGroupable(props.groupable ?? new Set());
    }, [props.groupable]);
    useEffect(() => {
        scene.current?.select(selection.kind === 'part' ? selection.id : null);
    }, [selection]);
    useEffect(() => {
        scene.current?.setSelected(props.selectedIds ?? []);
    }, [props.selectedIds, assembly.parts]);
    // Who a selected piece hangs on, and who hangs on it: a line between their origins.
    useEffect(() => {
        const picked = new Set([...(props.selectedIds ?? []), ...(selection.kind === 'part' ? [selection.id] : [])]);
        scene.current?.setLinks(
            (document.build?.parts ?? [])
                .filter(piece => piece.host && (picked.has(piece.id) || picked.has(piece.host)))
                .map(piece => ({from: piece.id, to: piece.host!}))
        );
    }, [canvas, document.build, props.selectedIds, selection]);
    useEffect(() => {
        scene.current?.setView(view);
        reportTelemetry();
    }, [view]);
    useEffect(() => {
        scene.current?.setSection(section);
        sectionRef.current = section;
        reportTelemetry();
    }, [section]);
    useEffect(() => {
        const room = document.build && blankRoomBounds(document.build);
        scene.current?.setDesignBounds(document.size, room ? [(room.min[0] + room.max[0]) / 2, (room.min[1] + room.max[1]) / 2] : undefined);
    }, [canvas, document.size, document.build]);
    // 剖切面跟随实际几何范围，包含原版根节点地面以下的部分。
    useEffect(() => {
        setSection(value => (value === null ? null : Math.max(floor, Math.min(value, ceiling))));
    }, [floor, ceiling]);
    // G 抓取：工具选中时零件就在手上，飞到哪跟到哪；松手前文档一个字节都不动。
    useEffect(() => {
        const handle = scene.current;
        if (!handle || tool !== 'grab' || !editable || selection.kind !== 'part' || props.lockedParts.has(selection.id)) return;
        const grabbed = handle.beginGrab(selection.id);
        if (!grabbed) {
            latest.current.onTool('select');
            return;
        }
        carry.current = grabbed;
        carryLocal.current = null;
        setHolding(true);
        canvas?.focus({preventScroll: true});
        updateFollow();
        return () => {
            const held = carry.current;
            carry.current = null;
            carryLocal.current = null;
            setHolding(false);
            // 放下会先把 carry 清空，所以这里还拿得到就是没放下：放回抓起前的位置。
            if (held) handle.applyLocal(held.id, held.original);
        };
    }, [tool, editable, selection, props.lockedParts]);

    useEffect(() => {
        if (!canvas) return;
        const handle = scene.current;
        if (!handle) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (typingTarget(event.target)) return;
            if (event.code === 'AltLeft' || event.code === 'AltRight') {
                surfaceHeld.current = true;
                updateFollow();
                event.preventDefault();
                return;
            }
            if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
                shift.current = true;
                syncSnap();
                updateFollow();
                updateGhost();
                reportTelemetry();
                return;
            }
            const current = placing();
            if (current && event.code === 'KeyR' && !event.ctrlKey && !event.metaKey && !event.altKey) {
                placeYaw.current = (((placeYaw.current + (event.shiftKey ? -1 : 1) * current.rotate) % 360) + 360) % 360;
                updateGhost();
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            if ((event.code === 'Enter' || event.code === 'NumpadEnter') && current && placePoint.current) {
                placeAt(placePoint.current);
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            if ((event.code === 'Enter' || event.code === 'NumpadEnter') && confirmHeld()) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        const onKeyUp = (event: KeyboardEvent) => {
            if (event.code === 'AltLeft' || event.code === 'AltRight') {
                surfaceHeld.current = false;
                updateFollow();
            }
            if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
                shift.current = false;
                syncSnap();
                updateFollow();
                updateGhost();
                reportTelemetry();
            }
        };
        const abandon = () => {
            surfaceHeld.current = false;
            shift.current = false;
            syncSnap();
            handle.cameraControl.stop();
            setNavigating(false);
            if (carry.current) latest.current.onTool('select');
            reportTelemetry();
        };
        const onVisibility = () => {
            if (window.document.hidden) abandon();
        };
        canvas.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        canvas.addEventListener('blur', abandon);
        window.addEventListener('blur', abandon);
        window.document.addEventListener('visibilitychange', onVisibility);
        return () => {
            canvas.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            canvas.removeEventListener('blur', abandon);
            window.removeEventListener('blur', abandon);
            window.document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [canvas]);
    // 放置中：画布拿焦点（R、Esc、Enter 才落到这里），离开放置就收起幽灵框；拖出来的那一件在松手处放下。
    const placingNow = props.blank?.placing ?? null;
    useEffect(() => {
        const handle = scene.current;
        if (!handle) return;
        if (!placingNow) {
            placePoint.current = null;
            handle.setGhost(null);
            return;
        }
        canvas?.focus({preventScroll: true});
        updateGhost();
        const inside = (event: PointerEvent) => {
            const rect = canvas?.getBoundingClientRect();
            if (!rect) return null;
            const point = {x: event.clientX - rect.left, y: event.clientY - rect.top};
            return point.x >= 0 && point.y >= 0 && point.x <= rect.width && point.y <= rect.height ? point : null;
        };
        const onMove = (event: PointerEvent) => {
            placePoint.current = inside(event);
            updateGhost();
        };
        const onUp = (event: PointerEvent) => {
            if (!placingNow.drag) return;
            const point = inside(event);
            if (point) placeAt(point);
            else placingNow.end();
        };
        const onEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !typingTarget(event.target)) {
                event.preventDefault();
                placingNow.end();
            }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('keydown', onEscape);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('keydown', onEscape);
        };
    }, [placingNow, canvas]);
    // 摆放位贴着最底层地面：屋顶会挡住地面和图钉，没开剖切就临时剖到最底层地面上方 3 米，离开摆放时收回。
    const floorView = !!props.floorView,
        hasCells = !!props.blank?.guides.cells.length;
    useEffect(() => {
        const cells = latest.current.blank?.guides.cells ?? [];
        if (!floorView || sectionRef.current !== null || !cells.length) return;
        const low = Math.min(...cells.map(cell => cell.y));
        setSection(Math.max(floor, Math.min(ceiling, low + 3)));
        return () => setSection(null);
    }, [floorView, hasCells]); // eslint-disable-line react-hooks/exhaustive-deps
    // 剖切：默认剖在房高六成处，天花板和灯以上都切掉，里面看得见。视口按钮、视图菜单和俯视自动剖切共用这一个高度。
    const autoSection = useRef(false);
    const defaultSection = () => Math.max(floor, Math.min(ceiling, Math.round((floor + (ceiling - floor) * 0.6) * 4) / 4));
    const cutAt = (height: number | null = defaultSection()) => {
        autoSection.current = false;
        setSection(height === null ? null : Math.max(floor, Math.min(ceiling, height)));
    };
    const toggleSection = () => cutAt(section === null ? undefined : null);
    controls.current = {view, setView, section, floor, ceiling, setSection: cutAt};
    const sectionAction: MenuAction = {
        id: 'section-cut',
        label: t(section === null ? 'roomEditorPage.sectionCutShow' : 'roomEditorPage.sectionCutHide'),
        icon: <Layers />,
        run: toggleSection,
        data: {'data-room-section-menu': ''}
    };
    // 俯视只看得到天花板：没开剖切就自动剖开，离开俯视时收回自动开的那一次（作者自己开的剖切不动）。
    useEffect(() => {
        if (view === 'top' && sectionRef.current === null) {
            autoSection.current = true;
            setSection(defaultSection());
        } else if (view !== 'top' && autoSection.current) {
            autoSection.current = false;
            setSection(null);
        }
    }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        scene.current?.setBlankGuides(props.blank?.guides ?? null);
    }, [canvas, props.blank?.guides]);
    // 读不出来的零件：视口只给一行计数和「重试」，每件的原因进问题列表。
    const loadState = useSyncExternalStore(loadProgress.subscribe, loadProgress.getSnapshot, loadProgress.getSnapshot);
    const loadErrors = loadState.errors;
    // Progress snapshots are rebuilt often; only a changed list of messages reaches the page.
    const issueText = [...new Set([...assembly.errors, ...loadErrors])].join('\n');
    useEffect(() => {
        props.onLoadIssues?.(issueText ? issueText.split('\n') : []);
    }, [issueText, props.onLoadIssues]);
    const retryLoad = () => {
        const handle = scene.current;
        if (handle) void settled(handle.refresh(source.current.parts, source.current.models, true)); // 失败的零件已由场景逐项登记，面板上显示
    };
    const message =
        failure ||
        (assembly.errors.length
            ? t('roomEditorPage.partsNotLoaded', {count: assembly.errors.length})
            : status.unavailable
              ? t('roomEditorPage.modelsUnavailable', {count: status.unavailable})
              : '');
    useEffect(() => {
        if (message) notify(message, {id: 'room-canvas-error'});
    }, [message]);
    // Geometry that arrives can hide or uncover placement pins.
    useEffect(() => {
        props.onStatus(status);
        pinLayout.current?.();
    }, [status, props.onStatus]);
    const views: [RoomSceneView, string, React.ReactNode][] = [
        ['perspective', t('roomEditorPage.viewPerspective'), <Navigation />],
        ['top', t('roomEditorPage.viewTop'), null],
        ['front', t('roomEditorPage.viewFront'), null],
        ['right', t('roomEditorPage.viewRight'), null]
    ];
    const tools: [RoomSceneMode, string][] = [
        ['select', t('roomEditorPage.toolSelect')],
        ['translate', t('roomEditorPage.toolMove')],
        ['rotate', t('map.rotate')],
        ['scale', t('map.scale')],
        ['grab', t('roomEditorPage.toolGrab')]
    ];
    // A package model that was not imported: its box says so while the pointer is on it or it is selected.
    const ghostId = [hovered, selection.kind === 'part' ? selection.id : null].find(id => id?.startsWith('placeholder:'));
    const ghostLabel = ghostId ? assembly.parts.find(part => part.id === ghostId)?.label : undefined;
    const viewLabel = (value: RoomSceneView) => t('roomEditorPage.view' + value[0].toUpperCase() + value.slice(1));
    const axisHelp =
        tool === 'scale' ? t('roomEditorPage.scaleGizmoLocalOnly') : tool === 'select' || tool === 'grab' ? t('roomEditorPage.axisSpaceNeedsGizmo') : '';
    return (
        <div
            className="@container relative min-h-0 min-w-0 flex-1 overflow-hidden"
            data-room-editor-3d="true"
            data-tool={tool}
            data-navigating={navigating ? 'true' : 'false'}
            data-view={view}
            data-projection={projection}
            data-section={section === null ? 'off' : section.toFixed(2)}
            data-grab={holding ? 'true' : 'false'}
            aria-busy={status.loading > 0}
        >
            <div
                ref={host}
                className="relative h-full min-h-0 bg-stage-3d [&>canvas]:block [&>canvas]:size-full [&>canvas]:touch-none"
                aria-label={t('mapRoomViewer.interactive3dRoomPreview')}
            >
                {failure && (
                    <p className="absolute inset-x-4 top-4 rounded-control border border-line bg-popover p-3 text-ui text-fg-1 shadow-e2" role="status">
                        {failure}
                    </p>
                )}
            </div>
            {!document.build?.parts.length && !placingNow && (
                <div
                    role="status"
                    data-room-empty-hint=""
                    className="pointer-events-none absolute top-16 @max-[900px]:top-28 left-1/2 z-(--ui-z-floating) grid w-[min(26rem,calc(100%-2rem))] -translate-x-1/2 gap-1 rounded-control border border-line bg-popover/90 px-3 py-2 text-center shadow-e2"
                >
                    <strong className="text-ui font-semibold text-fg-1">{t('roomEditorPage.emptyRoom.title')}</strong>
                </div>
            )}
            {ghostLabel && (
                <div
                    role="status"
                    data-room-placeholder-label=""
                    className="pointer-events-none absolute top-3 left-3 z-(--ui-z-floating) rounded-control border border-line bg-popover/90 px-2 py-1 text-ui text-fg-1 shadow-e2"
                >
                    {ghostLabel}
                </div>
            )}
            {(navigating || holding) && (
                <span className="room-editor-crosshair" aria-hidden="true">
                    <span />
                </span>
            )}
            {props.hiddenParts.size > 0 && (
                <button
                    type="button"
                    data-hidden-eye=""
                    className="absolute bottom-3 left-3 z-(--ui-z-floating) inline-flex items-center gap-1.5 rounded-control border border-line bg-popover/90 px-2 py-1 text-ui text-fg-1 shadow-e2 hover:bg-popover"
                    aria-label={t('roomEditorPage.showAllParts')}
                    onClick={props.onShowAll}
                >
                    <Eye className="size-4" />
                    <span className="font-mono tabular-nums">{props.hiddenParts.size}</span>
                </button>
            )}
            {!holding && !placingNow && !props.readOnly && (
                <ViewportTools
                    label={t('roomEditorPage.sceneTools')}
                    value={tool}
                    onValueChange={props.onTool}
                    tools={tools.map(([mode, label]) => ({value: mode, label, icon: toolIcons[mode], shortcut: toolKeys[mode], disabled: !editable}))}
                >
                    <ToolbarButton
                        render={
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={!editable || !!axisHelp}
                                onClick={() => props.onSpace(space === 'local' ? 'world' : 'local')}
                                aria-label={t('roomEditorPage.axisSpace')}
                            >
                                <span>{t(tool === 'scale' || space === 'local' ? 'roomEditorPage.localSpace' : 'roomEditorPage.worldSpace')}</span>
                                <Kbd>X</Kbd>
                            </Button>
                        }
                    />
                    {axisHelp ? <FieldHelp label={`${t('common.help.about')}: ${t('roomEditorPage.axisSpace')}`} text={axisHelp} /> : null}
                    {props.blank && <BlankSnapMenu value={props.blank.snap} onChange={props.blank.onSnap} />}
                </ViewportTools>
            )}
            {placingNow && (
                <div
                    data-room-placing=""
                    className="absolute bottom-14 left-1/2 z-(--ui-z-floating) flex w-max max-w-[calc(100%_-_14rem)] -translate-x-1/2 items-center gap-2 rounded-control border border-accent bg-popover px-3 py-1.5 text-ui-sm text-fg-1 shadow-e2"
                >
                    <strong className="font-semibold">{t('roomEditorPage.placing.title', {name: placingNow.label})}</strong>
                    {!placingNow.drag && (
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                                placingNow.place(placingNow.centre, placeYaw.current, true);
                                placingNow.end();
                            }}
                        >
                            {t('roomEditorPage.placing.atCentre')}
                        </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={placingNow.end}>
                        {t('roomEditorPage.placing.stop')}
                    </Button>
                </div>
            )}
            {props.pins?.length && canvas ? (
                <RoomPlacementPins
                    pins={props.pins}
                    selected={props.selectedPin ?? null}
                    scene={scene}
                    layout={pinLayout}
                    onSelect={selectPin}
                    onMove={props.onPinMove}
                />
            ) : null}
            <ViewportViewBar label={t('roomEditorPage.cameraViews')} className="room-camera-toolbar" after={props.viewMenu?.([sectionAction])}>
                <ToggleGroup
                    size="sm"
                    value={[view]}
                    onValueChange={next => {
                        const value = next[0] as RoomSceneView | undefined;
                        if (value) setView(value);
                    }}
                    className="border-0 bg-transparent p-0"
                >
                    {views.map(([value, label, icon]) => (
                        <ToggleGroupItem key={value} value={value} aria-label={label}>
                            {icon}
                            <span>{label}</span>
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
            </ViewportViewBar>
            <div className="room-viewport-tools absolute bottom-4 right-3 z-(--ui-z-floating) flex flex-col items-center gap-2">
                <div className="room-section-cut flex flex-col items-center gap-1.5 rounded-control border border-line bg-popover/85 p-1.5">
                    <Button
                        variant="ghost"
                        size="xs"
                        aria-pressed={section !== null}
                        title={t(section === null ? 'roomEditorPage.sectionCutShow' : 'roomEditorPage.sectionCutHide')}
                        data-room-section-toggle=""
                        onClick={toggleSection}
                    >
                        <Layers />
                        {t('roomEditorPage.sectionCut')}
                    </Button>
                    {section !== null && (
                        <>
                            <Slider
                                orientation="vertical"
                                className="h-32 @max-[480px]:hidden"
                                min={floor}
                                max={ceiling}
                                step={Number(mapControl('room.sectionCut').step)}
                                value={section}
                                thumbLabels={[mapControlText('room.sectionCut')]}
                                onValueChange={next => setSection(Math.max(floor, Math.min(ceiling, Array.isArray(next) ? next[0] : next)))}
                            />
                            <span className="font-mono text-[10px] text-fg-3 @max-[480px]:hidden">{section.toFixed(1)}</span>
                        </>
                    )}
                </div>
                {/* 轴标的是房间文件（游戏）的左手坐标，和检查器、状态栏读数同一套；场景把文件 X 取反显示。 */}
                <RoomViewGizmo
                    follow={followCamera}
                    onSelectAxis={axis => setView(axisViews[axis])}
                    axisLabel={axis => t('roomEditorPage.alignView', {name: viewLabel(axisViews[axis])})}
                />
            </div>
            {holding && (
                <p className="pointer-events-none absolute bottom-12 left-1/2 z-(--ui-z-floating) m-0 w-max max-w-[calc(100%_-_1.5rem)] -translate-x-1/2 rounded-control border border-line bg-popover px-3 py-1.5 text-center text-ui-sm text-fg-1 shadow-e2">
                    {t('roomEditorPage.grabControls')}
                </p>
            )}
            <ViewportLoadProgress progress={loadProgress} onRetry={retryLoad} failedLabel={count => t('roomEditorPage.partsNotLoaded', {count})} />
        </div>
    );
}

/** 小控件画的是相机的朝向，符号与三维相机相反：yaw/pitch 取反才是同一个姿态。它自己跟着相机重画，
 *  只在角度真的变了的时候：看一圈房间只过这个小件，不过整个视口。 */
function RoomViewGizmo({
    follow,
    onSelectAxis,
    axisLabel
}: {
    follow: RefObject<((yaw: number, pitch: number) => void) | null>;
    onSelectAxis: (axis: AxisDirection) => void;
    axisLabel: (axis: AxisDirection) => string;
}) {
    const [angles, setAngles] = useState({yaw: 0, pitch: 0});
    useLayoutEffect(() => {
        follow.current = (yaw, pitch) =>
            setAngles(previous => (Math.abs(previous.yaw - yaw) < 0.5 && Math.abs(previous.pitch - pitch) < 0.5 ? previous : {yaw, pitch}));
        return () => {
            follow.current = null;
        };
    }, [follow]);
    return (
        <ViewportGizmo
            className="size-20 [@media(max-height:480px)]:hidden"
            leftHanded
            yaw={-THREE.MathUtils.degToRad(angles.yaw)}
            pitch={-THREE.MathUtils.degToRad(angles.pitch)}
            onSelectAxis={onSelectAxis}
            axisLabel={axisLabel}
        />
    );
}

/** 空白房间的吸附：开关、结构件的水平步长（小件 0.5 米、竖直 1 米固定）、旋转步长。 */
function BlankSnapMenu({value, onChange}: {value: BlankRoomSnapSettings; onChange: (next: BlankRoomSnapSettings) => void}) {
    const metres = (step: number) => t('roomEditorPage.snapMetres', {value: step});
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" aria-pressed={value.enabled} aria-label={t('map.snap')} data-room-snap-menu="" />}>
                <Grid3X3 />
                <span className="room-tool-label @max-[760px]:hidden">{value.enabled ? metres(value.structure) : t('roomEditorPage.snapOff')}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" side="top">
                <DropdownMenuGroup>
                    <DropdownMenuCheckboxItem checked={value.enabled} onCheckedChange={enabled => onChange({...value, enabled})}>
                        {t('map.snap')}
                    </DropdownMenuCheckboxItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup value={String(value.structure)} onValueChange={next => onChange({...value, structure: Number(next)})}>
                    <DropdownMenuLabel>{t('roomEditorPage.snap.structure')}</DropdownMenuLabel>
                    {blankRoomStructureSteps.map(step => (
                        <DropdownMenuRadioItem key={step} value={String(step)} disabled={!value.enabled}>
                            {metres(step)}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup value={String(value.rotate)} onValueChange={next => onChange({...value, rotate: Number(next)})}>
                    <DropdownMenuLabel>{t('roomEditorPage.snap.rotate')}</DropdownMenuLabel>
                    {blankRoomRotateSteps.map(step => (
                        <DropdownMenuRadioItem key={step} value={String(step)} disabled={!value.enabled}>
                            {t('roomEditorPage.snap.degrees', {value: step})}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <p className="m-0 max-w-64 px-2 py-1 text-ui-sm text-fg-3">{t('roomEditorPage.snap.note', {small: value.small, vertical: value.vertical})}</p>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
