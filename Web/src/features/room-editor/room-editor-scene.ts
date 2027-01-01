import * as THREE from 'three';
import type {WorkShot} from '../../shared/render/work-capture.ts';
import {tokenColor} from '../../shared/visual/token-color.ts';
import {roomDesignBounds, type RoomGeometryBounds} from './room-design-bounds.ts';
import {createTransformGizmo} from '../../shared/render/transform-gizmo.ts';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import {modelLoader} from '../../shared/render/model-loader.ts';
import {SceneAssetLoadError, reportSceneAssetFailure, type SceneLoadProgress} from '../../shared/render/load-progress.ts';
import {loadLowModelCatalog} from '../../shared/render/low-model-catalog.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {roomTransformToGltf} from '../../forge/room/room-library-sources.ts';
import {viewPlacement as placeInView, type ViewPlacementKind} from '../../shared/render/view-placement.ts';
import {mirrorPoint} from '../../forge/map/room-pose.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import {roomGroupLocals} from '../../forge/room/room-group-move.ts';
import {gltfMatrixToRoom} from '../../forge/room/room-part-transform.ts';
import {validateResourceTransform} from '../../forge/resource-schema.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {bakeRoomEnvironment, configureRenderer, createWebGLRenderer} from '../../shared/render/webgl-support.ts';
import {watchWebGLContext} from '../../shared/render/webgl-error.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import {RoomGeometryBatches, canBatchRoomSource, roomBatchHitId, roomNodeVisible} from './room-editor-batches.ts';
import {mainThreadBudget} from '../../forge/lib/main-thread-budget.ts';
import type {RoomBoundary} from '../../forge/room/room-boundaries.ts';
import {createRoomBoundaryObject, disposeRoomBoundaryObject, loadRoomBoundaryGeometry, roomBoundaryParts} from '../../shared/render/room-boundary-mesh.ts';
import {KeepOutLayer, type KeepOutObstacle} from '../../shared/render/connector-keepout-view.ts';
import {ViewportCamera} from '../../shared/render/viewport-camera.ts';
import {bindPreviewPreferences, createPreviewLoop} from '../../shared/render/preview-loop.ts';
import type {Hit, Point} from '../../shared/ui/viewport-input/actions.ts';
import type {ModelPartAppearance} from '../../forge/composed-model.ts';
import {paintModelPart} from '../../shared/render/model-part-appearance.ts';
import {createHoverHighlight} from '../../shared/render/hover-highlight.ts';
import {createModelGlowRenderer, modelLookGlows} from '../../shared/render/model-glow.ts';
import {createRoomMarkerGhosts, type RoomMarkerGhost} from './room-marker-ghosts.ts';
import {
    authoringMarkerEdgeMaterial,
    authoringMarkerKinds,
    authoringMarkerMaterial,
    authoringMarkerOutline,
    markAuthoringOverlay
} from '../../shared/render/authoring-marker.ts';
import {jsonEqual} from '../../forge/json.ts';

export type RoomSceneMode = 'select' | 'translate' | 'grab' | 'rotate' | 'scale';
export type RoomSceneSpace = 'local' | 'world';
export type RoomSceneView = 'perspective' | 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';
/** 六个正交方向：相机坐在这个方向上朝房间看。 */
const ROOM_ORTHO_VIEWS = ['top', 'bottom', 'front', 'back', 'left', 'right'] as const;
type RoomOrthoView = (typeof ROOM_ORTHO_VIEWS)[number];
/** Same player-eye reference as the map preview; free flight does not simulate collision. */
export const ROOM_EYE_HEIGHT = 1.6;
export interface RoomSceneGrab {
    id: string;
    original: ResourceTransform;
    world: THREE.Matrix4;
    distance: number;
}
export interface RoomScenePart {
    id: string;
    parent: string | null;
    assetId: string;
    label: string;
    local: ResourceTransform;
    /** Source residual in glTF coordinates, never an already composed world matrix. */
    geometryTransform: number[] | null;
    available: boolean;
    preview?: boolean;
    /** Further available meshes the part is drawn with, besides `assetId` (a vanilla prefab with several renderers). Each follows the part,
     *  batches with every other use of its model and stands for the part: a hit selects the part, the part's hover lights them all. */
    extraMeshes?: readonly {assetId: string; geometryTransform: number[] | null}[];
    /** Shown and selectable, never moved, scaled or grabbed (a package model that was not imported). */
    fixed?: boolean;
    appearance?: ModelPartAppearance;
    /** A module the game builds but the model library has no visual mesh for: drawn as its measured extent. */
    measured?: RoomMeasuredShape;
    /** The only side a one-sided part is drawn from, a unit axis in its own Unity frame. */
    front?: readonly [number, number, number];
}
/** Measured extent in the part's own Unity local frame (metres). A `plane` faces local +Z, like the native floor module's walkable side. */
export interface RoomMeasuredShape {
    form: 'plane' | 'box';
    size: [number, number, number];
    center: [number, number, number];
    surface: 'floor' | 'metal' | 'lamp' | 'interiorDoor' | 'pick' | 'ghost' | 'airWall' | 'playerWall';
}
export interface RoomSceneModel {
    id: string;
    assetId: string;
    name: string;
    lowId: string;
    file?: string;
    revision: string;
    available: boolean;
}
async function roomBoundaryModels(models: readonly RoomSceneModel[], progress?: SceneLoadProgress): Promise<Map<string, RoomSceneModel>> {
    const catalog = await loadLowModelCatalog(undefined, progress);
    return new Map(
        [
            ...catalog
                .filter(model => model.assetId && model.level === 'low')
                .map(model => ({
                    ...model,
                    assetId: model.assetId!,
                    lowId: model.id
                })),
            ...models
        ].map(model => [model.assetId, model])
    );
}
const roomModelUrl = (model: RoomSceneModel) => '/' + (model.file ?? modelFile(model.lowId)).replace(/^\//, '') + '?v=' + model.revision;
export interface RoomSceneStatus {
    parts: number;
    loaded: number;
    loading: number;
    failed: number;
    unavailable: number;
    sources: number;
}
/** 空白房间的辅助：可走格（文档坐标、格中心与顶面高度，`area` 是区域序号，决定颜色）和四个出口位（`used` 是已经开了门）。 */
export interface RoomBlankGuides {
    cells: readonly {x: number; y: number; z: number; area: number}[];
    exits: readonly {position: readonly number[]; outward: readonly number[]; used: boolean}[];
}
/** Translation snap: `translate` horizontally, `vertical` (when given) along Y; `rotate` in degrees. */
export interface RoomSceneSnap {
    translate: number;
    rotate: number;
    scale: number;
    vertical?: number;
}
export interface RoomViewPlacement {
    point: [number, number, number];
    kind: ViewPlacementKind;
}
export interface RoomSceneHandle {
    readonly root: THREE.Group;
    /** 屏幕上的那台相机：飞行与环绕用透视，顶/前/侧用正交。 */
    readonly camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    readonly cameraControl: ViewportCamera;
    refresh(parts: readonly RoomScenePart[], models: readonly RoomSceneModel[], retryFailed?: boolean): Promise<void>;
    hitTest(point: Point): Hit;
    select(id: string | null): void;
    selected(): string | null;
    /** The other members of a multi-selection get an outline of their own; the one passed to `select` is the one the gizmo moves. */
    setSelected(ids: readonly string[]): void;
    /** The document parts a multi-selection may move together: with two or more of them selected, one handle drives them all. */
    setGroupable(ids: ReadonlySet<string>): void;
    setMode(mode: RoomSceneMode): void;
    setSpace(space: RoomSceneSpace): void;
    setSnap(snap: RoomSceneSnap): void;
    setEditable(editable: boolean): void;
    setHidden(ids: ReadonlySet<string>): void;
    setLocked(ids: ReadonlySet<string>): void;
    beginTransform(x: number, y: number): boolean;
    moveTransform(x: number, y: number): void;
    endTransform(commit?: boolean): void;
    applyLocal(id: string, local: ResourceTransform): void;
    setView(view: RoomSceneView): void;
    /** 取景一个零件、一组零件，或不给就是整间房。 */
    frame(target?: string | readonly string[] | null): void;
    /** 结构树悬停递进来的零件：null 或空表收起；pulse 让它们闪烁（组别悬停用）。 */
    hover(ids: readonly string[] | null, pulse?: boolean): void;
    goTo(foot: readonly number[], direction?: readonly number[]): void;
    beginGrab(id: string): RoomSceneGrab | null;
    /** Placement is in document coordinates. A held part keeps its original scale and parent. */
    placement(snap: number, surface: boolean, grab?: RoomSceneGrab): ResourceTransform | null;
    /** 放置中：指针下的落点（文档坐标），贴到零件表面（`surface`）或 y=0 地面，水平与竖直各按步长吸附；射线落空时 null。 */
    placementAt(point: Point, step: {horizontal: number; vertical: number}, surface: boolean): [number, number, number] | null;
    /** 新加模型的落点（文档坐标）：视图中心对准的房间地面，否则房间几何底部中心，再否则原点。 */
    dropTarget(): [number, number, number];
    /** 一件装饰模型（全部零件）在文档坐标的包围盒；零件还没加载完是 null。`standing`：按这个摆法算，不按画面上的。 */
    decorationBounds(id: string, standing?: ResourceTransform): {min: [number, number, number]; max: [number, number, number]} | null;
    frameDecoration(id: string): void;
    /** 「移到这里」的落点（文档坐标）和它是怎么找到的：地面、视线击中的表面，或相机前方固定距离。exclude 是要移动的零件，不当落点也不挡视线。 */
    viewPlacement(exclude: readonly string[]): RoomViewPlacement;
    /** 一批场景零件（原版零件或装饰的零件 id）在文档坐标的包围盒；还没加载完是 null。 */
    partBounds(ids: readonly string[]): {min: [number, number, number]; max: [number, number, number]} | null;
    /** 文档坐标里的这个点从相机看过去是否被零件挡住（剖切掉的部分不算）。 */
    occluded(position: readonly number[]): boolean;
    /** 放置中跟着指针走的幽灵框（文档坐标的包围盒）；null 收起。 */
    setGhost(box: {min: readonly number[]; max: readonly number[]} | null): void;
    /** 摆放位的半透明实物预览（文档坐标）；空表收起。 */
    setMarkerGhosts(ghosts: readonly RoomMarkerGhost[]): void;
    /** 摆放位幽灵的高度（米），没有幽灵是 0：图钉浮在它上方。 */
    markerGhostTop(id: string): number;
    /** 空白房间的可走格与出口位；null 收起。 */
    setBlankGuides(guides: RoomBlankGuides | null): void;
    /** 剖切：藏起高于 height 米的几何，null 恢复整间房。 */
    setSection(height: number | null): void;
    /** 设计边界虚线框；null 收起。 */
    setDesignBounds(size: readonly number[] | null, centre?: readonly [number, number]): void;
    /** Lines from each hanging part's origin to its host's origin (the part and the part it hangs on); empty clears them. */
    setLinks(links: readonly {from: string; to: string}[]): void;
    /** 游戏在每个外部连接口补出的墙、门、通道与台阶预览。 */
    setBoundaries(boundaries: readonly RoomBoundary[], models: readonly RoomSceneModel[], names?: ReadonlyMap<string, string>): void;
    render(): void;
    canvas(): HTMLCanvasElement;
    stats(): RoomSceneStatus;
    /** Nothing is still being read or built: what the scene shows is the room it was last given. */
    settled(): boolean;
    /** What a picture of the room is drawn from: the scene without its editing helpers, cut where the author's section cuts it, else at
     *  `section` metres, else not at all. */
    stage(section?: number | null): Omit<WorkShot, 'subject' | 'direction'>;
    dispose(): void;
    /** 房间卡片的预览图（U-STORAGE-UI）：等在加载的零件落定，从斜上方框住整间房；作者开着剖切就按它剖，
     *  否则按 `section`（米）剖掉屋顶，null 不剖。不带网格、选中框、设计边界、把手和幽灵摆放。空房间是 null。 */
    capture(section: number | null): Promise<Blob | null>;
}
export interface RoomSceneCallbacks {
    loadProgress?: SceneLoadProgress;
    onDesignBounds?(bounds: RoomGeometryBounds): void;
    onCommit(id: string, local: ResourceTransform): boolean;
    /** One group drag: every moved part's new local transform, or null when the move cannot be written as local transforms. */
    onCommitMany?(entries: readonly {id: string; local: ResourceTransform}[] | null): boolean;
    /** 手柄拖动中，被拖对象的当下变换（组拖动时是每个成员的）；拖动结束传 null。右栏的数字据此实时跟随。 */
    onLive?(entries: readonly {id: string; local: ResourceTransform}[] | null): void;
    onStatus?(status: RoomSceneStatus): void;
    onCameraChange?(): void;
    onDragChange?(dragging: boolean): void;
    onContextLost?(): void;
    /** 视口指针悬停命中的零件变了；页面据此点亮结构树里对应的行。 */
    onHover?(id: string | null): void;
}
/** 悬停高亮是站内选中强调色 --amber 的弱化版。3D 舞台底色固定为深色，所以取深色主题的强调色常量，不跟随页面明暗主题。 */
/** 正交视图的相机从哪一侧看。视图按房间文件（游戏）的坐标命名，而场景把文件的 X 取反显示，
 *  所以「右」（从文件 +X 看）在场景里是 -X。 */
const ORTHO_AXIS: Record<RoomOrthoView, THREE.Vector3> = {
    top: new THREE.Vector3(0, 1, 0),
    bottom: new THREE.Vector3(0, -1, 0),
    front: new THREE.Vector3(0, 0, 1),
    back: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(-1, 0, 0),
    left: new THREE.Vector3(1, 0, 0)
};
const ROOM_HOVER_ACCENT = '#F2A93B';
/** 组别悬停的闪烁：强度在 [ROOM_PULSE_FLOOR,1] 之间按余弦往返，一个来回 ROOM_PULSE_MS 毫秒。 */
const ROOM_PULSE_MS = 900,
    ROOM_PULSE_FLOOR = 0.2,
    ROOM_EXTRA_SELECTION_BOXES = 48;
const ROOM_GUIDE_EXIT_USED = 0xf2a93b,
    ROOM_GUIDE_EXIT_FREE = 0x8a99a3;
/** 选中态压过悬停态：只有清白的、已加载的部件才接受悬停高亮，选中对象和未加载对象都不上色。 */
function roomHoverPaintIds(wanted: Iterable<string>, selectedId: string | null, paintable: (id: string) => boolean): Set<string> {
    const result = new Set<string>();
    for (const id of wanted) if (id !== selectedId && paintable(id)) result.add(id);
    return result;
}
function roomSceneTransform(value: ResourceTransform): ResourceTransform {
    validateResourceTransform(value);
    return structuredClone(value);
}
function roomSceneMatrix(value: ResourceTransform): THREE.Matrix4 {
    const local = roomSceneTransform(value);
    return new THREE.Matrix4().compose(new THREE.Vector3(...local.position), new THREE.Quaternion(...local.rotation), new THREE.Vector3(...local.scale));
}
function roomSceneTransformEquals(a: ResourceTransform, b: ResourceTransform): boolean {
    const left = roomSceneMatrix(a).elements,
        right = roomSceneMatrix(b).elements;
    return left.every((value, index) => Math.abs(value - right[index]) <= 1e-6);
}
function decomposeRoomTransform(matrix: THREE.Matrix4): ResourceTransform | null {
    const position = new THREE.Vector3(),
        rotation = new THREE.Quaternion(),
        scale = new THREE.Vector3();
    matrix.decompose(position, rotation, scale);
    const result = {position: position.toArray(), rotation: rotation.toArray(), scale: scale.toArray()};
    try {
        validateResourceTransform(result);
    } catch {
        return null;
    }
    const rebuilt = roomSceneMatrix(result);
    return matrix.elements.every((value, index) => Math.abs(value - rebuilt.elements[index]) <= 1e-5 * Math.max(1, Math.abs(value))) ? result : null;
}
/** Carrying changes world position/orientation, then resolves through the actual parent once.
 * Reject shear that cannot be represented by the document's local TRS instead of corrupting it. */
function roomGrabLocal(originalWorld: THREE.Matrix4, parentWorld: THREE.Matrix4, point: THREE.Vector3, normal?: THREE.Vector3): ResourceTransform | null {
    const turn = normal
        ? new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3().setFromMatrixColumn(originalWorld, 1).normalize(), normal)
        : new THREE.Quaternion();
    const world = originalWorld.clone().setPosition(0, 0, 0).premultiply(new THREE.Matrix4().makeRotationFromQuaternion(turn)).setPosition(point);
    const local = decomposeRoomTransform(parentWorld.clone().invert().multiply(world));
    return local ? roomTransformToGltf(local) : null;
}
/** A scene part as the scene keeps it: a part's further meshes are child parts of their own, `owner` naming the part they stand for. */
type ScenePart = RoomScenePart & {owner?: string};
function expandRoomMeshes(parts: readonly RoomScenePart[]): ScenePart[] {
    const identity: ResourceTransform = {position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]};
    return parts.flatMap(part => {
        if (!part.extraMeshes?.length) return [part];
        const {extraMeshes, ...own} = part;
        return [
            own,
            ...extraMeshes.map(
                (mesh, index): ScenePart => ({
                    id: part.id + '\u0000' + (index + 1),
                    parent: part.id,
                    owner: part.id,
                    label: part.label,
                    local: identity,
                    assetId: mesh.assetId,
                    geometryTransform: mesh.geometryTransform,
                    available: true,
                    ...(part.preview ? {preview: true} : {}),
                    ...(part.appearance ? {appearance: part.appearance} : {})
                })
            )
        ];
    });
}
/** Canonical Unity local TRS is reflected once at the rendering boundary.
 * glTF source residuals remain below those author nodes and never become editable TRS. */
