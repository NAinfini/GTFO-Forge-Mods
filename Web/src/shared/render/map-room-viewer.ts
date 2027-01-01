import {t} from '../i18n/i18n.ts';
import {roomConnectors, type MapRoomConnector} from '../../forge/map/map-room-references.ts';
import {roomWorldPlacements, type RoomWorldPlacement} from '../../forge/map/map-room-layout.ts';
import {nativeRoomCenters} from '../../forge/map/map-room-locators.ts';
import type {RoomPoseVector} from '../../forge/map/room-pose.ts';
import {notify as toast} from '../ui/toast.tsx';
import {isRecord} from '../../forge/json.ts';
import {parseMapModels} from '../../forge/map/map-catalog.ts';
import type {MapFixedEnemy, MapProject, MapRoom, MapRoomPart, MaterializedMapRoom, NativeRoomTemplate} from '../../forge/map/map-types.ts';
import type {MapView} from './map-view.ts';
import type {SceneLoadProgress} from './load-progress.ts';
import {bindViewportInput} from '../ui/viewport-input/use-viewport-input.ts';
import type {ViewportInputOptions} from '../ui/viewport-input/actions.ts';
import {roomDoorProfile, type RoomDoorProfile} from '../../forge/room/room-door-match.ts';
import {resolveMapBoundaries, resolveRoomBoundaries} from '../../forge/room/room-boundaries.ts';
import './map-room-viewer.css';

type ConnectorRoom = Parameters<typeof roomConnectors>[0];
type PreviewMapRoom = MaterializedMapRoom & {
    portals?: MapRoomConnector[];
    connectors?: MapRoomConnector[];
    coverage?: NativeRoomTemplate['coverage'];
};
type RoomPreviewProject = Omit<Partial<MapProject>, 'rooms'> & {rooms: PreviewMapRoom[]};
export interface RoomPreviewPose {
    name?: string;
    position: number[];
    rotation: number[];
}
export interface RoomPreviewRoom {
    id?: string;
    name?: string;
    zoneId?: string;
    size?: number[];
    tags?: string[];
    tile?: MapRoom['tile'];
    sourcePrefab?: string;
    coverage?: NativeRoomTemplate['coverage'];
    items?: MapRoomPart[];
    enemySpawns?: MapFixedEnemy[];
    portals?: MapRoomConnector[];
    connectors?: MapRoomConnector[];
}
export interface RoomPreviewSource {
    name?: string;
    project?: MapProject;
    room?: RoomPreviewRoom;
    sourcePrefab?: string;
    coverage?: NativeRoomTemplate['coverage'];
    roomCenters?: ReadonlyMap<string, RoomPoseVector>;
    spawns?: RoomPreviewPose[];
    previewEntries?: RoomPreviewPose[];
}
interface RoomViewerTarget extends RoomPreviewPose {
    name: string;
    room: PreviewMapRoom;
}

function normalizeRoom(room: RoomPreviewRoom, index: number): PreviewMapRoom {
    const size = Array.isArray(room.size) && room.size.length === 3 && room.size.every(Number.isFinite) ? [...room.size] : [8, 3, 8];
    return {
        ...room,
        id: room.id || 'preview-room-' + index,
        name: room.name || t('mapRoomViewer.roomFallbackName', {number: index + 1}),
        zoneId: room.zoneId || 'preview-zone',
        size,
        tags: Array.isArray(room.tags) ? [...room.tags] : [],
        items: Array.isArray(room.items) ? room.items : [],
        enemySpawns: Array.isArray(room.enemySpawns) ? room.enemySpawns : []
    };
}

