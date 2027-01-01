import {attachGenerationSpecification, attachGenerationScopeSpecifications} from './map-generation-specification.ts';
import {tokenColor} from '../visual/token-color.ts';
import {bindPreviewPreferences, createPreviewLoop} from './preview-loop.ts';
import {generationPreviewPlacements, generationPreviewProject, type GenerationPreview} from '../../forge/map/map-generation-display.ts';
import {blankRoomMesh, blankRoomPieceItems} from './blank-room-mesh.ts';
import {loadRoomComponentDraws} from '../../forge/room/room-component-draws.ts';
import {roomComponentByLocator} from '../../forge/room/room-component-catalog.ts';
import {scanPreviewPoint, scanPreviewDefaults, scanPreviewOutline} from '../../forge/map/map-scan-preview.ts';
import {extractionPoint, extractionPointId, type MapExtractionPoint} from '../../forge/map/map-extraction.ts';
import {entryLandingId, entryLandingPoint, type MapEntryLanding} from '../../forge/map/map-entry-landing.ts';
import {landingCageLayout} from '../../forge/map/elevator-cage.ts';
import {playerColor} from '../level-guide/guide-players.tsx';
import {scanPreviewColor, scanPlayerLabel} from '../../forge/map/map-scan-appearance.ts';
import {scanHandles, scanHandleChange, type ScanHandle, type ScanHandleChange} from './map-scan-handles.ts';
import {blankRoomInstanceDesign} from '../../forge/map/map-blank-room-ground.ts';
import type {RenderNode} from './render-types.ts';
import {isTexture} from './render-types.ts';
import * as THREE from 'three';
import type {MapViewEnvironment} from '../../forge/map/map-dimension-environment.ts';
import type {TransformControls} from 'three/addons/controls/TransformControls.js';
import {createTransformGizmo} from './transform-gizmo.ts';
import {translationToStand, viewPlacement, type ViewPlacementKind} from './view-placement.ts';
import {ViewportCamera} from './viewport-camera.ts';
import {mountViewportHelp} from '../ui/viewport-input/viewport-help.tsx';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import {modelLoader} from './model-loader.ts';
import {excludeRoomPreviewVolumes} from '../../forge/map/map-room-preview-mesh.ts';
import {SceneAssetLoadError, logSceneAssetFailure, reportSceneAssetFailure, sceneAssetFailureReason, type SceneLoadProgress} from './load-progress.ts';
import {zoneLightDraft} from '../../forge/map/map-zone-light.ts';
import {isFixedTaskObject} from '../../forge/map/map-fixed-task-objects.ts';
import {mapHoverHighlight, type MapHoverHighlight, type MapHoverTarget} from './map-hover-link.ts';
import {assertWebGLLive, configureRenderer, createWebGLRenderer} from './webgl-support.ts';
import {createObjectPick} from './scene-pick.ts';
import {createOverlayOcclusion} from './overlay-occlusion.ts';
import {watchWebGLContext} from './webgl-error.ts';
import {t, getLanguage} from '../i18n/i18n.ts';
import {captureWorkShot, orbitDirection, withWorkCaptureTarget, type WorkShot} from './work-capture.ts';
import {shadersReady} from './shader-ready.ts';
import {mapRoomSlots, type MapRoomSlot} from '../../forge/map/map-room-slots.ts';
import type {MapFixedEnemy, MapFixedItem, MapProject, MapRoom, MapRoomPart, MapZone, MapScanCoverage} from '../../forge/map/map-types.ts';
import type {RoomWorldPlacement} from '../../forge/map/map-room-layout.ts';
import {convertRoomPoses, toGameFrame, toViewFrame} from '../../forge/map/map-view-frame.ts';
import type {RoomPoseVector} from '../../forge/map/room-pose.ts';
import {roomDoorProfile, type RoomDoorProfile} from '../../forge/room/room-door-match.ts';
import {resolveMapBoundaries, type RoomBoundary} from '../../forge/room/room-boundaries.ts';
import {cornerFitDistance, mapViewFocusBounds} from './map-view-focus.ts';
export {mapFocusRoomIds} from './map-view-focus.ts';
import {
    addConnectorFootprint,
    applyConnectorNativePose,
    cloneMapConnectorPart,
    connectorExpected,
    mapConnectorItems,
    mapConnectorScene,
    mapViewModelCatalog,
    type MapConnectorIssue
} from './map-view-connectors.ts';
import {loadConnectorGeometry} from '../../forge/room/connector-geometry.ts';
import {KeepOutLayer, type KeepOutObstacle} from './connector-keepout-view.ts';
import {blankRoomPieceCollider, blankRoomPieceEntry} from '../../forge/room/blank-room-parts.ts';
import {loadLowModelCatalog} from './low-model-catalog.ts';
import {triggerZonePaint} from '../../forge/map/map-trigger-zone.ts';
import type {MapTriggerZone} from '../../forge/map/map-trigger-zone.ts';
import type {MapInteractionPoint} from '../../forge/map/map-interaction-point.ts';
import {ResourceFetchError, ResourceRemovedError} from '../storage/resource-bytes.ts';
import {MapImageBoardTextures, imageBoardGeometry} from './map-image-board.ts';
import {mapTextSign} from './map-text-sign.ts';
import {signPreviewLanguage} from './sign-preview-language.ts';
import {customImageKey, type CustomImage} from '../../forge/custom-image.ts';
import {placedModelAttachment, type MapPlacedModel} from '../../forge/map/map-placed-model.ts';
import {modelAttachmentPreviewAssemblies} from './model-attachment/model-attachment-preview.ts';
import {paintModelPart} from './model-part-appearance.ts';
import {markAuthoringOverlay} from './authoring-marker.ts';
import {createModelGlowRenderer, modelLookGlows} from './model-glow.ts';
import type {ViewportAction} from '../ui/viewport-input/actions.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import {
    MapItemBatcher,
    applyRoomPlacement,
    batchHitEntity,
    batchProbeMeshes,
    canBatchTemplate,
    hitWorldMatrix,
    type BatchPlacement
} from './map-item-batches.ts';
import {mapPartMatrix} from '../../forge/map/map-part-matrix.ts';
import {mapEntryNearest, mapEntryClearance} from './map-entry-probe.ts';
import {errorMessage, jsonDigest} from '../../forge/json.ts';
type VectorTuple = [number, number, number];
type Disposable = {dispose(): void};
type MapEntityType =
    | 'room'
    | 'zone'
    | 'item'
    | 'model'
    | 'enemy'
    | 'fixed-item'
    | 'dimension-landing'
    | 'extraction-point'
    | 'entry-landing'
    | 'trigger-zone'
    | 'interaction-point'
    | 'scan-point'
    | 'wave-point'
    | 'connector';
/** 交互方块的边长（米），与模组那一侧的交互碰撞体同一个数。 */
const INTERACTION_POINT_SIZE = 0.5;
/** 放在地面上时抬起半个身位的体积对象：触发区与交互点的位置是体积中心。 */
const liftedTypes: readonly string[] = ['trigger-zone', 'interaction-point'];
/** 能在房间里拖动、跨房间换主的对象。 */
const movableTypes: readonly string[] = [
    'model',
    'enemy',
    'fixed-item',
    'dimension-landing',
    'extraction-point',
    'entry-landing',
    'trigger-zone',
    'interaction-point',
    'scan-point',
    'wave-point'
];
/** `variant` is a connector part only some of the game's candidate assemblies build. */
export interface MapViewEntity {
    id: string;
    type: MapEntityType;
    roomId?: string;
    surface?: 'ground' | 'solid' | 'ceiling';
    role?: 'plug' | 'gate';
    assetId?: string;
    variant?: true;
    /** 门口节点上的连接件：回选 2D 的门靠它，不靠节点名字。 */
    doorwayId?: string;
}
export type MapViewGround = {kind: 'ground'; roomId: string; position: number[]} | {kind: 'missing'; reason: 'occluded' | 'no-ground'};
export type MapViewTeleport = {kind: ViewPlacementKind; changes: MapViewTransform[]; skipped: number} | {kind: null; changes: []; skipped: number};
export interface MapViewTransform {
    id: string;
    type: string;
    roomId?: string;
    position: number[];
    rotation: number[];
    scale?: number[];
}
export interface MapViewStatus {
    key: string;
    active?: boolean;
    fps?: number | null;
    loading?: number;
    total?: number;
    failed?: number;
    guide?: string;
    detail?: unknown;
}
export interface MapViewModel {
    id: string;
    name: string;
    group: string;
    category: string;
    level: string;
    available: boolean;
    revision: string;
    actorId?: string;
    assetId?: string;
    familyId?: string;
    modelUrl?: string;
    textures?: string[];
    itemIds?: number[];
}
export type MapViewProject = Pick<MapProject, 'rooms'> & Partial<MapProject>;
export interface MapViewConnector {
    id: string;
    name?: string;
    kind?: string | null;
    position: number[];
    outward: number[];
}
interface MapMetadata {
    id: string;
    name?: string;
    tags?: string[];
}
interface MapModelEntity {
    id: string;
    assetId?: string;
    position: number[];
    rotation: number[];
    scale: number[];
    geometryTransform?: number[];
}
type MapScenePart = MapRoomPart & {surface?: MapViewEntity['surface']; role?: MapViewEntity['role']; variant?: true; shown?: boolean; oneSided?: true};
interface DoorMarkerOptions {
    color?: number;
    height?: number;
    panel?: boolean;
    plus?: boolean;
}
export interface MapSyncOptions {
    generationBundle?: GenerationPreview;
    generationTemplates?: readonly import('../../forge/map/map-types.ts').NativeRoomTemplate[];
    placements?: ReadonlyMap<string, RoomWorldPlacement>;
    selectedId?: string | null;
    connectors?: ReadonlyMap<string, readonly MapViewConnector[]>;
    profiles?: ReadonlyMap<string, RoomDoorProfile>;
    boundaries?: readonly RoomBoundary[];
    /** Models the rooms' definitions carry (room decorations). Shown like placed models, but they belong to the room, so they have no collider box and cannot be picked. */
    decorations?: readonly MapPlacedModel[];
}
interface MapSceneInput {
    generationBundle?: GenerationPreview;
    generationTemplates?: readonly import('../../forge/map/map-types.ts').NativeRoomTemplate[];
    rooms: MapRoom[];
    placements: ReadonlyMap<string, RoomWorldPlacement>;
    connectors: ReadonlyMap<string, readonly MapViewConnector[]>;
    boundaries: readonly RoomBoundary[];
    project: MapViewProject;
    selectedId: string | null;
}
/** 一间房这一次画出来的东西。房间的数据变了就整份丢掉重画，别的房间不动；`alive` 为假以后，还在路上的加载不再往场景里放东西。 */
interface RoomBuild {
    key: string;
    alive: boolean;
    owned: Disposable[];
    own<T extends Disposable>(resource: T): T;
    /** 不挂在房间节点下、直接放在内容层里的节点（模型上的文字牌、扫描路线）。 */
    loose: THREE.Object3D[];
    plugs: {boundary: RoomBoundary; frame: THREE.Object3D}[];
    issues: MapConnectorIssue[];
    needed: Map<string, MapViewModel>;
    loads: Promise<void>[];
    total: number;
    settled: number;
    failed: number;
    batched: number;
    glows: boolean;
}
export interface MapViewRenderStats {
    fps: number | null;
    calls: number;
    triangles: number;
    lines: number;
    points: number;
    objects: number;
    loading: number;
    total: number;
    failed: number;
}
/** 定点对象、区域候选集合或真实门口；门口不可退回房间。 */
export interface MapViewFocusTarget {
    id: string;
    roomId?: string;
    zoneId?: string;
    zoneIds?: readonly string[];
    objectOnly?: boolean;
    boundary?: {roomId: string; doorwayId: string};
    /** 取景时把它周围一圈（不超出所在的房间）也算进去，镜头看到的是周围而不是单独一个物件；挡不挡视线仍只按对象本身判断。 */
    context?: boolean;
}
/** `highlight` 的结果：对象有没有画出来、它的中心现在是否在画面里。 */
export interface MapViewHighlight {
    drawn: boolean;
    inView: boolean;
}
export interface MapView {
    sync(project: MapViewProject, options?: MapSyncOptions): Promise<void>;
    select(id: string | null): void;
    /** Current editable object, including a volume owned by the enclosing editor. */
    setEditingObject(object: THREE.Object3D | null): void;
    setHover(target: MapHoverTarget | null): void;
    /** 联动高亮：任何一种对象（门口、区域、定点物……）在 3D 里画出亮边；null 清掉高亮。相机不动，要带过去另用 focus。 */
    highlight(target: MapViewFocusTarget | null): MapViewHighlight;
    frame(room?: MapRoom | null): void;
    /** Frame real geometry added by the enclosing editor with the shared scene fitting rule. */
    frameBounds(box: THREE.Box3): boolean;
    /** 整关斜俯视对准这些房间包围盒（与 `frame()` 同一取景算法）。 */
    frameBoxes(boxes: readonly THREE.Box3[]): boolean;
    /** 把相机放到能看全这间房地面的位置。`keepZoomedView` 为真时，作者已经推到这间房里（房间在画面里，且不比取景位置远）就不动相机。 */
    framePlacement(room: MapRoom, keepZoomedView?: boolean): boolean;
    focus(target: MapViewFocusTarget): boolean;
    /** 只移动观察机位；位置和注视点使用与房间放置相同的世界坐标。 */
    setCameraPose(position: readonly number[], target: readonly number[]): void;
    /** 请求重绘调用方加到场景中的只读标注。 */
    requestRender(): void;
    /** 每画完一帧调一次（镜头与画布尺寸只在有帧时才会变；不画就不调）。返回取消函数。 */
    onFrame(listener: () => void): () => void;
    /** 维度外景（太阳、环境亮度、雾）；null 回到编辑器默认灯光。 */
    setEnvironment(env: MapViewEnvironment | null): void;
    top(): void;
    enterRoom(room: MapRoom, localPosition?: readonly number[], localRotation?: readonly number[]): number[];
    currentRoomId(): string | null;
    /** 选中的对象一次移到人所在的位置：算出每个对象写回工程的变换（含换房间），不改场景；不能移动的数在 `skipped`。 */
    teleport(targets: readonly {id: string; type: string}[]): MapViewTeleport;
    setTool(next: string): void;
    setSnap(value: unknown): void;
    setPlacement(active: boolean): void;
    /** 撤离点的半径圈跟着侧栏滑块实时变（米）；没有半径圈时不动。 */
    setExtractionRadius(radius: number | undefined): void;
    /** 扫描圈跟着半径输入框实时变：按比例放大缩小那个扫描的外形；null 回到工程里的大小。 */
    setScanRadiusPreview(scanId: string, ratio: number | null): void;
    /** 这些对象（id）挂了行为：头顶画一个行为色小点。 */
    setMarked(ids: ReadonlySet<string>): void;
    handleInput(action: ViewportAction): void;
    /** 与预览、点击、地面拖动相同的可见地面规则；无落点有明确原因。 */
    floorAt(clientX: number, clientY: number): MapViewGround;
    /** 场景里这个对象此刻的位姿（游戏坐标，朝向是 Unity 度数）；拖动中也读得到。不在场景里时为 null。 */
    livePose(id: string): {position: number[]; yaw: number} | null;
    /** 作品卡片的预览图：斜俯视整关已画出的几何（不含网格、选中框、把手）；场景里还没有几何时为 null。 */
    capture(): Promise<Blob | null>;
    /** 截图用的场景：与 `capture()` 同一份渲染路径和同一批要藏的辅助物。 */
    shot(): Omit<WorkShot, 'subject' | 'direction'>;
    /** 已画出的对象的世界包围盒（null 是整关）；没画出来为 null。 */
    boundsOf(target: MapViewFocusTarget | null): THREE.Box3 | null;
    dispose(): void;
    getStatus(): MapViewStatus;
    getConnectorIssues(): readonly MapConnectorIssue[];
    readonly stats: MapViewRenderStats;
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    scene: THREE.Scene;
    transform: TransformControls;
    ready: Promise<Map<string, MapViewModel> | null>;
}
interface MapViewOptions {
    loadProgress?: SceneLoadProgress;
    models: readonly MapViewModel[];
    readOnly?: boolean;
    /** The editor already binds the shared controller and forwards actions to handleInput. */
    externalInput?: boolean;
    /** Far plane used while moving or placing the camera, in world units. */
    navigationFar?: number;
    antialias?: boolean;
    onSelect?(selection: MapViewEntity): void;
    onTransform?(transform: MapViewTransform): void;
    onStatus?(status: MapViewStatus): void;
    onHover?(target: MapHoverTarget | null): void;
    onPlace?(roomId: string, position: number[]): void;
    onPlacementPreview?(ground: MapViewGround): void;
}
interface LoadTask {
    run(): Promise<void>;
    reject(reason: unknown): void;
}
function materialsOf(object: RenderNode): THREE.Material[] {
    if (!object.material) return [];
    return Array.isArray(object.material) ? object.material : [object.material];
}

function supportsFog(material: THREE.Material): material is THREE.Material & {fog: boolean} {
    return 'fog' in material && typeof material.fog === 'boolean';
}

export function chooseMapPick(hits: THREE.Intersection<THREE.Object3D>[]): THREE.Intersection<THREE.Object3D> | undefined {
    const visible = hits.filter(hit => {
        for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) if (!node.visible) return false;
        return true;
    });
    return visible.find(hit => hit.object.userData.mapEntity?.type === 'scan-point') || visible.find(hit => hit.object.userData.mapMetadataLabel) || visible[0];
}

const mapHitEntity = (hit: THREE.Intersection): MapViewEntity | undefined => batchHitEntity<MapViewEntity>(hit) ?? hit.object.userData.mapEntity;
const isVisible = (node: THREE.Object3D): boolean => {
    for (let current: THREE.Object3D | null = node; current; current = current.parent) if (!current.visible) return false;
    return true;
};
const groundNormal = (normal: THREE.Vector3, matrix: THREE.Matrix3, target = new THREE.Vector3()): boolean =>
    target.copy(normal).applyNormalMatrix(matrix).y > 0.65;
/** 类别只是模型名称分类，不能用 floor 名字限制地面：g_main 等真正地面也在 props 类。 */
const partSurface = (model: MapViewModel): MapViewEntity['surface'] =>
    model.category === 'architecture-ceilings' ? 'ceiling' : model.category === 'architecture-walls' ? 'solid' : 'ground';
/** 只取第一处可见实体几何。提示牌、标记与正在移动的对象不挡地面；墙、顶和其他物体会挡，绝不透选。 */
/** A variant connector part blocks (any candidate may build it) but is never ground to place on, since it may be absent;
 *  `variantGround` lets the doorway floor check count it, the floor existing in whichever candidate the game builds. */
export function mapPlacementSurface(
    hits: readonly THREE.Intersection[],
    ignoreId?: string,
    {variantGround = false}: {variantGround?: boolean} = {}
): {kind: 'ground'; hit: THREE.Intersection} | {kind: 'missing'; reason: 'occluded' | 'no-ground'} {
    for (const hit of hits) {
        const entity = mapHitEntity(hit);
        if (!(hit.object instanceof THREE.Mesh) || !isVisible(hit.object) || !entity || (entity.id === ignoreId && entity.type !== 'room')) continue;
        if (
            entity.type !== 'item' &&
            entity.type !== 'enemy' &&
            entity.type !== 'fixed-item' &&
            !(['room', 'connector'].includes(entity.type) && entity.surface)
        )
            continue;
        if (
            ['item', 'room', 'connector'].includes(entity.type) &&
            entity.surface === 'ground' &&
            (variantGround || !entity.variant) &&
            entity.roomId &&
            hit.face &&
            groundNormal(hit.face.normal, new THREE.Matrix3().getNormalMatrix(hitWorldMatrix(hit)))
        )
            return {kind: 'ground', hit};
        return {kind: 'missing', reason: 'occluded'};
    }
    return {kind: 'missing', reason: 'no-ground'};
}

/** 地面面积来自实际朝上三角形，房间完整包围盒保证机位高于墙体；不使用物品包围盒。 */
export function mapPlacementCamera(floor: THREE.Box3, room: THREE.Box3, fov: number, aspect: number): {position: THREE.Vector3; target: THREE.Vector3} | null {
    if (floor.isEmpty() || room.isEmpty()) return null;
    const target = floor.getCenter(new THREE.Vector3()),
        direction = new THREE.Vector3(0, 1, 0.18).normalize();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize(),
        up = new THREE.Vector3().crossVectors(direction, right);
    const vertical = Math.tan(THREE.MathUtils.degToRad(fov / 2)),
        horizontal = vertical * aspect;
    let distance = Math.max(4, (room.max.y + 2 - target.y) / direction.y);
    for (const x of [floor.min.x, floor.max.x])
        for (const y of [floor.min.y, floor.max.y])
            for (const z of [floor.min.z, floor.max.z]) {
                const offset = new THREE.Vector3(x, y, z).sub(target);
                distance = Math.max(
                    distance,
                    offset.dot(direction) + Math.max(Math.abs(offset.dot(right)) / horizontal, Math.abs(offset.dot(up)) / vertical) * 1.15
                );
            }
    return {position: target.clone().addScaledVector(direction, distance), target};
}

export function mapPlacementBounds(root: THREE.Object3D, roomId: string): {floor: THREE.Box3; room: THREE.Box3} {
    const floor = new THREE.Box3(),
        room = new THREE.Box3(),
        matrix = new THREE.Matrix4(),
        instance = new THREE.Matrix4();
    const a = new THREE.Vector3(),
        b = new THREE.Vector3(),
        c = new THREE.Vector3(),
        normal = new THREE.Vector3(),
        edge = new THREE.Vector3(),
        normalMatrix = new THREE.Matrix3();
    root.updateWorldMatrix(true, true);
    root.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const entities: MapViewEntity[] = node instanceof THREE.InstancedMesh ? (node.userData.mapBatchEntities ?? []) : [node.userData.mapEntity];
        const geometry = node.geometry,
            positions = geometry.getAttribute('position');
        if (!positions) return;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        entities.forEach((entity, index) => {
            if ((entity?.type !== 'item' && !(['room', 'connector'].includes(entity?.type) && entity.surface)) || entity.roomId !== roomId) return;
            matrix.copy(node.matrixWorld);
            if (node instanceof THREE.InstancedMesh) {
                node.getMatrixAt(index, instance);
                matrix.multiply(instance);
            }
            if (geometry.boundingBox) room.union(geometry.boundingBox.clone().applyMatrix4(matrix));
            if (entity.surface !== 'ground' || !isVisible(node)) return;
            normalMatrix.getNormalMatrix(matrix);
            const indices = geometry.index,
                count = indices?.count ?? positions.count;
            for (let i = 0; i + 2 < count; i += 3) {
                a.fromBufferAttribute(positions, indices ? indices.getX(i) : i);
                b.fromBufferAttribute(positions, indices ? indices.getX(i + 1) : i + 1);
                c.fromBufferAttribute(positions, indices ? indices.getX(i + 2) : i + 2);
                normal.subVectors(b, a).cross(edge.subVectors(c, a));
                if (!groundNormal(normal, normalMatrix, normal)) continue;
                a.applyMatrix4(matrix);
                b.applyMatrix4(matrix);
                c.applyMatrix4(matrix);
                floor.expandByPoint(a);
                floor.expandByPoint(b);
                floor.expandByPoint(c);
            }
        });
    });
    return {floor, room};
}