async function updateRoomHierarchy(root: THREE.Group, nodes: Map<string, THREE.Group>, parts: readonly RoomScenePart[], signal?: AbortSignal): Promise<void> {
    const budget = mainThreadBudget(signal);
    const ids = new Set(parts.map(part => part.id));
    if (ids.size !== parts.length) throw Error('Duplicate room part identity');
    const byId = new Map(parts.map(part => [part.id, part])),
        checked = new Set<string>();
    for (const part of parts) {
        const chain = new Set<string>();
        let cursor: string | null = part.id;
        while (cursor && !checked.has(cursor)) {
            if (chain.has(cursor) || !byId.has(cursor)) throw Error('Invalid room parent hierarchy');
            chain.add(cursor);
            cursor = byId.get(cursor)!.parent;
        }
        for (const id of chain) checked.add(id);
        validateResourceTransform(part.local);
        if (part.geometryTransform && (part.geometryTransform.length !== 16 || !part.geometryTransform.every(Number.isFinite)))
            throw Error('Invalid room source residual');
        if (budget.exhausted()) await budget.yield();
    }
    for (const [id, node] of nodes)
        if (!ids.has(id)) {
            node.removeFromParent();
            nodes.delete(id);
        }
    for (const part of parts) {
        if (!nodes.has(part.id)) {
            const node = new THREE.Group();
            node.name = part.label;
            node.matrixAutoUpdate = false;
            node.userData.roomPartId = part.id;
            node.userData.roomLoadState = 'loading';
            nodes.set(part.id, node);
        }
        if (budget.exhausted()) await budget.yield();
    }
    for (const part of parts) {
        const node = nodes.get(part.id)!,
            parent = part.parent ? nodes.get(part.parent)! : root;
        if (node.parent !== parent) parent.add(node);
        const local = roomTransformToGltf(part.local);
        node.position.set(...local.position);
        node.quaternion.set(...local.rotation);
        node.scale.set(...local.scale);
        node.updateMatrix();
        const holder = node.children.find(child => child.userData.roomGeometryHolder);
        if (holder) {
            holder.matrix.fromArray(part.geometryTransform ?? new THREE.Matrix4().elements);
            holder.matrixAutoUpdate = false;
        }
        if (budget.exhausted()) await budget.yield();
    }
    root.updateMatrixWorld(true);
}
/** Source materials stay double-sided for parts the game draws from both sides; a one-sided part's batch draws front faces solid and back
 *  faces faint (RoomGeometryBatches), so the author sees which side the game leaves invisible without losing the part from outside views. */
function showBothSides(root: THREE.Object3D): void {
    root.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.side = THREE.DoubleSide;
    });
}
function disposeSource(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>(),
        materials = new Set<THREE.Material>(),
        textures = new Set<THREE.Texture>(),
        skeletons = new Set<THREE.Skeleton>();
    root.traverse(object => {
        const mesh = object as THREE.Mesh & {skeleton?: THREE.Skeleton};
        if (mesh.geometry) geometries.add(mesh.geometry);
        if (mesh.skeleton) skeletons.add(mesh.skeleton);
        for (const material of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) {
            materials.add(material);
            for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
        }
    });
    for (const value of skeletons) value.dispose();
    for (const value of geometries) value.dispose();
    for (const value of materials) value.dispose();
    for (const value of textures) value.dispose();
}
function removeGeometry(node: THREE.Group): void {
    for (const child of [...node.children])
        if (child.userData.roomGeometryHolder) {
            disposeGeometryHolder(child);
        }
    delete node.userData.roomSourceKey;
}
function disposeGeometryHolder(holder: THREE.Object3D): void {
    const release = holder.userData.roomModelLookRelease;
    if (typeof release === 'function') release();
    // SkeletonUtils shares geometry/materials; only cloned skeletons and preview materials are owned here.
    holder.traverse(object => {
        const mesh = object as THREE.SkinnedMesh;
        mesh.skeleton?.dispose();
        if (object.userData.roomPreviewMaterial)
            for (const material of Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) material.dispose();
    });
    holder.removeFromParent();
}
/** Measured modules share one material per surface and one geometry per extent; the scene owns both. */
function measuredGeometry() {
    const geometries = new Map<string, THREE.BufferGeometry>();
    const materials: Record<RoomMeasuredShape['surface'], THREE.MeshStandardMaterial> = {
        floor: new THREE.MeshStandardMaterial({color: 0x6b737b, roughness: 0.95, side: THREE.DoubleSide}),
        metal: new THREE.MeshStandardMaterial({color: 0x7d8a96, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide}),
        lamp: new THREE.MeshStandardMaterial({color: 0xffe2a8, emissive: 0xffc66b, emissiveIntensity: 1.2, roughness: 0.4}),
        // The game draws an interior door only once it is built; here it shows through the walls around it.
        interiorDoor: new THREE.MeshStandardMaterial({
            color: 0x4fc3d9,
            emissive: 0x4fc3d9,
            emissiveIntensity: 0.25,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide,
            depthWrite: false,
            depthTest: false
        }),
        // A pick volume draws nothing: the connector's own plug or cap model is drawn as a room boundary, this box only catches the pointer.
        pick: new THREE.MeshStandardMaterial({transparent: true, opacity: 0, depthWrite: false, colorWrite: false}),
        ghost: authoringMarkerMaterial('ghost'),
        airWall: authoringMarkerMaterial('airWall'),
        playerWall: authoringMarkerMaterial('playerWall')
    };
    const outlineMaterials = new Map(authoringMarkerKinds.map(kind => [kind, authoringMarkerEdgeMaterial(kind)]));
    const soundOutline = new THREE.LineBasicMaterial({color: 0xb48cff, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false});
    const outlines = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    const bar = (width: number, height: number) => {
        const name = 'bar:' + width + ',' + height;
        let geometry = geometries.get(name);
        if (!geometry) {
            geometry = new THREE.BoxGeometry(width, height, 0.4);
            geometries.set(name, geometry);
        }
        return geometry;
    };
    const key = (shape: RoomMeasuredShape) => shape.form + ':' + shape.size.join(',');
    return {
        key: (shape: RoomMeasuredShape) => 'measured:' + key(shape) + ':' + shape.center.join(',') + ':' + shape.surface,
        holder(id: string, shape: RoomMeasuredShape): THREE.Group {
            let geometry = geometries.get(key(shape));
            if (!geometry) {
                geometry = shape.form === 'plane' ? new THREE.PlaneGeometry(shape.size[0], shape.size[1]) : new THREE.BoxGeometry(...shape.size);
                geometries.set(key(shape), geometry);
            }
            const holder = new THREE.Group();
            holder.name = 'Measured geometry';
            holder.userData.roomGeometryHolder = true;
            holder.matrixAutoUpdate = false;
            // The node is already in the reflected display frame; a local Unity offset reflects its X once.
            const door = shape.surface === 'interiorDoor';
            const mesh = new THREE.Mesh(geometry, materials[door ? 'pick' : shape.surface]);
            mesh.position.set(-shape.center[0], shape.center[1], shape.center[2]);
            mesh.userData.roomPartId = id;
            holder.add(mesh);
            if (door) {
                // The box only catches the pointer: what shows is the frame, two jambs and a head.
                const [width, height] = shape.size;
                for (const [x, y, w, h] of [
                    [-width / 2, 0, 0.3, height],
                    [width / 2, 0, 0.3, height],
                    [0, height / 2 - 0.15, width, 0.3]
                ] as const) {
                    const part = markAuthoringOverlay(new THREE.Mesh(bar(w, h), materials.interiorDoor));
                    part.position.set(mesh.position.x + x, mesh.position.y + y, mesh.position.z);
                    part.userData.roomPartId = id;
                    part.renderOrder = 2;
                    holder.add(part);
                }
                markAuthoringOverlay(mesh);
            }
            // What the game draws nothing for (effects, decals, air walls) is a translucent body with an outline, one authoring layer shared with the map view.
            const kind = shape.surface;
            if (kind === 'ghost' || kind === 'airWall' || kind === 'playerWall') {
                markAuthoringOverlay(mesh);
                let edges = outlines.get(geometry);
                if (!edges) {
                    edges = new THREE.EdgesGeometry(geometry);
                    outlines.set(geometry, edges);
                }
                const outline = authoringMarkerOutline(edges, outlineMaterials.get(kind)!);
                outline.position.copy(mesh.position);
                outline.userData.roomPartId = id;
                holder.add(outline);
            }
            return holder;
        },
        dispose() {
            for (const geometry of [...geometries.values(), ...outlines.values()]) geometry.dispose();
            geometries.clear();
            outlines.clear();
            for (const material of [...Object.values(materials), ...outlineMaterials.values(), soundOutline]) material.dispose();
        }
    };
}
/** The ground grid: 2 m cells with the two axis lines, painted per pixel on one plane. Line geometry cannot do this job:
 *  a 200 m line crossing the camera plane is dropped by some rasterizers (the lines across the view vanished and only
 *  the ones along it stayed), and 2 m lines seen at a grazing angle pile up into a moire of horizontal stripes. Here a
 *  line is as wide as one pixel at any distance and fades out once cells shrink below it. Drawn first and never written
 *  to depth, so a floor lying on it covers it instead of z-fighting with it. */