/** 预览文档只有一个房间：区域、门与出口来自被预览的工程，房间自身没有落点。 */
export function roomPreviewProject(source: RoomPreviewSource): RoomPreviewProject {
    if (!source.project && !source.room) throw Error(t('mapRoomViewer.noRoom'));
    const standalone: RoomPreviewRoom = {
        ...(source.room ?? {}),
        ...(source.sourcePrefab ? {sourcePrefab: source.sourcePrefab} : {}),
        ...(source.coverage ? {coverage: source.coverage} : {})
    };
    if (!source.project) return {rooms: [normalizeRoom(standalone, 0)], zones: [], doors: [], extraction: null};
    const project = structuredClone(source.project);
    return {...project, rooms: project.rooms.map(normalizeRoom), zones: project.zones ?? []};
}

/** 门洞来自模板/房间库文档自身的 connectors：文档存 side/offset/inset，位置按房间尺寸算成局部坐标，
 *  工程里没有对应字段。
 */
export function roomDoorways(room: ConnectorRoom) {
    return roomConnectors(room).map(connector => ({
        id: connector.id,
        name: connector.name || connector.id,
        kind: connector.kind,
        position: connector.position,
        outward: connector.outward
    }));
}

/** 预览的摆放：上了网格的房间用它自己的格位（`room.tile`，与平面图同一份来源）；没有格位的房间——
 *  房间文档、单间模板——以原点为落点，因为那时它就是整个场景。足迹中心优先用调用方给的原生房间目录
 *  中心（`centers`），没有就从房间自己的模板数据里读。 */
export function previewPlacements(rooms: readonly PreviewMapRoom[], centers?: ReadonlyMap<string, RoomPoseVector>): Map<string, RoomWorldPlacement> {
    const templates = rooms.map<NativeRoomTemplate>(room => ({
        id: room.id,
        name: room.name,
        kind: 'room',
        ...(room.sourcePrefab ? {sourcePrefab: room.sourcePrefab} : {}),
        ...(room.coverage ? {coverage: room.coverage} : {})
    }));
    const known = centers ?? nativeRoomCenters(templates),
        placed = roomWorldPlacements(rooms, known);
    const result = new Map<string, RoomWorldPlacement>();
    for (const room of rooms)
        result.set(
            room.id,
            placed.get(room.id) ?? {position: [0, 0, 0], rotation: 0, center: (room.sourcePrefab && known.get(room.sourcePrefab)) || [0, 0, 0]}
        );
    return result;
}

/** 从所选门洞内侧两米看向房间，未选时用出生点或第一扇门。 */
export function roomPreviewEntry(room: ConnectorRoom, spawns: readonly RoomPreviewPose[] = [], doorwayId?: string): RoomPreviewPose {
    const spawn = !doorwayId && spawns[0];
    if (spawn) return {position: [...spawn.position], rotation: [...spawn.rotation]};
    const doors = roomDoorways(room);
    const doorway = doorwayId ? doors.find(door => door.id === doorwayId) : doors[0];
    if (doorwayId && !doorway) throw Error(t('mapRoomViewer.connectorIssueSelection'));
    if (!doorway) return {position: [0, 0, 0], rotation: [0, 0, 0]};
    const [ox, , oz] = doorway.outward;
    return {position: [doorway.position[0] - ox * 2, doorway.position[1], doorway.position[2] - oz * 2], rotation: [0, Math.atan2(-ox, -oz), 0]};
}
function detailText(value: unknown): string {
    if (typeof value === 'string') return value;
    return isRecord(value) && typeof value.message === 'string' ? value.message : String(value ?? '');
}

/** `preview`: a read-only look at a room inside a frame that already names it (the model library, a community
 *  preview, the publish form). No duplicate title, no floor-point authoring tool, and the controls hint sits on the
 *  viewport instead of a paragraph under it. The map editor keeps the full viewer. */