/** Structural floor coverage at the socket, independent of the preview's closed leaf. This is not a NavMesh claim. */
export function mapConnectorFloorAvailable(root: THREE.Object3D, boundary: RoomBoundary): boolean {
    if (!boundary.opening) return false;
    root.updateWorldMatrix(true, true);
    const meshes: THREE.Object3D[] = [];
    root.traverse(node => {
        if (node instanceof THREE.Mesh) meshes.push(node);
    });
    const ray = new THREE.Raycaster(),
        down = new THREE.Vector3(0, -1, 0),
        origin = new THREE.Vector3();
    ray.firstHitOnly = true;
    const top = boundary.opening.height * 0.75;
    // Test strips inside the real aperture, allowing a centre post without treating a ledge elsewhere as a doorway floor.
    for (const fraction of [0, -0.175, 0.175, -0.35, 0.35]) {
        let covered = true;
        for (const z of [-0.75, -0.25, 0.25, 0.75]) {
            origin.set(boundary.opening.width * fraction, top, z).applyMatrix4(root.matrixWorld);
            ray.set(origin, down);
            ray.far = boundary.opening.height + Math.abs(boundary.heightDelta) + 2;
            const hits = ray.intersectObjects(meshes, false).filter(hit => mapHitEntity(hit)?.surface === 'ground');
            if (mapPlacementSurface(hits, undefined, {variantGround: true}).kind !== 'ground') {
                covered = false;
                break;
            }
        }
        if (covered) return true;
    }
    return false;
}

const LOAD_LIMIT = 4;
const DEFAULT_ROOM_SIZE: VectorTuple = [8, 3, 8];
// 3D hover waits out a short pause, matching the site's 120ms hover-preview habit, so a sweep
// across a 1700-part room issues one raycast instead of one per frame.
const HOVER_PICK_DELAY = 90;
const ENTRY_EYE_HEIGHT = 1.6;
const ENTRY_BODY_CLEARANCE = 0.72;
const ENTRY_VIEW_DISTANCE = 6;
const ENTRY_SEARCH_HEIGHTS = [0, 0.35, 0.7],
    ENTRY_SEARCH_RADII = [0.8, 1.6, 2.4];
const ENTRY_SEARCH_REACH = Math.hypot(Math.max(...ENTRY_SEARCH_RADII), Math.max(...ENTRY_SEARCH_HEIGHTS)) + ENTRY_BODY_CLEARANCE;

/** The build owns an arrow's own copy of its geometry and its materials, so the shared ArrowHelper parts are never disposed. */
function ownArrow(arrow: THREE.ArrowHelper, build: RoomBuild): void {
    arrow.traverse(node => {
        if (node instanceof THREE.Line || node instanceof THREE.Mesh) {
            node.geometry = build.own(node.geometry.clone());
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) build.own(material);
        }
    });
}
const array3 = (value: readonly number[] | undefined, fallback: VectorTuple): VectorTuple =>
    fallback.map((item, index) => (Number.isFinite(Number(value?.[index])) ? Number(value?.[index]) : item)) as VectorTuple;

export function formatMapMetadataLabel(value: MapMetadata | null | undefined): {title: string; tags: string} {
    const title = String(value?.name || value?.id || '').trim();
    const tags = Array.isArray(value?.tags)
        ? value.tags
              .filter((tag: string) => typeof tag === 'string' && tag.trim())
              .map((tag: string) => tag.trim())
              .join(' · ')
        : '';
    return {title, tags};
}

/** 房间局部坐标里的视点：眼睛离地 1.6 m。房间在世界里的落点由格位给出，`enterRoom` 再把它换到世界里。 */
function roomEyePosition(localPosition: readonly number[] = [0, 0, 0]): VectorTuple {
    const local = array3(localPosition, [0, 0, 0]);
    return [local[0], local[1] + ENTRY_EYE_HEIGHT, local[2]];
}