function createGroundGrid(): THREE.Mesh {
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {cell: {value: new THREE.Color(0x29353a)}, axis: {value: new THREE.Color(0x40515a)}},
        vertexShader: 'varying vec2 vGround;void main(){vGround=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec2 vGround;uniform vec3 cell;uniform vec3 axis;
            void main(){
                vec2 c=vGround/2.,w=max(fwidth(c),vec2(1e-5));
                vec2 edge=abs(fract(c-.5)-.5)/w;
                float line=1.-min(min(edge.x,edge.y),1.);
                vec2 axisEdge=abs(c)/w;
                float onAxis=1.-min(min(axisEdge.x,axisEdge.y),1.);
                float fade=(1.-smoothstep(.12,.45,max(w.x,w.y)))*(1.-smoothstep(70.,100.,max(abs(vGround.x),abs(vGround.y))));
                float alpha=max(line,onAxis)*fade;
                if(alpha<.004)discard;
                gl_FragColor=vec4(mix(cell,axis,onAxis),alpha);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`
    });
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), material);
    grid.renderOrder = -1;
    grid.frustumCulled = false;
    return grid;
}
export function createRoomScene(container: HTMLElement, callbacks: RoomSceneCallbacks): RoomSceneHandle {
    const renderer = createWebGLRenderer({antialias: true});
    const canvas = renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
    canvas.tabIndex = 0;
    container.append(canvas);
    const scene = new THREE.Scene();
    scene.matrixAutoUpdate = false;
    scene.background = new THREE.Color(tokenColor('--ui-bg-stage-3d').hex);
    // 原版材质多是深色金属，只有顶光时整片发黑：加一张房间环境贴图给金属反光，换 ACES 曝光，再补一盏反向的冷色补光，体积和层次才分得出来。
    configureRenderer(renderer, {exposure: 1.25});
    // 环境贴图是渲染出来的，上下文丢失后要重新烘一次。
    const bakeEnvironment = () => {
        scene.environment?.dispose();
        scene.environment = bakeRoomEnvironment(renderer);
    };
    bakeEnvironment();
    scene.environmentIntensity = 0.7;
    // A context that comes back gets its environment re-baked and is drawn again; one that stays lost fails like a failed creation.
    const stopWatchingContextLoss = watchWebGLContext(renderer, {
        restored: () => {
            bakeEnvironment();
            render();
        },
        lost: () => callbacks.onContextLost?.()
    });
    scene.add(new THREE.HemisphereLight(0xe1f0f7, 0x6f7880, 2.2));
    const glow = createModelGlowRenderer(renderer, scene);
    let glowVisible = false;
    const light = new THREE.DirectionalLight(0xfff1e0, 2.8);
    light.position.set(6, 10, 5);
    scene.add(light);
    const fill = new THREE.DirectionalLight(0xd6eaff, 1.2);
    fill.position.set(-8, 6, -10);
    scene.add(fill);
    const grid = createGroundGrid();
    scene.add(grid);
    // The start point of an empty room: a ring on the ground and a pole rising from the room origin, shown only while nothing else is in the room.
    const originMaterial = new THREE.MeshBasicMaterial({color: 0xf2a93b, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95});
    const origin = new THREE.Group();
    origin.name = 'Room origin';
    origin.visible = false;
    origin.renderOrder = 3;
    const originRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.65, 48).rotateX(-Math.PI / 2), originMaterial),
        originPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 8).translate(0, 1.2, 0), originMaterial);
    originRing.position.y = 0.03;
    originRing.renderOrder = 3;
    originPole.renderOrder = 3;
    origin.add(originRing, originPole);
    scene.add(origin);
    const root = new THREE.Group();
    root.matrixAutoUpdate = false;
    root.name = 'Room authoring';
    scene.add(root);
    const boundaryRoot = new THREE.Group();
    boundaryRoot.name = 'Room boundaries';
    root.add(boundaryRoot);
    // Doorway keep-outs: retested only for the parts that moved since the last frame ('all' after a refresh).
    const keepOuts = new KeepOutLayer(true),
        keepOutBoxes = new Map<string, THREE.Box3>(),
        ghostWorld = new THREE.Box3();
    scene.add(keepOuts.marks);
    let keepOutDirty: Set<string> | 'all' | null = 'all';
    // Blank-room guides and the placing ghost sit outside `root`: they are never hit, framed or captured as parts.
    const guideRoot = new THREE.Group();
    guideRoot.name = 'Blank room guides';
    guideRoot.visible = false;
    scene.add(guideRoot);
    const guideCellMaterial = new THREE.MeshBasicMaterial({vertexColors: true, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide});
    const guideExitMaterials = {
        used: new THREE.MeshBasicMaterial({color: ROOM_GUIDE_EXIT_USED, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95}),
        free: new THREE.MeshBasicMaterial({color: ROOM_GUIDE_EXIT_FREE, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.8})
    };
    const clearGuides = () => {
        for (const child of [...guideRoot.children]) {
            child.traverse(item => {
                (item as THREE.Mesh).geometry?.dispose();
            });
            child.removeFromParent();
        }
    };
    const ghost = new THREE.Group();
    ghost.name = 'Placing ghost';
    ghost.visible = false;
    scene.add(ghost);
    const ghostBox = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({color: ROOM_HOVER_ACCENT, transparent: true, opacity: 0.22, depthWrite: false})
    );
    const ghostEdges = new THREE.LineSegments(
        new THREE.EdgesGeometry(ghostBox.geometry),
        new THREE.LineBasicMaterial({color: ROOM_HOVER_ACCENT, depthTest: false, transparent: true, opacity: 0.9})
    );
    ghostEdges.renderOrder = 3;
    ghost.add(ghostBox, ghostEdges);
    // The side a one-sided part is drawn from, for the selected part.
    const frontArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 2.4, ROOM_HOVER_ACCENT, 0.8, 0.6);
    frontArrow.name = 'Part front';
    frontArrow.visible = false;
    frontArrow.traverse(item => {
        const mesh = item as THREE.Mesh;
        if (mesh.material) {
            (mesh.material as THREE.Material).depthTest = false;
            mesh.renderOrder = 4;
        }
    });
    scene.add(frontArrow);
    let snapState: RoomSceneSnap = {translate: 0, rotate: 0, scale: 0};
    const perspective = new THREE.PerspectiveCamera(48, 1, 0.05, 4000);
    perspective.position.set(14, 11, 14);
    perspective.lookAt(0, 1, 0);
    const orthographic = new THREE.OrthographicCamera(-10, 10, 10, -10, -4000, 8000);
    let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = perspective,
        orthoSpan = 20,
        view: RoomSceneView = 'perspective',
        sectionHeight: number | null = null;
    // Input has one owner. Public pointer methods avoid competing DOM capture handlers.
    const transform = createTransformGizmo(perspective, undefined, {flipX: true});
    transform.domElement = canvas;
    scene.add(transform.getHelper());
    const cameraControl = new ViewportCamera(perspective, canvas, {
        mode: 'scene',
        input: false,
        onFrame: target => {
            if (target === 'all') frame(null);
            else if (selectedId) frame(selectedId);
        }
    });
    cameraControl.target.set(0, 1, 0);
    cameraControl.minDistance = 0.1;
    cameraControl.maxDistance = 4000;
    cameraControl.speed = 6;
    cameraControl.update();
    // 剖切只在渲染时裁掉高处的几何，文档一个字节都不动。
    renderer.localClippingEnabled = true;
    const sectionPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    const designBounds = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({color: 0x6f97a6, dashSize: 0.5, gapSize: 0.35}));
    designBounds.visible = false;
    designBounds.renderOrder = 2;
    scene.add(designBounds);
    const selectionBounds = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(ROOM_HOVER_ACCENT));
    selectionBounds.visible = false;
    // What is selected may stand inside the walls around it: its box shows through them.
    Object.assign(selectionBounds.material, {transparent: true, depthTest: false});
    selectionBounds.renderOrder = 3;
    scene.add(selectionBounds);
    // The rest of a multi-selection: one thin box each (a single box around them all past ROOM_EXTRA_SELECTION_BOXES).
    const extraBounds = new THREE.Group();
    extraBounds.visible = false;
    scene.add(extraBounds);
    let extraIds: readonly string[] = [];
    const nodes = new Map<string, THREE.Group>(),
        parts = new Map<string, ScenePart>(),
        measured = measuredGeometry();
    // The further meshes of each part that has some (expandRoomMeshes), and the part a hit on any scene id stands for.
    const meshesOf = new Map<string, string[]>(),
        ownerOf = (id: string) => parts.get(id)?.owner ?? id;
    type Source = {
        key: string;
        model: RoomSceneModel;
        controller: AbortController;
        bounds: THREE.Box3;
        attachment: number;
        state: 'queued' | 'loading' | 'ready' | 'failed';
        error?: unknown;
        value?: THREE.Object3D;
        batches?: RoomGeometryBatches;
        done: Promise<void>;
        finish: () => void;
    };
    const sources = new Map<string, Source>();
    let wanted = new Map<string, string[]>(),
        running = 0;
    const unavailableErrors = new Map<string, SceneAssetLoadError>();
    const loader = modelLoader(renderer, callbacks.loadProgress),
        loads = new Set<Promise<void>>();
    const markerGhosts = createRoomMarkerGhosts(scene, loader, () => {
        render();
        callbacks.onCameraChange?.();
    });
    const boundaryTemplates = new Map<string, Promise<THREE.Object3D>>(),
        boundaryOwned = new Map<string, THREE.Object3D>(),
        boundaryLoads = new Map<THREE.Group, 'loading' | 'loaded' | 'failed'>();
    const boundaryErrors = new Map<THREE.Group, SceneAssetLoadError[]>();
    // pointerHover 是视口指针命中的零件；listHover 是结构树递进来的一组零件，它在的时候压过指针。
    let pointerHover: string | null = null,
        listHover: {ids: ReadonlySet<string>; pulse: boolean} | null = null,
        pulseStart = 0;
    let disposed = false,
        editable = false,
        mode: RoomSceneMode = 'select',
        selectedId: string | null = null,
        dragStart: ResourceTransform | null = null,
        geometryDirty = false,
        selectionDirty = false;
    let refreshController = new AbortController(),
        framed = false,
        framedPose: THREE.Vector3 | null = null,
        priorityDirty = true,
        allGeometryDirty = false,
        pendingRefresh = 0;
    let publishedSinceFrame = 0,
        partsAtFrame = 0;
    let designSize: readonly number[] | null = null,
        designCentre: readonly [number, number] = [0, 0],
        designBoundsDirty = false;
    const compilations = new Set<Promise<unknown>>();
    const compile = async (object: THREE.Object3D) => {
        const task = renderer.compileAsync(object, camera, scene);
        compilations.add(task);
        try {
            await task;
        } finally {
            compilations.delete(task);
        }
    };
    const afterCompilations = (dispose: () => void) => {
        if (compilations.size) void Promise.allSettled([...compilations]).then(dispose);
        else dispose();
    };
    const dirtyParts = new Set<string>(),
        frustum = new THREE.Frustum(),
        projection = new THREE.Matrix4();
    const priority = (box: THREE.Box3) => {
        if (priorityDirty) {
            camera.updateMatrixWorld();
            frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
            priorityDirty = false;
        }
        return (frustum.intersectsBox(box) ? 0 : 1e12) + box.distanceToPoint(camera.position) ** 2;
    };
    const invalidate = (id?: string) => {
        geometryDirty = true;
        if (!id) keepOutDirty = 'all';
        else if (keepOutDirty !== 'all') {
            const moved = keepOutDirty ?? new Set<string>();
            moved.add(id);
            keepOutDirty = moved;
        }
        if (!id) {
            allGeometryDirty = true;
            dirtyParts.clear();
        } else if (!allGeometryDirty)
            nodes.get(id)?.traverse(node => {
                if (node.userData.roomPartId) dirtyParts.add(node.userData.roomPartId);
            });
    };
    let hiddenIds: ReadonlySet<string> = new Set(),
        lockedIds: ReadonlySet<string> = new Set(),
        groupable: ReadonlySet<string> = new Set();
    // The parts one multi-selection handle drives, the proxy the handle is attached to, and the pose of that proxy at drag start.
    let group: string[] = [],
        groupResult: Map<string, ResourceTransform> | null = null;
    const pivot = new THREE.Object3D(),
        pivotStart = new THREE.Matrix4();
    pivot.name = 'Selection pivot';
    scene.add(pivot);
    const raycaster = new THREE.Raycaster(),
        pointer = new THREE.Vector2(),
        highlight = createHoverHighlight(new THREE.Color(ROOM_HOVER_ACCENT));
    const stats = (): RoomSceneStatus => {
        const result = {parts: 0, loaded: 0, loading: 0, failed: 0, unavailable: 0, sources: 0};
        for (const source of sources.values()) if (source.state === 'ready') result.sources++;
        for (const node of nodes.values()) {
            if (node.userData.roomPreview || node.userData.roomOwner) continue;
            result.parts++;
            const state = node.userData.roomLoadState as 'loaded' | 'loading' | 'failed' | 'unavailable';
            if (state) result[state]++;
        }
        for (const state of boundaryLoads.values()) {
            result.parts++;
            result[state]++;
        }
        return result;
    };
    const paintExtraBounds = () => {
        for (const child of [...extraBounds.children]) {
            extraBounds.remove(child);
            (child as THREE.Box3Helper).geometry.dispose();
            ((child as THREE.Box3Helper).material as THREE.Material).dispose();
        }
        const ids = extraIds.filter(id => id !== selectedId && nodes.has(id));
        const shown = (ids.length > ROOM_EXTRA_SELECTION_BOXES ? [bounds(ids)] : ids.map(id => bounds(id))).filter(box => !box.isEmpty());
        for (const box of shown) {
            const helper = new THREE.Box3Helper(box, ROOM_HOVER_ACCENT);
            Object.assign(helper.material, {transparent: true, opacity: 0.7, depthTest: false});
            helper.renderOrder = 3;
            extraBounds.add(helper);
        }
        extraBounds.visible = shown.length > 0;
    };
    const linkLines = new THREE.LineSegments(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({color: ROOM_HOVER_ACCENT, depthTest: false, transparent: true, opacity: 0.85})
    );
    linkLines.visible = false;
    linkLines.renderOrder = 3;
    linkLines.frustumCulled = false;
    scene.add(linkLines);
    let links: readonly {from: string; to: string}[] = [],
        linksDirty = false;
    const paintLinks = () => {
        linksDirty = false;
        root.updateMatrixWorld();
        const points: number[] = [],
            at = new THREE.Vector3();
        for (const link of links) {
            const from = nodes.get(link.from),
                to = nodes.get(link.to);
            if (!from || !to) continue;
            points.push(...from.getWorldPosition(at).toArray(), ...to.getWorldPosition(at).toArray());
        }
        linkLines.geometry.dispose();
        linkLines.geometry = new THREE.BufferGeometry();
        linkLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
        linkLines.visible = points.length > 0;
    };
    /** The document part (top of its hierarchy) a scene id belongs to. */
    const keepOutPart = (id: string) => {
        let at = ownerOf(id);
        for (let part = parts.get(at); part?.parent && parts.has(part.parent); part = parts.get(at)) at = ownerOf(part.parent);
        return at;
    };
    const testKeepOuts = () => {
        const dirty = keepOutDirty;
        keepOutDirty = null;
        if (dirty === 'all') {
            keepOutBoxes.clear();
            for (const [id, part] of parts) if (!part.parent && !part.owner && !part.preview) keepOutBoxes.set(id, bounds(id));
        } else
            for (const id of dirty ?? []) {
                const top = keepOutPart(id),
                    part = parts.get(top);
                if (part && !part.preview) keepOutBoxes.set(top, bounds(top));
            }
        const obstacles: KeepOutObstacle[] = [];
        for (const [key, box] of keepOutBoxes) if (parts.has(key) && !box.isEmpty() && !hiddenIds.has(key)) obstacles.push({key, box});
        if (ghost.visible) obstacles.push({key: '', box: ghostWorld.setFromObject(ghostBox)});
        keepOuts.test(obstacles);
    };
    const dragChanged = (dragging: boolean) => {
        keepOuts.setActive(() => dragging || ghost.visible);
        if (!dragging) callbacks.onLive?.(null);
        callbacks.onDragChange?.(dragging);
    };
    const syncGeometry = () => {
        if (!geometryDirty) return;
        root.updateMatrixWorld();
        for (const source of sources.values()) source.batches?.update(allGeometryDirty ? undefined : dirtyParts);
        dirtyParts.clear();
        allGeometryDirty = false;
        geometryDirty = false;
        selectionDirty = true;
    };
    const pulsing = () => !!listHover?.pulse && canvas.dataset.highlighted !== '0';
    // A frame asked for only by the camera (orbit, fly, pulse) changes no part: the load status stays as it is.
    let contentDirty = true;
    // 按需渲染：帧率上限和页面隐藏时停画由共用的预览循环管。
    const frameLoop = createPreviewLoop(now => {
        const moving = cameraControl.update(),
            updateBounds = geometryDirty || designBoundsDirty;
        syncGeometry();
        if (updateBounds) paintDesignBounds();
        if (linksDirty || (links.length && updateBounds)) paintLinks();
        if (keepOutDirty) testKeepOuts();
        if (pulsing()) {
            const level = ROOM_PULSE_FLOOR + (1 - ROOM_PULSE_FLOOR) * (0.5 + 0.5 * Math.cos(((now - pulseStart) / ROOM_PULSE_MS) * Math.PI * 2));
            highlight.level(level);
            for (const source of sources.values()) source.batches?.tint(level);
        }
        if (selectionDirty) {
            selectionBounds.visible = !!selectedId;
            if (selectedId) {
                selectionBounds.box.copy(bounds(selectedId));
                selectionBounds.visible = !selectionBounds.box.isEmpty();
            }
            paintExtraBounds();
            selectionDirty = false;
        }
        const content = contentDirty;
        contentDirty = false;
        glow.render(camera, glowVisible);
        canvas.dataset.drawCalls = String(renderer.info.render.calls);
        canvas.dataset.triangles = String(renderer.info.render.triangles);
        if (content) {
            const next = stats();
            callbacks.loadProgress?.scene(next.parts, next.loaded + next.failed + next.unavailable, next.failed + next.unavailable);
            callbacks.onStatus?.(next);
            partsAtFrame = next.loaded;
            publishedSinceFrame = 0;
        }
        // 闪烁只在组别悬停期间自己续帧；其余时候照旧按需渲染。
        return pulsing() || moving;
    });
    const render = (cameraOnly = false) => {
        if (!cameraOnly) contentDirty = true;
        frameLoop.invalidate();
    };
    const renderStream = (added = 0) => {
        designBoundsDirty = true;
        publishedSinceFrame += added;
        // Show the first geometry immediately, then amortize full-room rasterization as it grows.
        // Camera/edit requests and the final complete scene always use render() directly.
        if (!partsAtFrame || publishedSinceFrame >= Math.max(256, partsAtFrame / 2)) render();
    };
    cameraControl.addEventListener('change', () => {
        priorityDirty = true;
        render(true);
        callbacks.onCameraChange?.();
    });
    // 悬停只做观察：id→对象走 nodes 这张 Map，不遍历场景；列表里的父级行只点亮自己的几何，
    // 子零件是各自的行。组别行把它的全部成员一次递进来。
    /** The scene ids hover lights: the hovered parts with their further meshes. */
    const hoverPaintIds = () => {
        const ids = roomHoverPaintIds(
            listHover ? listHover.ids : pointerHover ? [pointerHover] : [],
            selectedId,
            value => nodes.get(value)?.userData.roomLoadState === 'loaded'
        );
        for (const id of [...ids]) for (const mesh of meshesOf.get(id) ?? []) ids.add(mesh);
        return ids;
    };
    const paintHover = () => {
        highlight.clear();
        const ids = hoverPaintIds();
        for (const source of sources.values()) source.batches?.highlight(ids);
        for (const id of ids) for (const child of nodes.get(id)!.children) if (child.userData.roomGeometryHolder) highlight.apply(child);
        canvas.dataset.highlighted = String(ids.size);
        const frontId = selectedId && parts.get(selectedId)?.front && nodes.get(selectedId)?.visible ? selectedId : null,
            node = frontId ? nodes.get(frontId) : undefined;
        frontArrow.visible = !!node;
        canvas.dataset.front = frontId ?? '';
        if (node) {
            const [x, y, z] = parts.get(frontId!)!.front!;
            node.updateMatrixWorld(true);
            // Unity local x is mirrored once at the rendering boundary.
            frontArrow.setDirection(new THREE.Vector3(-x, y, z).transformDirection(node.matrixWorld));
            bounds(frontId).getCenter(frontArrow.position);
        }
    };
    /** 视口悬停不取景、不滚动、不抢输入：只切高亮，再告诉页面去点亮结构树的行。 */
    const setPointerHover = (id: string | null) => {
        const next = id && nodes.has(id) ? id : null;
        if (next === pointerHover) return;
        pointerHover = next;
        if (!listHover) paintHover();
        render();
        callbacks.onHover?.(next);
    };
    const movable = (id: string) => {
        const node = nodes.get(id);
        return !!node && !lockedIds.has(id) && !parts.get(id)?.fixed && !node.userData.roomPreview && node.userData.roomLoadState === 'loaded';
    };
    const select = (id: string | null) => {
        selectedId = id && nodes.has(id) ? id : null;
        selectionDirty = true;
        const node = selectedId ? nodes.get(selectedId)! : null;
        const gizmo = editable && (mode === 'translate' || mode === 'rotate' || mode === 'scale');
        // Several movable document parts selected together: one handle at the middle of their bounds moves, turns or scales them as one.
        group =
            gizmo && selectedId && groupable.has(selectedId)
                ? [...new Set([selectedId, ...extraIds])].filter(item => groupable.has(item) && movable(item))
                : [];
        if (group.length < 2 || !group.includes(selectedId!)) group = [];
        if (group.length) {
            if (!transform.dragging) {
                bounds(group).getCenter(pivot.position);
                pivot.quaternion.identity();
                pivot.scale.set(1, 1, 1);
                pivot.updateMatrix();
                pivot.updateMatrixWorld(true);
            }
            transform.attach(pivot);
        } else if (gizmo && node && movable(selectedId!)) transform.attach(node);
        else transform.detach();
        paintHover();
        render();
    };
    const hoverEvents = new AbortController(),
        hoverSignal = hoverEvents.signal;
    canvas.addEventListener('pointerleave', () => setPointerHover(null), {signal: hoverSignal, passive: true});
    // 按下就是拖拽/点选，悬停高亮先让位；抬起后指针再移动会重新命中。
    canvas.addEventListener('pointerdown', () => setPointerHover(null), {signal: hoverSignal, passive: true});
    async function attach(source: Source) {
        if (!source.value) return;
        const attachment = ++source.attachment,
            budget = mainThreadBudget(source.controller.signal);
        const current = () => !disposed && !source.controller.signal.aborted && sources.get(source.key) === source && source.attachment === attachment;
        source.state = 'loading';
        const batched = canBatchRoomSource(source.value) && (wanted.get(source.key) ?? []).every(id => !parts.get(id)?.appearance),
            batchParts = [];
        for (const id of wanted.get(source.key) ?? []) {
            const node = nodes.get(id),
                part = parts.get(id);
            if (!node || !part || node.userData.roomSourceKey === source.key) continue;
            if (batched && !part.preview) continue;
            removeGeometry(node);
            const holder = new THREE.Group();
            holder.name = 'Source geometry';
            holder.userData.roomGeometryHolder = true;
            holder.matrix.fromArray(part.geometryTransform ?? new THREE.Matrix4().elements);
            holder.matrixAutoUpdate = false;
            const clone = cloneSkeleton(source.value);
            clone.traverse(object => {
                object.userData.roomPartId = id;
                if (part.preview) {
                    const mesh = object as THREE.Mesh;
                    if (mesh.material) {
                        const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(sourceMaterial => {
                            const material = sourceMaterial.clone(),
                                standard = material as THREE.MeshStandardMaterial,
                                basic = material as THREE.MeshBasicMaterial;
                            material.transparent = true;
                            material.opacity = 0.34;
                            material.depthWrite = false;
                            if (standard.emissive instanceof THREE.Color) {
                                standard.emissive.set(ROOM_HOVER_ACCENT);
                                standard.emissiveIntensity = 0.65;
                            } else if (basic.color instanceof THREE.Color) basic.color.lerp(new THREE.Color(ROOM_HOVER_ACCENT), 0.6);
                            return material;
                        });
                        mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
                        object.userData.roomPreviewMaterial = true;
                    }
                    object.userData.roomPreview = true;
                }
            });
            if (part.appearance) holder.userData.roomModelLookRelease = paintModelPart(clone, part.appearance);
            holder.add(clone);
            try {
                await compile(holder);
            } catch (error) {
                disposeGeometryHolder(holder);
                throw error;
            }
            if (!current()) {
                disposeGeometryHolder(holder);
                return;
            }
            node.add(holder);
            node.userData.roomSourceKey = source.key;
            node.userData.roomLoadState = 'loaded';
        }
        if (batched) {
            for (const id of wanted.get(source.key) ?? []) {
                const node = nodes.get(id),
                    part = parts.get(id);
                if (node && part && !part.preview)
                    batchParts.push({
                        id,
                        node,
                        residual: new THREE.Matrix4().fromArray(part.geometryTransform ?? new THREE.Matrix4().elements),
                        oneSided: !!parts.get(part.owner ?? id)?.front
                    });
                if (budget.exhausted()) {
                    await budget.yield();
                    if (!current()) return;
                }
            }
            if (!source.batches) {
                source.batches = new RoomGeometryBatches();
                scene.add(source.batches.root);
            }
            await source.batches.rebuild(source.value, batchParts, {
                signal: source.controller.signal,
                priority,
                prepare: compile,
                onChunk: ids => {
                    if (!current()) return;
                    for (const id of ids) {
                        const node = nodes.get(id);
                        if (node) {
                            node.userData.roomSourceKey = source.key;
                            node.userData.roomLoadState = 'loaded';
                        }
                    }
                    if (selectedId && ids.includes(selectedId)) select(selectedId);
                    renderStream(ids.length);
                }
            });
            if (!current()) return;
            source.batches.highlight(hoverPaintIds());
        }
        source.state = 'ready';
        selectionDirty = true;
        if (selectedId && (wanted.get(source.key) ?? []).includes(selectedId)) select(selectedId);
        renderStream();
    }
    function pump() {
        if (disposed) return;
        const queued = [...sources.values()].filter(source => source.state === 'queued').sort((a, b) => priority(a.bounds) - priority(b.bounds));
        for (const source of queued) {
            if (running >= 3) break;
            source.state = 'loading';
            running++;
            const task = (async () => {
                let decoding = true;
                try {
                    const gltf = await loader.loadAsync(roomModelUrl(source.model), {signal: source.controller.signal});
                    if (disposed || source.controller.signal.aborted || sources.get(source.key) !== source) {
                        disposeSource(gltf.scene);
                        return;
                    }
                    showBothSides(gltf.scene);
                    source.value = gltf.scene;
                    // A repeated model's distant chunks must not hold the download slot for visible models.
                    decoding = false;
                    running--;
                    pump();
                    await attach(source);
                } catch (error) {
                    if (!disposed && !source.controller.signal.aborted && sources.get(source.key) === source) {
                        source.state = 'failed';
                        source.error = error;
                        for (const id of wanted.get(source.key) ?? []) {
                            const node = nodes.get(id);
                            if (node) node.userData.roomLoadState = 'failed';
                            reportSceneAssetFailure(callbacks.loadProgress, parts.get(id)?.label ?? source.model.name, source.model.assetId, error);
                        }
                    }
                } finally {
                    if (decoding) running--;
                    source.finish();
                    pump();
                    renderStream();
                }
            })();
            loads.add(task);
            void task.then(
                () => loads.delete(task),
                () => loads.delete(task)
            );
        }
    }
    // Three consumes its normalized {x,y,button} object here; @types incorrectly calls it a DOM PointerEvent.
    function pointerAt(point: Point, button = 0) {
        const width = Math.max(1, canvas.clientWidth),
            height = Math.max(1, canvas.clientHeight);
        return {x: (point.x / width) * 2 - 1, y: 1 - (point.y / height) * 2, button} as PointerEvent;
    }
    /** 悬停与点选共用同一条射线路径，避免出现第二套命中测试。 */
    function pickId(point: Point): string | null {
        const at = pointerAt(point);
        pointer.set(at.x, at.y);
        syncGeometry();
        camera.updateMatrixWorld(true);
        raycaster.setFromCamera(pointer, camera);
        const hit = intersections(true).find(hit => visibleHit(hit) && !lockedIds.has(ownerOf(roomBatchHitId(hit)!)));
        return hit ? ownerOf(roomBatchHitId(hit)!) : null;
    }
    function hitTest(point: Point): Hit {
        if (editable && transform.object && !transform.dragging) {
            transform.pointerHover(pointerAt(point));
            if (transform.axis) return {kind: 'handle', id: (transform.object.userData.roomPartId ?? selectedId) as string, axis: transform.axis};
        }
        const id = pickId(point);
        return id ? {kind: 'object', id, selected: id === selectedId} : {kind: 'empty'};
    }
    /** `nearest`: the caller reads each object's nearest hit only. A section cut hides hits above it, so it always needs them all. */
    function intersections(nearest = false) {
        raycaster.firstHitOnly = nearest && sectionHeight === null;
        return raycaster.intersectObjects([root, ...[...sources.values()].flatMap(source => (source.batches ? [source.batches.root] : []))], true);
    }
    function visibleHit(hit: THREE.Intersection) {
        const id = roomBatchHitId(hit),
            node = id ? nodes.get(id) : null;
        return (
            !!node &&
            !node.userData.roomPreview &&
            (sectionHeight === null || hit.point.y <= sectionHeight) &&
            roomNodeVisible(node) &&
            roomNodeVisible(hit.object)
        );
    }
    let hoverFrame = 0,
        hoverPoint: Point = {x: 0, y: 0};
    canvas.addEventListener(
        'pointermove',
        event => {
            if (event.pointerType === 'touch' || event.buttons !== 0) return;
            const rect = canvas.getBoundingClientRect();
            hoverPoint = {x: event.clientX - rect.left, y: event.clientY - rect.top};
            if (!hoverFrame)
                hoverFrame = requestAnimationFrame(() => {
                    hoverFrame = 0;
                    if (disposed || transform.dragging) return;
                    const hit = hitTest(hoverPoint);
                    setPointerHover(hit.kind === 'object' ? hit.id : null);
                });
        },
        {signal: hoverSignal, passive: true}
    );
    const showLocal = (id: string, local: ResourceTransform) => {
        const node = nodes.get(id);
        if (!node) return;
        const value = roomTransformToGltf(local);
        node.position.set(...value.position);
        node.quaternion.set(...value.rotation);
        node.scale.set(...value.scale);
        node.updateMatrix();
        invalidate(id);
    };
    /** The group's new local transforms for the pivot's move since drag start; null when one of them cannot be written as a local transform. */
    function previewGroup() {
        pivot.updateMatrix();
        const delta = pivot.matrix.clone().multiply(pivotStart.clone().invert());
        groupResult = roomGroupLocals([...parts.values()], group, gltfMatrixToRoom(delta.elements));
        if (groupResult) {
            for (const [id, local] of groupResult) showLocal(id, local);
            callbacks.onLive?.([...groupResult].map(([id, local]) => ({id, local})));
        }
    }
    function endGroupTransform(commit: boolean) {
        const result = groupResult;
        groupResult = null;
        let accepted = false;
        if (commit)
            try {
                accepted = callbacks.onCommitMany?.(result ? [...result].map(([id, local]) => ({id, local})) : null) ?? false;
            } catch {
                /* The group returns to where the gesture began. */
            }
        for (const id of group) {
            const part = parts.get(id);
            if (!part) continue;
            if (accepted && result?.has(id)) part.local = structuredClone(result.get(id)!);
            showLocal(id, part.local);
        }
        transform.pointerUp(null);
        cameraControl.enabled = true;
        dragChanged(false);
        select(selectedId);
        invalidate();
        render();
    }
    function endTransform(commit = true) {
        if (!transform.dragging) return;
        if (transform.object === pivot) {
            endGroupTransform(commit);
            return;
        }
        const node = transform.object,
            id = node?.userData.roomPartId as string | undefined,
            start = dragStart;
        dragStart = null;
        if (node && id && start) {
            const local = roomTransformToGltf({position: node.position.toArray(), rotation: node.quaternion.toArray(), scale: node.scale.toArray()});
            let accepted = false;
            try {
                validateResourceTransform(local);
                accepted = commit && (!roomSceneTransformEquals(local, start) ? callbacks.onCommit(id, local) : true);
            } catch {
                /* Invalid author transforms restore the gesture start. */
            }
            const chosen = accepted ? local : start,
                part = parts.get(id);
            if (part) part.local = structuredClone(chosen);
            const display = roomTransformToGltf(chosen);
            node.position.set(...display.position);
            node.quaternion.set(...display.rotation);
            node.scale.set(...display.scale);
            node.updateMatrix();
        }
        transform.pointerUp(null);
        cameraControl.enabled = true;
        invalidate(id);
        dragChanged(false);
        render();
    }
    transform.addEventListener('change', () => {
        if (transform.dragging && transform.object === pivot) previewGroup();
        else if (transform.dragging && transform.object?.userData.roomPartId) {
            const node = transform.object;
            node.updateMatrix();
            invalidate(node.userData.roomPartId);
            callbacks.onLive?.([
                {
                    id: node.userData.roomPartId as string,
                    local: roomTransformToGltf({position: node.position.toArray(), rotation: node.quaternion.toArray(), scale: node.scale.toArray()})
                }
            ]);
        }
        render();
    });
    /** 一个零件（连同子树）、一组零件，或不给就是整间房的包围盒。 */
    function bounds(target?: string | readonly string[] | null) {
        syncGeometry();
        const picked = target == null ? null : typeof target === 'string' ? [target] : target;
        if (!picked) {
            const box = new THREE.Box3().setFromObject(root);
            for (const source of sources.values()) if (source.batches) box.union(source.batches.bounds());
            return box;
        }
        const box = new THREE.Box3(),
            ids = new Set<string>();
        for (const id of picked) {
            const node = nodes.get(id);
            if (!node) continue;
            box.union(new THREE.Box3().setFromObject(node));
            node.traverse(child => {
                if (child.userData.roomPartId) ids.add(child.userData.roomPartId);
            });
        }
        for (const source of sources.values()) if (source.batches) box.union(source.batches.bounds(ids));
        return box;
    }
    function paintDesignBounds() {
        designBoundsDirty = false;
        if (!designSize) {
            designBounds.visible = false;
            return;
        }
        const geometry = bounds(),
            range = roomDesignBounds(designSize, geometry.isEmpty() ? null : {min: geometry.min.toArray(), max: geometry.max.toArray()}, designCentre);
        const box = new THREE.Box3(new THREE.Vector3(...range.min), new THREE.Vector3(...range.max)),
            key = [...range.min, ...range.max].join(',');
        if (designBounds.userData.range !== key) {
            const shape = new THREE.BoxGeometry(...box.getSize(new THREE.Vector3()).toArray());
            designBounds.geometry.dispose();
            designBounds.geometry = new THREE.EdgesGeometry(shape);
            shape.dispose();
            designBounds.position.copy(box.getCenter(new THREE.Vector3()));
            designBounds.computeLineDistances();
            designBounds.userData.range = key;
            callbacks.onDesignBounds?.(range);
        }
        designBounds.visible = true;
    }
    /** The first view shows the whole room from above at an angle, the way its card picture does: a player sees
     *  what they opened before flying in (「漫游」, F on a part). Starting inside the geometry showed a wall. */
    function startView() {
        const box = bounds();
        if (box.isEmpty()) {
            perspective.position.set(0, 34, 46);
            cameraControl.target.set(0, 0, 0);
            perspective.far = 1000;
            perspective.updateProjectionMatrix();
            cameraControl.update();
            render();
            return;
        }
        frame(null);
    }
    const loaded = () => !pendingRefresh && ![...sources.values()].some(source => source.state === 'queued' || source.state === 'loading');
    function stage(section: number | null = null): Omit<WorkShot, 'subject' | 'direction'> {
        const height = sectionHeight ?? section;
        return {
            renderer,
            scene,
            camera,
            hide: [
                grid,
                designBounds,
                selectionBounds,
                extraBounds,
                guideRoot,
                ghost,
                markerGhosts.group,
                transform.getHelper(),
                ...[...nodes.values()].filter(node => node.userData.roomPreview === true),
                ...keepOuts.objects()
            ],
            clippingPlanes: height === null ? [] : [new THREE.Plane(new THREE.Vector3(0, -1, 0), height)],
            ...(glowVisible ? {render: glow.capture} : {})
        };
    }
    function frame(target?: string | readonly string[] | null) {
        const box = bounds(target);
        if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(16, 8, 16));
        if (camera === orthographic) {
            alignOrtho(view as RoomOrthoView, box);
            return;
        }
        cameraControl.frame(box);
        render();
        callbacks.onCameraChange?.();
    }
    function viewBounds() {
        const box = bounds();
        if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(16, 8, 16));
        return box;
    }
    /** 把屏幕交给 next 这台相机；操纵器自己也要换，它用的是自己那份相机引用。 */
    function useCamera(next: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
        camera = next;
        transform.camera = next;
        cameraControl.setCamera(next);
        resize(true);
        callbacks.onCameraChange?.();
    }
    function alignOrtho(direction: RoomOrthoView, box: THREE.Box3) {
        const axis = ORTHO_AXIS[direction],
            center = box.getCenter(new THREE.Vector3()),
            size = box.getSize(new THREE.Vector3());
        const distance = Math.max(8, Math.max(size.x, size.y, size.z) * 1.2);
        orthographic.position.copy(center).addScaledVector(axis, distance);
        // 俯视与仰视没有天然的「上」，用 Z 轴当上方向，读出来的才是平面图。
        orthographic.up.set(0, 0, 0).setComponent(axis.y ? 2 : 1, axis.y > 0 ? -1 : 1);
        const span = axis.y ? [size.x, size.z] : axis.x ? [size.z, size.y] : [size.x, size.y];
        orthoSpan = Math.max(Math.max(span[0], span[1]) * 1.1, 4);
        orthographic.zoom = 1;
        orthographic.lookAt(center);
        cameraControl.target.copy(center);
        useCamera(orthographic);
    }
    function setView(next: RoomSceneView) {
        view = next;
        if (next === 'perspective') {
            useCamera(perspective);
            return;
        }
        alignOrtho(next, viewBounds());
    }
    function placement(snapValue: number, surface: boolean, grab?: RoomSceneGrab): ResourceTransform | null {
        syncGeometry();
        root.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        pointer.set(0, 0);
        raycaster.setFromCamera(pointer, camera);
        const carried = grab ? (nodes.get(grab.id) ?? null) : null;
        const inCarried = (object: THREE.Object3D) => {
            for (let node: THREE.Object3D | null = object; node; node = node.parent) if (node === carried) return true;
            return false;
        };
        const hit =
            surface || !grab
                ? intersections(true).find(candidate => visibleHit(candidate) && !(carried && inCarried(nodes.get(roomBatchHitId(candidate)!)!)))
                : undefined;
        const planePoint = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        const point = (
            surface && hit
                ? hit.point
                : grab
                  ? raycaster.ray.at(grab.distance, new THREE.Vector3())
                  : (planePoint ?? hit?.point ?? raycaster.ray.at(4, new THREE.Vector3()))
        ).clone();
        if (snapValue > 0) {
            point.x = Math.round(point.x / snapValue) * snapValue;
            point.y = Math.round(point.y / snapValue) * snapValue;
            point.z = Math.round(point.z / snapValue) * snapValue;
        }
        const hitMatrix = hit?.object.matrixWorld.clone();
        if (hit && hitMatrix && hit.instanceId !== undefined && (hit.object as THREE.InstancedMesh).isInstancedMesh) {
            const instance = new THREE.Matrix4();
            (hit.object as THREE.InstancedMesh).getMatrixAt(hit.instanceId, instance);
            hitMatrix.multiply(instance);
        }
        const normal = surface && hit?.face ? hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hitMatrix!)).normalize() : undefined;
        if (grab && carried) return roomGrabLocal(grab.world, carried.parent!.matrixWorld, point, normal);
        const rotation = normal ? new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal) : new THREE.Quaternion();
        return roomTransformToGltf({position: point.toArray(), rotation: rotation.toArray(), scale: [1, 1, 1]});
    }
    function placementAt(point: Point, step: {horizontal: number; vertical: number}, surface: boolean): [number, number, number] | null {
        syncGeometry();
        root.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        const at = pointerAt(point);
        pointer.set(at.x, at.y);
        raycaster.setFromCamera(pointer, camera);
        const hit = surface ? intersections(true).find(candidate => visibleHit(candidate)) : undefined;
        const found = hit?.point ?? raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        if (!found) return null;
        const round = (value: number, by: number) => {
            const snapped = by > 0 ? Math.round(value / by) * by : value;
            return snapped === 0 ? 0 : snapped;
        };
        // The scene shows the document's X mirrored.
        return [round(-found.x, step.horizontal), round(found.y, step.vertical), round(found.z, step.horizontal)];
    }
    const decorationPrefix = (id: string) => 'room-decoration:' + id + ':';
    /** 新加模型的落点（文档坐标）：视图中心视线与房间朝上表面（地面、地板）的第一个交点；没有就是房间几何底部的中心；房间还没有几何就是原点。 */
    function dropTarget(): [number, number, number] {
        syncGeometry();
        root.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        pointer.set(0, 0);
        raycaster.setFromCamera(pointer, camera);
        const isRoomSurface = (candidate: THREE.Intersection) => visibleHit(candidate) && !roomBatchHitId(candidate)?.startsWith('room-decoration:');
        const faceUp = (candidate: THREE.Intersection) => {
            if (!candidate.face) return false;
            const matrix = candidate.object.matrixWorld.clone();
            if (candidate.instanceId !== undefined && (candidate.object as THREE.InstancedMesh).isInstancedMesh) {
                const instance = new THREE.Matrix4();
                (candidate.object as THREE.InstancedMesh).getMatrixAt(candidate.instanceId, instance);
                matrix.multiply(instance);
            }
            return candidate.face.normal.clone().transformDirection(matrix).y > 0.5;
        };
        // 从房间外往里看时先撞到的是屋顶：朝上的面头顶上还有房间表面（天花板）才算地面，没有就继续往下找；剖切开着时天花板已被切掉，不再要求。
        const hasHeadroom = (candidate: THREE.Intersection) => {
            if (sectionHeight !== null) return true;
            raycaster.set(candidate.point.clone().setY(candidate.point.y + 0.05), new THREE.Vector3(0, 1, 0));
            raycaster.far = 60;
            try {
                return intersections(true).some(isRoomSurface);
            } finally {
                raycaster.far = Infinity;
            }
        };
        const roomHit = intersections()
            .filter(candidate => isRoomSurface(candidate) && faceUp(candidate))
            .find(hasHeadroom);
        if (roomHit) return [-roomHit.point.x, roomHit.point.y, roomHit.point.z];
        const box = bounds([...nodes.keys()].filter(id => !id.startsWith('room-decoration:')));
        if (box.isEmpty()) return [0, 0, 0];
        const centre = box.getCenter(new THREE.Vector3());
        return mirrorPoint([centre.x, box.min.y, centre.z]);
    }
    /** 一件装饰模型（含它的全部零件）在文档坐标里的包围盒；还没加载完就是 null。 */
    function decorationBounds(id: string, standing?: ResourceTransform): {min: [number, number, number]; max: [number, number, number]} | null {
        const prefix = decorationPrefix(id),
            ids = [...nodes.keys()].filter(key => key.startsWith(prefix));
        // A model just added has its nodes before the scene has read where it stands.
        const drawn = parts.get(ids[0] ?? '')?.local;
        if (!drawn) return null;
        const box = bounds(ids);
        if (standing && !box.isEmpty() && !jsonEqual(standing, drawn)) {
            const placed = (local: ResourceTransform) => {
                const {position, rotation, scale} = roomTransformToGltf(local);
                return new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion(...rotation), new THREE.Vector3(...scale));
            };
            box.applyMatrix4(placed(standing).multiply(placed(drawn).invert()));
        }
        return box.isEmpty() ? null : {min: [-box.max.x, box.min.y, box.min.z], max: [-box.min.x, box.max.y, box.max.z]};
    }
    function partBounds(ids: readonly string[]): {min: [number, number, number]; max: [number, number, number]} | null {
        // A decoration is drawn as several scene parts (`room-decoration:<id>:<n>`), so a decoration's scene id stands for all of them.
        const wanted = ids
            .flatMap(id => {
                const match = /^(room-decoration:.+:)\d+$/.exec(id);
                return match ? [...nodes.keys()].filter(key => key.startsWith(match[1]!)) : [id];
            })
            .filter(id => nodes.has(id));
        if (!wanted.length) return null;
        const box = bounds(wanted);
        return box.isEmpty() ? null : {min: [-box.max.x, box.min.y, box.min.z], max: [-box.min.x, box.max.y, box.max.z]};
    }
    /** 人所在的位置（文档坐标）：相机正前方往下的地面，否则视线击中的表面，否则相机前方固定距离。exclude 里的零件（连同子零件）不当地面也不挡视线。 */
    function viewPlacement(exclude: readonly string[]): RoomViewPlacement {
        syncGeometry();
        root.updateMatrixWorld(true);
        camera.updateMatrixWorld(true);
        const direct = new Set(
            exclude.flatMap(id => {
                const match = /^(room-decoration:.+:)\d+$/.exec(id);
                return match ? [...nodes.keys()].filter(key => key.startsWith(match[1]!)) : [id];
            })
        );
        const skip = new Set<string>();
        for (const id of nodes.keys())
            for (let cursor: string | null | undefined = id; cursor; cursor = parts.get(cursor)?.parent)
                if (direct.has(cursor)) {
                    skip.add(id);
                    break;
                }
        const cast = (origin: readonly number[], direction: readonly number[]) => {
            raycaster.set(new THREE.Vector3(...(origin as [number, number, number])), new THREE.Vector3(...(direction as [number, number, number])));
            const hit = intersections(true).find(candidate => visibleHit(candidate) && !skip.has(roomBatchHitId(candidate)!));
            return hit ? (hit.point.toArray() as [number, number, number]) : null;
        };
        const eye = camera.getWorldPosition(new THREE.Vector3()),
            forward = camera.getWorldDirection(new THREE.Vector3());
        const found = placeInView(eye.toArray(), forward.toArray(), cast);
        // The scene shows the document's X mirrored.
        return {point: [-found.point[0], found.point[1], found.point[2]], kind: found.kind};
    }
    function frameDecoration(id: string) {
        const prefix = decorationPrefix(id);
        frame([...nodes.keys()].filter(key => key.startsWith(prefix)));
    }
    function occluded(position: readonly number[]): boolean {
        // Called once per placement point: world matrices are the ones the last frame drew, never recomputed for the whole room per call.
        syncGeometry();
        camera.updateMatrixWorld(true);
        const target = new THREE.Vector3(...mirrorPoint([position[0]!, position[1]! + 0.3, position[2]!])),
            ndc = target.clone().project(camera);
        if (ndc.z < -1 || ndc.z > 1) return false;
        raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
        const far = raycaster.ray.origin.distanceTo(target) - 0.05;
        if (far <= 0) return false;
        raycaster.far = far;
        try {
            return intersections(true).some(candidate => visibleHit(candidate));
        } finally {
            raycaster.far = Infinity;
        }
    } /** While a gizmo drag runs, a lone Y handle uses the vertical step and a plane through Y the finer of the two. */
    function dragSnap() {
        if (mode !== 'translate' || snapState.vertical === undefined) return;
        const axis = transform.axis ?? '',
            horizontal = snapState.translate,
            vertical = snapState.vertical;
        const step = axis === 'Y' ? vertical : axis.includes('Y') ? Math.min(...[horizontal, vertical].filter(value => value > 0)) : horizontal;
        transform.setTranslationSnap(step > 0 && Number.isFinite(step) ? step : null);
    }
    let width = 0,
        height = 0;
    const resize = (force = false) => {
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || (!force && rect.width === width && rect.height === height)) return;
        width = rect.width;
        height = rect.height;
        priorityDirty = true;
        renderer.setSize(width, height, false);
        perspective.aspect = width / height;
        perspective.updateProjectionMatrix();
        const half = orthoSpan / 2,
            aspect = width / height;
        orthographic.left = -half * Math.max(aspect, 1);
        orthographic.right = half * Math.max(aspect, 1);
        orthographic.top = half * Math.max(1 / aspect, 1);
        orthographic.bottom = -half * Math.max(1 / aspect, 1);
        orthographic.updateProjectionMatrix();
        render();
    };
    const observer = new ResizeObserver(() => resize());
    observer.observe(container);
    // 像素比、转动和缩放速度跟站点的预览偏好走；像素比变了要按新值重设画布大小。
    const unbindPreferences = bindPreviewPreferences({renderer}, cameraControl, () => resize(true));
    return {
        root,
        cameraControl,
        get camera() {
            return camera;
        },
        canvas: () => canvas,
        stats,
        render: () => render(),
        frame,
        setView,
        placement,
        selected: () => selectedId,
        select,
        hitTest,
        goTo(foot, direction) {
            setView('perspective');
            perspective.position.set(-foot[0], foot[1] + ROOM_EYE_HEIGHT, foot[2]);
            const forward = direction
                ? new THREE.Vector3(-direction[0], direction[1], direction[2]).normalize()
                : perspective.getWorldDirection(new THREE.Vector3());
            cameraControl.target.copy(perspective.position).addScaledVector(forward, 4);
            cameraControl.update();
            render();
            callbacks.onCameraChange?.();
        },
        beginGrab(id) {
            const node = nodes.get(id),
                part = parts.get(id);
            if (!editable || !node || !part || lockedIds.has(id) || hiddenIds.has(id) || part.preview || part.fixed || node.userData.roomLoadState !== 'loaded')
                return null;
            root.updateMatrixWorld(true);
            const world = node.matrixWorld.clone();
            return {
                id,
                original: structuredClone(part.local),
                world,
                distance: Math.max(0.25, camera.position.distanceTo(new THREE.Vector3().setFromMatrixPosition(world)))
            };
        },
        setSection(value) {
            sectionHeight = value;
            if (value === null) renderer.clippingPlanes = [];
            else {
                sectionPlane.constant = value;
                renderer.clippingPlanes = [sectionPlane];
            }
            render();
        },
        setDesignBounds(size, centre = [0, 0]) {
            if (size) roomDesignBounds(size, null, centre);
            designSize = size;
            designCentre = centre;
            designBoundsDirty = true;
            render();
        },
        setLinks(next) {
            links = next;
            linksDirty = true;
            render();
        },
        setBoundaries(boundaries, nextModels, names) {
            const needsGeometry = boundaries.some(boundary => boundary.geometryOwner && roomBoundaryParts(boundary).length > 0);
            if (needsGeometry && callbacks.loadProgress && !callbacks.loadProgress.isActive()) callbacks.loadProgress.begin();
            const generation = Symbol(),
                progress = callbacks.loadProgress?.operation();
            let models: Promise<Map<string, RoomSceneModel>> | undefined;
            boundaryRoot.userData.boundaryGeneration = generation;
            for (const child of [...boundaryRoot.children]) {
                disposeRoomBoundaryObject(child as THREE.Group);
                child.removeFromParent();
            }
            boundaryLoads.clear();
            boundaryErrors.clear();
            const direct = (model: RoomSceneModel) => {
                const key = model.lowId + '@' + model.revision,
                    cached = boundaryTemplates.get(key);
                if (cached) return cached;
                const task = loader
                    .loadAsync(roomModelUrl(model))
                    .then(gltf => {
                        if (disposed) {
                            disposeSource(gltf.scene);
                            throw Error('Room scene disposed');
                        }
                        boundaryOwned.set(key, gltf.scene);
                        return gltf.scene;
                    })
                    .catch(error => {
                        boundaryTemplates.delete(key);
                        throw error;
                    });
                boundaryTemplates.set(key, task);
                return task;
            };
            const load = async (assetId: string) => {
                const model = (await (models ??= roomBoundaryModels(nextModels, progress))).get(assetId);
                if (!model?.available) throw new SceneAssetLoadError(assetId, 'unavailable');
                return direct(model);
            };
            for (const boundary of boundaries) {
                const group = createRoomBoundaryObject(boundary);
                boundaryRoot.add(group);
                group.userData.boundaryLabel = [
                    names?.get(boundary.doorwayId),
                    t('mapRoomViewer.boundary' + (boundary.kind === 'cap' ? 'Wall' : boundary.kind === 'gated' ? 'Door' : 'Passage'))
                ]
                    .filter(Boolean)
                    .join(' · ');
                if (!boundary.geometryOwner || !roomBoundaryParts(boundary).length) continue;
                boundaryLoads.set(group, 'loading');
                const current = () => !disposed && boundaryRoot.userData.boundaryGeneration === generation && group.parent === boundaryRoot;
                const task = loadRoomBoundaryGeometry(group, load, current)
                    .then(
                        () => {
                            if (current()) boundaryLoads.set(group, 'loaded');
                        },
                        error => {
                            if (current()) {
                                const failures: SceneAssetLoadError[] = error instanceof AggregateError ? error.errors : [error];
                                boundaryLoads.set(group, 'failed');
                                boundaryErrors.set(group, failures);
                                for (const failure of failures) reportSceneAssetFailure(progress, group.userData.boundaryLabel, failure.assetId, failure);
                            }
                        }
                    )
                    .finally(() => {
                        if (current()) {
                            render();
                            if (!pendingRefresh && !stats().loading) callbacks.loadProgress?.finish();
                        }
                    });
                loads.add(task);
                void task.finally(() => loads.delete(task));
            }
            keepOuts.set(boundaryRoot.children.map(group => ({boundary: group.userData.roomBoundary as RoomBoundary, frame: group})));
            keepOutDirty ??= new Set();
            render();
            if (!pendingRefresh && !stats().loading) callbacks.loadProgress?.finish();
        },
        setEditable(value) {
            editable = value;
            select(selectedId);
        },
        setMode(value) {
            mode = value;
            if (value === 'translate' || value === 'rotate' || value === 'scale') transform.setMode(value);
            select(selectedId);
        },
        setSpace(space) {
            transform.setSpace(space);
            render();
        },
        setSnap(value) {
            snapState = {...value};
            transform.setTranslationSnap(value.translate || null);
            transform.setRotationSnap(value.rotate ? THREE.MathUtils.degToRad(value.rotate) : null);
            transform.setScaleSnap(value.scale || null);
        },
        placementAt,
        dropTarget,
        decorationBounds,
        partBounds,
        viewPlacement,
        frameDecoration,
        occluded,
        setGhost(box) {
            if (!box) {
                if (ghost.visible) {
                    ghost.visible = false;
                    keepOuts.setActive(() => false);
                    keepOutDirty ??= new Set();
                    render();
                }
                return;
            }
            const size = [0, 1, 2].map(axis => Math.max(0.05, box.max[axis]! - box.min[axis]!)) as [number, number, number];
            ghost.scale.set(...size);
            ghost.position.set(-(box.min[0]! + box.max[0]!) / 2, (box.min[1]! + box.max[1]!) / 2, (box.min[2]! + box.max[2]!) / 2);
            ghost.visible = true;
            keepOuts.setActive(() => true);
            keepOutDirty ??= new Set();
            render();
        },
        setMarkerGhosts(ghosts) {
            markerGhosts.set(ghosts);
        },
        markerGhostTop: id => markerGhosts.top(id),
        setBlankGuides(guides) {
            clearGuides();
            guideRoot.visible = !!guides;
            if (guides?.cells.length) {
                // 区域色和地图、左侧栏同一组 zone 令牌。
                const zoneColours = (
                    ['--ui-zone-1', '--ui-zone-2', '--ui-zone-3', '--ui-zone-4', '--ui-zone-5', '--ui-zone-6', '--ui-zone-7', '--ui-zone-8'] as const
                ).map(token => tokenColor(token).hex);
                const positions: number[] = [],
                    colours: number[] = [],
                    half = 1.9,
                    colour = new THREE.Color();
                for (const cell of guides.cells) {
                    const x = -cell.x,
                        y = cell.y + 0.04,
                        z = cell.z;
                    colour.set(zoneColours[((cell.area % 8) + 8) % 8]!);
                    positions.push(
                        x - half,
                        y,
                        z - half,
                        x - half,
                        y,
                        z + half,
                        x + half,
                        y,
                        z + half,
                        x - half,
                        y,
                        z - half,
                        x + half,
                        y,
                        z + half,
                        x + half,
                        y,
                        z - half
                    );
                    for (let vertex = 0; vertex < 6; vertex++) colours.push(colour.r, colour.g, colour.b);
                }
                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
                geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
                const cells = new THREE.Mesh(geometry, guideCellMaterial);
                cells.name = 'Walkable cells';
                cells.renderOrder = 1;
                guideRoot.add(cells);
            }
            for (const exit of guides?.exits ?? []) {
                const marker = new THREE.Mesh(
                    new THREE.CircleGeometry(1.1, 3).rotateX(-Math.PI / 2).rotateY(Math.atan2(-exit.outward[2]!, -exit.outward[0]!)),
                    exit.used ? guideExitMaterials.used : guideExitMaterials.free
                );
                // A triangle pointing out of the cell through the slot, just inside the edge.
                marker.position.set(-(exit.position[0]! - exit.outward[0]! * 1.4), (exit.position[1] ?? 0) + 0.06, exit.position[2]! - exit.outward[2]! * 1.4);
                marker.renderOrder = 3;
                guideRoot.add(marker);
            }
            render();
        },
        setHidden(value) {
            hiddenIds = new Set(value);
            for (const [id, node] of nodes) node.visible = !hiddenIds.has(id);
            if (selectedId && hiddenIds.has(selectedId)) select(null);
            invalidate();
            render();
        },
        setLocked(value) {
            lockedIds = new Set(value);
            select(selectedId);
        },
        setSelected(ids) {
            extraIds = ids;
            selectionDirty = true;
            select(selectedId);
        },
        setGroupable(ids) {
            groupable = ids;
            select(selectedId);
        },
        beginTransform(x, y) {
            if (!editable || mode === 'select' || !transform.object) return false;
            scene.updateMatrixWorld(true);
            const point = {x, y};
            transform.pointerHover(pointerAt(point));
            transform.pointerDown(pointerAt(point));
            if (transform.dragging) {
                dragSnap();
                cameraControl.enabled = false;
                if (transform.object === pivot) {
                    pivotStart.copy(pivot.matrix);
                    groupResult = null;
                } else dragStart = structuredClone(parts.get(transform.object.userData.roomPartId)!.local);
                dragChanged(true);
            }
            return transform.dragging;
        },
        moveTransform(x, y) {
            const point = {x, y};
            if (transform.dragging) transform.pointerMove(pointerAt(point, -1));
            else {
                const hit = hitTest(point);
                setPointerHover(hit.kind === 'object' ? hit.id : null);
            }
        },
        hover(ids, pulse = false) {
            const next = ids && ids.length ? {ids: new Set(ids), pulse} : null;
            if (!next && !listHover) return;
            listHover = next;
            pulseStart = performance.now();
            paintHover();
            render();
        },
        // A refresh ends part drags through the inner function; a block drag survives it and only ends here.
        endTransform: (commit = true) => {
            endTransform(commit);
        },
        settled: loaded,
        stage,
        async capture(section) {
            // 模型还没全部载入就不截：离开编辑器不等下载，卡片沿用上一张图或原版缩略图。
            if (!loaded()) return null;
            const {captureWorkShot} = await import('../../shared/render/work-capture.ts');
            if (disposed) return null;
            // The authored room extent frames the card; source meshes can have vertices far outside it.
            const height = sectionHeight ?? section,
                subject = designBounds.visible ? new THREE.Box3().setFromObject(designBounds) : bounds();
            if (designBounds.visible) subject.expandByScalar(Math.max(...subject.getSize(new THREE.Vector3()).toArray()) * 0.1);
            if (height !== null) subject.max.y = Math.min(subject.max.y, height);
            return captureWorkShot({...stage(section), subject, direction: new THREE.Vector3(-0.65, -1.5, -0.85)});
        },
        applyLocal(id, local) {
            const part = parts.get(id),
                node = nodes.get(id);
            if (!part || !node) return;
            part.local = structuredClone(local);
            const value = roomTransformToGltf(local);
            node.position.set(...value.position);
            node.quaternion.set(...value.rotation);
            node.scale.set(...value.scale);
            node.updateMatrix();
            invalidate(id);
            render();
        },
        async refresh(authored, nextModels, retryFailed = false) {
            if (disposed) return;
            pendingRefresh++;
            try {
                refreshController.abort();
                const controller = (refreshController = new AbortController()),
                    budget = mainThreadBudget(controller.signal);
                const progress = callbacks.loadProgress;
                progress?.begin();
                progress?.scene(authored.filter(part => !part.preview).length, 0, 0);
                const generation = progress?.generation;
                const nextParts = expandRoomMeshes(authored);
                endTransform(false);
                highlight.clear();
                const modelByAsset = new Map(nextModels.filter(model => model.available).map(model => [model.assetId, model]));
                const ids = new Set(nextParts.map(part => part.id));
                for (const [id, node] of nodes) if (!ids.has(id)) removeGeometry(node);
                await updateRoomHierarchy(root, nodes, nextParts, controller.signal);
                controller.signal.throwIfAborted();
                for (const part of nextParts) {
                    const before = parts.get(part.id)?.appearance ?? null,
                        after = part.appearance ?? null;
                    if (before !== after && !jsonEqual(before, after)) {
                        const node = nodes.get(part.id);
                        if (node) removeGeometry(node);
                    }
                }
                parts.clear();
                meshesOf.clear();
                for (const part of nextParts) {
                    // 场景只整体换掉 local、从不就地改它，浅拷一层就够，不必每笔编辑深拷每个零件。
                    parts.set(part.id, {...part});
                    if (part.owner) {
                        const list = meshesOf.get(part.owner) ?? [];
                        list.push(part.id);
                        meshesOf.set(part.owner, list);
                    }
                    if (budget.exhausted()) await budget.yield();
                }
                glowVisible = nextParts.some(part => modelLookGlows(part.appearance));
                origin.visible = !nextParts.some(part => !part.preview);
                for (const [id, node] of nodes) node.visible = !hiddenIds.has(id);
                wanted = new Map();
                const required = new Map<string, RoomSceneModel>(),
                    sourceBounds = new Map<string, THREE.Box3>(),
                    position = new THREE.Vector3(),
                    matrix = new THREE.Matrix4(),
                    residual = new THREE.Matrix4(),
                    overview = new THREE.Box3();
                for (const part of nextParts) {
                    const node = nodes.get(part.id)!;
                    node.userData.roomPreview = part.preview === true;
                    node.userData.roomOwner = part.owner;
                    if (part.measured) {
                        const key = measured.key(part.measured);
                        if (node.userData.roomSourceKey !== key) {
                            removeGeometry(node);
                            node.add(measured.holder(part.id, part.measured));
                            node.userData.roomSourceKey = key;
                        }
                        node.userData.roomLoadState = 'loaded';
                        continue;
                    }
                    const model = part.available ? modelByAsset.get(part.assetId) : null,
                        key = model ? model.lowId + '@' + model.revision : null;
                    if (node.userData.roomSourceKey && node.userData.roomSourceKey !== key) removeGeometry(node);
                    if (!key) {
                        node.userData.roomLoadState = 'unavailable';
                        const assetId = part.assetId || part.id,
                            error = unavailableErrors.get(assetId) ?? new SceneAssetLoadError(assetId, 'unavailable');
                        unavailableErrors.set(assetId, error);
                        reportSceneAssetFailure(progress, part.label, assetId, error);
                        continue;
                    }
                    const group = wanted.get(key) ?? [];
                    group.push(part.id);
                    wanted.set(key, group);
                    required.set(key, model!);
                    node.userData.roomLoadState = node.userData.roomSourceKey === key ? 'loaded' : sources.get(key)?.state === 'failed' ? 'failed' : 'loading';
                    const box = sourceBounds.get(key) ?? new THREE.Box3();
                    if (part.geometryTransform) residual.fromArray(part.geometryTransform);
                    else residual.identity();
                    position.setFromMatrixPosition(matrix.copy(node.matrixWorld).multiply(residual));
                    box.expandByPoint(position);
                    sourceBounds.set(key, box);
                    overview.expandByPoint(position);
                    if (budget.exhausted()) await budget.yield();
                }
                if (!retryFailed)
                    for (const source of sources.values())
                        if (source.state === 'failed')
                            for (const id of wanted.get(source.key) ?? [])
                                reportSceneAssetFailure(progress, parts.get(id)?.label ?? source.model.name, source.model.assetId, source.error);
                for (const [group, errors] of boundaryErrors)
                    for (const error of errors) reportSceneAssetFailure(progress, group.userData.boundaryLabel, error.assetId, error);
                for (const [key, source] of sources)
                    if (!required.has(key) || (retryFailed && source.state === 'failed')) {
                        source.controller.abort();
                        source.batches?.dispose();
                        const value = source.value;
                        if (value) afterCompilations(() => disposeSource(value));
                        source.finish();
                        sources.delete(key);
                    }
                const attachments: Promise<void>[] = [];
                for (const [key, model] of required) {
                    let source = sources.get(key);
                    if (!source) {
                        let finish!: () => void;
                        const done = new Promise<void>(resolve => {
                            finish = resolve;
                        });
                        source = {key, model, controller: new AbortController(), bounds: new THREE.Box3(), attachment: 0, state: 'queued', done, finish};
                        sources.set(key, source);
                    }
                    source.bounds.copy(sourceBounds.get(key)!);
                    if (source.value && source.state !== 'failed') {
                        const task = attach(source);
                        attachments.push(task);
                        void settled(task); // 失败已记入该来源的状态并由上面的登记逐项报告
                    }
                }
                if (pointerHover && !nodes.has(pointerHover)) {
                    pointerHover = null;
                    callbacks.onHover?.(null);
                }
                if (!framed) {
                    framed = true;
                    if (!overview.isEmpty()) cameraControl.frame(overview.expandByScalar(4));
                    else startView();
                    priorityDirty = true;
                    framedPose = camera.position.clone();
                }
                select(selectedId);
                invalidate();
                render();
                try {
                    if (disposed || (progress && progress.generation !== generation)) return;
                    progress?.seal();
                    progress?.setPhase('build');
                    pump();
                    const requested = [...required.keys()].map(key => sources.get(key)!.done);
                    await Promise.all([...requested, ...attachments]);
                    await Promise.all([...loads]);
                    // 先按零件落点取的景框不含模型自身的高度；全部载入后作者还没动过相机，就按真实包围盒重新框一次。
                    if (!disposed && framedPose && camera === perspective && camera.position.distanceTo(framedPose) < 1e-3) frame(null);
                    framedPose = null;
                    if (!disposed && progress?.generation === generation) {
                        const next = stats();
                        progress?.scene(next.parts, next.loaded + next.failed + next.unavailable, next.failed + next.unavailable);
                        render();
                        progress?.finish();
                    }
                } catch (error) {
                    if (disposed || (progress && progress.generation !== generation)) return;
                    for (const source of sources.values())
                        if (source.state === 'queued') {
                            source.state = 'failed';
                            source.error = error;
                            source.finish();
                            for (const id of wanted.get(source.key) ?? []) {
                                const node = nodes.get(id);
                                if (node) node.userData.roomLoadState = 'failed';
                                reportSceneAssetFailure(progress, parts.get(id)?.label ?? source.model.name, source.model.assetId, error);
                            }
                        }
                    if (!disposed && progress?.generation === generation) progress?.finish(true);
                    render();
                    throw error;
                }
            } finally {
                pendingRefresh--;
            }
        },
        dispose() {
            if (disposed) return;
            endTransform(false);
            disposed = true;
            refreshController.abort();
            callbacks.loadProgress?.cancel();
            stopWatchingContextLoss();
            hoverEvents.abort();
            highlight.dispose();
            observer.disconnect();
            frameLoop.dispose();
            unbindPreferences();
            if (hoverFrame) cancelAnimationFrame(hoverFrame);
            cameraControl.dispose();
            transform.dispose();
            keepOuts.dispose();
            for (const node of nodes.values()) removeGeometry(node);
            for (const source of sources.values()) {
                source.controller.abort();
                source.finish();
                source.batches?.dispose();
                const value = source.value;
                if (value) afterCompilations(() => disposeSource(value));
            }
            sources.clear();
            nodes.clear();
            parts.clear();
            for (const child of [...boundaryRoot.children]) disposeRoomBoundaryObject(child as THREE.Group);
            for (const template of boundaryOwned.values()) disposeSource(template);
            boundaryOwned.clear();
            boundaryTemplates.clear();
            boundaryLoads.clear();
            root.clear();
            clearGuides();
            markerGhosts.dispose();
            guideCellMaterial.dispose();
            guideExitMaterials.used.dispose();
            guideExitMaterials.free.dispose();
            ghostBox.geometry.dispose();
            (ghostBox.material as THREE.Material).dispose();
            ghostEdges.geometry.dispose();
            (ghostEdges.material as THREE.Material).dispose();
            measured.dispose();
            grid.geometry.dispose();
            (grid.material as THREE.Material).dispose();
            originRing.geometry.dispose();
            originPole.geometry.dispose();
            originMaterial.dispose();
            scene.environment?.dispose();
            designBounds.geometry.dispose();
            (designBounds.material as THREE.Material).dispose();
            selectionBounds.geometry.dispose();
            (selectionBounds.material as THREE.Material).dispose();
            linkLines.geometry.dispose();
            linkLines.material.dispose();
            for (const child of extraBounds.children) {
                (child as THREE.Box3Helper).geometry.dispose();
                ((child as THREE.Box3Helper).material as THREE.Material).dispose();
            }
            glow.dispose();
            afterCompilations(() => {
                renderer.dispose();
                renderer.forceContextLoss();
            });
            canvas.remove();
            // An abandoned parse keeps its slot until it settles; only then stop decoders.
            void Promise.allSettled([...loads]).then(() => loader.ktx2Loader?.dispose());
        }
    };
}