export function mountRoomViewer(
    host: HTMLElement,
    modelInput: readonly unknown[] | PromiseLike<readonly unknown[]>,
    {
        immersive = false,
        preview = false,
        loadProgress
    }: {
        immersive?: boolean;
        preview?: boolean;
        /** The caller draws the load progress (bytes and files) itself; the viewer then shows no loading panel of its own. */ loadProgress?: SceneLoadProgress;
    } = {}
) {
    const node = <K extends keyof HTMLElementTagNameMap>(tag: K, value = '') => {
        const element = document.createElement(tag);
        element.textContent = value;
        return element;
    };
    host.classList.add('map-room-viewer');
    if (preview) host.classList.add('map-room-viewer-preview');
    const title = node('h3', t('mapRoomViewer.selectARoomToInspect'));
    const toolbar = node('div');
    toolbar.className = 'map-room-viewer-toolbar';
    const controls = node('div');
    controls.className = 'map-room-viewer-controls';
    const rooms = node('select');
    rooms.dataset.nativeSelect = 'true';
    rooms.setAttribute('aria-label', t('mapRoomViewer.roomToEnter'));
    rooms.hidden = true;
    const overview = node('button', t('mapRoomViewer.overview')),
        enter = node('button', t(immersive ? 'mapShell.returnToEntrance' : 'mapRoomViewer.enterRoom'));
    overview.type = enter.type = 'button';
    overview.disabled = enter.disabled = true;
    overview.className = 'map-room-viewer-overview';
    enter.className = 'map-room-viewer-enter';
    controls.append(rooms, ...(immersive ? [] : [overview]), enter);
    toolbar.append(...(immersive || preview ? [] : [title]), controls);
    const viewport = node('div');
    viewport.className = 'map-room-viewer-canvas';
    viewport.setAttribute('aria-label', t('mapRoomViewer.interactive3dRoomPreview'));
    const canvas = node('div');
    canvas.className = 'map-room-viewer-scene';
    const loading = node('div');
    loading.className = 'map-room-viewer-loading';
    loading.hidden = true;
    const loadingText = node('p');
    loadingText.setAttribute('role', 'status');
    const progress = node('progress');
    progress.max = 1;
    progress.setAttribute('aria-label', t('mapRoomViewer.modelLoadingProgress'));
    loading.append(loadingText, progress);
    viewport.append(canvas, loading);
    const status = node('p', preview ? '' : t('mapRoomViewer.selectAThumbnailToInspectTheActualRoomModel'));
    status.className = 'map-room-viewer-status';
    status.setAttribute('role', 'status');
    const readPoint = node('button', t('mapRoomViewer.readFloorPoint'));
    readPoint.type = 'button';
    readPoint.disabled = true;
    readPoint.className = 'map-room-viewer-overview';
    readPoint.setAttribute('aria-pressed', 'false');
    if (!preview) controls.append(readPoint);
    const coordinates = node('output');
    coordinates.setAttribute('role', 'status');
    coordinates.dataset.roomFloorPoint = '';
    coordinates.hidden = true;
    if (preview) {
        viewport.append(toolbar);
        host.append(viewport, status);
    } else host.append(toolbar, viewport, status, coordinates);
    let view: MapView | null = null,
        disposed = false,
        revision = 0,
        current: RoomPreviewProject = {rooms: []},
        targets: RoomViewerTarget[] = [],
        centers: ReadonlyMap<string, RoomPoseVector> | undefined,
        acceptStatus = false,
        mapProject = false;
    let pickingPoint = false;
    readPoint.onclick = () => {
        pickingPoint = !pickingPoint;
        readPoint.setAttribute('aria-pressed', String(pickingPoint));
        coordinates.hidden = false;
        coordinates.textContent = t(pickingPoint ? 'mapRoomViewer.pickFloorPoint' : 'mapRoomViewer.readFloorPoint');
    };
    const pickPoint = (clientX: number, clientY: number) => {
        if (!view || disposed) return;
        const hit = view.floorAt(clientX, clientY);
        coordinates.hidden = false;
        if (hit.kind !== 'ground') {
            coordinates.textContent = t('mapRoomViewer.floorPointMissing');
            return;
        }
        const [x, y, z] = hit.position.map(value => Number(value.toFixed(3)));
        const room = current.rooms.find(row => row.id === hit.roomId)?.name || t('mapRoomViewer.roomPreview');
        coordinates.textContent = t('mapRoomViewer.floorPointValue', {room, x, y, z});
        pickingPoint = false;
        readPoint.setAttribute('aria-pressed', 'false');
    };
    const inputOptions: ViewportInputOptions = {
        mode: '3d',
        viewOnly: true,
        hitTest: () => ({kind: 'empty'}),
        hasSelection: () => false,
        onAction: action => {
            if (pickingPoint && action.type === 'select' && action.at && view) {
                const rect = view.renderer.domElement.getBoundingClientRect();
                pickPoint(rect.left + action.at.x, rect.top + action.at.y);
                return;
            }
            view?.handleInput(action);
            view?.camera.updateMatrixWorld();
        }
    };
    let input: ReturnType<typeof bindViewportInput> | undefined;
    let initializing: Promise<MapView | null> | null = null;
    function beginLoading() {
        pickingPoint = false;
        readPoint.disabled = true;
        readPoint.setAttribute('aria-pressed', 'false');
        coordinates.hidden = true;
        coordinates.textContent = '';
        canvas.style.visibility = 'hidden';
        loading.hidden = !!loadProgress;
        viewport.setAttribute('aria-busy', 'true');
        loadingText.textContent = t('mapRoomViewer.loadingRoom');
        progress.removeAttribute('value');
        status.textContent = '';
    }
    function endLoading() {
        loading.hidden = true;
        viewport.setAttribute('aria-busy', 'false');
    }
    // 一次失败（网络、WebGL）不记住：清掉后下一次 show 重新初始化。
    const initialize = () =>
        (initializing ??= (async () => {
            const [{createMapView}, rawModels] = await Promise.all([import('./map-view.ts'), modelInput]);
            if (disposed) return null;
            const models = parseMapModels(rawModels, 'room viewer model catalog');
            view = createMapView(canvas, {
                models,
                loadProgress,
                readOnly: true,
                externalInput: true,
                onStatus: value => {
                    if (disposed || !acceptStatus) return;
                    if (value.key === 'loading') {
                        const total = value.total ?? 0,
                            done = total - (value.loading ?? 0);
                        loadingText.textContent = t('mapRoomViewer.loadingModels', {done, total});
                        if (total > 0) {
                            progress.max = total;
                            progress.value = done;
                        } else progress.removeAttribute('value');
                    }
                    if (value.key === 'ready' && (value.failed ?? 0) > 0)
                        toast(t('mapRoomViewer.modelsFailedToLoad', {count: value.failed ?? 0}), {type: 'warning', id: 'map-room-model-warning'});
                    if (value.key === 'loadError' || value.key === 'catalogError')
                        toast(t('mapRoomViewer.previewFailed') + detailText(value.detail), {id: 'map-room-preview-error'});
                    if (value.key === 'roomBlocked')
                        toast(t('mapRoomViewer.thisEntranceIsObstructedReturnToTheOverviewAndCh'), {type: 'warning', id: 'map-room-blocked-warning'});
                }
            });
            input = bindViewportInput(view.renderer.domElement, inputOptions);
            return view;
        })().catch((error: unknown) => {
            initializing = null;
            throw error;
        }));
    overview.onclick = () => {
        view?.frame();
        status.textContent = '';
    };
    enter.onclick = () => {
        const target = targets[Number(rooms.value) || 0];
        if (!target || !view) return;
        view.enterRoom(target.room, target.position, target.rotation);
    };
    async function syncView(project: RoomPreviewProject, roomId: string | null): Promise<void> {
        const renderer = view;
        if (!renderer) return;
        const connectors = new Map(project.rooms.map(room => [room.id, roomDoorways(room)]));
        const profiles = new Map<string, RoomDoorProfile>(project.rooms.map(room => [room.id, roomDoorProfile(room)]));
        const profileOf = (room: MapRoom) => profiles.get(room.id) ?? roomDoorProfile(room);
        const boundaries = mapProject
            ? resolveMapBoundaries(project as MapProject, profileOf)
            : project.rooms.flatMap(room => resolveRoomBoundaries(room.id, profiles.get(room.id)!));
        await renderer.sync(project, {placements: previewPlacements(project.rooms, centers), connectors, profiles, boundaries, selectedId: roomId});
    }
    /** 单房间预览：切换房间就是切换选中与相机；有格位的房间一起按格位画出来。 */
    async function showRoom(index: number, frame: boolean): Promise<void> {
        pickingPoint = false;
        readPoint.setAttribute('aria-pressed', 'false');
        coordinates.hidden = true;
        coordinates.textContent = '';
        const target = targets[index] ?? targets[0];
        if (!target || !view) return;
        await syncView(current, target.room.id);
        if (disposed) return;
        if (frame) {
            if (immersive) view.enterRoom(target.room, target.position, target.rotation);
            else view.frame(target.room);
        }
    }
    rooms.onchange = () => void showRoom(Number(rooms.value) || 0, true);
    return {
        /** The scene it draws, for pictures of it; null until the first room is up. */
        scene: () => view,
        async show(next: RoomPreviewSource, doorwayId?: string): Promise<void> {
            const version = ++revision;
            centers = next.roomCenters;
            mapProject = !!next.project;
            title.textContent = next.name || next.room?.name || t('mapRoomViewer.roomPreview');
            overview.disabled = enter.disabled = true;
            beginLoading();
            let renderer: Awaited<ReturnType<typeof initialize>>;
            try {
                current = roomPreviewProject(next);
                const spawns = next.project ? [] : (next.spawns ?? []);
                const entryId = next.project?.entryRoomId ?? current.rooms[0]?.id;
                targets = current.rooms.map(room => ({room, name: room.name, ...roomPreviewEntry(room, spawns, room.id === entryId ? doorwayId : undefined)}));
                if (doorwayId) {
                    const entry = targets.findIndex(target => target.room.id === entryId);
                    if (entry < 0) throw Error(t('mapRoomViewer.noRoom'));
                    if (entry > 0) targets.unshift(...targets.splice(entry, 1));
                }
                const onlyRoom = current.rooms[0];
                if (!next.project && onlyRoom && next.previewEntries && next.previewEntries.length > 1)
                    targets.push(
                        ...next.previewEntries.map((entry, index) => ({
                            ...entry,
                            name: entry.name || t('mapRoomViewer.entryFallbackName', {number: index + 1}),
                            room: onlyRoom
                        }))
                    );
                rooms.replaceChildren(...targets.map((target, index) => new Option(target.name, String(index))));
                rooms.hidden = targets.length < 2;
                if (!targets[0]) throw Error(t('mapRoomViewer.noRoom'));
                renderer = await initialize();
                if (disposed || version !== revision || !renderer) return;
                acceptStatus = true;
                await syncView(current, targets[0].room.id);
            } catch (error) {
                // 加载失败不留着转圈：收起加载态，失败交给调用方呈现（较新的一次 show 正在加载时不动它）。
                if (version === revision) endLoading();
                throw error;
            }
            const first = targets[0];
            if (disposed || version !== revision) return;
            if (immersive) renderer.enterRoom(first.room, first.position, first.rotation);
            else renderer.frame();
            viewport.dataset.view = immersive ? 'inside' : 'overview';
            canvas.style.visibility = 'visible';
            endLoading();
            overview.disabled = false;
            enter.disabled = renderer.stats.failed > 0;
            readPoint.disabled = renderer.stats.failed > 0;
        },
        clear(message?: string): void {
            ++revision;
            acceptStatus = false;
            overview.disabled = enter.disabled = true;
            beginLoading();
            if (message) {
                endLoading();
                status.textContent = '';
                toast(message, {id: 'map-room-clear-error'});
            }
        },
        dispose(): void {
            disposed = true;
            ++revision;
            input?.dispose();
            view?.dispose();
            host.replaceChildren();
        }
    };
}