export function createMapView(
    container: HTMLElement,
    {
        models,
        loadProgress,
        readOnly = false,
        externalInput = false,
        navigationFar,
        antialias = true,
        onSelect = () => {},
        onTransform = () => {},
        onStatus = () => {},
        onHover = () => {},
        onPlace = () => {},
        onPlacementPreview = () => {}
    }: MapViewOptions
) {
    let placing = false;
    const renderer = createWebGLRenderer({antialias});
    configureRenderer(renderer, {exposure: 1.15});
    renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
    renderer.domElement.tabIndex = 0;
    // 准星：按住右键转视角和自由漫游时显示在视口正中，样式与房间编辑器的准星一致。
    const crosshair = document.createElement('span');
    crosshair.hidden = true;
    crosshair.setAttribute('aria-hidden', 'true');
    crosshair.style.cssText =
        'pointer-events:none;position:absolute;top:50%;left:50%;z-index:20;width:30px;height:30px;transform:translate(-50%,-50%);color:#eaf0f2;filter:drop-shadow(0 1px 2px #000);';
    crosshair.innerHTML =
        '<svg width="30" height="30" viewBox="0 0 30 30"><path d="M1 14.5h9.8M19.2 14.5H29M14.5 1v9.8M14.5 19.2V29" stroke="currentColor"/><circle cx="14.5" cy="14.5" r="1.5" fill="var(--ui-accent-ink,#dba647)"/></svg>';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.append(renderer.domElement, crosshair);
    const scanDragFeedback = document.createElement('div');
    scanDragFeedback.hidden = true;
    scanDragFeedback.setAttribute('role', 'status');
    scanDragFeedback.setAttribute('data-scan-drag-feedback', '');
    scanDragFeedback.style.cssText =
        'pointer-events:none;position:absolute;left:16px;bottom:16px;z-index:20;padding:8px 12px;background:var(--ui-bg-panel);color:var(--ui-accent-ink);border:1px solid var(--ui-line-strong);font:var(--ui-text-ui-sm) var(--ui-font-mono);font-variant-numeric:tabular-nums;';
    container.append(scanDragFeedback);
    // A context that comes back is drawn again; one that stays lost is reported like a load error.
    const stopWatchingContextLoss = watchWebGLContext(renderer, {restored: () => invalidate(), lost: () => report({key: 'contextLost'})});

    const scene = new THREE.Scene();
    const glow = createModelGlowRenderer(renderer, scene);
    const groundMarker = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.28, 32),
        new THREE.MeshBasicMaterial({color: 0xf2a93b, side: THREE.DoubleSide, depthTest: false})
    );
    groundMarker.rotation.x = -Math.PI / 2;
    groundMarker.visible = false;
    groundMarker.renderOrder = 1000;
    groundMarker.userData.keepOnTop = true;
    scene.add(groundMarker);
    const floorBoundsByRoom = new Map<string, ReturnType<typeof mapPlacementBounds>>();
    scene.background = new THREE.Color(tokenColor('--ui-bg-stage-3d').hex);
    const hemiLight = new THREE.HemisphereLight(0xdbe7ee, 0x322f2b, 2.1);
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
    keyLight.position.set(6, 10, 5);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x9ebbd0, 1.3);
    fillLight.position.set(-5, 4, -7);
    scene.add(fillLight);
    // 维度外景：太阳方向与强度、环境亮度、雾。null 回到编辑器默认灯光。雾的高度分层按相机高度在每帧取浓度。
    let heightFog: NonNullable<MapViewEnvironment['fog']> | null = null;
    // 太阳圆盘画在光线来的方向上，亮度随强度；没有太阳的维度不画。雾色同时染背景，远处的房间融进雾里而不是停在灰底前。
    const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({color: 0xffe9a8, fog: false, toneMapped: false}));
    sunDisc.visible = false;
    sunDisc.name = 'Dimension sun';
    scene.add(sunDisc);
    const stageBackground = scene.background;
    function setEnvironment(env: MapViewEnvironment | null) {
        hemiLight.intensity = 2.1 * (env?.ambient ?? 1);
        if (env?.sun) {
            const azimuth = THREE.MathUtils.degToRad(env.sun.azimuth),
                elevation = THREE.MathUtils.degToRad(env.sun.elevation);
            keyLight.position.set(-Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(20);
            keyLight.intensity = 2.8 * env.sun.intensity;
            fillLight.intensity = 0.3;
            sunDisc.position.copy(keyLight.position).normalize().multiplyScalar(300);
            sunDisc.scale.setScalar(25 + 15 * Math.min(env.sun.intensity, 3));
            (sunDisc.material as THREE.MeshBasicMaterial).color.setRGB(1, 0.91, 0.66).multiplyScalar(0.5 + Math.min(env.sun.intensity, 3) / 3);
            sunDisc.visible = true;
        } else {
            keyLight.position.set(6, 10, 5);
            keyLight.intensity = 2.8;
            fillLight.intensity = 1.3;
            sunDisc.visible = false;
        }
        heightFog = env?.fog ?? null;
        scene.fog = heightFog ? new THREE.FogExp2(new THREE.Color(heightFog.color), 0) : null;
        scene.background = heightFog ? new THREE.Color(heightFog.color) : stageBackground;
        invalidate();
    }

    const camera = new THREE.PerspectiveCamera(48, 1, 0.05, navigationFar ?? 4000);
    camera.position.set(12, 10, 12);
    camera.lookAt(0, 1, 0);
    const cameraInput = new ViewportCamera(camera, renderer.domElement, {
        mode: 'scene',
        input: !externalInput,
        hasSelection: () => editingObject !== null,
        orbitTarget: () => editingObject?.getWorldPosition(new THREE.Vector3()) ?? null,
        onFrame: target => {
            if (target === 'selection' && editingObject) {
                if (selectedId) focus({id: selectedId});
                else frameBounds(new THREE.Box3().setFromObject(editingObject, true));
            } else frame();
        },
        onAction: handleInput
    });
    cameraInput.target.set(0, 1, 0);
    cameraInput.speed = 6;
    cameraInput.addEventListener('change', draw);
    cameraInput.addEventListener('start', () => setNavigating(true));
    cameraInput.addEventListener('end', () => setNavigating(false));
    const releaseHelp = mountViewportHelp(container, 'scene');
    // Map owns object/floor/scan gestures; every camera action goes through the shared adapter.
    const transform = createTransformGizmo(camera, renderer.domElement);
    cameraInput.bindTransform(transform);
    renderer.domElement.style.touchAction = 'none';
    scene.add(transform.getHelper());
    const content = new THREE.Group();
    content.name = 'Map content';
    scene.add(content);
    const grid = new THREE.GridHelper(200, 200, 0x40515a, 0x29353a);
    grid.material.transparent = true;
    grid.material.opacity = 0.48;
    grid.material.fog = false;
    scene.add(grid);
    grid.visible = !readOnly;
    const selectionBounds = new THREE.Box3();
    const selectionHelper = new THREE.Box3Helper(selectionBounds, 0xf0bd58);
    selectionHelper.visible = false;
    // The selected object's frame stays readable behind walls; it is the one overlay that ignores depth.
    Object.assign(selectionHelper.material as THREE.LineBasicMaterial, {fog: false, depthTest: false});
    selectionHelper.renderOrder = 1004;
    selectionHelper.userData.keepOnTop = true;
    scene.add(selectionHelper);
    // Doorway keep-outs and what stands in them: room parts by their colliders (the boxes map export checks), placed models by their
    // own boxes. Retested after a scene build and while a placed model moves, never per frame.
    // A room as this map builds it: the parts its connections take out are gone from this instance (contract §3.2 I-DOCK), follow the room's height and connector, and come back when those change back.
    let removedParts = new Map<string, Set<string>>();
    const liveDesign = (room: unknown) => {
        const design = blankRoomInstanceDesign(room),
            gone = design && removedParts.get((room as MapRoom).id);
        return gone ? {...design, parts: design.parts.filter(piece => !gone.has(piece.id))} : design;
    };
    const keepOuts = new KeepOutLayer();
    scene.add(keepOuts.marks);
    let keepOutObstacles: KeepOutObstacle[] = [];
    const keepOutRooms = new Map<string, string>(),
        keepOutModels = new Map<THREE.Object3D, KeepOutObstacle>();
    const testKeepOuts = () => {
        keepOuts.test(keepOutObstacles, key => keepOutRooms.get(key));
    };
    const lightKeepOuts = (all = false) => {
        const roomId = selectedId ? entityNodes.get(selectedId)?.userData.mapEntity?.roomId : undefined;
        keepOuts.setActive(boundary => all || boundary.roomId === roomId);
    };
    const placementFootprint = new THREE.Mesh(
        new THREE.RingGeometry(0.24, 0.28, 48),
        new THREE.MeshBasicMaterial({color: 0xf0bd58, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, side: THREE.DoubleSide})
    );
    placementFootprint.rotation.x = -Math.PI / 2;
    placementFootprint.visible = false;
    placementFootprint.renderOrder = 10;
    placementFootprint.userData.keepOnTop = true;
    scene.add(placementFootprint);
    transform.getHelper().userData.keepOnTop = true;
    transform.getHelper().traverse((object: RenderNode) => {
        for (const material of materialsOf(object)) if (supportsFog(material)) material.fog = false;
    });

    const loader = modelLoader(renderer, loadProgress),
        raycaster = new THREE.Raycaster(),
        pointer = new THREE.Vector2();
    // Every pick and ground test reads each object's nearest hit only.
    raycaster.firstHitOnly = true;
    const pickObjects = createObjectPick();
    // Overlays are hidden by walls; the selected and the hovered stay readable (overlay-occlusion.ts).
    const occludesOverlay = (object: THREE.Object3D) => {
        const mesh = object as THREE.Mesh,
            material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        return (
            mesh.visible &&
            material?.colorWrite !== false &&
            (!!mesh.userData.mapBatchEntities || mesh.userData.mapEntity?.type === 'item' || mesh.userData.mapEntity?.type === 'connector')
        );
    };
    const selectedRoomId = (): string | undefined => (selectedId ? entityNodes.get(selectedId)?.userData.mapEntity?.roomId : undefined);
    const occlusion = createOverlayOcclusion({
        scene,
        camera,
        blocked: ray => pickObjects(ray, pickables, occludesOverlay).length > 0,
        keep: sprite => {
            const entity = sprite.userData.mapEntity as MapViewEntity | undefined,
                owner = sprite.userData.overlayOwner ?? entity?.id,
                room = sprite.userData.overlayRoom ?? (entity?.type === 'room' ? entity.id : undefined);
            return (
                (owner !== undefined && owner === selectedId) ||
                (room !== undefined && (room === selectedRoomId() || (hoverTarget?.type === 'room' && hoverTarget.id === room)))
            );
        }
    });
    loader.register(parser => ({
        name: 'FORGE_room_preview_volumes',
        beforeRoot: async () => {
            excludeRoomPreviewVolumes(parser.json);
        }
    }));
    raycaster.params.Line.threshold = 0.2;
    const templates = new Map<string, Promise<THREE.Group>>(),
        roomNodes = new Map<string, THREE.Group>(),
        itemNodes = new Map<string, THREE.Group>(),
        modelNodes = new Map<string, THREE.Group>(),
        enemyNodes = new Map<string, THREE.Group>(),
        connectorNodes = new Map<string, THREE.Group>(),
        entityNodes = new Map<string, THREE.Object3D>(),
        shotColliderPreviews = new Map<string, THREE.Group>(),
        frontArrows = new Map<string, THREE.ArrowHelper>(),
        roomLabels = new Map<string, {compact: THREE.Sprite; detail: THREE.Sprite | null}>();
    const metadataSprites = new Set<THREE.Sprite>(),
        generationSummaries = new Map<string, THREE.Object3D>();
    // 房间零件按「房间 × 模型」合成 GPU 实例；它们不进 entityNodes，命中时从实例号查回零件。
    const batcher = new MapItemBatcher();
    let batchedItems = 0;
    const roomBuild = (key: string): RoomBuild => {
        const build: RoomBuild = {
            key,
            alive: true,
            owned: [],
            own: resource => (build.owned.push(resource), resource),
            loose: [],
            plugs: [],
            issues: [],
            needed: new Map(),
            loads: [],
            total: 0,
            settled: 0,
            failed: 0,
            batched: 0,
            glows: false
        };
        return build;
    };
    // 每间画出来的房间一份；`overlay` 是跨房间的那一层（扫描路线、生成范围标记），每次同步都重画。
    const builds = new Map<string, RoomBuild>();
    let overlay = roomBuild('');
    const modelGlowVisible = () => {
        for (const build of builds.values()) if (build.glows) return true;
        return false;
    };
    let pickables: THREE.Object3D<THREE.Object3DEventMap>[] = [],
        syncRevision = 0,
        selectedId: string | null = null,
        sceneProject: MapViewProject | null = null;
    let hasViewport = false;
    const loop = createPreviewLoop(render, {visible: () => hasViewport && !document.hidden});
    let matricesStale = true,
        selectionDirty = true;
    let disposed = false,
        tool: 'select' | import('three/addons/controls/TransformControls.js').TransformControlsMode = 'translate',
        status: MapViewStatus = {key: 'loadingCatalog'},
        activeLoads = 0;
    let queuedLoads: LoadTask[] = [],
        fly = false,
        lastFrameTime = 0,
        fpsStarted = 0,
        fpsFrames = 0,
        flyYaw = 0;
    let sceneBuilding = false,
        editingObject: THREE.Object3D | null = null;
    let cameraMove: {started: number; from: THREE.Vector3; to: THREE.Vector3; rotation: THREE.Quaternion; target: THREE.Quaternion} | null = null;
    let imageTextures: MapImageBoardTextures | null = null,
        sceneImages: ReadonlyMap<string, CustomImage> | null = null;
    let sceneConnectorIssues: readonly MapConnectorIssue[] = [];
    const stopWatchingProgress = loadProgress?.subscribe(() => {
        if (!loadProgress.getSnapshot().active) invalidate();
    });
    let transformStart: number[] | null = null,
        transformChanged = false;
    let scanHandleMeshes: THREE.Mesh[] = [],
        scanResize: {
            pointerId: number;
            node: THREE.Object3D;
            row: MapScanCoverage;
            radius: number;
            kind: ScanHandle;
            plane: THREE.Plane;
            start: [number, number];
            change: ScanHandleChange | null;
        } | null = null;
    let surfaceDrag: {
        pointerId: number;
        node: THREE.Object3D;
        start: THREE.Vector3;
        x: number;
        y: number;
        roomId: string;
        offset: THREE.Vector3;
        moved: boolean;
        valid: boolean;
    } | null = null;
    let scanDrag: {vertical: boolean; world: THREE.Vector3; plane: THREE.Plane; metresPerPixel: number} | null = null;
    const scanRouteLines: {nodes: THREE.Object3D[]; line: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>}[] = [];
    let placementPreview: {node: THREE.Object3D; start: THREE.Vector3} | null = null;
    // Hover linking highlights by swapping visibility and materials on a pooled outline:
    // it never rebuilds the scene, and leaving the row restores the previous state exactly.
    let hoverTarget: MapHoverTarget | null = null,
        hoverHighlight: MapHoverHighlight | null = null,
        hoverProject: {rooms: MapRoom[]; zones: MapZone[]} | null = null,
        hoverPointer: PointerEvent | null = null;
    let hoverTimer: number | undefined;
    const hoverOutlineGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    const hoverMaterials = {
        primary: new THREE.LineBasicMaterial({color: 0xf0bd58, transparent: true, opacity: 0.95, fog: false}),
        neighbor: new THREE.LineBasicMaterial({color: 0x9fb3b8, transparent: true, opacity: 0.5, fog: false})
    };
    const hoverOutlines = new Map<string, THREE.LineSegments<THREE.EdgesGeometry<THREE.BoxGeometry>, THREE.LineBasicMaterial>>();
    function placeHoverOutline(roomId: string, kind: 'primary' | 'neighbor') {
        const root = roomNodes.get(roomId),
            room = root?.userData.mapRoom;
        if (!root || !room) return;
        const [width, height, depth] = array3(room.size, DEFAULT_ROOM_SIZE),
            key = kind + ':' + roomId;
        let outline = hoverOutlines.get(key);
        if (!outline) {
            outline = new THREE.LineSegments(hoverOutlineGeometry, hoverMaterials[kind]);
            outline.name = 'Hover link outline';
            outline.renderOrder = 999;
            scene.add(outline);
            hoverOutlines.set(key, outline);
        }
        outline.material = hoverMaterials[kind];
        outline.position.copy(root.position);
        outline.position.y += height / 2;
        outline.rotation.copy(root.rotation);
        outline.scale.set(width, height, depth);
        outline.visible = true;
    }
    function applyHover() {
        for (const outline of hoverOutlines.values()) outline.visible = false;
        if (hoverHighlight) {
            for (const id of hoverHighlight.rooms) placeHoverOutline(id, 'primary');
            for (const id of hoverHighlight.neighborRooms) placeHoverOutline(id, 'neighbor');
        }
        invalidate();
    }
    // 挂了行为的对象头顶一个行为色小点（与 2D 方块图同一含义）；和悬停框一样放在场景层、按需复用，不重建场景。
    let markedIds: ReadonlySet<string> = new Set(),
        markMaterial: THREE.SpriteMaterial | null = null;
    const markSprites: THREE.Sprite[] = [];
    function applyMarks() {
        if (!markMaterial && markedIds.size) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 32;
            const context = canvas.getContext('2d')!;
            context.fillStyle = getComputedStyle(renderer.domElement).getPropertyValue('--ui-hue-behavior').trim() || '#AE93F7';
            context.beginPath();
            context.arc(16, 16, 11, 0, Math.PI * 2);
            context.fill();
            context.strokeStyle = 'rgba(0,0,0,.6)';
            context.lineWidth = 3;
            context.stroke();
            const map = new THREE.CanvasTexture(canvas);
            map.colorSpace = THREE.SRGBColorSpace;
            markMaterial = new THREE.SpriteMaterial({
                map,
                transparent: true,
                depthTest: false,
                depthWrite: false,
                toneMapped: false,
                fog: false,
                sizeAttenuation: false
            });
        }
        let used = 0;
        const box = new THREE.Box3();
        for (const id of markedIds) {
            const node = entityNodes.get(id);
            if (!node || !markMaterial || roomNodes.has(id)) continue;
            box.setFromObject(node);
            if (box.isEmpty()) continue;
            let sprite = markSprites[used];
            if (!sprite) {
                sprite = new THREE.Sprite(markMaterial);
                sprite.name = 'Behavior mark';
                sprite.userData.overlayOwner = id;
                sprite.renderOrder = 1001;
                sprite.scale.set(0.022, 0.022, 1);
                scene.add(sprite);
                markSprites.push(sprite);
            }
            sprite.position.set((box.min.x + box.max.x) / 2, box.max.y + 0.35, (box.min.z + box.max.z) / 2);
            sprite.visible = true;
            used++;
        }
        for (let index = used; index < markSprites.length; index++) markSprites[index]!.visible = false;
        invalidate();
    }
    function setHover(target: MapHoverTarget | null) {
        hoverTarget = target;
        hoverHighlight = mapHoverHighlight(hoverProject, hoverTarget);
        applyHover();
    }
    // 联动高亮：编辑器按选中对象给一个目标，这里在它的包围盒上画亮边（不看深度，墙后也看得见）；门口、定点物这类小目标再加半透明发光块，
    // 房间和区域的包围盒就是它们整个范围，只画亮边，不然整个画面被盖住。场景重建后按同一个目标重画。
    const linkFill = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({color: 0xffb020, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false, fog: false, toneMapped: false})
    );
    const linkEdges = [1, 1.06].map(grow => {
        const edge = new THREE.LineSegments(
            hoverOutlineGeometry,
            new THREE.LineBasicMaterial({color: 0xffd166, depthTest: false, fog: false, toneMapped: false})
        );
        edge.scale.setScalar(grow);
        return edge;
    });
    const linkBox = new THREE.Group();
    linkBox.name = 'Selection link';
    linkBox.visible = false;
    linkBox.renderOrder = 1002;
    linkBox.userData.keepOnTop = true;
    linkFill.renderOrder = 1002;
    for (const edge of linkEdges) edge.renderOrder = 1003;
    linkBox.add(linkFill, ...linkEdges);
    scene.add(linkBox);
    let linkTarget: MapViewFocusTarget | null = null;
    const smallLinkTarget = (target: MapViewFocusTarget, size: THREE.Vector3) =>
        (!!target.boundary || (!target.zoneIds && entityNodes.has(target.id) && !roomNodes.has(target.id))) && size.length() <= 12;
    function applyLink(): MapViewHighlight {
        linkBox.visible = false;
        let result: MapViewHighlight = {drawn: false, inView: false};
        if (linkTarget) {
            scene.updateMatrixWorld(true);
            const box = mapViewFocusBounds(sceneProject, linkTarget, entityNodes, roomNodes);
            if (box) {
                const center = box.getCenter(new THREE.Vector3()),
                    size = box.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.5, 0.5, 0.5));
                linkBox.position.copy(center);
                linkBox.scale.copy(size);
                linkBox.visible = true;
                linkFill.visible = smallLinkTarget(linkTarget, size);
                camera.updateMatrixWorld();
                const ndc = center.clone().project(camera);
                result = {drawn: true, inView: Math.abs(ndc.x) < 0.9 && Math.abs(ndc.y) < 0.9 && ndc.z < 1};
            }
        }
        invalidate();
        return result;
    }
    function highlight(target: MapViewFocusTarget | null): MapViewHighlight {
        linkTarget = target;
        return applyLink();
    }
    const renderStats: MapViewRenderStats = {fps: null, calls: 0, triangles: 0, lines: 0, points: 0, objects: 0, loading: 0, total: 0, failed: 0};
    /** 装载计数是各间房的合计；`list` 默认是现在画着的全部房间。 */
    function tally(list: Iterable<RoomBuild> = builds.values()) {
        let total = 0,
            settled = 0,
            failed = 0;
        for (const build of list) {
            total += build.total;
            settled += build.settled;
            failed += build.failed;
        }
        Object.assign(renderStats, {total, loading: total - settled, failed});
    }

    const report = (next: MapViewStatus): void => {
        status = next;
        if (next.key === 'loading' || next.key === 'ready') loadProgress?.scene(next.total ?? 0, (next.total ?? 0) - (next.loading ?? 0), next.failed ?? 0);
        onStatus(next);
    };
    /** Counts one load of `count` parts as failed or settled in its room build, and reports it; `progress` also reports the loading total. */
    async function settleLoad(load: Promise<unknown>, build: RoomBuild, count: number, detail: {id: string; assetId?: string}, progress = false) {
        try {
            await load;
        } catch (error) {
            build.failed += count;
            if (!disposed && build.alive) {
                const asset = error instanceof SceneAssetLoadError;
                if (asset) logSceneAssetFailure(error.assetId, error);
                report({key: 'loadError', detail: {...detail, message: asset ? sceneAssetFailureReason(error) : errorMessage(error)}});
            }
        } finally {
            build.settled += count;
            if (!disposed && build.alive) {
                tally();
                if (progress && renderStats.loading)
                    report({key: 'loading', loading: renderStats.loading, total: renderStats.total, failed: renderStats.failed, guide: 'bounding'});
            }
        }
    }
    const ready = Promise.resolve()
        .then(() => mapViewModelCatalog(models))
        .catch(error => {
            report({key: 'catalogError', detail: errorMessage(error)});
            return null;
        });

    function schedule<T>(load: () => Promise<T>): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            queuedLoads.push({
                run: () =>
                    load().then(value => {
                        resolve(value);
                    }),
                reject
            });
            pumpLoads();
        });
    }
    function pumpLoads(): void {
        while (!disposed && activeLoads < LOAD_LIMIT && queuedLoads.length) {
            const task = queuedLoads.shift();
            if (!task) return;
            activeLoads++;
            task.run()
                .catch(task.reject)
                .finally(() => {
                    activeLoads--;
                    pumpLoads();
                });
        }
    }
    function disposeShared(root: THREE.Group<THREE.Object3DEventMap>) {
        const geometries = new Set<import('three').BufferGeometry>(),
            materials = new Set<import('three').Material>(),
            textures = new Set<import('three').Texture>(),
            skeletons = new Set<import('three').Skeleton>();
        root.traverse((object: RenderNode) => {
            if (object.geometry) geometries.add(object.geometry);
            if (object.skeleton) skeletons.add(object.skeleton);
            for (const material of materialsOf(object)) {
                materials.add(material);
                for (const value of Object.values(material)) if (isTexture(value)) textures.add(value);
            }
        });
        for (const skeleton of skeletons) skeleton.dispose();
        for (const geometry of geometries) geometry.dispose();
        for (const material of materials) material.dispose();
        for (const texture of textures) texture.dispose();
    }
    function disposeClone(root: THREE.Object3D<THREE.Object3DEventMap>) {
        const skeletons = new Set<import('three').Skeleton>();
        root?.traverse((object: RenderNode) => {
            if (object.skeleton) skeletons.add(object.skeleton);
        });
        for (const skeleton of skeletons) skeleton.dispose();
    }
    function templateFor(model: MapViewModel): Promise<THREE.Group> {
        const existing = templates.get(model.id);
        if (existing) return existing;
        const promise = schedule(() =>
            loader.loadAsync(
                model.modelUrl
                    ? '/' + model.modelUrl + (model.modelUrl.includes('?') ? '&' : '?') + 'v=' + model.revision
                    : `/${modelFile(model.id)}?v=${model.revision}`
            )
        )
            .then(gltf => {
                if (disposed) {
                    disposeShared(gltf.scene);
                    throw Error('Map view disposed');
                }
                return gltf.scene;
            })
            .catch(error => {
                templates.delete(model.id);
                throw error;
            });
        templates.set(model.id, promise);
        return promise;
    }

    let modelTextBillboards: {surface: THREE.Group; model: THREE.Group; anchor: THREE.Vector3}[] = [];
    /** 场景要换内容了：手上的拖动、摆放预览和选中先放下，换完由调用方按当前选中重新接上。 */
    function resetInteraction() {
        groundMarker.visible = false;
        finishScanResize(false);
        finishSurfaceDrag(false);
        placementPreview = null;
        editingObject = null;
        transform.detach();
        selectionHelper.visible = false;
    }
    /** 丢掉一次构建画出来的全部东西；`root` 是它的房间节点（跨房间那一层没有）。登记表由 `pruneDetached` 统一清。 */
    function dropBuild(build: RoomBuild, root?: THREE.Object3D) {
        build.alive = false;
        for (const node of root ? [root, ...build.loose] : build.loose) {
            node.traverse((object: RenderNode) => {
                if (object.userData.mapModelRoot) disposeClone(object.userData.mapModelRoot);
            });
            node.removeFromParent();
        }
        for (const resource of build.owned) resource.dispose();
        batchedItems -= build.batched;
    }
    const attached = (node: THREE.Object3D) => {
        for (let cursor: THREE.Object3D | null = node; cursor; cursor = cursor.parent) if (cursor === content) return true;
        return false;
    };
    /** 各张登记表里只留还在内容层里的节点。 */
    function pruneDetached() {
        pickables = pickables.filter(attached);
        scanHandleMeshes = scanHandleMeshes.filter(attached);
        modelTextBillboards = modelTextBillboards.filter(row => attached(row.surface));
        for (const nodes of [roomNodes, itemNodes, modelNodes, enemyNodes, connectorNodes, entityNodes, shotColliderPreviews, frontArrows] as Map<
            string,
            THREE.Object3D
        >[])
            for (const [id, node] of nodes) if (!attached(node)) nodes.delete(id);
        for (const [id, labels] of roomLabels) if (!attached(labels.compact)) roomLabels.delete(id);
        for (const sprite of metadataSprites) if (!attached(sprite)) metadataSprites.delete(sprite);
        for (const [id, group] of generationSummaries) if (!attached(group)) generationSummaries.delete(id);
        if (extractionRing && !attached(extractionRing.disc)) extractionRing = null;
    }
    function dropOverlay() {
        dropBuild(overlay);
        overlay = roomBuild('');
        scanRouteLines.length = 0;
    }
    function clearContent() {
        resetInteraction();
        floorBoundsByRoom.clear();
        keepOuts.clear();
        keepOutObstacles = [];
        keepOutRooms.clear();
        keepOutModels.clear();
        for (const [id, build] of builds) dropBuild(build, roomNodes.get(id));
        builds.clear();
        dropOverlay();
        pruneDetached();
        batcher.clear();
        for (const outline of hoverOutlines.values()) outline.visible = false;
    }
    /** 命中的对象：合批网格按实例号查回那一件零件。 */
    const hitEntity = (hit: THREE.Intersection | undefined): MapViewEntity | undefined =>
        hit ? (batchHitEntity<MapViewEntity>(hit) ?? hit.object.userData.mapEntity) : undefined;
    function tagPickable(object: THREE.Object3D, entity: MapViewEntity): void {
        object.userData.mapEntity = entity;
        pickables.push(object);
    }
    /** An editor box: a translucent body plus a bright outline in a theme tint, added to `group` and picked as `entity`; returns the body. */
    function addEditorBox(
        group: THREE.Group,
        build: RoomBuild,
        geometry: THREE.BufferGeometry,
        tint: Parameters<typeof tokenColor>[0],
        opacity: number,
        entity: MapViewEntity
    ) {
        const color = new THREE.Color(tokenColor(tint).hex);
        const mesh = new THREE.Mesh(
            build.own(geometry),
            build.own(new THREE.MeshBasicMaterial({color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide}))
        );
        const outline = new THREE.LineSegments(
            build.own(new THREE.EdgesGeometry(geometry)),
            build.own(new THREE.LineBasicMaterial({color, transparent: true, opacity: 0.95, depthTest: false}))
        );
        outline.renderOrder = 10;
        tagPickable(mesh, entity);
        group.add(mesh, outline);
        return mesh;
    }
    function fitLabelText(context: CanvasRenderingContext2D, value: string, maxWidth: number): string {
        if (context.measureText(value).width <= maxWidth) return value;
        let low = 0,
            high = value.length;
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (context.measureText(value.slice(0, middle) + '…').width <= maxWidth) low = middle;
            else high = middle - 1;
        }
        return value.slice(0, low) + '…';
    }
    function wrapLabelTags(context: CanvasRenderingContext2D, tags: string, maxWidth: number): string[] {
        if (!tags) return [];
        const lines: string[] = [];
        for (const part of tags.split(' · ')) {
            const last = lines.length - 1;
            if (last >= 0 && context.measureText(lines[last] + ' · ' + part).width <= maxWidth) {
                lines[last] += ' · ' + part;
                continue;
            }
            // A single tag wider than the label breaks by characters rather than being cut off.
            let rest = part;
            while (context.measureText(rest).width > maxWidth) {
                let cut = rest.length - 1;
                while (cut > 1 && context.measureText(rest.slice(0, cut)).width > maxWidth) cut--;
                lines.push(rest.slice(0, cut));
                rest = rest.slice(cut);
            }
            lines.push(rest);
        }
        return lines;
    }
    function labelPath(context: CanvasRenderingContext2D, width: number, height: number, radius: number): void {
        context.beginPath();
        context.moveTo(radius, 0);
        context.lineTo(width - radius, 0);
        context.quadraticCurveTo(width, 0, width, radius);
        context.lineTo(width, height - radius);
        context.quadraticCurveTo(width, height, width - radius, height);
        context.lineTo(radius, height);
        context.quadraticCurveTo(0, height, 0, height - radius);
        context.lineTo(0, radius);
        context.quadraticCurveTo(0, 0, radius, 0);
        context.closePath();
    }
    function updateMetadataSpriteScale(sprite: THREE.Sprite): void {
        const viewportHeight = Math.max(1, container.getBoundingClientRect().height),
            height = sprite.userData.mapMetadataLabel.pixelHeight;
        const worldHeight = (height * 2 * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2))) / viewportHeight;
        sprite.scale.set(worldHeight * sprite.userData.mapMetadataLabel.aspect, worldHeight, 1);
    }
    function makeMetadataLabel(build: RoomBuild, kind: 'room' | 'zone', value: MapMetadata, {showTags = true}: {showTags?: boolean} = {}): THREE.Sprite {
        const metadata = formatMapMetadataLabel(value),
            title = metadata.title,
            tags = showTags ? metadata.tags : '',
            canvas = document.createElement('canvas'),
            context = canvas.getContext('2d');
        if (!context) throw Error('Canvas 2D context unavailable');
        const maxTextWidth = 432;
        context.font = '600 28px "Segoe UI", sans-serif';
        const titleWidth = context.measureText(title).width;
        context.font = '500 22px "Segoe UI", sans-serif';
        // Tags wrap onto further lines at their " · " breaks, so a long tag list is shown whole instead of cut with "…".
        const tagLines = wrapLabelTags(context, tags, maxTextWidth);
        const tagWidth = Math.max(0, ...tagLines.map(line => context.measureText(line).width));
        canvas.width = Math.ceil(THREE.MathUtils.clamp(Math.max(titleWidth, tagWidth) + 48, 128, 480));
        canvas.height = tags ? 72 + Math.max(1, tagLines.length) * 26 - 2 : 72;
        context.font = '600 28px "Segoe UI", sans-serif';
        const displayTitle = fitLabelText(context, title, canvas.width - 48);
        labelPath(context, canvas.width, canvas.height, 12);
        context.fillStyle = 'rgba(20,25,27,.88)';
        context.fill();
        context.strokeStyle = kind === 'zone' ? '#d6bc7c' : '#7f9da5';
        context.lineWidth = 3;
        context.stroke();
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillStyle = '#edf0e9';
        context.font = '600 28px "Segoe UI", sans-serif';
        context.fillText(displayTitle, canvas.width / 2, tags ? 31 : 36);
        if (tags) {
            context.fillStyle = kind === 'zone' ? '#e5cd92' : '#b9cbce';
            context.font = '500 22px "Segoe UI", sans-serif';
            tagLines.forEach((line, index) => context.fillText(fitLabelText(context, line, canvas.width - 48), canvas.width / 2, 69 + index * 26));
        }
        const texture = build.own(new THREE.CanvasTexture(canvas));
        texture.colorSpace = THREE.SRGBColorSpace;
        const material = build.own(
            new THREE.SpriteMaterial({
                map: texture,
                transparent: true,
                depthWrite: false,
                depthTest: false,
                toneMapped: false,
                fog: false,
                sizeAttenuation: false
            })
        );
        const sprite = markAuthoringOverlay(new THREE.Sprite(material));
        sprite.renderOrder = 1000;
        // On-screen height follows the canvas height, so extra tag lines grow the label instead of shrinking its text.
        const pixelHeight = ((kind === 'zone' ? (tags ? 50 : 38) : tags ? 44 : 34) * canvas.height) / (tags ? 96 : 72);
        sprite.name = `${kind} metadata label`;
        sprite.userData.mapMetadataLabel = {kind, id: value.id, detail: !!tags, aspect: canvas.width / canvas.height, pixelHeight};
        if (kind === 'zone') sprite.center.set(0.5, -24 / pixelHeight);
        tagPickable(sprite, {id: value.id, type: kind, ...(kind === 'room' ? {roomId: value.id} : {})});
        metadataSprites.add(sprite);
        updateMetadataSpriteScale(sprite);
        return sprite;
    }
    function addRoomGuide(room: MapRoom, roomRoot: THREE.Group<THREE.Object3DEventMap>, project: MapViewProject, build: RoomBuild): void {
        const size = array3(room.size, DEFAULT_ROOM_SIZE),
            w = Math.max(0.05, size[0]),
            h = Math.max(0.05, size[1]),
            d = Math.max(0.05, size[2]);
        const floor = new THREE.Mesh(
            build.own(new THREE.BoxGeometry(w, 0.025, d)),
            build.own(new THREE.MeshBasicMaterial({color: 0x718891, transparent: true, opacity: 0.1, depthWrite: false}))
        );
        floor.position.y = 0.0125;
        floor.name = `${room.name || room.id} bounding guide`;
        tagPickable(floor, {id: room.id, type: 'room', roomId: room.id});
        roomRoot.add(markAuthoringOverlay(floor));
        const boxGeometry = new THREE.BoxGeometry(w, h, d),
            edgeGeometry = new THREE.EdgesGeometry(boxGeometry);
        boxGeometry.dispose();
        const bounds = new THREE.LineSegments(
            build.own(edgeGeometry),
            build.own(new THREE.LineBasicMaterial({color: 0x65777e, transparent: true, opacity: 0.72}))
        );
        bounds.position.y = h / 2;
        bounds.name = 'Room bounding guide';
        roomRoot.add(markAuthoringOverlay(bounds));
        const markerColor = project.entryRoomId === room.id ? 0x5fd395 : null;
        if (markerColor !== null) {
            const marker = new THREE.Mesh(build.own(new THREE.OctahedronGeometry(0.3)), build.own(new THREE.MeshBasicMaterial({color: markerColor})));
            marker.position.y = h + 0.48;
            marker.name = 'Entry marker';
            tagPickable(marker, {id: room.id, type: 'room', roomId: room.id});
            roomRoot.add(markAuthoringOverlay(marker));
        }
        const compact = makeMetadataLabel(build, 'room', room, {showTags: false});
        compact.position.set(0, h + 1.2, 0);
        roomRoot.add(compact);
        let detail: THREE.Sprite | null = null;
        if (formatMapMetadataLabel(room).tags) {
            detail = makeMetadataLabel(build, 'room', room);
            detail.position.copy(compact.position);
            detail.visible = false;
            roomRoot.add(detail);
        }
        roomLabels.set(room.id, {compact, detail});
    }
    function addRoom(room: MapRoom, project: MapViewProject, placement: RoomWorldPlacement, drawnPieces: ReadonlySet<string>, build: RoomBuild): THREE.Group {
        const roomRoot = new THREE.Group();
        roomRoot.name = room.name || room.id;
        // 落点来自关卡格位（`forge/map/map-room-layout.ts` 的 `roomWorldPlacements`，与平面图同一份）：
        // 位置是发布帧里的格中心加足迹中心偏移，朝向是网格转向的镜像（视图按 -rotation 应用）。
        applyRoomPlacement(roomRoot, placement);
        roomRoot.userData.mapEntity = {id: room.id, type: 'room', roomId: room.id};
        roomRoot.userData.mapRoom = room;
        roomNodes.set(room.id, roomRoot);
        entityNodes.set(room.id, roomRoot);
        content.add(roomRoot);
        if (!readOnly) addRoomGuide(room, roomRoot, project, build);
        const design = liveDesign(room);
        if (design) {
            const preview = blankRoomMesh(design, room.id, drawnPieces),
                materials = new Set<THREE.Material>();
            roomRoot.add(preview);
            preview.traverse(node => {
                if (!(node instanceof THREE.Mesh)) return;
                build.own(node.geometry);
                for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
                tagPickable(node, node.userData.mapEntity);
            });
            for (const material of materials) build.own(material);
        }
        const zone = project.zones?.find(candidate => candidate.id === room.zoneId);
        if (zone?.light) {
            const draft = zoneLightDraft(zone),
                [width, height, depth] = array3(room.size, DEFAULT_ROOM_SIZE);
            if (draft && draft.brightness > 0) {
                // Authored zone lighting is part of the map, so preview it in the same room-space
                // as the native geometry. Keep the light local and bounded; it is an editor
                // approximation of the game's category lights, not an invented global grade.
                const light = new THREE.PointLight(draft.color, Math.min(4, draft.brightness * 0.55), Math.max(10, width, depth) * 1.8, 2);
                light.position.set(0, Math.max(1.8, height * 0.55), 0);
                light.name = 'Authored zone light preview';
                roomRoot.add(light);
            }
        }
        return roomRoot;
    }
    function addModelEntity(
        value: MapModelEntity,
        roomRoot: THREE.Group,
        catalog: ReadonlyMap<string, MapViewModel>,
        build: RoomBuild,
        entity: MapViewEntity,
        nodeMap: Map<string, THREE.Group>
    ): Promise<void> {
        const entityRoot = new THREE.Group();
        entityRoot.name = value.id;
        entityRoot.position.fromArray(array3(value.position, [0, 0, 0]));
        entityRoot.rotation.set(...(array3(value.rotation, [0, 0, 0]) as [number, number, number]), 'XYZ');
        entityRoot.scale.fromArray(array3(value.scale, [1, 1, 1]));
        entityRoot.userData.mapEntity = entity;
        entityRoot.visible = entity.surface !== 'ceiling' || !placing;
        nodeMap.set(value.id, entityRoot);
        entityNodes.set(value.id, entityRoot);
        roomRoot.add(entityRoot);
        const assetId = value.assetId || value.id,
            model = catalog?.get(assetId);
        if (!model) return Promise.reject(new SceneAssetLoadError(assetId, 'unavailable'));
        return templateFor(model).then((template: THREE.Object3D<THREE.Object3DEventMap>) => {
            const clone = cloneSkeleton(template);
            clone.name = model.name || model.id;
            clone.userData.mapModelRoot = clone;
            if (disposed || !build.alive || nodeMap.get(value.id) !== entityRoot) {
                disposeClone(clone);
                return;
            }
            clone.traverse((object: RenderNode) => {
                if (object.isMesh) tagPickable(object, entity);
            });
            if (value.geometryTransform) {
                const geometryRoot = new THREE.Group();
                geometryRoot.matrix.fromArray(value.geometryTransform);
                geometryRoot.matrixAutoUpdate = false;
                geometryRoot.add(clone);
                entityRoot.add(geometryRoot);
            } else entityRoot.add(clone);
            invalidate();
        });
    }
    function addItem(room: MapRoom, item: MapRoomPart, roomRoot: THREE.Group, catalog: ReadonlyMap<string, MapViewModel>, build: RoomBuild): Promise<void> {
        const model = catalog.get(item.assetId || item.id);
        return addModelEntity(
            item,
            roomRoot,
            catalog,
            build,
            {id: item.id, type: 'item', roomId: room.id, surface: model ? partSurface(model) : 'solid'},
            itemNodes
        );
    }
    /** 一间房里用同一个模型的零件：静态模型合成一组 GPU 实例，其余（蒙皮、线等）照旧逐件克隆。 */
    /** A connector part of a candidate the preview does not draw stays invisible; it stays pickable so placement still treats it as possibly there. */
    function hiddenMaterials(material: THREE.Material | THREE.Material[], build: RoomBuild): THREE.Material | THREE.Material[] {
        const hide = (source: THREE.Material) => {
            const value = build.own(source.clone());
            Object.assign(value, {colorWrite: false, depthWrite: false});
            return value;
        };
        return Array.isArray(material) ? material.map(hide) : hide(material);
    }
    function addItemGroup(
        room: MapRoom,
        items: readonly MapScenePart[],
        roomRoot: THREE.Group,
        catalog: ReadonlyMap<string, MapViewModel>,
        model: MapViewModel,
        build: RoomBuild,
        connector?: {id: string; doorwayId: string}
    ): Promise<void> {
        const variant = !!connector && items.some(item => item.variant && !item.shown);
        return templateFor(model).then(template => {
            if (disposed || !build.alive) return;
            const placements: BatchPlacement<MapViewEntity>[] = items.map(item => {
                const matrix = mapPartMatrix(item);
                return {
                    entity: {
                        id: connector?.id ?? item.id,
                        type: connector ? 'connector' : 'item',
                        roomId: room.id,
                        surface: item.surface ?? partSurface(model),
                        ...(connector
                            ? {role: item.role, assetId: item.assetId, doorwayId: connector.doorwayId, ...(item.variant ? {variant: true as const} : {})}
                            : {})
                    },
                    matrix,
                    ...(item.oneSided ? {oneSided: true} : {})
                };
            });
            if (!canBatchTemplate(template)) {
                if (!connector) return Promise.all(items.map(item => addItem(room, item, roomRoot, catalog, build))).then(() => {});
                for (const placement of placements) {
                    const holder = cloneMapConnectorPart(template, placement);
                    roomRoot.add(holder);
                    build.own({dispose: () => disposeClone(holder)});
                    holder.traverse(node => {
                        if (node instanceof THREE.Mesh) {
                            if (variant) node.material = hiddenMaterials(node.material, build);
                            pickables.push(node);
                        }
                    });
                }
                invalidate();
                return;
            }
            for (const mesh of batcher.build(template, placements)) {
                build.own(mesh);
                if (variant) mesh.material = hiddenMaterials(mesh.material, build);
                mesh.visible = partSurface(model) !== 'ceiling' || !placing;
                pickables.push(mesh);
                roomRoot.add(mesh);
                // Starts this part's shaders now, in the background, while the other parts are still decoding.
                renderer.compile(mesh, camera, scene);
            }
            build.batched += items.length;
            batchedItems += items.length;
            invalidate();
        });
    }
    function addEnemy(room: MapRoom, enemy: MapFixedEnemy, roomRoot: THREE.Group, catalog: ReadonlyMap<string, MapViewModel>, build: RoomBuild): Promise<void> {
        const preview: MapModelEntity = {
            id: enemy.id,
            assetId: enemy.enemyId,
            position: enemy.position,
            rotation: [0, Number.isFinite(enemy.yaw) ? enemy.yaw : 0, 0],
            scale: [1, 1, 1]
        };
        return addModelEntity(preview, roomRoot, catalog, build, {id: enemy.id, type: 'enemy', roomId: room.id}, enemyNodes);
    }
    /** Native donor prototypes show their collider; model-library sources use the exact locked preview geometry. */
    let decorationIds = new Set<string>();
    function addPlacedModel(room: MapRoom, value: MapPlacedModel, roomRoot: THREE.Group, build: RoomBuild): Promise<void> {
        if (decorationIds.has(value.id)) return addRoomDecoration(room, value, roomRoot, build);
        const group = new THREE.Group(),
            entity: MapViewEntity = {id: value.id, type: 'model', roomId: room.id};
        group.position.fromArray(value.position);
        group.rotation.set(...value.rotation, 'XYZ');
        group.scale.fromArray(value.scale);
        group.userData.mapEntity = entity;
        const geometry = new THREE.BoxGeometry(...value.collider.size).translate(...value.collider.center);
        const mesh = addEditorBox(group, build, geometry, '--ui-info', 0.22, entity);
        group.name = value.name;
        if (value.shotCollider?.enabled) {
            const hit = value.shotCollider,
                hitGeometry = new THREE.BoxGeometry(...hit.size).translate(...hit.center);
            const hitColor = new THREE.Color(tokenColor('--ui-warn').hex),
                preview = new THREE.Group();
            const hitSurface = new THREE.Mesh(
                build.own(hitGeometry),
                build.own(new THREE.MeshBasicMaterial({color: hitColor, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide}))
            );
            const hitOutline = new THREE.LineSegments(
                build.own(new THREE.EdgesGeometry(hitGeometry)),
                build.own(new THREE.LineBasicMaterial({color: hitColor, transparent: true, opacity: 1, depthTest: false}))
            );
            hitOutline.renderOrder = 11;
            preview.add(hitSurface, hitOutline);
            preview.name = 'Shot hit box';
            preview.visible = false;
            group.add(preview);
            shotColliderPreviews.set(value.id, preview);
        }
        const front = value.model && roomComponentByLocator(value.model.sourcePrefab, value.model.sourcePath)?.front;
        if (front) {
            // The side a one-sided model is drawn from, while it is selected; the editor frame mirrors Unity x.
            const arrow = new THREE.ArrowHelper(
                new THREE.Vector3(-front[0], front[1], front[2]),
                new THREE.Vector3(...value.collider.center),
                1.6,
                new THREE.Color(tokenColor('--ui-accent-ink').hex),
                0.5,
                0.35
            );
            arrow.scale.setScalar(1 / Math.max(...value.scale.map(Math.abs)));
            arrow.name = 'Part front';
            arrow.visible = selectedId === value.id;
            arrow.userData.keepOnTop = true;
            arrow.traverse(node => {
                if (node instanceof THREE.Line || node instanceof THREE.Mesh) {
                    node.geometry = build.own(node.geometry.clone());
                    node.renderOrder = 12;
                    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
                        build.own(material).depthTest = false;
                    }
                }
            });
            group.add(arrow);
            frontArrows.set(value.id, arrow);
        }
        modelNodes.set(value.id, group);
        entityNodes.set(value.id, group);
        roomRoot.add(group);
        invalidate();
        if (!value.sign && !value.image && value.text) {
            const surface = mapTextSign(value, build.own);
            surface.name = 'Placed model text';
            surface.traverse(node => {
                if (node instanceof THREE.Mesh) tagPickable(node, entity);
            });
            content.add(surface);
            build.loose.push(surface);
            const anchor = new THREE.Vector3(...value.collider.center);
            anchor.y += value.collider.size[1] / 2;
            modelTextBillboards.push({surface, model: group, anchor});
        }
        if (value.sign || value.image) {
            mesh.visible = false;
            const surface = mapTextSign(
                value,
                build.own,
                value.image ? (value.image.preview ?? sceneImages?.get(customImageKey(value.image.reference))) : undefined
            );
            surface.traverse(node => {
                if (node instanceof THREE.Mesh) tagPickable(node, entity);
            });
            group.add(surface);
            if (value.sign) return Promise.resolve();
        }
        if (value.image) {
            const preview = value.image.preview,
                image = preview ?? sceneImages?.get(customImageKey(value.image.reference));
            const missing = t('customImage.problem.image_missing', {name: value.name});
            const showFailure = (message: string) => {
                if (disposed || !build.alive || modelNodes.get(value.id) !== group) return;
                mesh.visible = true;
                const label = makeMetadataLabel(build, 'room', {id: value.id, name: message});
                label.position.set(0, value.image!.size[1] / 2 + 0.2, 0);
                tagPickable(label, entity);
                group.add(label);
                invalidate();
            };
            if (!image) {
                showFailure(missing);
                return Promise.reject(Error(missing));
            }
            const board = new THREE.Mesh(
                build.own(imageBoardGeometry(value.image.size, image)),
                build.own(new THREE.MeshBasicMaterial({side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, fog: false}))
            );
            board.name = 'Image board';
            board.visible = false;
            tagPickable(board, entity);
            group.add(board);
            return (preview ? imageTextures!.loadPreview(customImageKey(value.image.reference), preview) : imageTextures!.load(image as CustomImage))
                .then(texture => {
                    if (disposed || !build.alive || modelNodes.get(value.id) !== group) return;
                    board.material.map = texture;
                    board.material.needsUpdate = true;
                    board.visible = true;
                    invalidate();
                })
                .catch(error => {
                    if (disposed || !build.alive) return;
                    board.visible = false;
                    if (error instanceof ResourceRemovedError || error instanceof ResourceFetchError) {
                        showFailure(error.message);
                        return;
                    }
                    const message = t('customImage.error.image-decode');
                    showFailure(message);
                    throw new Error(message, {cause: error});
                });
        }
        return loadPlacedModelSource(value, group, build, entity);
    }
    /** A room decoration is part of the room's definition: no collider box, not selectable, drawn with the same shared model templates. */
    function addRoomDecoration(room: MapRoom, value: MapPlacedModel, roomRoot: THREE.Group, build: RoomBuild): Promise<void> {
        const group = new THREE.Group();
        group.position.fromArray(value.position);
        group.rotation.set(...value.rotation, 'XYZ');
        group.scale.fromArray(value.scale);
        group.name = value.name;
        modelNodes.set(value.id, group);
        roomRoot.add(group);
        invalidate();
        return loadPlacedModelSource(value, group, build, null);
    }
    function loadPlacedModelSource(value: MapPlacedModel, group: THREE.Group, build: RoomBuild, entity: MapViewEntity | null): Promise<void> {
        if (!value.source) return Promise.resolve();
        const attachment = placedModelAttachment(value);
        if (value.appearance) attachment.appearance = structuredClone(value.appearance);
        const assembly = modelAttachmentPreviewAssemblies([attachment])[0]!;
        return Promise.all(
            assembly.parts.map(async part => {
                const template = await templateFor({
                    id: 'placed-model-preview:' + part.file + '@' + part.revision,
                    name: value.name,
                    group: '',
                    category: '',
                    level: 'low',
                    available: true,
                    revision: part.revision,
                    modelUrl: part.file
                });
                if (disposed || !build.alive || modelNodes.get(value.id) !== group) return;
                const clone = cloneSkeleton(template);
                clone.userData.mapModelRoot = clone;
                if (part.appearance) build.own({dispose: paintModelPart(clone, part.appearance)});
                if (modelLookGlows(part.appearance)) build.glows = true;
                if (entity)
                    clone.traverse((object: RenderNode) => {
                        if (object.isMesh) tagPickable(object, entity);
                    });
                const root = new THREE.Group();
                root.matrix.fromArray(part.matrix);
                root.matrixAutoUpdate = false;
                root.add(clone);
                group.add(root);
                invalidate();
            })
        ).then(() => {
            if (assembly.missingParts) throw Error(t('mapPlacedModel.previewUnavailable', {count: assembly.missingParts}));
        });
    }
    /** 模型库里的模型；HSU 在库里没有模型，返回 null，画一个编辑器标记块，不拿别的模型冒充。 */
    function fixedItemAsset(item: MapFixedItem): string | null {
        if (isFixedTaskObject(item))
            return item.kind === 'generator'
                ? 'generator'
                : item.kind === 'uplink-terminal' || item.kind === 'download-terminal' || item.kind === 'terminal'
                  ? 'terminal'
                  : null;
        // The game assigns a door key's color; preview the catalog's base keycard.
        // 一个 Bulkhead 控制器不是物品：它预览的是目录里的固定装置模型（`bulkhead-controller`）。
        if (item.kind === 'bulkhead-controller') return 'bulkhead-controller';
        if (item.kind === 'container') return null;
        return 'item-' + (item.kind === 'door-key' ? 27 : item.itemId);
    }
    function addFixedItem(
        room: MapRoom,
        item: MapFixedItem,
        roomRoot: THREE.Group,
        catalog: ReadonlyMap<string, MapViewModel>,
        build: RoomBuild
    ): Promise<void> {
        if (item.containerId !== undefined) return Promise.resolve(); // The native storage slot decides the pickup pose.
        const assetId = fixedItemAsset(item);
        // Every placeable original item has a library model. An item that still has none is an
        // authored consumable whose work this viewer cannot read, so its original base is unknown.
        if (!assetId || (item.kind === 'item' && !catalog.has(assetId))) {
            addDeviceMarker(room, item, roomRoot, build);
            return Promise.resolve();
        }
        const preview: MapModelEntity = {id: item.id, assetId, position: item.position, rotation: [0, item.yaw, 0], scale: [1, 1, 1]};
        return addModelEntity(preview, roomRoot, catalog, build, {id: item.id, type: 'fixed-item', roomId: room.id}, itemNodes);
    }
    /** 没有库模型的设备（HSU）或读不到所属作品的自制物品：一块 1 米的编辑器标记，底面贴着落点，只表示位置与朝向，不是真实外形。 */
    function addDeviceMarker(room: MapRoom, item: MapFixedItem, roomRoot: THREE.Group, build: RoomBuild) {
        const group = new THREE.Group(),
            entity: MapViewEntity = {id: item.id, type: 'fixed-item', roomId: room.id};
        group.position.fromArray(array3(item.position, [0, 0, 0]));
        group.rotation.set(0, item.yaw, 0);
        group.userData.mapEntity = entity;
        const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
        addEditorBox(group, build, geometry, '--ui-accent-ink', 0.3, entity);
        group.name = item.id;
        itemNodes.set(item.id, group);
        entityNodes.set(item.id, group);
        roomRoot.add(group);
        invalidate();
    }
    /** Authoring-only volume. The runtime receives the shape contract, never this display mesh. */
    function addTriggerZone(trigger: MapTriggerZone, roomRoot: THREE.Group, build: RoomBuild) {
        const group = new THREE.Group(),
            entity: MapViewEntity = {id: trigger.id, type: 'trigger-zone', roomId: trigger.roomId};
        group.position.fromArray(trigger.position);
        group.rotation.set(...trigger.rotation);
        group.userData.mapEntity = entity;
        const [x, y, z] = trigger.size;
        const geometry =
            trigger.shape === 'sphere'
                ? new THREE.SphereGeometry(x / 2, 20, 12)
                : trigger.shape === 'capsule'
                  ? new THREE.CapsuleGeometry(x / 2, Math.max(0, y - x), 6, 16)
                  : trigger.shape === 'cylinder'
                    ? new THREE.CylinderGeometry(x / 2, x / 2, y, 24)
                    : new THREE.BoxGeometry(x, y, z);
        // 有外观就按作者给的颜色、发光与不透明度画（公式在 triggerZonePaint，游戏里的 ZoneVolume 用同样的数字）；
        // 没有外观时游戏什么也不画，这里只画一个编辑用的淡轮廓。
        const look = trigger.appearance ? triggerZonePaint(trigger.appearance) : undefined,
            color = look ? new THREE.Color().setRGB(...look.rgb, THREE.SRGBColorSpace) : new THREE.Color(tokenColor('--ui-accent-ink').hex);
        const mesh = new THREE.Mesh(
            build.own(geometry),
            build.own(
                new THREE.MeshBasicMaterial({
                    color,
                    transparent: true,
                    opacity: look ? (trigger.appearance!.style === 'outline' ? 0 : look.body) : 0.12,
                    depthWrite: false,
                    depthTest: !look,
                    side: THREE.FrontSide
                })
            )
        );
        const outline = new THREE.LineSegments(
            build.own(new THREE.EdgesGeometry(geometry)),
            build.own(
                new THREE.LineBasicMaterial({
                    color,
                    transparent: true,
                    opacity: look ? (trigger.appearance!.style === 'outline' ? look.floor : 0.35) : 0.85,
                    depthTest: false
                })
            )
        );
        outline.renderOrder = 10;
        mesh.renderOrder = 8;
        tagPickable(mesh, entity);
        group.add(mesh, outline);
        if (look && trigger.appearance!.style === 'sensor') {
            const disc = new THREE.Mesh(
                build.own(trigger.shape === 'box' ? new THREE.PlaneGeometry(x, z) : new THREE.CircleGeometry(x / 2, 32)),
                build.own(
                    new THREE.MeshBasicMaterial({color, transparent: true, opacity: look.floor, depthWrite: false, depthTest: false, side: THREE.DoubleSide})
                )
            );
            disc.rotation.x = -Math.PI / 2;
            disc.position.y = 0.01;
            disc.renderOrder = 9;
            group.add(disc);
        }
        group.name = trigger.name;
        entityNodes.set(trigger.id, group);
        roomRoot.add(group);
    }
    /** 按住交互点：游戏里是一个边长 0.5 米的交互方块（ForgeMap `InteractionPointSession.ColliderSize`），玩家走到跟前、
     *  正对着它才出现提示。这里画的就是那个方块，位置是方块中心，旋转就是它的朝向。 */
    function addInteractionPoint(point: MapInteractionPoint, roomRoot: THREE.Group, build: RoomBuild) {
        const group = new THREE.Group(),
            entity: MapViewEntity = {id: point.id, type: 'interaction-point', roomId: point.roomId};
        group.position.fromArray(array3(point.position, [0, 0, 0]));
        group.rotation.set(...(array3(point.rotation, [0, 0, 0]) as [number, number, number]), 'XYZ');
        group.userData.mapEntity = entity;
        const geometry = new THREE.BoxGeometry(INTERACTION_POINT_SIZE, INTERACTION_POINT_SIZE, INTERACTION_POINT_SIZE);
        addEditorBox(group, build, geometry, '--ui-info', 0.35, entity);
        group.name = point.name;
        entityNodes.set(point.id, group);
        roomRoot.add(group);
    }
    /** 移动扫描的路线点：一个小球，编号按路线顺序。路线线段在全部房间落位之后按世界坐标连起来。 */
    /** 房间的摆放位：贴地的细环加朝向短线，只看不选；固定摆放可以吸附到它们，随机规则只在它们里选位。 */
    function addRoomSlots(slots: readonly MapRoomSlot[] | null, roomRoot: THREE.Group, build: RoomBuild) {
        if (!slots?.length) return;
        const color = new THREE.Color(tokenColor('--ui-fg-3').hex);
        const ring = build.own(new THREE.RingGeometry(0.3, 0.38, 24)),
            // Flat rings and ticks, a few hundred per level: a transparent double-sided material without `forceSinglePass` makes three
            // draw each mesh twice and re-resolve its shader program both times, which cost ~80 ms per frame on a mid-size level.
            material = build.own(
                new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, forceSinglePass: true, depthTest: false, transparent: true, opacity: 0.75})
            );
        for (const slot of slots) {
            const group = new THREE.Group();
            group.position.set(slot.position[0], slot.position[1] + 0.05, slot.position[2]);
            group.rotation.y = slot.yaw;
            group.userData.roomSlot = slot.id;
            const mesh = new THREE.Mesh(ring, material);
            mesh.rotation.x = -Math.PI / 2;
            mesh.renderOrder = 9;
            group.add(mesh);
            const tick = new THREE.Mesh(build.own(new THREE.PlaneGeometry(0.08, 0.5)), material);
            tick.rotation.x = -Math.PI / 2;
            tick.position.z = 0.55;
            tick.renderOrder = 9;
            group.add(tick);
            roomRoot.add(group);
        }
    }
    function addScanPoint(
        id: string,
        roomId: string,
        position: readonly number[],
        roomRoot: THREE.Group,
        build: RoomBuild,
        type: 'scan-point' | 'wave-point' | 'dimension-landing' | 'extraction-point' | 'entry-landing' = 'scan-point',
        slot?: number
    ) {
        const entity: MapViewEntity = {id, type, roomId};
        // 路线点用强调色；波次出怪点用危险色，撤离点琥珀色，开局降落点绿色，一眼分得开；玩家落点是小圆点，按玩家色。
        const color = new THREE.Color(
            slot !== undefined
                ? playerColor(slot + 1)
                : tokenColor(
                      type === 'wave-point'
                          ? '--ui-danger'
                          : type === 'extraction-point'
                            ? '--ui-warn'
                            : type === 'entry-landing'
                              ? '--ui-ok'
                              : '--ui-accent-ink'
                  ).hex
        );
        // 整队降落点是大圆点，玩家落点是小圆点，其余点居中。
        const radius = type === 'entry-landing' ? 0.45 : slot !== undefined ? 0.2 : 0.28;
        // 组的位置就是路线点本身（拖动时报回的就是它）；小球只在显示上抬高一点，不压进地面。
        const group = new THREE.Group();
        group.position.set(position[0] ?? 0, position[1] ?? 0, position[2] ?? 0);
        group.userData.mapEntity = entity;
        const ball = new THREE.Mesh(
            build.own(type === 'wave-point' ? new THREE.OctahedronGeometry(0.34) : new THREE.SphereGeometry(radius, 16, 10)),
            build.own(new THREE.MeshBasicMaterial({color, transparent: true, opacity: 0.9, depthTest: false}))
        );
        ball.position.y = type === 'wave-point' ? 0.35 : 0;
        ball.renderOrder = 11;
        tagPickable(ball, entity);
        group.add(ball);
        if (type === 'scan-point') {
            const ring = new THREE.Mesh(
                build.own(new THREE.RingGeometry(0.65, 0.73, 48)),
                build.own(new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95}))
            );
            ring.rotation.x = -Math.PI / 2;
            ring.renderOrder = 11;
            tagPickable(ring, entity);
            group.add(ring);
            group.userData.scanRing = ring;
        }
        entityNodes.set(id, group);
        roomRoot.add(group);
        return group;
    }
    /** 撤离点：琥珀色的小球加一圈撤离扫描的半径（还没填半径时只有一圈小环，扫描圈由扫描预设决定）。 */
    let extractionRing: {disc: THREE.Mesh; rim: THREE.Mesh; build: RoomBuild} | null = null;
    const extractionRingGeometry = (radius: number, build: RoomBuild) => ({
        disc: build.own(new THREE.CircleGeometry(radius, 64)),
        rim: build.own(new THREE.RingGeometry(Math.max(0, radius - 0.08), radius, 96))
    });
    function addExtractionPoint(point: MapExtractionPoint, roomRoot: THREE.Group, build: RoomBuild) {
        const marker = addScanPoint(extractionPointId, point.roomId, point.position, roomRoot, build, 'extraction-point');
        marker.rotation.y = point.yaw;
        const color = new THREE.Color(tokenColor('--ui-warn').hex);
        const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.05, 0), 1.2, color, 0.3, 0.2);
        marker.add(arrow);
        ownArrow(arrow, build);
        if (point.radius !== undefined) {
            const entity: MapViewEntity = {id: extractionPointId, type: 'extraction-point', roomId: point.roomId};
            const geometry = extractionRingGeometry(point.radius, build);
            const disc = new THREE.Mesh(
                geometry.disc,
                build.own(new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, opacity: 0.14}))
            );
            const rim = new THREE.Mesh(
                geometry.rim,
                build.own(new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.9}))
            );
            for (const node of [disc, rim]) {
                node.rotation.x = -Math.PI / 2;
                node.position.y = 0.05;
                node.renderOrder = 10;
                tagPickable(node, entity);
                marker.add(node);
            }
            extractionRing = {disc, rim, build};
        }
        return marker;
    }
    /** 一名玩家的落点小圆点：脚下的环和半透明圆盘，上方一个按玩家色标 1–4 的编号牌。挂在传入的组下面（整队降落点的座位位置，或玩家自己的落点）。 */
    function addPlayerDot(slot: number, parent: THREE.Object3D, x: number, z: number, build: RoomBuild) {
        const seatColor = new THREE.Color(playerColor(slot + 1)),
            flat = (node: THREE.Mesh) => {
                node.rotation.x = -Math.PI / 2;
                node.position.set(x, 0.04, z);
                node.renderOrder = 10;
                parent.add(node);
            };
        flat(
            new THREE.Mesh(
                build.own(new THREE.RingGeometry(0.26, 0.36, 32)),
                build.own(new THREE.MeshBasicMaterial({color: seatColor, side: THREE.DoubleSide, depthTest: false, transparent: true}))
            )
        );
        flat(
            new THREE.Mesh(
                build.own(new THREE.CircleGeometry(0.26, 32)),
                build.own(
                    new THREE.MeshBasicMaterial({
                        color: seatColor,
                        side: THREE.DoubleSide,
                        depthTest: false,
                        depthWrite: false,
                        transparent: true,
                        opacity: 0.25
                    })
                )
            )
        );
        const canvas = document.createElement('canvas'),
            context = canvas.getContext('2d');
        if (!context) return;
        canvas.width = canvas.height = 64;
        context.beginPath();
        context.arc(32, 32, 28, 0, Math.PI * 2);
        context.fillStyle = playerColor(slot + 1);
        context.fill();
        context.fillStyle = '#101114';
        context.font = '700 38px "Segoe UI", sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(String(slot + 1), 32, 34);
        const texture = build.own(new THREE.CanvasTexture(canvas));
        texture.colorSpace = THREE.SRGBColorSpace;
        const label = new THREE.Sprite(
            build.own(new THREE.SpriteMaterial({map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false}))
        );
        label.scale.set(0.45, 0.45, 1);
        label.position.set(x, 0.75, z);
        label.renderOrder = 12;
        parent.add(label);
    }
    /** 整队降落点（只在选了「全队落在同一个位置」时画）：绿色大圆点加朝向箭头，四周是电梯放人的四个座位小圆点（按玩家色标 1–4，
     *  各人落在自己座位正下方，偏移取自电梯笼的实测座位位置）。都挂在降落点下面，拖动、旋转手柄时跟着一起动；只是预览，不能单独点选。 */
    function addEntryLanding(point: MapEntryLanding, roomRoot: THREE.Group, build: RoomBuild) {
        const marker = addScanPoint(entryLandingId, point.roomId, point.position, roomRoot, build, 'entry-landing');
        marker.rotation.y = point.yaw;
        marker.userData.selectionTarget = marker.children[0];
        const arrow = new THREE.ArrowHelper(
            new THREE.Vector3(0, 0, 1),
            new THREE.Vector3(0, 0.05, 0),
            1.2,
            new THREE.Color(tokenColor('--ui-ok').hex),
            0.3,
            0.2
        );
        marker.add(arrow);
        ownArrow(arrow, build);
        landingCageLayout.seats.forEach(([x, z], slot) => addPlayerDot(slot, marker, x, z, build));
        return marker;
    }
    function addScanRoutes(project: MapViewProject, build: RoomBuild) {
        const color = new THREE.Color(tokenColor('--ui-accent-ink').hex);
        for (const entry of project.scanCoverage ?? [])
            for (const row of entry.rows) {
                const nodes = (row.route?.points ?? []).map((_, index) => entityNodes.get(JSON.stringify([entry.puzzle, row.component, index])));
                if (nodes.length < 2 || nodes.some(node => !node)) continue;
                const points = nodes.map(node => node!.getWorldPosition(new THREE.Vector3()));
                const line = new THREE.Line(
                    build.own(new THREE.BufferGeometry().setFromPoints(points)),
                    build.own(new THREE.LineDashedMaterial({color, dashSize: 0.4, gapSize: 0.25, transparent: true, opacity: 0.85, depthTest: false}))
                );
                line.computeLineDistances();
                line.renderOrder = 10;
                line.name = 'scan route';
                content.add(line);
                build.loose.push(line);
                scanRouteLines.push({nodes: nodes as THREE.Object3D[], line});
            }
    }
    function updateScanRoutes() {
        for (const {nodes, line} of scanRouteLines) {
            const positions = line.geometry.getAttribute('position');
            nodes.forEach((node, index) => {
                const world = node.getWorldPosition(new THREE.Vector3());
                positions.setXYZ(index, world.x, world.y, world.z);
            });
            positions.needsUpdate = true;
            line.geometry.computeBoundingSphere();
            line.computeLineDistances();
        }
    }
    function connectorColor(kind: string | null | undefined): number {
        return kind === 'external' ? 0x62a6d8 : kind === 'internal' ? 0xe4bb55 : 0x82a0aa;
    }
    /** 门洞来自模板/房间库文档的 connectors，工程不保存它们：这里只画位置与朝向。 */
    function addConnector(connector: MapViewConnector, roomRoot: THREE.Group<THREE.Object3DEventMap>, height: number, build: RoomBuild): void {
        const node = makeDoorMarker(
            build,
            {id: connector.id, type: 'connector'},
            {color: connectorColor(connector.kind), height: Math.max(0.7, Math.min(2.4, height))}
        );
        const [x, y, z] = array3(connector.position, [0, 0, 0]),
            [ox, , oz] = array3(connector.outward, [0, 0, 1]);
        node.position.set(x, y, z);
        node.rotation.y = Math.atan2(ox, oz);
        node.name = connector.name || connector.id;
        connectorNodes.set(connector.id, node);
        roomRoot.add(node);
    }
    function makeDoorMarker(
        build: RoomBuild,
        entity: MapViewEntity,
        {color = 0x82a0aa, height = 2.4, panel = false, plus = false}: DoorMarkerOptions = {}
    ): THREE.Group {
        const group = new THREE.Group(),
            width = 1.6,
            depth = 0.12,
            frame = 0.1;
        group.userData.mapEntity = entity;
        const frameMaterial = build.own(new THREE.MeshBasicMaterial({color, transparent: true, opacity: 0.9}));
        const piece = (geometry: THREE.BoxGeometry, x: number, y: number, z: number, material = frameMaterial) => {
            const mesh = new THREE.Mesh(build.own(geometry), material);
            mesh.position.set(x, y, z);
            tagPickable(mesh, entity);
            group.add(mesh);
            return mesh;
        };
        piece(new THREE.BoxGeometry(frame, height, depth), -width / 2, height / 2, 0);
        piece(new THREE.BoxGeometry(frame, height, depth), width / 2, height / 2, 0);
        piece(new THREE.BoxGeometry(width + frame, frame, depth), 0, height, 0);
        if (panel) {
            const panelMaterial = build.own(new THREE.MeshBasicMaterial({color, transparent: true, opacity: 0.52, depthWrite: false}));
            piece(new THREE.BoxGeometry(width - frame * 1.5, height - frame * 1.5, 0.075), 0, height / 2, 0, panelMaterial);
        }
        if (plus) {
            const plusMaterial = build.own(new THREE.MeshBasicMaterial({color: 0xf0bd58}));
            piece(new THREE.BoxGeometry(0.54, 0.075, 0.085), 0, height * 0.52, 0.02, plusMaterial);
            piece(new THREE.BoxGeometry(0.075, 0.54, 0.085), 0, height * 0.52, 0.02, plusMaterial);
        }
        return group;
    }

    function updateSelection() {
        for (const [id, preview] of shotColliderPreviews) preview.visible = id === selectedId;
        for (const mesh of scanHandleMeshes) {
            const node = mesh.parent!;
            mesh.visible = !readOnly && !placing && !fly && node.userData.mapEntity.id === selectedId;
            if (mesh.visible) {
                const metres =
                    (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(mesh.getWorldPosition(new THREE.Vector3()))) /
                    renderer.domElement.clientHeight;
                mesh.scale.set((metres * 12) / Math.abs(node.scale.x), metres * 12, (metres * 12) / Math.abs(node.scale.z));
            }
        }
        const node = selectedId ? entityNodes.get(selectedId) : undefined;
        const selectedRoomId = node?.userData.mapEntity?.roomId;
        for (const [roomId, labels] of roomLabels) {
            const detailed = roomId === selectedRoomId && !!labels.detail;
            labels.compact.visible = !detailed;
            if (labels.detail) labels.detail.visible = detailed;
        }
        for (const [roomId, group] of generationSummaries)
            group.visible = roomId === selectedRoomId || (hoverTarget?.type === 'room' && hoverTarget.id === roomId);
        selectionHelper.visible = !!node;
        // 每帧都会走到这里，包围盒只在选中或场景变过以后重算（只转镜头不算）；只取几何包围盒，不逐顶点。
        if (node && selectionDirty) {
            // 降落点的座位与机身只是预览：选中框只框降落点本身。
            selectionBounds.setFromObject(node.userData.selectionTarget ?? node);
            selectionHelper.updateMatrixWorld(true);
        }
        selectionDirty = false;
        placementFootprint.visible = !!node && ['enemy', 'fixed-item'].includes(node.userData.mapEntity?.type);
        if (node && placementFootprint.visible) {
            placementFootprint.position.copy(node.getWorldPosition(new THREE.Vector3()));
            placementFootprint.position.y += 0.015;
        }
    }
    function applyTransformMode() {
        const node = editingObject,
            entity = node?.userData.mapEntity as MapViewEntity | undefined;
        transform.showX = true;
        transform.showY = true;
        transform.showZ = true;
        transform.enabled = !readOnly && !placing && !fly;
        if (readOnly || placing || !node || !entity || fly || tool === 'select') {
            transform.detach();
            return;
        }
        if (entity.type === 'room') {
            if (tool !== 'translate') {
                transform.detach();
                return;
            }
            transform.setMode('translate');
            transform.showX = false;
            transform.showZ = false;
        } else if (entity.type === 'scan-point' && node.userData.scanAppearance) {
            // Shape-edge handles are always available; the generic gizmo would duplicate them.
            transform.detach();
            return;
        } else if (entity.type === 'scan-point' || entity.type === 'wave-point') {
            // 路线点只有位置：没有朝向，也没有大小。
            if (tool !== 'translate') {
                transform.detach();
                return;
            }
            transform.setMode('translate');
        } else if (
            entity.type === 'enemy' ||
            entity.type === 'fixed-item' ||
            entity.type === 'dimension-landing' ||
            entity.type === 'extraction-point' ||
            entity.type === 'entry-landing'
        ) {
            if (tool === 'scale') {
                transform.detach();
                return;
            }
            transform.setMode(tool);
            if (tool === 'rotate') {
                transform.showX = false;
                transform.showZ = false;
            }
        } else if (entity.type === 'interaction-point') {
            // 交互方块的大小是固定的：只移动与旋转。
            if (tool === 'scale') {
                transform.detach();
                return;
            }
            transform.setMode(tool);
        } else transform.setMode(tool);
        transform.attach(node);
    }
    function setEditingObject(node: THREE.Object3D | null) {
        if (node && !node.userData.mapEntity) throw new Error('Editable map object requires entity metadata');
        editingObject = node;
        const id = node?.userData.mapEntity?.id;
        selectedId = id && entityNodes.get(id) === node ? id : null;
        for (const [model, arrow] of frontArrows) arrow.visible = model === selectedId;
        lightKeepOuts();
        applyTransformMode();
        selectionDirty = true;
        updateSelection();
        invalidate();
    }
    function setSelected(id: string | null, notify = false) {
        const node = id ? entityNodes.get(id) : undefined;
        setEditingObject(node ?? null);
        const entity = node?.userData.mapEntity as MapViewEntity | undefined;
        if (notify && entity) onSelect({...entity});
    }

    // 三种重画请求。`draw`：只有镜头动了。`objectMoved`：正在拖的对象动了（拾取前只刷新它这一支的矩阵）。
    // `invalidate`：别的任何变化，下一次拾取前整个场景的矩阵要重算一遍。
    function draw() {
        loop.invalidate();
    }
    function objectMoved() {
        selectionDirty = true;
        draw();
    }
    function invalidate() {
        matricesStale = true;
        occlusion.markDirty();
        objectMoved();
    }
    function updateStats() {
        const info = renderer.info.render;
        Object.assign(renderStats, {
            calls: info.calls,
            triangles: info.triangles,
            lines: info.lines,
            points: info.points,
            objects: entityNodes.size + batchedItems
        });
    }
    // 每帧回调：没有订阅者时不做任何事，有订阅者时不为通知分配对象。
    const frameListeners = new Set<() => void>(),
        notifyFrame = (listener: () => void) => listener();
    const navigationActive = () => fly || cameraInput.isMoving;
    function render(now: number): boolean {
        if (cameraMove) {
            const move = cameraMove,
                progress = Math.min(1, (now - move.started) / 280),
                eased = progress * progress * (3 - 2 * progress);
            camera.position.lerpVectors(move.from, move.to, eased);
            camera.quaternion.slerpQuaternions(move.rotation, move.target, eased);
            syncLookFromCamera();
            if (progress === 1) cameraMove = null;
        }
        const navigating = navigationActive();
        if (navigating) {
            const dt = Math.min(lastFrameTime ? (now - lastFrameTime) / 1000 : 0, 0.05);
            lastFrameTime = now;
            ensureNavigationClipping();
            cameraInput.update(dt);
        }
        if (fly) {
            fpsFrames++;
            if (!fpsStarted) fpsStarted = now;
            if (now - fpsStarted >= 500) {
                renderStats.fps = Math.round((fpsFrames * 1000) / (now - fpsStarted));
                fpsFrames = 0;
                fpsStarted = now;
                report({key: 'fly', active: true, fps: renderStats.fps});
            }
        } else if (!navigating) {
            lastFrameTime = 0;
            renderStats.fps = null;
        }
        // The loading overlay owns progress while the scene is assembled. Drawing every
        // partial scene back-pressures decoding on the GPU (tens of millions of triangles).
        if (!sceneBuilding && !(readOnly && loadProgress?.getSnapshot().active)) {
            updateSelection();
            for (const {surface, model, anchor} of modelTextBillboards) {
                surface.position.copy(anchor);
                model.localToWorld(surface.position);
                // Published-room faces point toward -Z; the camera looks along -Z too.
                surface.quaternion.copy(camera.quaternion);
                surface.rotateY(Math.PI);
            }
            if (heightFog && scene.fog instanceof THREE.FogExp2)
                scene.fog.density =
                    heightFog.density +
                    heightFog.lowDensity * THREE.MathUtils.clamp((heightFog.height - camera.position.y) / Math.max(heightFog.lowRange, 0.001), 0, 1);
            occlusion.update(now);
            glow.render(camera, modelGlowVisible());
            if (frameListeners.size) frameListeners.forEach(notifyFrame);
            matricesStale = false;
            updateStats();
        }
        return navigationActive() || !!cameraMove || occlusion.busy;
    }
    function resize() {
        const {width, height} = container.getBoundingClientRect();
        hasViewport = width > 0 && height > 0;
        if (!hasViewport) return;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        for (const sprite of metadataSprites) updateMetadataSpriteScale(sprite);
        invalidate();
    }
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    resizeObserver?.observe(container);
    // 像素比、转动和缩放速度跟站点的预览偏好走（省电模式降像素比）；像素比变了要按新值重设画布大小。
    const unbindPreferences = bindPreviewPreferences({renderer}, cameraInput, resize);

    /** 一个对象在场景里的新位姿，换算成写回工程的变换；`resolveRoom` 时按新位置下的房间地面换主（跨房间一并换算坐标与朝向）。拖动变换手柄和「移到这里」共用。 */
    function transformChange(node: THREE.Object3D, entity: MapViewEntity, startY: number | undefined, resolveRoom: boolean): MapViewTransform {
        const change: MapViewTransform = {
            id: entity.id,
            type: entity.type,
            roomId: entity.roomId,
            position: node.position.toArray(),
            rotation: node.rotation.toArray().slice(0, 3) as number[]
        };
        if (entity.type === 'room') change.position = [0, node.position.y - (startY ?? node.position.y), 0];
        if (resolveRoom && movableTypes.includes(entity.type)) {
            // Resolve ownership from the room floor under the new world position.
            // Coordinates and orientation are converted together when crossing rooms.
            const world = node.getWorldPosition(new THREE.Vector3()),
                down = new THREE.Raycaster(world.clone().add(new THREE.Vector3(0, 0.25, 0)), new THREE.Vector3(0, -1, 0));
            // 房间名牌是 Sprite，射线检测要用相机的矩阵；没有相机会抛错，整次拖动就丢了。
            down.camera = camera;
            down.firstHitOnly = true;
            const hit = floorHit(pickObjects(down, pickables), entity.id);
            const roomId = hitEntity(hit)?.roomId,
                target = roomId ? roomNodes.get(roomId) : undefined;
            if (target && roomId !== entity.roomId) {
                const rotation = target.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(node.getWorldQuaternion(new THREE.Quaternion()));
                change.roomId = roomId;
                change.position = target.worldToLocal(world).toArray();
                change.rotation = new THREE.Euler().setFromQuaternion(rotation).toArray().slice(0, 3) as number[];
            }
        }
        if (
            entity.type !== 'enemy' &&
            entity.type !== 'fixed-item' &&
            entity.type !== 'dimension-landing' &&
            entity.type !== 'extraction-point' &&
            entity.type !== 'entry-landing' &&
            entity.type !== 'scan-point' &&
            entity.type !== 'wave-point'
        )
            change.scale = node.scale.toArray();
        return gameTransform(change);
    }
    transform.addEventListener('change', draw);
    transform.addEventListener('mouseDown', () => {
        const node = transform.object;
        if (!node) return;
        transformStart = [...node.position.toArray(), ...(node.rotation.toArray().slice(0, 3) as number[]), ...node.scale.toArray()];
        transformChanged = false;
        lightKeepOuts(true);
    });
    transform.addEventListener('objectChange', () => {
        transformChanged = true;
        if (transform.object?.userData.mapEntity?.type === 'scan-point') updateScanRoutes();
        const moved = transform.object && keepOutModels.get(transform.object);
        if (moved) {
            moved.box.setFromObject(transform.object!);
            testKeepOuts();
        }
        objectMoved();
    });
    transform.addEventListener('mouseUp', () => {
        lightKeepOuts();
        const node = transform.object,
            entity = node?.userData.mapEntity;
        if (!node || !entity || !transformChanged) return;
        const next = [...node.position.toArray(), ...(node.rotation.toArray().slice(0, 3) as number[]), ...node.scale.toArray()];
        if (transformStart?.some((value, index) => Math.abs(value - next[index]) > 1e-8)) {
            const change = transformChange(node, entity, transformStart?.[1], transform.getMode() === 'translate');
            onTransform(change);
        }
        transformStart = null;
        transformChanged = false;
    });

    /** 「移到这里」：选中的可移动对象整体平移到人所在的位置（相机正前方的地面，否则视线击中的表面，否则相机前方固定距离），相对位置和朝向不变。只算出写回工程的变换，不动场景。 */
    function teleport(targets: readonly {id: string; type: string}[]): MapViewTeleport {
        scene.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        const nodes: THREE.Object3D[] = [];
        let skipped = 0;
        for (const target of targets) {
            const node = entityNodes.get(target.id);
            if (node && node.userData.mapEntity && movableTypes.includes(target.type)) nodes.push(node);
            else skipped++;
        }
        if (!nodes.length) return {kind: null, changes: [], skipped};
        const box = new THREE.Box3(),
            moving = new Set(nodes.map(node => (node.userData.mapEntity as MapViewEntity).id));
        for (const node of nodes) {
            const part = new THREE.Box3().setFromObject(node);
            box.union(part.isEmpty() ? new THREE.Box3().setFromCenterAndSize(node.getWorldPosition(new THREE.Vector3()), new THREE.Vector3()) : part);
        }
        const cast = (origin: readonly number[], direction: readonly number[]) => {
            raycaster.set(new THREE.Vector3(...(origin as [number, number, number])), new THREE.Vector3(...(direction as [number, number, number])));
            // 房间名牌是 Sprite，射线检测要用相机的矩阵。
            raycaster.camera = camera;
            const hit = pickObjects(raycaster, pickables).find(candidate => {
                const entity = mapHitEntity(candidate);
                return candidate.object instanceof THREE.Mesh && isVisible(candidate.object) && !!entity && !moving.has(entity.id);
            });
            return hit ? (hit.point.toArray() as [number, number, number]) : null;
        };
        const place = viewPlacement(camera.getWorldPosition(new THREE.Vector3()).toArray(), camera.getWorldDirection(new THREE.Vector3()).toArray(), cast);
        const shift = new THREE.Vector3(
            ...translationToStand({min: box.min.toArray() as [number, number, number], max: box.max.toArray() as [number, number, number]}, place.point)
        );
        const changes = nodes.map(node => {
            const entity = node.userData.mapEntity as MapViewEntity,
                home = node.position.clone();
            node.position.copy(node.parent!.worldToLocal(node.getWorldPosition(new THREE.Vector3()).add(shift)));
            node.updateMatrixWorld(true);
            try {
                return transformChange(node, entity, undefined, true);
            } finally {
                node.position.copy(home);
                node.updateMatrixWorld(true);
            }
        });
        return {kind: place.kind, changes, skipped};
    }
    function pointerHits(event: {clientX: number; clientY: number}): THREE.Intersection[] {
        // 上一帧画完以后场景没别的变化时，矩阵都是新的：只刷新正在拖的那一支，不整个场景重算。
        if (matricesStale) {
            scene.updateMatrixWorld(true);
            matricesStale = false;
        } else for (const node of [transform.object, surfaceDrag?.node, scanResize?.node, placementPreview?.node]) node?.updateWorldMatrix(false, true);
        camera.updateMatrixWorld();
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, (-(event.clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(pointer, camera);
        return [
            ...raycaster.intersectObjects(
                scanHandleMeshes.filter(mesh => mesh.visible),
                false
            ),
            ...pickObjects(raycaster, pickables)
        ];
    }
    function scanPointerVector(node: THREE.Object3D, plane: THREE.Plane): [number, number] | null {
        const hit = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
        if (!hit) return null;
        const local = node.parent!.worldToLocal(hit).sub(node.position);
        return [local.x, local.z];
    }
    function finishScanResize(commit: boolean, releaseCapture = true) {
        const drag = scanResize;
        if (!drag) return;
        scanResize = null;
        const entity = drag.node.userData.mapEntity as MapViewEntity;
        drag.node.scale.set(1, 1, 1);
        drag.node.rotation.y = drag.row.shape?.yaw ?? 0;
        if (releaseCapture && renderer.domElement.hasPointerCapture(drag.pointerId)) renderer.domElement.releasePointerCapture(drag.pointerId);
        cameraInput.enabled = true;
        scanDragFeedback.hidden = true;
        renderer.domElement.style.cursor = '';
        applyTransformMode();
        invalidate();
        if (commit && drag.change)
            onTransform(gameTransform({id: entity.id, type: entity.type, roomId: entity.roomId, position: drag.node.position.toArray(), ...drag.change}));
    }
    function floorHit(
        hits: THREE.Intersection[],
        ignoreId = placing ? (selectedId ?? undefined) : surfaceDrag?.node.userData.mapEntity?.id
    ): THREE.Intersection | undefined {
        const result = mapPlacementSurface(hits, ignoreId);
        return result.kind === 'ground' ? result.hit : undefined;
    }
    function groundAt(hits: THREE.Intersection[]): MapViewGround {
        const result = mapPlacementSurface(hits, placing ? (selectedId ?? undefined) : surfaceDrag?.node.userData.mapEntity?.id);
        if (result.kind === 'missing') return result;
        const roomId = hitEntity(result.hit)!.roomId!,
            room = roomNodes.get(roomId);
        return room
            ? {kind: 'ground', roomId, position: toGameFrame.point(room.worldToLocal(result.hit.point.clone()).toArray(), centerOf(roomId))}
            : {kind: 'missing', reason: 'no-ground'};
    }
    function pick(event: {clientX: number; clientY: number}) {
        const hits = pointerHits(event);
        if (placing) {
            const hit = floorHit(hits);
            const roomId = hitEntity(hit)?.roomId,
                room = roomId ? roomNodes.get(roomId) : undefined;
            if (hit && roomId && room) {
                const point = hit.point.clone(),
                    node = selectedId ? entityNodes.get(selectedId) : undefined;
                if (node && liftedTypes.includes(node.userData.mapEntity.type))
                    point.y += new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).y / 2;
                onPlace(roomId, toGameFrame.point(room.worldToLocal(point).toArray(), centerOf(roomId)));
            } else report({key: 'placementSurfaceMissing'});
            return;
        }
        const entity = hitEntity(chooseMapPick(hits));
        // A drawn doorway is not an entity node: report it so the editor can select the door it stands for.
        if (entity?.type === 'connector' && !entityNodes.has(entity.id)) {
            onSelect({...entity});
            return;
        }
        setSelected(entity?.type === 'item' ? (entity.roomId ?? null) : (entity?.id ?? null), true);
    }
    /** Anything inside the room reports that room, so hovering geometry still links back to the tree. */
    function hoverEntityTarget(entity: MapViewEntity | undefined): MapHoverTarget | null {
        if (!entity) return null;
        if (entity.type === 'room') return {type: 'room', id: entity.id};
        return entity.roomId ? {type: 'room', id: entity.roomId} : null;
    }
    function reportHover(target: MapHoverTarget | null) {
        if (hoverTarget?.type === target?.type && hoverTarget?.id === target?.id) return;
        hoverTarget = target;
        draw();
        onHover(target);
    }
    // Raycasting is throttled and skipped while dragging or flying, so hover never turns
    // pointer movement into a per-frame scene scan.
    function onHoverMove(event: PointerEvent) {
        if (readOnly || disposed || fly || transform.dragging || !pickables.length) return;
        hoverPointer = event;
        if (hoverTimer) return;
        hoverTimer = window.setTimeout(() => {
            hoverTimer = undefined;
            const pending = hoverPointer;
            hoverPointer = null;
            if (!pending || disposed) return;
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.set(((pending.clientX - rect.left) / rect.width) * 2 - 1, (-(pending.clientY - rect.top) / rect.height) * 2 + 1);
            raycaster.setFromCamera(pointer, camera);
            const hits = pickObjects(raycaster, pickables),
                pick = chooseMapPick(hits);
            reportHover(hoverEntityTarget(hitEntity(pick)));
            const note = hits[0]?.object.userData.mapPlaceholder as string | undefined;
            placeholderTip.textContent = note ?? '';
            placeholderTip.hidden = !note;
            if (note) {
                placeholderTip.style.left = pending.clientX - rect.left + 12 + 'px';
                placeholderTip.style.top = pending.clientY - rect.top + 12 + 'px';
            }
        }, HOVER_PICK_DELAY);
    }
    // Names a package model that was not imported while the pointer is on its box.
    const placeholderTip = container.ownerDocument.createElement('div');
    placeholderTip.hidden = true;
    placeholderTip.dataset.mapPlaceholderTip = '';
    placeholderTip.className =
        'pointer-events-none absolute z-(--ui-z-floating) rounded-control border border-line bg-popover/90 px-2 py-1 text-ui text-fg-1 shadow-e2';
    container.appendChild(placeholderTip);
    function onHoverLeave() {
        placeholderTip.hidden = true;
        if (!transform.dragging) {
            transform.axis = null;
            cameraInput.enabled = true;
        }
        hoverPointer = null;
        if (hoverTimer !== undefined) clearTimeout(hoverTimer);
        hoverTimer = undefined;
        reportHover(null);
        if (placing && !disposed) {
            groundMarker.visible = false;
            if (placementPreview) placementPreview.node.position.copy(placementPreview.start);
            onPlacementPreview({kind: 'missing', reason: 'no-ground'});
            invalidate();
        }
    }
    function focusViewport() {
        renderer.domElement.focus({preventScroll: true});
    }
    function syncLookFromCamera() {
        flyYaw = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ').y;
        const distance = Math.max(1, camera.position.distanceTo(cameraInput.target));
        cameraInput.target.copy(camera.position).addScaledVector(camera.getWorldDirection(new THREE.Vector3()), distance);
    }
    function finishSurfaceDrag(commit: boolean, releaseCapture = true) {
        const drag = surfaceDrag;
        if (!drag) return;
        surfaceDrag = null;
        scanDrag = null;
        scanDragFeedback.hidden = true;
        drag.node.userData.scanRing?.scale.setScalar(1);
        const entity = drag.node.userData.mapEntity as MapViewEntity;
        if (!commit || !drag.moved || !drag.valid) {
            drag.node.position.copy(drag.start);
            if (commit && drag.moved && !drag.valid) report({key: 'placementSurfaceMissing'});
        } else {
            const room = roomNodes.get(drag.roomId)!;
            const position = room.worldToLocal(drag.node.getWorldPosition(new THREE.Vector3())).toArray();
            const rotation = new THREE.Euler().setFromQuaternion(
                room.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(drag.node.getWorldQuaternion(new THREE.Quaternion()))
            );
            onTransform(gameTransform({id: entity.id, type: entity.type, roomId: drag.roomId, position, rotation: [rotation.x, rotation.y, rotation.z]}));
        }
        if (releaseCapture && renderer.domElement.hasPointerCapture?.(drag.pointerId)) renderer.domElement.releasePointerCapture(drag.pointerId);
        cameraInput.enabled = true;
        renderer.domElement.style.cursor = placing ? 'crosshair' : '';
        updateScanRoutes();
        applyTransformMode();
        invalidate();
    }
    function onWindowBlur() {
        finishScanResize(false);
        finishSurfaceDrag(false);
        cameraInput.stop();
    }
    function onPointerDown(event: PointerEvent) {
        cameraMove = null;
        if (event.pointerType === 'touch' && !event.isPrimary) {
            // The shared two-finger gesture takes over without losing either captured pointer.
            finishScanResize(false, false);
            finishSurfaceDrag(false, false);
            transform.enabled = false;
            return;
        }
        if (transform.axis !== null && (event.button === 0 || event.pointerType === 'touch')) return;
        if (event.button === 0 && !readOnly && !placing && !fly) {
            const hit = pointerHits(event).find(hit => hit.object.userData.scanHandle);
            if (hit) {
                const node = hit.object.parent!,
                    world = node.getWorldPosition(new THREE.Vector3());
                const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -world.y),
                    start = scanPointerVector(node, plane);
                if (start) {
                    scanResize = {
                        pointerId: event.pointerId,
                        node,
                        row: node.userData.scanRow,
                        radius: node.userData.scanRadius,
                        kind: hit.object.userData.scanHandle,
                        plane,
                        start,
                        change: null
                    };
                    transform.enabled = false;
                    cameraInput.enabled = false;
                    renderer.domElement.setPointerCapture(event.pointerId);
                    focusViewport();
                    event.preventDefault();
                    if (event.pointerType !== 'touch') event.stopImmediatePropagation();
                    return;
                }
            }
        }
        focusViewport();
        if (event.button === 0 && !fly) {
            if (!readOnly && !placing && tool === 'translate') {
                const hits = pointerHits(event),
                    entity = hitEntity(hits.find(hit => hit.object.userData.mapEntity?.type === 'scan-point') ?? hits[0]);
                if (entity && movableTypes.includes(entity.type)) {
                    const node = entityNodes.get(entity.id),
                        floor = floorHit(hits, entity.id);
                    if (node && !node.userData.scanAppearance && (floor || entity.type === 'scan-point')) {
                        // Drag the model on the room floor in both horizontal directions;
                        // axis handles remain available for a deliberate vertical adjustment.
                        setSelected(entity.id, true);
                        let offset: THREE.Vector3;
                        if (entity.type === 'scan-point') {
                            const world = node.getWorldPosition(new THREE.Vector3()),
                                plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -world.y);
                            const grab = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
                            offset = grab ? world.clone().sub(grab) : new THREE.Vector3();
                            scanDrag = {
                                vertical: event.shiftKey,
                                world,
                                plane,
                                metresPerPixel:
                                    (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(world)) /
                                    renderer.domElement.getBoundingClientRect().height
                            };
                            node.userData.scanRing.scale.setScalar(1.4);
                        } else {
                            offset = node.getWorldPosition(new THREE.Vector3()).sub(floor!.point);
                            offset.y = 0;
                        }
                        surfaceDrag = {
                            pointerId: event.pointerId,
                            node,
                            start: node.position.clone(),
                            x: event.clientX,
                            y: event.clientY,
                            roomId: entity.roomId!,
                            offset,
                            moved: false,
                            valid: true
                        };
                        transform.enabled = false;
                        cameraInput.enabled = false;
                        renderer.domElement.setPointerCapture(event.pointerId);
                        event.preventDefault();
                        if (event.pointerType !== 'touch') event.stopImmediatePropagation();
                    }
                }
            }
        }
    }
    function onPointerMove(event: PointerEvent) {
        if (scanResize && event.pointerId === scanResize.pointerId) {
            const drag = scanResize;
            pointerHits(event);
            const end = scanPointerVector(drag.node, drag.plane);
            if (end) {
                drag.change = scanHandleChange(drag.row, drag.kind, drag.start, end, drag.radius, !!transform.translationSnap && !event.altKey);
                // Zero is invalid under the existing native size contract; show no degenerate mesh.
                if (drag.change.scale[0] !== 0 && drag.change.scale[2] !== 0) {
                    drag.node.scale.fromArray(drag.change.scale.map(Math.abs));
                    drag.node.rotation.y = drag.change.rotation[1];
                }
                renderer.domElement.style.cursor = drag.kind === 'yaw' ? 'grabbing' : 'ew-resize';
                objectMoved();
            }
            event.preventDefault();
            if (event.pointerType !== 'touch') event.stopImmediatePropagation();
            return;
        }
        if (placing && !fly) {
            const hits = pointerHits(event),
                ground = groundAt(hits),
                selected = selectedId ? entityNodes.get(selectedId) : undefined,
                hit = floorHit(hits);
            const node = selected && movableTypes.includes(selected.userData.mapEntity?.type) ? selected : undefined;
            groundMarker.visible = !!hit;
            if (hit) groundMarker.position.copy(hit.point).add(new THREE.Vector3(0, 0.015, 0));
            onPlacementPreview(ground);
            objectMoved();
            if (node && hit) {
                placementPreview ??= {node, start: node.position.clone()};
                const point = hit.point.clone();
                if (liftedTypes.includes(node.userData.mapEntity.type)) point.y += new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).y / 2;
                node.position.copy(node.parent!.worldToLocal(point));
            } else if (placementPreview) placementPreview.node.position.copy(placementPreview.start);
        }
        if (surfaceDrag && event.pointerId === surfaceDrag.pointerId) {
            const drag = surfaceDrag;
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 4) {
                if (scanDrag) {
                    const hits = pointerHits(event);
                    const world = scanDrag.vertical
                        ? scanDrag.world.clone()
                        : raycaster.ray.intersectPlane(scanDrag.plane, new THREE.Vector3())?.add(drag.offset);
                    if (world) {
                        if (scanDrag.vertical) world.y += (drag.y - event.clientY) * scanDrag.metresPerPixel;
                        drag.node.position.copy(drag.node.parent!.worldToLocal(world.clone()));
                        drag.moved = true;
                        if (!scanDrag.vertical) {
                            const roomId = hitEntity(floorHit(hits))?.roomId;
                            if (roomId) drag.roomId = roomId;
                        }
                        const room = roomNodes.get(drag.roomId)!,
                            [lx, ly, lz] = toGameFrame.point(room.worldToLocal(world.clone()).toArray(), centerOf(drag.roomId)),
                            local = {x: lx, y: ly, z: lz};
                        scanDragFeedback.textContent = t(scanDrag.vertical ? 'mapInspector.scanRoute.dragVertical' : 'mapInspector.scanRoute.dragHorizontal', {
                            x: local.x.toFixed(2),
                            y: local.y.toFixed(2),
                            z: local.z.toFixed(2)
                        });
                        scanDragFeedback.hidden = false;
                        renderer.domElement.style.cursor = scanDrag.vertical ? 'ns-resize' : 'grabbing';
                        updateScanRoutes();
                        objectMoved();
                    }
                    event.preventDefault();
                    if (event.pointerType !== 'touch') event.stopImmediatePropagation();
                    return;
                }
                const hit = floorHit(pointerHits(event));
                drag.valid = !!hit;
                drag.moved = true;
                if (hit) {
                    const world = hit.point.clone().add(drag.offset);
                    if (liftedTypes.includes(drag.node.userData.mapEntity.type))
                        world.y += new THREE.Box3().setFromObject(drag.node).getSize(new THREE.Vector3()).y / 2;
                    drag.node.position.copy(drag.node.parent!.worldToLocal(world));
                    drag.roomId = hitEntity(hit)!.roomId!;
                    drag.moved = true;
                    renderer.domElement.style.cursor = 'grabbing';
                    objectMoved();
                }
            }
            event.preventDefault();
            if (event.pointerType !== 'touch') event.stopImmediatePropagation();
            return;
        }
    }
    function onPointerUp(event: PointerEvent) {
        if (scanResize && event.pointerId === scanResize.pointerId) {
            finishScanResize(true);
            if (event.pointerType !== 'touch') event.stopImmediatePropagation();
            return;
        }
        if (surfaceDrag && event.pointerId === surfaceDrag.pointerId) {
            finishSurfaceDrag(true);
            if (event.pointerType !== 'touch') event.stopImmediatePropagation();
            return;
        }
        if (event.pointerType === 'touch') applyTransformMode();
    }
    function onPointerCancel() {
        finishScanResize(false);
        cameraInput.stop();
        finishSurfaceDrag(false);
        transform.pointerUp(new PointerEvent('pointerup', {button: 0}));
        applyTransformMode();
    }
    function onLostPointerCapture(event: PointerEvent) {
        if (scanResize?.pointerId === event.pointerId) finishScanResize(false);
        if (surfaceDrag?.pointerId === event.pointerId) finishSurfaceDrag(false);
    }
    function onContextMenu(event: MouseEvent) {
        event.preventDefault();
    }
    renderer.domElement.addEventListener('pointerdown', onPointerDown, true);
    renderer.domElement.addEventListener('pointermove', onPointerMove, true);
    renderer.domElement.addEventListener('pointermove', onHoverMove);
    renderer.domElement.addEventListener('pointerleave', onHoverLeave);
    renderer.domElement.addEventListener('pointerup', onPointerUp, true);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('lostpointercapture', onLostPointerCapture);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('blur', onWindowBlur);

    function clearFlight() {
        cameraInput.stop();
        invalidate();
    }
    function ensureNavigationClipping() {
        const far = navigationFar ?? 4000,
            wrongFar = navigationFar === undefined ? camera.far < far : camera.far !== far;
        if (camera.near !== 0.05 || wrongFar) {
            camera.near = 0.05;
            camera.far = far;
            camera.updateProjectionMatrix();
        }
    }
    function setNavigating(active: boolean) {
        fly = active;
        cameraMove = null;
        crosshair.hidden = !active;
        applyTransformMode();
        lastFrameTime = 0;
        fpsFrames = 0;
        fpsStarted = 0;
        report({key: 'fly', active});
        invalidate();
    }
    function handleInput(action: ViewportAction) {
        if (action.type === 'cancel' || (action.type === 'move' && action.phase === 'cancel')) {
            cameraInput.handleAction(action);
            finishScanResize(false);
            finishSurfaceDrag(false);
            cameraInput.stop();
            return;
        }
        if (transform.dragging || scanResize || surfaceDrag) return;
        if (action.type === 'select' && action.at && !readOnly) {
            const rect = renderer.domElement.getBoundingClientRect();
            pick({clientX: rect.left + action.at.x, clientY: rect.top + action.at.y});
            return;
        }
        if (action.type === 'tool') {
            setTool(action.tool === 'move' ? 'translate' : action.tool);
            return;
        }
        cameraMove = null;
        cameraInput.enabled = true;
        cameraInput.handleAction(action);
    }

    function visibleBounds() {
        const box = new THREE.Box3().setFromObject(content, true);
        if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(8, 2, 8));
        return box;
    }
    /** 对准一段包围盒：`frame()` 与 `focus()` 共用同一份取景算法。 */
    function frameBounds(box: THREE.Box3): boolean {
        if (box.isEmpty()) return false;
        const center = box.getCenter(new THREE.Vector3()),
            sphere = box.getBoundingSphere(new THREE.Sphere());
        // Leave room above tall geomorphs for screen-sized labels and the viewport toolbar.
        const vertical = THREE.MathUtils.degToRad(camera.fov / 2),
            horizontal = Math.atan(Math.tan(vertical) * camera.aspect),
            direction = new THREE.Vector3(1, 0.75, 1).normalize();
        // The read-only viewer fits the projected corners, so a tall elevator shaft does not waste the wide viewer.
        const distance = readOnly
            ? cornerFitDistance(box, center, direction, Math.tan(horizontal), Math.tan(vertical), 1.1, 4)
            : Math.max(4, (sphere.radius / Math.sin(Math.min(vertical, horizontal))) * 1.3);
        return aimOverview(center, direction, distance, sphere.radius);
    }
    /** 斜俯视对准 center：镜头在 direction 方向 distance 米处（编辑器里缓动过去，只读视图直接落位）。 */
    function aimOverview(center: THREE.Vector3, direction: THREE.Vector3, distance: number, extent: number): boolean {
        clearFlight();
        camera.up.set(0, 1, 0);
        const destination = center.clone().addScaledVector(direction, distance),
            pose = camera.clone();
        pose.position.copy(destination);
        pose.lookAt(center);
        if (!readOnly && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            cameraMove = {
                started: performance.now(),
                from: camera.position.clone(),
                to: destination,
                rotation: camera.quaternion.clone(),
                target: pose.quaternion.clone()
            };
        } else {
            cameraMove = null;
            camera.position.copy(destination);
            camera.quaternion.copy(pose.quaternion);
        }
        camera.near = 0.05;
        camera.far = Math.max(200, distance + extent * 5);
        camera.updateProjectionMatrix();
        cameraInput.enabled = true;
        cameraInput.target.copy(center);
        syncLookFromCamera();
        invalidate();
        return true;
    }
    /** 整关斜俯视（地图工坊与攻略共用）：只看已放置的房间，按每间房自己的包围盒角点在屏幕上的投影取景。
     *  整个场景的包围盒会把不在房间里的东西（文字牌、扫描线、辅助标记）和房间之间的空当一起算进去，镜头被拉到离关卡很远的地方。 */
    function frameLevel(): boolean {
        return frameBoxes([...roomNodes.values()].map(root => new THREE.Box3().setFromObject(root)));
    }
    /** 整关斜俯视对准一组房间包围盒（攻略 3D 在几何下载前就按清单算出每间房的范围）。 */
    function frameBoxes(boxes: readonly THREE.Box3[]): boolean {
        const points: THREE.Vector3[] = [];
        for (const box of boxes) {
            if (box.isEmpty()) continue;
            for (const x of [box.min.x, box.max.x])
                for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) points.push(new THREE.Vector3(x, y, z));
        }
        if (!points.length) return false;
        const direction = new THREE.Vector3(1, 0.75, 1).normalize(),
            right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize(),
            up = new THREE.Vector3().crossVectors(direction, right);
        let r0 = Infinity,
            r1 = -Infinity,
            u0 = Infinity,
            u1 = -Infinity,
            d = 0;
        for (const p of points) {
            const r = p.dot(right),
                u = p.dot(up);
            r0 = Math.min(r0, r);
            r1 = Math.max(r1, r);
            u0 = Math.min(u0, u);
            u1 = Math.max(u1, u);
            d += p.dot(direction);
        }
        const center = new THREE.Vector3()
            .addScaledVector(right, (r0 + r1) / 2)
            .addScaledVector(up, (u0 + u1) / 2)
            .addScaledVector(direction, d / points.length);
        const vertical = THREE.MathUtils.degToRad(camera.fov / 2),
            horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
        let distance = 4,
            extent = 0;
        for (const p of points) {
            const offset = p.clone().sub(center);
            extent = Math.max(extent, offset.length());
            distance = Math.max(
                distance,
                offset.dot(direction) + Math.max(Math.abs(offset.dot(right)) / Math.tan(horizontal), Math.abs(offset.dot(up)) / Math.tan(vertical)) * 1.08
            );
        }
        return aimOverview(center, direction, distance, extent);
    }
    function leavePointerLock() {
        if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
    }
    /** 给了房间就对准这间房；不给就是整关斜俯视（关里还没有画出的房间时看场景里现有的东西）。 */
    function frame(room?: MapRoom | null): void {
        leavePointerLock();
        const roomRoot = room && roomNodes.get(room.id);
        if (roomRoot) {
            frameBounds(new THREE.Box3().setFromObject(roomRoot, true));
            return;
        }
        if (!frameLevel()) frameBounds(visibleBounds());
    }
    function framePlacement(room: MapRoom, keepZoomedView = false): boolean {
        const root = roomNodes.get(room.id);
        if (!root) {
            report({key: 'placementSurfaceMissing'});
            return false;
        }
        let bounds = floorBoundsByRoom.get(room.id);
        if (!bounds) {
            bounds = mapPlacementBounds(root, room.id);
            floorBoundsByRoom.set(room.id, bounds);
        }
        const pose = mapPlacementCamera(bounds.floor, bounds.room, camera.fov, camera.aspect);
        if (!pose) {
            report({key: 'placementSurfaceMissing'});
            return false;
        }
        if (keepZoomedView) {
            camera.updateMatrixWorld();
            const frustum = new THREE.Frustum().setFromProjectionMatrix(
                new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
            );
            if (frustum.intersectsBox(bounds.room) && camera.position.distanceTo(pose.target) <= pose.position.distanceTo(pose.target)) return true;
        }
        cameraMove = null;
        leavePointerLock();
        camera.up.set(0, 1, 0);
        camera.position.copy(pose.position);
        camera.lookAt(pose.target);
        camera.near = 0.05;
        camera.far = Math.max(200, pose.position.distanceTo(pose.target) + bounds.room.getSize(new THREE.Vector3()).length() * 2);
        camera.updateProjectionMatrix();
        cameraInput.target.copy(pose.target);
        cameraInput.update();
        syncLookFromCamera();
        invalidate();
        return true;
    }
    /** 门只对准实际门口；定点对象优先自身，随机候选并集实际绘制的房间。
     *  没有实际几何时返回 false，保持相机。 */
    function focus(target: MapViewFocusTarget): boolean {
        // 场景可能刚同步完还没渲染过：先把世界矩阵推到位，包围盒才落在对象的真实位置上。
        scene.updateMatrixWorld(true);
        const box = mapViewFocusBounds(sceneProject, target, entityNodes, roomNodes);
        if (!box) return false;
        leavePointerLock();
        return frameBounds(box);
    }
    function top() {
        cameraMove = null;
        const box = visibleBounds(),
            center = box.getCenter(new THREE.Vector3()),
            size = box.getSize(new THREE.Vector3()),
            radius = Math.hypot(size.x, size.z) / 2;
        const vertical = THREE.MathUtils.degToRad(camera.fov / 2),
            horizontal = Math.atan(Math.tan(vertical) * camera.aspect),
            distance = Math.max(6, (radius / Math.sin(Math.min(vertical, horizontal))) * 1.1);
        // 俯视与平面图同一朝向：屏幕右 = 网格 +x、屏幕上 = 网格 +z。发布帧的 x 是网格帧的镜像，
        // 所以相机朝下的那一次用 +z 当上方向；`frame()` 与轨道操作会把它换回 +y。
        camera.up.set(0, 0, 1);
        camera.position.copy(center).add(new THREE.Vector3(0, distance, 0));
        camera.near = 0.05;
        camera.far = Math.max(200, distance + size.y * 4);
        camera.updateProjectionMatrix();
        camera.lookAt(center);
        syncLookFromCamera();
        invalidate();
    }
    function enterRoom(room: MapRoom, localPosition?: readonly number[], localRotation?: readonly number[]): number[] {
        cameraMove = null;
        const entryStart = performance.now();
        clearFlight();
        cameraInput.enabled = true;
        syncLookFromCamera();
        // 房间的落点由格位给出：进门位置是房间自己的局部坐标，先换到这一间房在世界里的位置。
        const root = room ? roomNodes.get(room.id) : null,
            eye = new THREE.Vector3().fromArray(roomEyePosition(localPosition));
        if (root) root.localToWorld(eye);
        camera.position.copy(eye);
        ensureNavigationClipping();
        if (localRotation) {
            // Native spawn transforms face +Z; Three cameras face -Z.
            const rotation = array3(localRotation, [0, 0, 0]);
            const facing = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(...rotation, 'XYZ'));
            if (root) facing.applyQuaternion(root.quaternion);
            camera.lookAt(camera.position.clone().add(facing));
            syncLookFromCamera();
        }
        // Native room origins are not guaranteed to be walkable spawn points.
        // Keep the current room visible instead of leaving a wall-filled camera.
        // 探测只在出生点周围：偏移最远 ENTRY_SEARCH_REACH，射线最远 ENTRY_VIEW_DISTANCE。先按这个可达球筛掉够不着的零件，
        // 否则上万条射线每条都要把整间房的零件过一遍。
        scene.updateMatrixWorld(true);
        const origin = camera.position.clone(),
            reach = new THREE.Sphere(origin, ENTRY_SEARCH_REACH + ENTRY_VIEW_DISTANCE),
            sphere = new THREE.Sphere();
        const meshes: THREE.Mesh[] = [];
        for (const child of root?.children ?? [])
            if (child instanceof THREE.InstancedMesh && child.userData.mapBatchEntities) meshes.push(...batchProbeMeshes(child, reach));
        for (const item of room.items || [])
            itemNodes.get(item.id)?.traverse((node: RenderNode) => {
                if (!node.isMesh) return;
                const geometry = (node as THREE.Mesh).geometry;
                if (!geometry.boundingSphere) geometry.computeBoundingSphere();
                if (sphere.copy(geometry.boundingSphere!).applyMatrix4(node.matrixWorld).intersectsSphere(reach)) meshes.push(node as THREE.Mesh);
            });
        const nearest = mapEntryNearest(meshes),
            initial = flyYaw;
        let bestYaw = initial,
            bestDistance = 0,
            bestScore = -Infinity,
            bestPosition = origin.clone(),
            bestClearance = 0;
        const headings = Array.from({length: 16}, (_, index) => initial + (index * Math.PI) / 8);
        const bodyDirections = headings.flatMap(yaw => [
            new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)),
            new THREE.Vector3(-Math.sin(yaw), -0.32, -Math.cos(yaw)).normalize(),
            new THREE.Vector3(-Math.sin(yaw), 0.38, -Math.cos(yaw)).normalize()
        ]);
        const clearance = (position: THREE.Vector3, direction: THREE.Vector3) => {
            const forward = nearest(position, direction, ENTRY_BODY_CLEARANCE);
            if (forward < ENTRY_BODY_CLEARANCE * 0.82) return forward;
            // A front-face-only ray can miss when the spawn is just inside dressing geometry.
            // Probe back towards the eye from the edge of the player capsule as well; a surface
            // between those two points then still produces a small, rejectable clearance.
            const reverseOrigin = position.clone().addScaledVector(direction, ENTRY_BODY_CLEARANCE);
            const reverse = nearest(reverseOrigin, direction.clone().negate(), ENTRY_BODY_CLEARANCE);
            return Math.min(forward, reverse < ENTRY_BODY_CLEARANCE ? ENTRY_BODY_CLEARANCE - reverse : ENTRY_BODY_CLEARANCE);
        };
        // Native spawn markers can sit inside railings or decorative floor meshes. Search a bounded
        // walkable-size neighbourhood and score a full player capsule, not only the forward ray.
        // Positive-only vertical offsets avoid dropping the eye below an authored floor.
        const offsets: THREE.Vector3[] = [new THREE.Vector3()];
        for (const y of ENTRY_SEARCH_HEIGHTS)
            for (const radius of ENTRY_SEARCH_RADII)
                for (let i = 0; i < 16; i++) offsets.push(new THREE.Vector3(Math.cos((i * Math.PI) / 8) * radius, y, Math.sin((i * Math.PI) / 8) * radius));
        for (const offset of offsets) {
            const position = origin.clone().add(offset),
                bodyClearance = mapEntryClearance(bodyDirections, ENTRY_BODY_CLEARANCE * 0.82, direction => clearance(position, direction));
            if (bodyClearance < ENTRY_BODY_CLEARANCE * 0.82) continue;
            for (const yaw of headings) {
                const direction = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)),
                    distance = nearest(position, direction, ENTRY_VIEW_DISTANCE);
                const score = distance + bodyClearance * 2.5 - offset.length() * 0.18;
                if (score > bestScore) {
                    bestScore = score;
                    bestYaw = yaw;
                    bestDistance = distance;
                    bestClearance = bodyClearance;
                    bestPosition.copy(position);
                }
            }
        }
        camera.position.copy(bestPosition);
        if (bestScore === -Infinity || bestDistance < 1 || bestClearance < ENTRY_BODY_CLEARANCE * 0.82) report({key: 'roomBlocked'});
        camera.up.set(0, 1, 0);
        camera.rotation.set(0, bestYaw, 0, 'YXZ');
        syncLookFromCamera();
        focusViewport();
        invalidate();
        performance.measure('map.roomEntry', {start: entryStart});
        return camera.position.toArray();
    }

    /** 每间房的中心（格位落点给的）：工程存游戏坐标，场景画视图帧，进出视图都按它换算（`map-view-frame.ts`）。 */
    let roomCenters = new Map<string, RoomPoseVector>();
    const centerOf = (roomId: string | undefined): RoomPoseVector => (roomId !== undefined && roomCenters.get(roomId)) || [0, 0, 0];
    /** 视图里的位姿改动换回游戏坐标再交出去；房间的改动只有高度差，不换。扫描圈的转动是它外形的朝向（弧度）。 */
    function gameTransform(change: MapViewTransform): MapViewTransform {
        if (change.type === 'room') return change;
        return {
            ...change,
            position: toGameFrame.point(change.position, centerOf(change.roomId)),
            rotation: change.type === 'scan-point' ? [0, toGameFrame.shapeYaw(change.rotation[1] ?? 0), 0] : toGameFrame.euler(change.rotation)
        };
    }
    let syncKey = '',
        builtSceneKey = '',
        syncTask: Promise<void> = Promise.resolve(),
        batchController: AbortController | undefined;
    /** 3D 画的是整关：房间按调用方给的格位落点摆放（平面图同一份来源），没给落点的房间不画——
     *  视图不再自己挑一间房、也不自己推算位置。 */
    function sync(
        project: MapViewProject,
        {
            placements = new Map(),
            selectedId: nextSelected = null,
            connectors = new Map(),
            profiles = new Map(),
            generationBundle,
            generationTemplates,
            boundaries = resolveMapBoundaries(project, room => profiles.get(room.id) ?? roomDoorProfile(room)),
            decorations = []
        }: MapSyncOptions = {}
    ): Promise<void> {
        placements = generationPreviewPlacements(project, placements, generationBundle);
        project = generationPreviewProject(project, generationBundle);
        decorationIds = new Set(decorations.map(model => model.id));
        if (decorations.length) project = {...project, placedModels: [...(project.placedModels ?? []), ...decorations]};
        // 工程里的位姿是游戏坐标；场景画的是视图帧。只在这里换一次。
        roomCenters = new Map([...placements].map(([id, placement]) => [id, placement.center]));
        project = convertRoomPoses(project, toViewFrame, centerOf);
        const rooms = project.rooms.filter(room => placements.has(room.id));
        // 整个场景共用的那部分：变了就整关重画。扫描的外形要读工程里别处的预设，所以也算在这里。
        const sceneKey = JSON.stringify([
            getLanguage(),
            signPreviewLanguage(),
            project.generation,
            project.id,
            project.placedModels?.some(model => model.image)
                ? project.images?.map(image => [customImageKey(image.reference), image.width, image.height])
                : undefined,
            project.scanCoverage
        ]);
        // 每间房一份：只有它变了的房间才重画。
        const inRoom = <T>(rows: readonly T[] | undefined, roomOf: (row: T) => string | undefined) => {
            const grouped = new Map<string, T[]>();
            for (const row of rows ?? []) {
                const id = roomOf(row);
                if (id === undefined) continue;
                const group = grouped.get(id);
                if (group) group.push(row);
                else grouped.set(id, [row]);
            }
            return grouped;
        };
        const roomBoundaries = inRoom(boundaries, row => row.roomId),
            triggerZones = inRoom(project.triggerZones, row => row.roomId),
            interactionPoints = inRoom(project.interactionPoints, row => row.roomId),
            placedModels = inRoom(project.placedModels, row => row.roomId),
            wavePoints = inRoom(
                project.waves?.map(wave => wave.spawn),
                spawn => (spawn.kind === 'point' ? spawn.roomId : undefined)
            ),
            extraction = extractionPoint(project),
            entryLanding = entryLandingPoint(project);
        const roomKeys = new Map(
            rooms.map(room => [
                room.id,
                JSON.stringify([
                    {
                        id: room.id,
                        zoneId: room.zoneId,
                        name: room.name,
                        tags: room.tags,
                        size: room.size,
                        build: blankRoomInstanceDesign(room),
                        items: jsonDigest(room.items),
                        enemySpawns: room.enemySpawns,
                        fixedItems: room.fixedItems,
                        dimensionLandings: room.dimensionLandings,
                        placement: placements.get(room.id),
                        connection: room.connection,
                        connectors: connectors.get(room.id) ?? []
                    },
                    roomBoundaries.get(room.id),
                    project.zones?.find(zone => zone.id === room.zoneId)?.light,
                    triggerZones.get(room.id),
                    interactionPoints.get(room.id),
                    placedModels.get(room.id),
                    wavePoints.get(room.id),
                    project.entryRoomId === room.id,
                    extraction?.roomId === room.id ? extraction : undefined,
                    entryLanding?.roomId === room.id ? entryLanding : undefined
                ])
            ])
        );
        // 生成预览落在房间上的部分（位置、连接、尺寸）已经在各房间那份里；它的标注每次同步都重画。
        const key = sceneKey + JSON.stringify(generationBundle?.plan) + [...roomKeys.values()].join('');
        if (key === syncKey)
            return syncTask.then(() => {
                loadProgress?.scene(renderStats.total, renderStats.total - renderStats.loading, renderStats.failed);
                loadProgress?.seal();
                setSelected(nextSelected);
            });
        syncKey = key;
        batchController?.abort();
        batchController = new AbortController();
        if (sceneKey !== builtSceneKey) {
            clearContent();
            builtSceneKey = sceneKey;
        }
        syncTask = syncScene(
            {rooms, placements, connectors, boundaries, project, generationBundle, generationTemplates, selectedId: nextSelected},
            roomKeys,
            batchController.signal
        ).catch(error => {
            if (key === syncKey) syncKey = '';
            if (error instanceof DOMException && error.name === 'AbortError') return;
            // 半路失败的场景不算数：下一次同步每间房都重画。
            for (const build of builds.values()) build.key = '';
            throw error;
        });
        return syncTask;
    }
    async function syncScene(
        {rooms, placements, connectors, boundaries, project, generationBundle, generationTemplates, selectedId: nextSelected}: MapSceneInput,
        roomKeys: ReadonlyMap<string, string>,
        signal: AbortSignal
    ): Promise<void> {
        const revision = ++syncRevision;
        // 上一轮（版本号已过期）的 finally 不会再复位它；这一轮若在进入构建之前就失败，也走不到自己的复位。
        // 这时没有半成品可保护（要重画的房间到构建那一刻才换），所以先放开，真正开始构建时再置真。
        sceneBuilding = false;
        if (sceneProject?.id !== project.id) {
            imageTextures?.dispose();
            imageTextures = null;
            sceneImages = null;
        }
        sceneProject = project;
        hoverProject = {rooms: project.rooms, zones: project.zones ?? []};
        hoverHighlight = mapHoverHighlight(hoverProject, hoverTarget);
        // 这一轮要重画的房间：没画过的，和数据跟上次画的不一样的。其余房间原样留着（连同它们还在路上的加载）。
        const fresh = new Map<string, RoomBuild>();
        for (const value of rooms) {
            if (builds.get(value.id)?.key === roomKeys.get(value.id)) continue;
            const build = roomBuild(roomKeys.get(value.id)!);
            build.total =
                (value.items?.length || 0) +
                (value.enemySpawns?.length || 0) +
                (value.fixedItems?.length || 0) +
                (project.placedModels?.filter(model => model.roomId === value.id).length || 0);
            fresh.set(value.id, build);
        }
        const changed = rooms.filter(room => fresh.has(room.id));
        const after = () => [...[...builds].flatMap(([id, build]) => (roomKeys.has(id) && !fresh.has(id) ? [build] : [])), ...fresh.values()];
        tally(after());
        report({key: 'loading', loading: renderStats.loading, total: renderStats.total, failed: renderStats.failed, guide: 'bounding'});
        const catalog = await ready;
        if (disposed || revision !== syncRevision || !catalog) return;
        await loadConnectorGeometry(signal);
        // A blank room's pieces draw the library meshes the game draws for them (prefab pieces read theirs on demand).
        removedParts = new Map();
        for (const boundary of boundaries)
            if (boundary.removedParts) removedParts.set(boundary.roomId, new Set([...(removedParts.get(boundary.roomId) ?? []), ...boundary.removedParts]));
        const blankDesigns = new Map(
            changed.flatMap(room => {
                const design = liveDesign(room);
                return design ? [[room.id, design] as const] : [];
            })
        );
        await loadRoomComponentDraws(
            [...blankDesigns.values()].flatMap(design => design.parts.map(blankRoomPieceEntry)),
            signal
        );
        const blankPieces = new Map([...blankDesigns].map(([id, design]) => [id, blankRoomPieceItems(design, id, catalog)]));
        for (const [id, row] of blankPieces) fresh.get(id)!.total += row.items.length;
        const roomItems = (room: MapRoom): MapRoomPart[] => {
            const pieces = blankPieces.get(room.id)?.items;
            return pieces?.length ? [...(room.items ?? []), ...pieces] : (room.items ?? []);
        };
        let connectorCatalog = mapViewModelCatalog(models);
        if (disposed || revision !== syncRevision || signal.aborted) return;
        const visibleRoomIds = new Set(rooms.map(room => room.id));
        const boundaryScene = mapConnectorScene(
            boundaries.filter(boundary => fresh.has(boundary.roomId)),
            visibleRoomIds
        );
        const plugs = boundaryScene.children.map(node => {
            const boundary = node.userData.roomBoundary as RoomBoundary,
                room = changed.find(room => room.id === boundary.roomId)!;
            const {items, issues} = mapConnectorItems(boundary);
            fresh.get(room.id)!.issues.push(...issues);
            return {room, items: items as MapScenePart[], node, boundary};
        });
        if (plugs.some(plug => plug.items.some(item => !connectorCatalog.has(item.assetId!)))) {
            try {
                connectorCatalog = mapViewModelCatalog([...models, ...(await loadLowModelCatalog(signal, loadProgress))]);
            } catch (error) {
                if (signal.aborted) throw error;
                // Rooms can still be drawn. Each unresolved socket also gets its own model failure below.
                reportSceneAssetFailure(loadProgress, t('mapRoomViewer.boundaryDoor'), 'low-model-catalog', error);
                report({key: 'loadError', detail: {id: 'low-model-catalog', message: sceneAssetFailureReason(error)}});
            }
        }
        if (disposed || revision !== syncRevision || signal.aborted) return;
        for (const plug of plugs) fresh.get(plug.room.id)!.total += plug.items.length;
        tally(after());
        for (const value of changed)
            for (const id of [
                ...roomItems(value).map(item => item.assetId || item.id),
                ...(value.enemySpawns || []).map(enemy => enemy.enemyId),
                ...(value.fixedItems ?? []).flatMap(item => fixedItemAsset(item) ?? [])
            ]) {
                const model = catalog.get(id);
                if (model) fresh.get(value.id)!.needed.set(model.id, model);
            }
        for (const plug of plugs)
            for (const item of plug.items) {
                const model = connectorCatalog.get(item.assetId!);
                if (model) fresh.get(plug.room.id)!.needed.set(model.id, model);
            }
        for (const value of project.placedModels ?? [])
            if (value.source && fresh.has(value.roomId))
                for (const part of modelAttachmentPreviewAssemblies([placedModelAttachment(value)])[0]!.parts) {
                    const id = 'placed-model-preview:' + part.file + '@' + part.revision;
                    fresh.get(value.roomId)!.needed.set(id, {
                        id,
                        name: value.name,
                        group: '',
                        category: '',
                        level: 'low',
                        available: true,
                        revision: part.revision,
                        modelUrl: part.file
                    });
                }
        const needed = new Map(after().flatMap(build => [...build.needed]));
        const urls = [...needed.values()]
            .filter(model => !model.modelUrl && !templates.has(model.id))
            .flatMap(model => [`/${modelFile(model.id)}?v=${model.revision}`, ...(model.textures || []).map(texture => '/' + texture)]);
        // A transform, selection or cached scope is not a new download. Reopen progress
        // only for resources the retained scene has not decoded yet.
        if ([...needed.values()].some(model => !templates.has(model.id)) && !loadProgress?.isActive()) {
            loadProgress?.begin();
            loadProgress?.scene(renderStats.total, renderStats.total - renderStats.loading, renderStats.failed);
        }
        const releaseAssets = await loader.prepareAssets(urls, signal);
        if (disposed || revision !== syncRevision) {
            releaseAssets();
            return;
        }
        loadProgress?.setPhase('build');
        loadProgress?.seal();
        sceneBuilding = true;
        const buildStart = performance.now();
        try {
            // 从这里到加载开始是同步的一段：要重画的和已经不在的房间在同一帧里换掉，别的房间一直画着。
            resetInteraction();
            for (const [id, build] of [...builds])
                if (!roomKeys.has(id) || fresh.has(id)) {
                    dropBuild(build, roomNodes.get(id));
                    builds.delete(id);
                    floorBoundsByRoom.delete(id);
                }
            dropOverlay();
            pruneDetached();
            if (project.placedModels?.some(model => model.image && visibleRoomIds.has(model.roomId))) {
                const imageKeys = new Set(
                    project.placedModels.filter(model => model.image && visibleRoomIds.has(model.roomId)).map(model => customImageKey(model.image!.reference))
                );
                imageTextures ??= new MapImageBoardTextures();
                sceneImages = new Map(
                    (project.images ?? [])
                        .filter(image => imageKeys.has(customImageKey(image.reference)))
                        .map(image => [customImageKey(image.reference), image])
                );
                imageTextures.retain(new Set([...sceneImages.keys(), ...imageKeys]));
            } else if (imageTextures) {
                imageTextures.dispose();
                imageTextures = null;
                sceneImages = null;
            }
            // Keep parsed resources only while the current scene needs them.
            for (const [id, promise] of templates)
                if (!needed.has(id)) {
                    templates.delete(id);
                    promise.then(disposeShared, () => {});
                }
            for (const value of changed) {
                const build = fresh.get(value.id)!,
                    loads = build.loads;
                builds.set(value.id, build);
                const roomRoot = addRoom(value, project, placements.get(value.id)!, blankPieces.get(value.id)?.drawn ?? new Set(), build);
                for (const model of project.placedModels ?? [])
                    if (model.roomId === value.id) {
                        loads.push(settleLoad(addPlacedModel(value, model, roomRoot, build), build, 1, {id: model.id}));
                    }
                for (const item of value.fixedItems ?? []) {
                    loads.push(
                        settleLoad(addFixedItem(value, item, roomRoot, catalog, build), build, 1, {id: item.id, assetId: fixedItemAsset(item) ?? item.kind})
                    );
                }
                if (!readOnly)
                    addRoomSlots(
                        mapRoomSlots(project as MapProject, value)?.map(slot => ({
                            ...slot,
                            position: toViewFrame.point(slot.position, centerOf(value.id)),
                            yaw: toViewFrame.yaw(slot.yaw)
                        })) ?? null,
                        roomRoot,
                        build
                    );
                if (!readOnly) for (const trigger of project.triggerZones ?? []) if (trigger.roomId === value.id) addTriggerZone(trigger, roomRoot, build);
                if (!readOnly) for (const point of project.interactionPoints ?? []) if (point.roomId === value.id) addInteractionPoint(point, roomRoot, build);
                const extractionAt = extractionPoint(project);
                if (!readOnly && extractionAt?.roomId === value.id) addExtractionPoint(extractionAt, roomRoot, build);
                const landingAt = entryLandingPoint(project);
                if (!readOnly && landingAt?.roomId === value.id) addEntryLanding(landingAt, roomRoot, build);
                if (!readOnly)
                    for (const landing of value.dimensionLandings ?? []) {
                        const marker = addScanPoint(landing.id, value.id, landing.position, roomRoot, build, 'dimension-landing', landing.slot);
                        marker.rotation.y = landing.yaw;
                        addPlayerDot(landing.slot, marker, 0, 0, build);
                        const arrow = new THREE.ArrowHelper(
                            new THREE.Vector3(0, 0, 1),
                            new THREE.Vector3(0, 0.05, 0),
                            1.2,
                            new THREE.Color(tokenColor('--ui-accent-ink').hex),
                            0.3,
                            0.2
                        );
                        marker.add(arrow);
                        ownArrow(arrow, build);
                    }
                if (!readOnly && project.zones)
                    for (const entry of project.scanCoverage ?? [])
                        for (const row of entry.rows) {
                            const point = scanPreviewPoint(project as MapProject, entry.puzzle, row);
                            if (point?.roomId !== value.id) continue;
                            const id = JSON.stringify([entry.puzzle, row.component, -1]),
                                entity: MapViewEntity = {id, type: 'scan-point', roomId: value.id};
                            const group = new THREE.Group();
                            group.position.fromArray(point.position);
                            group.rotation.y = row.shape?.yaw ?? 0;
                            group.userData.mapEntity = entity;
                            group.userData.scanAppearance = true;
                            group.userData.scanRow = row;
                            const defaults = scanPreviewDefaults(project as MapProject, entry.puzzle, row.component);
                            const outline = scanPreviewOutline(project as MapProject, entry.puzzle, row),
                                color = new THREE.Color(scanPreviewColor(row, defaults?.graphics[0]?.colors) ?? '#84969d');
                            group.userData.scanRadius = row.radius ?? defaults?.scanners[0]?.radius ?? 4;
                            for (const handle of scanHandles(row, outline)) {
                                const geometry = handle.kind === 'yaw' ? new THREE.SphereGeometry(1, 12, 8) : new THREE.BoxGeometry(1.6, 1.6, 1.6);
                                const marker = new THREE.Mesh(
                                    build.own(geometry),
                                    build.own(new THREE.MeshBasicMaterial({color: 0xf0bd58, depthTest: false, depthWrite: false}))
                                );
                                marker.position.set(handle.point[0], 0.1, handle.point[1]);
                                marker.renderOrder = 20;
                                marker.visible = false;
                                marker.userData.scanHandle = handle.kind;
                                marker.userData.keepOnTop = true;
                                marker.userData.mapEntity = entity;
                                scanHandleMeshes.push(marker);
                                group.add(marker);
                            }
                            const line = new THREE.LineLoop(
                                build.own(new THREE.BufferGeometry().setFromPoints(outline.map(([x, z]) => new THREE.Vector3(x, 0.06, z)))),
                                build.own(new THREE.LineBasicMaterial({color, depthTest: false, transparent: true, opacity: 0.95}))
                            );
                            line.renderOrder = 11;
                            tagPickable(line, entity);
                            group.add(line);
                            const fill = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
                            const hole = new THREE.Path(outline.map(([x, z]) => new THREE.Vector2(x * 0.96, z * 0.96)));
                            fill.holes.push(hole);
                            const mesh = new THREE.Mesh(
                                build.own(new THREE.ShapeGeometry(fill)),
                                build.own(new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.6}))
                            );
                            mesh.rotation.x = Math.PI / 2;
                            mesh.position.y = 0.04;
                            mesh.renderOrder = 11;
                            tagPickable(mesh, entity);
                            group.add(mesh);
                            group.userData.scanShape = {line, fill: mesh};
                            const label = makeMetadataLabel(build, 'room', {
                                id,
                                name: t('mapInspector.scanAppearance.preview'),
                                tags: [scanPlayerLabel(row.players)]
                            });
                            tagPickable(label, entity);
                            label.position.set(0, 0.8, 0);
                            group.add(label);
                            entityNodes.set(id, group);
                            roomRoot.add(group);
                        }
                if (!readOnly)
                    for (const entry of project.scanCoverage ?? [])
                        for (const row of entry.rows)
                            (row.route?.points ?? []).forEach((point, index) => {
                                if (point.roomId === value.id)
                                    addScanPoint(JSON.stringify([entry.puzzle, row.component, index]), value.id, point.position, roomRoot, build);
                            });
                if (!readOnly)
                    for (const wave of project.waves ?? [])
                        if (wave.spawn.kind === 'point' && wave.spawn.roomId === value.id)
                            addScanPoint(wave.id, value.id, wave.spawn.position, roomRoot, build, 'wave-point');
                for (const connector of connectors.get(value.id) ?? [])
                    if (!boundaries.some(boundary => boundary.roomId === value.id && boundary.doorwayId === connector.id))
                        addConnector(connector, roomRoot, array3(value.size, DEFAULT_ROOM_SIZE)[1], build);
                const groups = new Map<string, MapRoomPart[]>();
                for (const item of roomItems(value)) {
                    const assetId = item.assetId || item.id,
                        group = groups.get(assetId);
                    if (group) group.push(item);
                    else groups.set(assetId, [item]);
                }
                for (const [assetId, items] of groups) {
                    const model = catalog.get(assetId);
                    const load = model
                        ? addItemGroup(value, items, roomRoot, catalog, model, build)
                        : Promise.reject(new SceneAssetLoadError(assetId, 'unavailable'));
                    loads.push(settleLoad(load, build, items.length, {id: items[0].id, assetId}, true));
                }
                for (const enemy of value.enemySpawns || []) {
                    loads.push(settleLoad(addEnemy(value, enemy, roomRoot, catalog, build), build, 1, {id: enemy.id, assetId: enemy.enemyId}, true));
                }
            }
            // 生成摘要要读整份工程，所以每次同步给每间房重贴，不跟着房间留下来。
            if (!readOnly)
                for (const value of rooms) {
                    const summary = attachGenerationSpecification(roomNodes.get(value.id)!, value, project, generationBundle, generationTemplates);
                    overlay.own(summary);
                    if (summary.group) generationSummaries.set(value.id, summary.group);
                }
            if (!readOnly) overlay.own(attachGenerationScopeSpecifications(roomNodes, project, connectors, generationBundle, generationTemplates));
            if (!readOnly) addScanRoutes(project, overlay);
            for (const plug of plugs) {
                const {node, boundary} = plug,
                    build = fresh.get(plug.room.id)!,
                    roomRoot = roomNodes.get(plug.room.id)!;
                roomRoot.add(node);
                build.plugs.push({boundary, frame: node});
                const labelKey =
                    boundary.kind === 'cap'
                        ? 'Wall'
                        : boundary.direction === 'up'
                          ? 'Up'
                          : boundary.direction === 'down'
                            ? 'Down'
                            : boundary.kind === 'gated'
                              ? 'Door'
                              : 'Passage';
                const native = new THREE.Group();
                native.name = 'Native boundary assembly';
                node.add(native);
                native.userData.boundaryNative = true;
                applyConnectorNativePose(native, boundary);
                // A junction the game builds but whose native parts are not drawn keeps the room workshop's measured footprint.
                const footprint = () => {
                    for (const resource of addConnectorFootprint(node, boundary)) build.own(resource);
                };
                if (!plug.items.length && connectorExpected(boundary)) footprint();
                const groups = new Map<string, MapScenePart[]>();
                for (const item of plug.items) {
                    const id = item.assetId! + (item.variant ? (item.shown ? '|variant-shown' : '|variant') : ''),
                        group = groups.get(id);
                    if (group) group.push(item);
                    else groups.set(id, [item]);
                }
                const partLoads: Promise<void>[] = [];
                for (const items of groups.values()) {
                    const assetId = items[0]!.assetId!,
                        model = connectorCatalog.get(assetId);
                    partLoads.push(
                        (model
                            ? addItemGroup(plug.room, items, native, connectorCatalog, model, build, {id: node.name, doorwayId: boundary.doorwayId})
                            : Promise.reject(new SceneAssetLoadError(assetId, 'unavailable'))
                        )
                            .catch(error => {
                                if (!disposed && build.alive) {
                                    build.failed += items.length;
                                    build.issues.push({
                                        roomId: boundary.roomId,
                                        doorwayId: boundary.doorwayId,
                                        neighbor: boundary.neighbor,
                                        reason: 'model',
                                        assetId
                                    });
                                    report({key: 'loadError', detail: {id: node.name, assetId, message: sceneAssetFailureReason(error)}});
                                    reportSceneAssetFailure(loadProgress, plug.room.name + ' · ' + t('mapRoomViewer.boundary' + labelKey), assetId, error);
                                }
                                throw error;
                            })
                            .finally(() => {
                                build.settled += items.length;
                                if (!disposed && build.alive) tally();
                            })
                    );
                }
                if (partLoads.length)
                    build.loads.push(
                        Promise.allSettled(partLoads).then(results => {
                            if (disposed || !build.alive) return;
                            // The parts that loaded stay; the missing ones were reported above, the footprint marks the incomplete junction.
                            if (results.some(result => result.status === 'rejected')) {
                                footprint();
                                return;
                            }
                            // Floor picking uses the actual upward mesh triangles, never a bridge inferred from the opening size.
                            if (boundary.neighbor && boundary.geometryOwner && !mapConnectorFloorAvailable(native, boundary)) {
                                build.issues.push({roomId: boundary.roomId, doorwayId: boundary.doorwayId, neighbor: boundary.neighbor, reason: 'surface'});
                            }
                            floorBoundsByRoom.delete(plug.room.id);
                        })
                    );
            }
            keepOuts.set([...builds.values()].flatMap(build => build.plugs));
            keepOutObstacles = [];
            keepOutRooms.clear();
            keepOutModels.clear();
            content.updateMatrixWorld(true);
            for (const value of rooms) {
                const roomRoot = roomNodes.get(value.id),
                    design = roomRoot && liveDesign(value);
                if (!design) continue;
                for (const piece of design.parts) {
                    const collider = blankRoomPieceCollider(piece);
                    if (!collider) continue;
                    // The design is in the game's frame; the room root's is X-mirrored.
                    const {min, max} = collider.box,
                        key = value.id + '\u0000' + piece.id;
                    keepOutObstacles.push({
                        key,
                        box: new THREE.Box3(new THREE.Vector3(-max[0], min[1], min[2]), new THREE.Vector3(-min[0], max[1], max[2])).applyMatrix4(
                            roomRoot.matrixWorld
                        )
                    });
                    keepOutRooms.set(key, value.id);
                }
            }
            testKeepOuts();
            applyHover();
            setSelected(nextSelected);
            applyMarks();
            applyLink();
            const issues = () => [...builds.values()].flatMap(build => build.issues);
            sceneConnectorIssues = issues();
            invalidate();
            // 留下来的房间可能还有上一轮没装完的加载，一起等。
            await Promise.all([...builds.values()].flatMap(build => build.loads));
            await shadersReady(renderer);
            if (disposed || revision !== syncRevision) return;
            sceneConnectorIssues = issues();
            for (const model of project.placedModels ?? []) {
                const node = entityNodes.get(model.id);
                if (!node || !model.roomId) continue;
                const obstacle = {key: 'model\u0000' + model.id, box: new THREE.Box3().setFromObject(node)};
                keepOutObstacles.push(obstacle);
                keepOutRooms.set(obstacle.key, model.roomId);
                keepOutModels.set(node, obstacle);
            }
            testKeepOuts();
            setSelected(nextSelected);
            applyMarks();
            applyLink();
            tally();
            report({key: 'ready', loading: 0, total: renderStats.total, failed: renderStats.failed, guide: 'bounding'});
            invalidate();
        } finally {
            await Promise.allSettled([...fresh.values()].flatMap(build => build.loads));
            releaseAssets();
            performance.measure('map.sceneBuild', {start: buildStart});
            if (revision === syncRevision) {
                sceneBuilding = false;
                invalidate();
            }
        }
    }
    function select(id: string | null): void {
        setSelected(id);
    }
    function setTool(next: string): void {
        if (next !== 'select' && next !== 'translate' && next !== 'rotate' && next !== 'scale') return;
        tool = next;
        applyTransformMode();
        invalidate();
    }
    function setSnap(value: unknown): void {
        const next = Number(value) > 0 ? Number(value) : null;
        transform.setTranslationSnap(next);
        transform.setRotationSnap(next ? Math.PI / 12 : null);
        transform.setScaleSnap(next ? 0.1 : null);
    }
    function dispose() {
        if (disposed) return;
        disposed = true;
        frameListeners.clear();
        loadProgress?.cancel();
        batchController?.abort();
        ++syncRevision;
        if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
        cameraMove = null;
        stopWatchingContextLoss();
        stopWatchingProgress?.();

        groundMarker.geometry.dispose();
        groundMarker.material.dispose();
        finishScanResize(false);
        loop.dispose();
        unbindPreferences();
        if (hoverTimer !== undefined) clearTimeout(hoverTimer);
        hoverTimer = undefined;
        hoverPointer = null;
        resizeObserver?.disconnect();
        cameraInput.dispose();
        releaseHelp();
        transform.dispose();
        finishSurfaceDrag(false);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown, true);
        renderer.domElement.removeEventListener('pointermove', onPointerMove, true);
        renderer.domElement.removeEventListener('pointerup', onPointerUp, true);
        renderer.domElement.removeEventListener('pointermove', onHoverMove);
        renderer.domElement.removeEventListener('pointerleave', onHoverLeave);
        placeholderTip.remove();
        renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
        renderer.domElement.removeEventListener('contextmenu', onContextMenu);
        renderer.domElement.removeEventListener('lostpointercapture', onLostPointerCapture);
        window.removeEventListener('blur', onWindowBlur);
        for (const task of queuedLoads.splice(0)) task.reject(Error('Map view disposed'));
        clearContent();
        keepOuts.dispose();
        imageTextures?.dispose();
        imageTextures = null;
        sceneImages = null;
        selectionHelper.geometry.dispose();
        (selectionHelper.material as THREE.Material).dispose();
        placementFootprint.geometry.dispose();
        placementFootprint.material.dispose();
        grid.geometry.dispose();
        (grid.material as THREE.Material).dispose();
        for (const outline of hoverOutlines.values()) scene.remove(outline);
        scene.remove(linkBox);
        linkFill.geometry.dispose();
        linkFill.material.dispose();
        for (const edge of linkEdges) edge.material.dispose();
        hoverOutlines.clear();
        hoverOutlineGeometry.dispose();
        hoverMaterials.primary.dispose();
        hoverMaterials.neighbor.dispose();
        Promise.allSettled([...templates.values()]).then(results => {
            for (const result of results) if (result.status === 'fulfilled') disposeShared(result.value);
        });
        // renderer.dispose() 不释放 WebGL context：每个视图各建一个 context，若不主动丢弃，该 context
        // 里的 texture/framebuffer 永远不会被删除，反复新建视图会持续累积（实测每轮 +226 texture / +3 framebuffer）。
        loader.dispose();
        glow.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        renderer.domElement.remove();
        crosshair.remove();
        scanDragFeedback.remove();
    }

    const api: MapView = {
        sync,
        select,
        setEditingObject,
        setHover,
        highlight,
        frame,
        frameBounds,
        frameBoxes,
        framePlacement,
        focus,
        top,
        enterRoom,
        setTool,
        setSnap,
        handleInput,
        dispose,
        getStatus: () => status,
        requestRender: invalidate,
        onFrame(listener) {
            frameListeners.add(listener);
            return () => void frameListeners.delete(listener);
        },
        setEnvironment,
        async capture() {
            assertWebGLLive(renderer);
            // Drawing off screen takes its own shaders: they compile in the background before the picture is taken.
            const target = new THREE.WebGLRenderTarget(1, 1);
            withWorkCaptureTarget(renderer, target, () => renderer.compile(scene, camera));
            target.dispose();
            await shadersReady(renderer);
            if (disposed) return null;
            return captureWorkShot({...api.shot(), subject: api.boundsOf(null) ?? new THREE.Box3(), direction: orbitDirection(Math.PI / 4, 1.05)});
        },
        shot() {
            assertWebGLLive(renderer);
            scene.updateMatrixWorld(true);
            return {
                renderer,
                scene,
                camera,
                hide: [grid, selectionHelper, placementFootprint, transform.getHelper(), linkBox, ...hoverOutlines.values(), ...keepOuts.objects()],
                ...(modelGlowVisible() ? {render: glow.capture} : {})
            };
        },
        boundsOf(target) {
            scene.updateMatrixWorld(true);
            if (target) return mapViewFocusBounds(sceneProject, target, entityNodes, roomNodes);
            const box = new THREE.Box3().setFromObject(content, true);
            return box.isEmpty() ? null : box;
        },
        livePose(id) {
            const node = entityNodes.get(id),
                roomId = node?.userData.mapEntity?.roomId as string | undefined;
            if (!node) return null;
            return {position: toGameFrame.point(node.position.toArray(), centerOf(roomId)), yaw: toGameFrame.yaw(node.rotation.y)};
        },
        floorAt(clientX, clientY) {
            if (disposed) return {kind: 'missing', reason: 'no-ground'};
            return groundAt(pointerHits({clientX, clientY}));
        },
        setCameraPose(position, target) {
            cameraMove = null;
            if (position.length !== 3 || target.length !== 3 || ![...position, ...target].every(Number.isFinite))
                throw new Error('Camera position and target must be finite world vectors');
            const eye = new THREE.Vector3().fromArray(position),
                look = new THREE.Vector3().fromArray(target);
            if (eye.distanceToSquared(look) < 1e-10) throw new Error('Camera target must differ from its position');
            camera.up.set(0, 1, 0);
            camera.position.copy(eye);
            ensureNavigationClipping();
            camera.lookAt(look);
            cameraInput.target.copy(look);
            cameraInput.update();
            syncLookFromCamera();
            invalidate();
        },
        getConnectorIssues: () => sceneConnectorIssues,
        teleport,
        currentRoomId() {
            // 只在作者请求放置时查询渲染场景；不把包围盒判断当成游戏运行期房间定位符。
            const bounds = new THREE.Box3(),
                position = camera.position;
            let roomId: string | null = null,
                distance = Infinity;
            for (const [id, root] of roomNodes) {
                bounds.setFromObject(root);
                if (!bounds.containsPoint(position)) continue;
                const candidate = root.position.distanceToSquared(position);
                if (candidate < distance) {
                    roomId = id;
                    distance = candidate;
                }
            }
            return roomId;
        },
        setExtractionRadius(radius) {
            if (!extractionRing || radius === undefined) return;
            const geometry = extractionRingGeometry(radius, extractionRing.build);
            extractionRing.disc.geometry.dispose();
            extractionRing.rim.geometry.dispose();
            extractionRing.disc.geometry = geometry.disc;
            extractionRing.rim.geometry = geometry.rim;
            invalidate();
        },
        setMarked(ids) {
            markedIds = ids;
            applyMarks();
        },
        setScanRadiusPreview(scanId, ratio) {
            const shape = entityNodes.get(scanId)?.userData.scanShape as {line: THREE.Object3D; fill: THREE.Object3D} | undefined;
            if (!shape) return;
            const scale = ratio ?? 1;
            shape.line.scale.set(scale, 1, scale);
            shape.fill.scale.set(scale, scale, 1);
            invalidate();
        },
        setPlacement(active) {
            placing = !readOnly && active;
            for (const node of itemNodes.values()) if (node.userData.mapEntity?.surface === 'ceiling') node.visible = !placing;
            for (const mesh of pickables) if (mesh.userData.mapBatchEntities?.[0]?.surface === 'ceiling') mesh.visible = !placing;
            if (!placing) groundMarker.visible = false;
            if (!placing && placementPreview) {
                placementPreview.node.position.copy(placementPreview.start);
                placementPreview = null;
            }
            renderer.domElement.style.cursor = placing ? 'crosshair' : '';
            applyTransformMode();
            invalidate();
            if (placing && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
        },
        get stats() {
            return {...renderStats};
        },
        renderer,
        camera,
        scene,
        transform,
        ready
    };
    invalidate();
    return api;
}
