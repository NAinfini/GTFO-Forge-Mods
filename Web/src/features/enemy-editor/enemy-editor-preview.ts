import type {EnemyVisualEntry} from '../../forge/enemy/enemy-visual-library.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {enemyBytesHash} from '../../forge/enemy/enemy-visual-library.ts';
import type {ForgeContentCatalog} from '../../forge/model-library-catalog.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {enemyBoneRegion, type EnemyLimbRegion} from '../../forge/enemy/enemy-editor-model.ts';
import type {EnemyModelAttachment, ModelAttachmentSource} from '../../forge/model-assembly.ts';
import type {EnemyStageTarget} from './enemy-editing.ts';
import {paintModelPart} from '../../shared/render/model-part-appearance.ts';
import {identityModelTransform, type ModelPartAppearance} from '../../forge/composed-model.ts';
import type {EnemyPreviewScene} from './enemy-appearance-sources.ts';

export type {EnemyVisualEntry} from '../../forge/enemy/enemy-visual-library.ts';
import {fetchPreviewAssets} from '../../shared/storage/model-cache.ts';
import {createPreviewLoop, bindPreviewPreferences} from '../../shared/render/preview-loop.ts';
import {createHoverHighlight, type HoverHighlight} from '../../shared/render/hover-highlight.ts';
import {
    enemyAppendageRegion,
    enemyTumorRegions,
    ENEMY_HUMANOID_REGIONS,
    ENEMY_PROPORTION_BONES,
    sameEnemyHoverPart,
    ENEMY_HOVER_ACCENT,
    ENEMY_SELECTED_EMISSIVE,
    ENEMY_SELECTED_MIX
} from './enemy-editor-hover.ts';
import type {EnemyHumanoidRegion, EnemyPreviewRegion, EnemyProportionField, EnemyProportions, EnemyTumorRegion} from './enemy-editor-hover.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {WebGLUnavailableError, watchWebGLContext} from '../../shared/render/webgl-error.ts';
import {mountViewportHelp} from '../../shared/ui/viewport-input/viewport-help.tsx';
import type {AnimationClip, AnimationMixer, Bone, Box3, Group, Material, Matrix4, Mesh, Object3D, SkinnedMesh, Vector3} from 'three';
import type {ViewportCamera} from '../../shared/render/viewport-camera.ts';
import type {TransformControls} from 'three/addons/controls/TransformControls.js';
import type {ModelLoader} from '../../shared/render/model-loader.ts';
import type {makeView} from '../../shared/render/review-render.ts';
import {modelAttachmentPreviewAssemblies, resolveRigidPreviewPath} from '../../shared/render/model-attachment/model-attachment-preview.ts';
import {deformPreviewPart, placeDeformedPreviewPart, type DeformedPreviewPart} from './enemy-skin-preview.ts';
import {createSkinPose} from '../../shared/render/imported-skin-pose.ts';
import {enemySkinMapping} from '../../forge/enemy/enemy-skin-mapping.ts';
import {visualModelFile} from './enemy-appearance-resolution.ts';
import {nativeHierarchyIdentity} from '../../shared/render/model-attachment/model-hierarchy.ts';
import {createModelGlowRenderer} from '../../shared/render/model-glow.ts';
import type {EnemyModelHost} from '../../forge/model-assembly.ts';
import type {Hit, Point, ViewportAction} from '../../shared/ui/viewport-input/actions.ts';
import {buildHitMesh} from '../../forge/model-hit-mesh.ts';
import type {WorkShot} from '../../shared/render/work-capture.ts';
import {settled} from '../../forge/storage/transaction-settle.ts';
import {
    applyEnemyAttachmentPivot,
    beginEnemyAttachmentDrag,
    attachmentTriangles,
    centeredEnemyAttachmentTransform,
    previewTransform,
    readEnemyAttachmentPivot
} from './enemy-attachment-drag.ts';
import type {EnemyAttachmentFit} from '../../forge/enemy/commands/enemy-command-context.ts';
import {paintEnemyCracks} from './enemy-appearance-cracks.ts';
import {cloneMaterialWithShader} from '../../shared/render/material-clone.ts';

export type EnemyPreviewTool = 'select' | 'translate' | 'rotate' | 'scale';
/** 视口里的一圈距离环：半径是米，颜色是 CSS 颜色。只画，不能拖。 */
export interface EnemyPreviewRing {
    radius: number;
    color: string;
}
interface EnemyPreviewAnimation {
    id: string;
    duration: number;
    default: boolean;
}
export interface EnemyPreviewAnimationState {
    options: EnemyPreviewAnimation[];
    selected: string | null;
    playing: boolean;
}
type ReviewView = ReturnType<typeof makeView>;
const isMesh = (node: Object3D): node is Mesh => 'isMesh' in node && node.isMesh === true;
const isSkinnedMesh = (mesh: Mesh): mesh is SkinnedMesh => 'isSkinnedMesh' in mesh && mesh.isSkinnedMesh === true;
const meshMaterials = (mesh: Mesh): Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
const hasWireframe = (material: Material): material is Material & {wireframe: boolean} => 'wireframe' in material && typeof material.wireframe === 'boolean';
function previewOf(entry: EnemyVisualEntry) {
    const preview = entry.resource.preview;
    if (!preview || preview.location.kind !== 'site') throw Error('Enemy visual has no site preview');
    return preview;
}

const headMesh = (name: string) => /head|face|jaw|mandible/i.test(name);
/** 指针拾取节流与地图视图同一约定：移动不逐帧扫场景，拖拽/轨道旋转期间不拾取。 */
const HOVER_PICK_DELAY = 90;
/** 肿瘤半埋在身体里，射线常先打到外壳：比第一个命中点深不超过模型半径这个比例的肿瘤仍算点中。 */
const TUMOR_PICK_DEPTH = 0.08;
/** 游戏里隐形（隐形怪外观定制）在预览里画成半透明，只是示意，不是游戏里的着色器。 */
const GHOST_OPACITY = 0.22;
const isTumorRegion = (region: EnemyPreviewRegion): region is EnemyTumorRegion => region.startsWith('tumor');
/** 画布命中挂上的部件时的命中 id 前缀（区域名不会这样开头）。 */
export const ENEMY_ATTACHMENT_HIT = 'attachment:';
/** 画布上点到的东西：挂上的部件，或模型的一个区域。 */
export type EnemyPreviewPick = {kind: 'attachment'; id: string} | {kind: 'region'; region: EnemyPreviewRegion};
/** 人形部位挂部件时用的主骨骼：原版 19 根核心骨骼里那一段的根（头骨、胸、上臂、大腿）。 */
const REGION_MAIN_BONES: Record<EnemyHumanoidRegion, string> = {
    head: 'Head',
    torso: 'Chest',
    leftArm: 'LeftUpperArm',
    rightArm: 'RightUpperArm',
    leftLeg: 'LeftUpperLeg',
    rightLeg: 'RightUpperLeg'
};

/** Split a humanoid skin into independently selectable render meshes while keeping its one skeleton and materials.
 * 独立部位网格（肿瘤）自成区域，不参与按骨骼的拆分。 */
function splitHumanoidRegions(root: Object3D, own: ReadonlySet<Object3D>): Map<EnemyHumanoidRegion, Object3D[]> {
    const result = new Map<EnemyHumanoidRegion, Object3D[]>(ENEMY_HUMANOID_REGIONS.map(region => [region, []]));
    const meshes: SkinnedMesh[] = [];
    root.traverse(node => {
        if (isMesh(node) && isSkinnedMesh(node) && !own.has(node)) meshes.push(node);
    });
    for (const mesh of meshes) {
        const geometry = mesh.geometry,
            parent = mesh.parent,
            skinIndex = geometry?.attributes?.skinIndex,
            skinWeight = geometry?.attributes?.skinWeight;
        if (!parent || mesh.children.length || Array.isArray(mesh.material) || !geometry?.attributes?.position || !skinIndex || !skinWeight) continue;
        const source = geometry.index
            ? Array.from(geometry.index.array as ArrayLike<number>)
            : Array.from({length: geometry.attributes.position.count}, (_, index) => index);
        const indices = new Map<EnemyHumanoidRegion, number[]>(ENEMY_HUMANOID_REGIONS.map(region => [region, []]));
        const component = (vertex: number, axis: number) =>
            axis === 0
                ? [skinIndex.getX(vertex), skinWeight.getX(vertex)]
                : axis === 1
                  ? [skinIndex.getY(vertex), skinWeight.getY(vertex)]
                  : axis === 2
                    ? [skinIndex.getZ(vertex), skinWeight.getZ(vertex)]
                    : [skinIndex.getW(vertex), skinWeight.getW(vertex)];
        for (let offset = 0; offset + 2 < source.length; offset += 3) {
            const scores = new Map<EnemyHumanoidRegion, number>(ENEMY_HUMANOID_REGIONS.map(region => [region, 0]));
            for (const vertex of [source[offset], source[offset + 1], source[offset + 2]])
                for (let axis = 0; axis < 4; axis++) {
                    const [boneIndex, weight] = component(vertex, axis);
                    if (weight <= 0) continue;
                    const region = enemyBoneRegion(mesh.skeleton.bones[boneIndex]?.name || '');
                    scores.set(region, scores.get(region)! + weight);
                }
            let region: EnemyHumanoidRegion = 'torso',
                score = scores.get(region)!;
            for (const candidate of ENEMY_HUMANOID_REGIONS) {
                const next = scores.get(candidate)!;
                if (next > score) {
                    region = candidate;
                    score = next;
                }
            }
            indices.get(region)!.push(source[offset], source[offset + 1], source[offset + 2]);
        }
        const populated = ENEMY_HUMANOID_REGIONS.filter(region => indices.get(region)!.length > 0);
        if (populated.length < 2) {
            if (populated[0]) result.get(populated[0])!.push(mesh);
            continue;
        }
        for (const region of populated) {
            const clone = mesh.clone(false),
                nextGeometry = geometry.clone();
            nextGeometry.setIndex(indices.get(region)!);
            nextGeometry.clearGroups();
            nextGeometry.addGroup(0, indices.get(region)!.length, 0);
            nextGeometry.computeBoundingBox();
            nextGeometry.computeBoundingSphere();
            clone.geometry = nextGeometry;
            clone.computeBoundingBox();
            clone.computeBoundingSphere();
            clone.name = `${mesh.name}:${region}`;
            parent.add(clone);
            result.get(region)!.push(clone);
        }
        // 原几何属于模型缓存（别的来源、下一次重建还要用），这里只摘下网格，不释放它。
        mesh.removeFromParent();
    }
    for (const [region, targets] of result) if (!targets.length) result.delete(region);
    return result;
}

/** 一个来源里的可选区域：肿瘤网格各自一块，人形按骨骼拆成头、躯干与四肢，无人形骨架按网格分成核心与左右附肢；
 * shell 收下除肿瘤外的全部可见网格。keep 是这个来源负责的肢体区域（null 为整只）：别的区域由另一个来源画，
 * 这里藏起来且不进任何区域。肿瘤和没有蒙皮的网格随躯干（名字像头的随头）。
 * 单独摆放的肿瘤另有自己的来源：那个来源只留它（tumor），其余来源把它藏起来（omit）。 */
function previewRegions(
    root: Object3D,
    humanoid: boolean,
    keep: ReadonlySet<EnemyLimbRegion> | null,
    tumor: EnemyTumorRegion | undefined,
    omit: ReadonlySet<string>
): Map<EnemyPreviewRegion, Object3D[]> {
    const result = new Map<EnemyPreviewRegion, Object3D[]>(),
        add = (region: EnemyPreviewRegion, target: Object3D) => result.set(region, [...(result.get(region) ?? []), target]);
    const meshes = (visible: boolean) => {
        const found: Mesh[] = [];
        root.traverse(node => {
            if (isMesh(node) && (!visible || node.visible)) found.push(node);
        });
        return found;
    };
    const visibleMeshes = () => meshes(true),
        kept = (region: EnemyLimbRegion) => !keep || keep.has(region);
    // 射线拾取不看 visible，藏起来的网格同时退出全部图层，点不到也高亮不到。
    const hide = (mesh: Object3D) => {
        mesh.visible = false;
        mesh.layers.disableAll();
    };
    // 编号取自整份模型的全部 EggSack，遮罩只决定哪些落在本来源里，两个来源的同一编号指向同一个肿瘤。
    const tumors = enemyTumorRegions(meshes(false));
    if (tumor) {
        for (const mesh of meshes(false)) {
            if (tumors.get(mesh) === tumor) add(tumor, mesh);
            else hide(mesh);
        }
        return result;
    }
    for (const [mesh, region] of tumors) {
        if (!kept('torso') || omit.has(region)) hide(mesh);
        else add(region, mesh);
    }
    if (humanoid) {
        const split = new Set<Object3D>();
        for (const [region, targets] of splitHumanoidRegions(root, new Set(tumors.keys())))
            for (const target of targets) {
                split.add(target);
                if (kept(region)) add(region, target);
                else hide(target);
            }
        if (keep)
            for (const mesh of visibleMeshes()) if (!split.has(mesh) && !tumors.has(mesh) && !kept(headMesh(mesh.name || '') ? 'head' : 'torso')) hide(mesh);
    } else {
        root.updateMatrixWorld(true);
        for (const mesh of visibleMeshes()) {
            if (tumors.has(mesh)) continue;
            mesh.geometry.computeBoundingBox();
            const center = mesh.geometry.boundingBox!.getCenter(mesh.position.clone()).applyMatrix4(mesh.matrixWorld);
            add(enemyAppendageRegion(mesh.name, center.x), mesh);
        }
    }
    for (const mesh of visibleMeshes()) if (!tumors.has(mesh)) add('shell', mesh);
    return result;
}

/** One persistent renderer; source switching and head/body assembly never create a second canvas.
 * 悬停往返都以预览自己的语义区域为准：部位行 id 属于编辑器列表，映射由调用方持有。
 * onHover 只有需要列表联动的调用方（敌人编辑器）才订阅，只放预览的宿主不必提供。
 * onSelect 收到点中的区域，点在空处时收到 null；选中态由调用方决定后经 select 画回来。 */
export function mountEnemyPreview(
    host: HTMLElement,
    options: {
        onSelect: (region: EnemyPreviewRegion | null) => void;
        onSelectAttachment?: (id: string) => void;
        onHover?: (region: EnemyPreviewRegion | null) => void;
        onLoaded: () => void;
        onViewport?: (element: HTMLElement | null) => void;
        onTool?: (tool: EnemyPreviewTool) => void;
        onTransform?: (target: EnemyStageTarget, value: ResourceTransform) => void;
        onAnimations?: (state: EnemyPreviewAnimationState) => void;
        onTransformPreview?: (target: EnemyStageTarget, value: ResourceTransform | null) => void;
    }
) {
    const viewport = document.createElement('div');
    viewport.className = 'e1-preview-canvas';
    const status = document.createElement('p');
    status.className = 'e1-preview-status';
    status.setAttribute('role', 'status');
    host.append(viewport, status);
    const unmountHelp = mountViewportHelp(viewport, 'model');
    let engine: typeof import('../review/review-engine.ts'),
        view: ReviewView | undefined,
        controls: ViewportCamera | undefined,
        transform: TransformControls | undefined,
        loader: ModelLoader | undefined,
        root: Group | undefined,
        releasePreferences: (() => void) | undefined;
    let disposed = false,
        visible = true,
        revision = 0,
        request: AbortController | null = null,
        identity = '';
    let glowRenderer: ReturnType<typeof createModelGlowRenderer> | undefined,
        glowVisible = false;
    const disposeGlow = () => {
        glowRenderer?.dispose();
        glowRenderer = undefined;
    };
    let current: EnemyVisualEntry | null = null,
        currentScene: EnemyPreviewScene | null = null;
    let transformTarget: EnemyStageTarget | null = null,
        transformTool: EnemyPreviewTool = 'select';
    let attachmentDrag: {target: EnemyStageTarget; node: Object3D; gesture: NonNullable<ReturnType<typeof beginEnemyAttachmentDrag>>} | null = null;
    let animationSources: {root: Object3D; mixer: AnimationMixer; clips: AnimationClip[]}[] = [],
        animationOptions: EnemyPreviewAnimation[] = [],
        selectedAnimation: string | null = null,
        animationPlaying = false,
        lastAnimationFrame: number | undefined;
    const selectable = new Map<EnemyPreviewRegion, Object3D[]>(),
        selectableNodes = new WeakMap<Object3D, EnemyPreviewRegion>();
    // 来源的根节点与摆放：摆放变了但来源没变时只挪根节点，不重新加载。
    const sourceRoots = new Map<string, Object3D>();
    const modelRoots = new Map<string, Object3D>(),
        modelPivots = new Map<string, Vector3>(),
        attachmentNodes = new WeakMap<Object3D, string>(),
        modelLeaves = new Map<string, Object3D[]>();
    let selectedAttachment: string | null = null;
    // 随骨骼变形的额外部件：每次画之前按挂点重算绑定矩阵，拖动挂点时跟着走。
    const deformed: DeformedPreviewPart[] = [],
        skinPoses: NonNullable<ReturnType<typeof createSkinPose>>[] = [];
    const skinnedMeshOf = (node: Object3D) => {
        let found: SkinnedMesh | undefined;
        node.traverse(child => {
            if (!found && isMesh(child) && isSkinnedMesh(child)) found = child;
        });
        return found;
    };
    const selectionListeners = createListeners();
    // 挂上的部件自己的颜色、发光与裂纹预览；换回原材质的函数都在这里。
    let regionLooks = new Map<EnemyPreviewRegion, ModelPartAppearance>(),
        lookReleases: (() => void)[] = [],
        lookAssemblies: ReturnType<typeof modelAttachmentPreviewAssemblies> = [],
        crackPreview: {id: string; stage: number} | null = null;
    // 敌人自己的发光（默认色或正在看的状态色）：近似画在肿瘤上，没有肿瘤的画在头上。只是网页近似，游戏里以游戏为准。
    let enemyGlow: NonNullable<ModelPartAppearance['glow']> | null = null;
    // 体型：整只放在一层缩放里，摆放手柄仍作用在模型根上。距离环是世界里的米数，不跟着体型缩放。
    let sizeStage: Group | undefined,
        sizeFactor = 1,
        rings: Object3D | undefined,
        ringSpec: readonly EnemyPreviewRing[] = [];
    // 解析好的模型按地址缓存：舞台上的每个来源都是缓存里那一份的骨骼克隆（几何、材质、贴图共用）。
    // 选中、取消选中、按住看原版只会换一种拆法，重搭时不再下载、解析，也不出加载提示。换皮材质直接借缓存里那份的材质。
    // 缓存只留当前场景和预先载好的（原版）场景用到的模型，其余在重搭后释放。
    type ModelTemplate = {scene: Group; animations: AnimationClip[]};
    const templates = new Map<string, ModelTemplate>(),
        shared = new WeakSet<object>();
    let preloaded = new Set<string>(),
        preloadRequest: AbortController | null = null,
        framedAssets = '',
        builds = 0;
    let cloneSkinned: ((source: Object3D) => Object3D) | undefined;
    const cloneTemplate = (scene: Group) => cloneSkinned!(scene) as Group;
    const nodeMaterials = (node: Object3D): Material[] => {
        const material = (node as Partial<Mesh>).material;
        return Array.isArray(material) ? material : material ? [material] : [];
    };
    const textureValues = (material: Material) =>
        Object.values(material).filter(
            (value): value is import('three').Texture => !!value && typeof value === 'object' && (value as {isTexture?: boolean}).isTexture === true
        );
    function markShared(scene: Object3D) {
        scene.traverse(node => {
            const mesh = node as Partial<SkinnedMesh>;
            if (mesh.geometry) shared.add(mesh.geometry);
            if (mesh.skeleton) shared.add(mesh.skeleton);
            for (const material of nodeMaterials(node)) {
                shared.add(material);
                for (const texture of textureValues(material)) shared.add(texture);
            }
        });
    }
    /** 只释放这份场景自己的东西（拆出来的区域几何、克隆骨骼、附加物的上色材质）；缓存共用的留给缓存。 */
    function disposeOwned(target: Object3D) {
        const geometries = new Set<import('three').BufferGeometry>(),
            materials = new Set<Material>(),
            textures = new Set<import('three').Texture>(),
            skeletons = new Set<import('three').Skeleton>();
        target.traverse(node => {
            const mesh = node as Partial<SkinnedMesh>;
            if (mesh.geometry && !shared.has(mesh.geometry)) geometries.add(mesh.geometry);
            if (mesh.skeleton && !shared.has(mesh.skeleton)) skeletons.add(mesh.skeleton);
            for (const material of nodeMaterials(node))
                if (!shared.has(material)) {
                    materials.add(material);
                    for (const texture of textureValues(material)) if (!shared.has(texture)) textures.add(texture);
                }
        });
        for (const geometry of geometries) geometry.dispose();
        for (const material of materials) material.dispose();
        for (const texture of textures) {
            texture.dispose();
            (texture.source?.data as {close?: () => void} | undefined)?.close?.();
        }
        for (const skeleton of skeletons) skeleton.dispose();
    }
    /** 把还没在缓存里的模型下载、核对、解析进缓存；全在缓存里时什么都不做。 */
    async function loadTemplates(entries: readonly EnemyVisualEntry[], modelUrls: readonly string[], signal: AbortSignal) {
        const activeLoader = loader;
        if (!activeLoader) throw new WebGLUnavailableError();
        const entryRows = entries.filter(entry => !templates.has(sourceUrl(entry))),
            models = modelUrls.filter(url => !templates.has(url));
        if (!entryRows.length && !models.length) return;
        const urls = [...new Set(entryRows.flatMap(entry => [sourceUrl(entry), ...entry.textures.map(texture => '/' + texture)]))];
        const assets = await fetchPreviewAssets(urls, signal);
        for (const entry of entryRows) {
            const preview = previewOf(entry),
                bytes = assets.get(new URL(sourceUrl(entry), location.href).href);
            if (!bytes || bytes.byteLength !== preview.bytes || (await enemyBytesHash(new Uint8Array(bytes))) !== preview.sha256)
                throw Error('Published model bytes changed; rebuild the visual catalog.');
        }
        signal.throwIfAborted();
        const release = await activeLoader.prepareAssets([...urls, ...models], signal);
        try {
            for (const url of [...entryRows.map(sourceUrl), ...models]) {
                if (templates.has(url)) continue;
                const gltf = await activeLoader.loadAsync(url, {signal});
                if (disposed || templates.has(url)) {
                    engine.dispose(gltf.scene);
                    if (disposed) return;
                    continue;
                }
                markShared(gltf.scene);
                templates.set(url, {scene: gltf.scene, animations: gltf.animations});
            }
        } finally {
            release();
        }
    }
    function trimTemplates(keep: readonly string[]) {
        const kept = new Set([...keep, ...preloaded]);
        for (const [url, template] of templates)
            if (!kept.has(url)) {
                templates.delete(url);
                engine.dispose(template.scene);
            }
    }
    function disposeTemplates() {
        for (const template of templates.values()) engine.dispose(template.scene);
        templates.clear();
    }
    // 部位缩放：骨骼在加载并摆好默认姿势后的缩放是基准，作者的倍数乘在它上面；换模型时整张表重建。
    let proportions: EnemyProportions = {},
        proportionBones: {bone: Bone; field: EnemyProportionField; base: Vector3}[] = [];
    const applyProportions = () => {
        orbitPivot = null;
        if (!root) return;
        for (const {bone, field, base} of proportionBones) {
            const factor = proportions[field] ?? [1, 1, 1];
            bone.scale.set(base.x * factor[0], base.y * factor[1], base.z * factor[2]);
        }
        root.updateMatrixWorld(true);
        // 蒙皮网格的包围体跟着骨骼走，拾取和取景才对得上放大后的手脚。
        root.traverse(node => {
            if (isMesh(node) && isSkinnedMesh(node)) {
                node.computeBoundingBox();
                node.computeBoundingSphere();
            }
        });
        loop.invalidate();
    };
    // 隐形示意：换入半透明的材质克隆，移开时换回原引用；和悬停高亮同一种做法，高亮叠在它上面。
    let ghost = false,
        pickDepth = 0;
    const ghostSwaps = new Map<Mesh, Material | Material[]>(),
        ghostCache = new Map<Material, Material>();
    const ghostOf = (material: Material) => {
        let copy = ghostCache.get(material);
        if (!copy) {
            copy = cloneMaterialWithShader(material);
            copy.transparent = true;
            copy.opacity = GHOST_OPACITY;
            copy.depthWrite = false;
            ghostCache.set(material, copy);
        }
        return copy;
    };
    const clearGhost = () => {
        for (const [mesh, original] of ghostSwaps) mesh.material = original;
        ghostSwaps.clear();
    };
    const disposeGhost = () => {
        clearGhost();
        for (const copy of ghostCache.values()) copy.dispose();
        ghostCache.clear();
    };
    let wire = false,
        initializing: Promise<void> | null = null,
        installed = '',
        webglUnavailable = false,
        stopWatchingContextLoss = () => {};
    let selectedHighlight: HoverHighlight | null = null,
        hoverHighlight: HoverHighlight | null = null,
        selectedRegion: EnemyPreviewRegion | null = null,
        hoverRegion: EnemyPreviewRegion | null = null,
        hoverPointer: {x: number; y: number} | null = null,
        hoverTimer: ReturnType<typeof setTimeout> | null = null,
        orbiting = false,
        orbitPivot: Vector3 | null = null;
    const paint = () => {
        if (!view || !root || !visible || disposed) return;
        for (const row of deformed) placeDeformedPreviewPart(row);
        for (const pose of skinPoses) pose.apply();
        glowRenderer?.render(view.camera, glowVisible);
        selectionListeners.emit();
    };
    const isRendered = () => !!(root && view && visible && !disposed && viewport.isConnected && viewport.clientWidth > 0 && viewport.clientHeight > 0);
    const markReady = () => {
        if (host.dataset.previewState !== 'loading' || !current || !isRendered()) return;
        host.dataset.previewState = 'ready';
        status.hidden = true;
        options.onLoaded();
    };
    const loop = createPreviewLoop(
        now => {
            if (animationPlaying && lastAnimationFrame !== undefined) {
                const dt = Math.min((now - lastAnimationFrame) / 1000, 0.05);
                for (const source of animationSources) source.mixer.update(dt);
                // 动作在播时部位会动：手柄跟着部位走，拖动中不挪。
                if (pivotNode && !transform?.dragging) placePivot(pivotNode);
            }
            lastAnimationFrame = animationPlaying ? now : undefined;
            paint();
            return animationPlaying;
        },
        {visible: () => visible && !disposed && !document.hidden}
    );
    const publishAnimations = () => {
        if (!disposed) options.onAnimations?.({options: [...animationOptions], selected: selectedAnimation, playing: animationPlaying});
    };
    const applyAnimation = (id: string | null, playing: boolean) => {
        let active = 0;
        selectedAnimation = id;
        for (const source of animationSources) {
            source.mixer.stopAllAction();
            const clip = id ? source.clips.find(row => row.name === id) : undefined;
            if (!clip) continue;
            const action = source.mixer.clipAction(clip);
            action.reset().play();
            action.paused = !playing;
            source.mixer.update(0);
            active++;
        }
        animationPlaying = playing && active > 0;
        lastAnimationFrame = undefined;
        publishAnimations();
        loop.invalidate();
    };
    /** 换一种拆法重搭时接着原来的动作时间播，姿势不跳回第一帧。 */
    const animationTime = () => {
        const source = animationSources[0],
            clip = source?.clips.find(row => row.name === selectedAnimation);
        return source && clip ? source.mixer.clipAction(clip).time : 0;
    };
    const seekAnimation = (time: number) => {
        for (const source of animationSources) {
            const clip = source.clips.find(row => row.name === selectedAnimation);
            if (!clip) continue;
            source.mixer.clipAction(clip).time = time;
            source.mixer.update(0);
        }
        loop.invalidate();
    };
    const setAnimationPlaying = (playing: boolean) => {
        if (!selectedAnimation) return;
        let active = 0;
        for (const source of animationSources) {
            const clip = source.clips.find(row => row.name === selectedAnimation);
            if (!clip) continue;
            source.mixer.clipAction(clip).paused = !playing;
            active++;
        }
        animationPlaying = playing && active > 0;
        lastAnimationFrame = undefined;
        publishAnimations();
        loop.invalidate();
    };
    // 换一套模型（比如按住看原版）时先不报「没有动作」：动作栏留着上一套的内容，新模型载好后由 applyAnimation 换成新的一份，栏不重挂、高度不跳。
    const clearAnimations = (publish = true) => {
        for (const source of animationSources) {
            source.mixer.stopAllAction();
            source.mixer.uncacheRoot(source.root);
        }
        animationSources = [];
        animationOptions = [];
        selectedAnimation = null;
        animationPlaying = false;
        lastAnimationFrame = undefined;
        if (publish) publishAnimations();
    };
    const frameModel = (target: 'selection' | 'all' = 'all') => {
        if (root && view && controls) {
            const box = target === 'selection' ? selectedRegionBounds() : null;
            if (box) engine.frameBox(view, box, controls);
            else engine.frame(view, root, controls);
            loop.invalidate();
        }
    };
    const resize = () => {
        if (!view || disposed || !viewport.clientWidth || !viewport.clientHeight) return;
        const width = viewport.clientWidth,
            height = viewport.clientHeight,
            next = width + 'x' + height;
        if (next === installed) return;
        installed = next;
        view.renderer.setSize(width, height, true);
        view.camera.aspect = width / height;
        view.camera.updateProjectionMatrix();
        paint();
        loop.invalidate();
    };
    const observer = new ResizeObserver(() => {
        resize();
        markReady();
    });
    observer.observe(viewport);
    const intersection = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        lastAnimationFrame = undefined;
        if (visible) {
            resize();
            paint();
            loop.invalidate();
        }
        markReady();
    });
    intersection.observe(viewport);
    const onVisibility = () => {
        if (!document.hidden) {
            resize();
            paint();
            loop.invalidate();
            markReady();
        }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const clear = (publishAnimations = true) => {
        if (attachmentDrag) {
            attachmentDrag.gesture.cancel();
            options.onTransformPreview?.(attachmentDrag.target, null);
            attachmentDrag = null;
        }
        selectable.clear();
        sourceRoots.clear();
        modelRoots.clear();
        modelPivots.clear();
        deformed.length = 0;
        skinPoses.length = 0;
        selectedRegion = null;
        hoverRegion = null;
        host.dataset.selectedPart = '';
        host.dataset.hoverRegion = '';
        delete host.dataset.selectedHighlight;
        delete host.dataset.previewAsset;
        delete host.dataset.previewMaterials;
        // 悬停与隐形克隆必须先换回原材质，engine.dispose 释放的才是真正属于这份场景的资源。
        hoverHighlight?.clear();
        selectedHighlight?.clear();
        disposeGhost();
        releaseLooks();
        modelLeaves.clear();
        proportionBones = [];
        transform?.detach();
        clearAnimations(publishAnimations);
        currentScene = null;
        if (root) {
            root.removeFromParent();
            disposeOwned(root);
            root = undefined;
        }
    };
    function handleContextLost() {
        if (disposed || !view) return;
        // 上下文丢了且没在宽限期内恢复：按创建失败一样处理，而不是继续向一个已失效的画布渲染。
        stopWatchingContextLoss = () => {};
        controls?.dispose();
        clear();
        disposeTemplates();
        transform?.getHelper().removeFromParent();
        transform?.dispose();
        transform = undefined;
        loader?.ktx2Loader?.dispose();
        options.onViewport?.(null);
        disposeGlow();
        view.renderer.domElement.remove();
        view = undefined;
        controls = undefined;
        loader = undefined;
        webglUnavailable = true;
        host.dataset.previewState = 'failed';
        status.hidden = false;
        status.textContent = t('webgl.unavailable');
        options.onLoaded();
    }
    async function initialize() {
        if (view) return;
        if (webglUnavailable) throw new WebGLUnavailableError();
        if (initializing) return initializing;
        initializing = (async () => {
            const [nextEngine, {createTransformGizmo}, skeletonUtils] = await Promise.all([
                import('../review/review-engine.ts'),
                import('../../shared/render/transform-gizmo.ts'),
                import('three/addons/utils/SkeletonUtils.js')
            ]);
            engine = nextEngine;
            cloneSkinned = skeletonUtils.clone;
            if (disposed) return;
            const nextView = engine.makeView(Math.max(1, viewport.clientWidth), Math.max(1, viewport.clientHeight));
            view = nextView;
            glowRenderer = createModelGlowRenderer(nextView.renderer, nextView.scene);
            sizeStage = new engine.THREE.Group();
            sizeStage.scale.setScalar(sizeFactor);
            nextView.scene.add(sizeStage);
            const canvas = nextView.renderer.domElement;
            canvas.setAttribute('aria-label', t('enemy.modelCanvas'));
            viewport.append(canvas);
            stopWatchingContextLoss = watchWebGLContext(nextView.renderer, {restored: () => loop.invalidate(), lost: handleContextLost});
            loader = engine.modelLoader(nextView.renderer);
            // The editor shell owns the single shared input binding and forwards camera actions.
            controls = new engine.ViewportCamera(nextView.camera, canvas, {
                input: !options.onViewport,
                mode: 'model',
                hitTest,
                hasSelection: () => selectedRegion !== null,
                orbitTarget: selectedOrbitTarget,
                onAction: handleInput,
                onFrame: frameModel
            });
            controls.addEventListener('change', () => {
                engine.updateClipping(nextView);
                loop.invalidate();
            });
            controls.addEventListener('start', () => {
                orbiting = true;
                orbitPivot = null;
                stopHoverPick();
                options.onHover?.(null);
            });
            controls.addEventListener('end', () => {
                orbiting = false;
            });
            transform = createTransformGizmo(nextView.camera, canvas, {flipX: true});
            nextView.scene.add(transform.getHelper());
            controls.bindTransform(transform);
            pivot = new engine.THREE.Object3D();
            pivotOffset = new engine.THREE.Matrix4();
            pivotWorld = new engine.THREE.Matrix4();
            nextView.scene.add(pivot);
            pivotBox = new engine.THREE.Box3Helper(new engine.THREE.Box3(), ENEMY_HOVER_ACCENT);
            pivotBox.visible = false;
            pivotBox.renderOrder = 10;
            for (const material of [pivotBox.material].flat()) material.depthTest = false;
            nextView.scene.add(pivotBox);
            transform.addEventListener('change', () => loop.invalidate());
            transform.addEventListener('objectChange', () => {
                followPivot();
                orbitPivot = null;
                root?.updateMatrixWorld(true);
                const node = transformNode();
                if (node && transformTarget) options.onTransformPreview?.(transformTarget, readStageTransform(node, transformTarget));
                loop.invalidate();
            });
            let dragStart: string | null = null;
            transform.addEventListener('mouseDown', () => {
                const node = transformNode();
                dragStart = node && transformTarget ? JSON.stringify(readStageTransform(node, transformTarget)) : null;
                stopHoverPick();
                options.onHover?.(null);
            });
            transform.addEventListener('mouseUp', () => {
                const node = transformNode(),
                    value = node && transformTarget ? readStageTransform(node, transformTarget) : null,
                    start = dragStart;
                dragStart = null;
                if (value && transformTarget && start !== null && JSON.stringify(value) !== start) options.onTransform?.(transformTarget, value);
                if (transformTarget) options.onTransformPreview?.(transformTarget, null);
            });
            const accent = new engine.THREE.Color(ENEMY_HOVER_ACCENT);
            selectedHighlight = createHoverHighlight(accent, {emissive: ENEMY_SELECTED_EMISSIVE, mix: ENEMY_SELECTED_MIX});
            hoverHighlight = createHoverHighlight(accent);
            releasePreferences = bindPreviewPreferences(nextView, controls, () => loop.invalidate());
            options.onViewport?.(canvas);
            resize();
        })();
        try {
            await initializing;
        } finally {
            initializing = null;
        }
    }
    /** 悬停是选中描边之外更弱的一层：只换表面材质，不改选中态、不重建几何；同一区域重复上报直接跳过。
     * 是否因选中而让位由调用方在部位层判定，预览只画收到的区域。 */
    const paintHighlights = () => {
        if (!selectedHighlight || !hoverHighlight || !root) return;
        // Clear in reverse application order, then rebuild all layers. Hover leave therefore never removes selection.
        hoverHighlight.clear();
        selectedHighlight.clear();
        clearGhost();
        if (ghost)
            root.traverse(node => {
                if (isMesh(node) && node.visible) {
                    const current = node.material;
                    ghostSwaps.set(node, current);
                    node.material = Array.isArray(current) ? current.map(ghostOf) : ghostOf(current);
                }
            });
        host.dataset.ghost = ghost ? 'true' : '';
        const selected = selectedRegion ? selectable.get(selectedRegion) : null;
        const selectedPainted = selected?.reduce((count, target) => count + selectedHighlight!.apply(target), 0) ?? 0;
        host.dataset.selectedHighlight = selectedPainted && selectedRegion ? selectedRegion : '';
        const attachment = selectedAttachment ? modelRoots.get(selectedAttachment) : null;
        host.dataset.selectedAttachment = attachment && selectedHighlight.apply(attachment) ? selectedAttachment! : '';
        const region = hoverRegion,
            target = region && region !== selectedRegion ? selectable.get(region) : null;
        host.dataset.hoverRegion = target?.length && region ? region : '';
        for (const object of target ?? []) hoverHighlight.apply(object);
        loop.invalidate();
    };
    const releaseLooks = () => {
        for (const release of lookReleases.reverse()) release();
        lookReleases = [];
    };
    /** 每个部件零件的颜色与发光画上去；「预览裂纹」选中的那个部件按档增加表面裂线。
     *  选中与悬停的高亮叠在材质最上面，所以先把高亮拿掉、换好样子再画回去。 */
    const applyLooks = (assemblies: typeof lookAssemblies) => {
        lookAssemblies = assemblies;
        const looks = new Map(regionLooks);
        if (enemyGlow) {
            const regions = [...selectable.keys()],
                tumors = regions.filter(region => region.startsWith('tumor'));
            for (const region of tumors.length ? tumors : regions.filter(region => region === 'head' || region === 'core'))
                looks.set(region, {...looks.get(region), glow: enemyGlow});
        }
        glowVisible = [...looks.values(), ...assemblies.flatMap(row => row.parts.map(part => part.appearance))].some(
            look => look?.glow && look.glow.brightness > 0
        );
        hoverHighlight?.clear();
        selectedHighlight?.clear();
        clearGhost();
        releaseLooks();
        // 部位自己的颜色与发光先画；部件在骨骼下面，它自己的外观再盖在上面。
        // 区域有重叠（整块外壳包着各段）：具体的区域先画，外壳 / 整只最后只画还没画过的网格，一个网格只画一次。
        const painted = new Set<Object3D>(),
            broad = (region: EnemyPreviewRegion) => region === 'shell' || region === 'full';
        for (const [region, look] of [...looks].sort((a, b) => Number(broad(a[0])) - Number(broad(b[0]))))
            for (const target of selectable.get(region) ?? []) {
                if (painted.has(target)) continue;
                painted.add(target);
                lookReleases.push(paintModelPart(target, look));
            }
        for (const assembly of assemblies) {
            const leaves = modelLeaves.get(assembly.id);
            if (!leaves) continue;
            const crackStage = crackPreview?.id === assembly.id ? crackPreview.stage : 0;
            assembly.parts.forEach((part, index) => {
                const leaf = leaves[index];
                if (!leaf) return;
                if (part.appearance) lookReleases.push(paintModelPart(leaf, part.appearance));
                if (crackStage > 0) lookReleases.push(paintEnemyCracks(leaf, crackStage));
            });
        }
        paintHighlights();
    };
    const setHover = (region: EnemyPreviewRegion | null) => {
        const next = region || null;
        if (sameEnemyHoverPart(next, hoverRegion)) return;
        hoverRegion = next;
        paintHighlights();
    };
    const select = (id: EnemyPreviewRegion | null) => {
        selectedRegion = id || null;
        orbitPivot = null;
        host.dataset.selectedPart = id || '';
        paintHighlights();
    };
    /** Indexed region meshes share the source position buffer, so Box3.setFromObject sees the whole body.
     * Read only the rendered indices; SkinnedMesh.getVertexPosition includes the current pose. */
    function expandByRendered(box: Box3, target: Mesh, vertex: Vector3) {
        target.updateWorldMatrix(true, false);
        const geometry = target.geometry,
            index = geometry.index,
            positions = geometry.attributes.position;
        if (!positions) return;
        const seen = new Set<number>(),
            count = index?.count ?? positions.count;
        for (let offset = 0; offset < count; offset++) {
            const vertexIndex = index ? index.getX(offset) : offset;
            if (seen.has(vertexIndex)) continue;
            seen.add(vertexIndex);
            target.getVertexPosition(vertexIndex, vertex).applyMatrix4(target.matrixWorld);
            box.expandByPoint(vertex);
        }
    }
    function selectedRegionBounds(region = selectedRegion) {
        const targets = region ? selectable.get(region) : null;
        if (!targets?.length) return null;
        const box = new engine.THREE.Box3(),
            vertex = new engine.THREE.Vector3();
        for (const target of targets) {
            if (!isMesh(target)) {
                box.expandByObject(target, true);
                continue;
            }
            expandByRendered(box, target, vertex);
        }
        return box.isEmpty() ? null : box;
    }
    function selectionBounds() {
        if (!root) return null;
        root.updateMatrixWorld(true);
        const attachment = selectedAttachment ? modelRoots.get(selectedAttachment) : null;
        if (attachment) return new engine.THREE.Box3().setFromObject(attachment, true);
        const box = selectedRegionBounds(),
            host = selectedRegion ? hostFor(selectedRegion) : null;
        if (box && host)
            for (const assembly of lookAssemblies) {
                const path = assembly.host.kind === 'enemy' ? assembly.host.childPath : [];
                if (!host.childPath.every((name, index) => path[index] === name)) continue;
                const node = modelRoots.get(assembly.id);
                if (node) box.expandByObject(node, true);
            }
        return box;
    }
    function selectionRect() {
        const box = selectionBounds();
        if (!box || box.isEmpty() || !view) return null;
        const rect = viewport.getBoundingClientRect(),
            point = new engine.THREE.Vector3();
        let left = Infinity,
            top = Infinity,
            right = -Infinity,
            bottom = -Infinity;
        for (const x of [box.min.x, box.max.x])
            for (const y of [box.min.y, box.max.y])
                for (const z of [box.min.z, box.max.z]) {
                    point.set(x, y, z).project(view.camera);
                    const px = rect.left + ((point.x + 1) * rect.width) / 2,
                        py = rect.top + ((1 - point.y) * rect.height) / 2;
                    left = Math.min(left, px);
                    right = Math.max(right, px);
                    top = Math.min(top, py);
                    bottom = Math.max(bottom, py);
                }
        return {left, top, right, bottom, width: right - left, height: bottom - top};
    }
    function revealSelection(area: {left: number; top: number; right: number; bottom: number}) {
        const rect = selectionRect(),
            box = selectionBounds();
        if (!rect || !box || !view || !controls) return;
        const dx =
            rect.width > area.right - area.left
                ? (area.left + area.right - rect.left - rect.right) / 2
                : rect.left < area.left
                  ? area.left - rect.left
                  : rect.right > area.right
                    ? area.right - rect.right
                    : 0;
        const dy =
            rect.height > area.bottom - area.top
                ? (area.top + area.bottom - rect.top - rect.bottom) / 2
                : rect.top < area.top
                  ? area.top - rect.top
                  : rect.bottom > area.bottom
                    ? area.bottom - rect.bottom
                    : 0;
        if ((Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) || !viewport.clientWidth || !viewport.clientHeight) return;
        const center = box.getCenter(new engine.THREE.Vector3()),
            projected = center.clone().project(view.camera);
        projected.x += (dx / viewport.clientWidth) * 2;
        projected.y -= (dy / viewport.clientHeight) * 2;
        const shift = center.sub(projected.unproject(view.camera));
        view.camera.position.add(shift);
        controls.target.add(shift);
        controls.update();
        loop.invalidate();
    }
    /** Cache the selected center for one orbit gesture; framing recomputes the current posed bounds. */
    function selectedOrbitTarget(): Vector3 | null {
        if (orbitPivot) return orbitPivot;
        const box = selectedRegionBounds();
        return box ? (orbitPivot = box.getCenter(new engine.THREE.Vector3())) : null;
    }
    const regionOf = (object: Object3D) => {
        let node: Object3D | null = object,
            region: EnemyPreviewRegion | undefined;
        while (node && !region) {
            region = selectableNodes.get(node);
            node = node.parent;
        }
        return region ?? null;
    };
    const attachmentOf = (object: Object3D) => {
        for (let node: Object3D | null = object; node; node = node.parent) {
            const id = attachmentNodes.get(node);
            if (id) return id;
        }
        return null;
    };
    /** 点选、悬停与右键共用同一条射线路径，避免出现第二套命中测试：先看是不是挂上的部件，再看区域。 */
    function pickAt(point: {x: number; y: number}): EnemyPreviewPick | null {
        if (!root || !view) return null;
        const width = viewport.clientWidth,
            height = viewport.clientHeight;
        if (!width || !height) return null;
        const ray = new engine.THREE.Raycaster();
        ray.firstHitOnly = true;
        ray.setFromCamera(new engine.THREE.Vector2((point.x / width) * 2 - 1, 1 - (point.y / height) * 2), view.camera);
        const hits = ray.intersectObject(root, true),
            first = hits[0];
        if (!first) return null;
        const attachment = attachmentOf(first.object);
        if (attachment) return {kind: 'attachment', id: attachment};
        const tumor = hits.find(hit => hit.distance <= first.distance + pickDepth && isTumorRegion(regionOf(hit.object) ?? 'full'));
        const region = regionOf((tumor ?? first).object);
        return region ? {kind: 'region', region} : null;
    }
    function pickRegion(point: {x: number; y: number}): EnemyPreviewRegion | null {
        const pick = pickAt(point);
        return pick?.kind === 'region' ? pick.region : null;
    }
    /** 部位挂部件的骨骼路径：人形部位取那一段的核心骨骼，没有时取这一段最浅的骨骼；单块身体（shell）按躯干找。
     *  其余部位（肿瘤、无人形骨架的附肢、整只）在模型里没有可认的那一段骨骼，返回 null。 */
    function hostFor(region: EnemyPreviewRegion): EnemyModelHost | null {
        const wanted = region === 'shell' ? 'torso' : region;
        if (!(ENEMY_HUMANOID_REGIONS as readonly string[]).includes(wanted)) return null;
        const humanoid = wanted as EnemyHumanoidRegion,
            owners = currentScene?.sources.filter(source => !source.tumor && (!source.regions || source.regions.includes(humanoid as EnemyLimbRegion))) ?? [];
        const roots = owners.flatMap(source => {
            const node = sourceRoots.get(source.key);
            return node ? [node] : [];
        });
        const bones: {name: string; path: string[]; indices: number[]}[] = [];
        for (const container of roots)
            container.traverse(node => {
                if (!(node as Bone).isBone) return;
                const identity = nativeHierarchyIdentity(node);
                if (identity && enemyBoneRegion(identity.name) === humanoid)
                    bones.push({name: identity.name, path: identity.path.split('/'), indices: identity.indices});
            });
        const best = bones.find(bone => bone.name === REGION_MAIN_BONES[humanoid]) ?? bones.sort((a, b) => a.path.length - b.path.length)[0];
        return best ? {kind: 'enemy', childPath: best.path, childIndices: best.indices} : null;
    }
    /** 原版肢体挂部件的骨骼路径：模型里恰好有一根叫这个名字的骨骼时是它的路径；没有或重名时是 null。 */
    function boneHost(name: string): EnemyModelHost | null {
        const found = new Map<string, {path: string[]; indices: number[]}>();
        for (const source of currentScene?.sources ?? []) {
            const container = source.tumor ? undefined : sourceRoots.get(source.key);
            container?.traverse(node => {
                if (!(node as Bone).isBone) return;
                const identity = nativeHierarchyIdentity(node);
                if (identity?.name === name)
                    found.set(identity.path + '\0' + identity.indices.join('.'), {path: identity.path.split('/'), indices: identity.indices});
            });
        }
        if (found.size !== 1) return null;
        const [only] = found.values();
        return {kind: 'enemy', childPath: only!.path, childIndices: only!.indices};
    }
    /** 这根挂点骨骼和它下面所有骨骼（模型里真实的层级与顺序）；挂点在模型里找不到或重名时是空表。 */
    function boneChoices(host: EnemyModelHost): {name: string; host: EnemyModelHost; depth: number}[] {
        if (!host.childPath.length) return [];
        const targets = [
            ...new Set(
                [...sourceRoots.values()].flatMap(source => {
                    const target = resolveRigidPreviewPath(source, host.childPath, host.childIndices);
                    return target ? [target] : [];
                })
            )
        ];
        if (targets.length !== 1) return [];
        const rows: {name: string; host: EnemyModelHost; depth: number}[] = [];
        const walk = (node: Object3D, depth: number) => {
            const identity = (node as Bone).isBone ? nativeHierarchyIdentity(node) : null;
            if (identity) rows.push({name: identity.name, host: {kind: 'enemy', childPath: identity.path.split('/'), childIndices: identity.indices}, depth});
            for (const child of node.children) walk(child, identity ? depth + 1 : depth);
        };
        walk(targets[0]!, 0);
        return rows;
    }
    const stopHoverPick = () => {
        hoverPointer = null;
        if (hoverTimer) {
            clearTimeout(hoverTimer);
            hoverTimer = null;
        }
    };
    const hoverLeave = () => {
        stopHoverPick();
        options.onHover?.(null);
    };
    const hoverMove = (event: PointerEvent) => {
        if (disposed || orbiting || event.buttons !== 0 || event.pointerType === 'touch') return;
        if (transform?.axis) {
            stopHoverPick();
            options.onHover?.(null);
            return;
        }
        const rect = viewport.getBoundingClientRect();
        hoverPointer = {x: event.clientX - rect.left, y: event.clientY - rect.top};
        if (hoverTimer) return;
        hoverTimer = setTimeout(() => {
            hoverTimer = null;
            const pending = hoverPointer;
            hoverPointer = null;
            if (!pending || disposed || orbiting) return;
            options.onHover?.(pickRegion(pending));
        }, HOVER_PICK_DELAY);
    };
    viewport.addEventListener('pointermove', hoverMove, {passive: true});
    viewport.addEventListener('pointerleave', hoverLeave, {passive: true});
    const showWire = (value: boolean) => {
        const materials = [...ghostCache.values(), ...[...ghostSwaps.values()].flat()];
        root?.traverse(node => {
            if (isMesh(node)) materials.push(...meshMaterials(node));
        });
        for (const material of materials) if (hasWireframe(material)) material.wireframe = value;
    };
    // 最近一次加载：截图要等舞台上是当前这份草稿的样子。
    let loading: Promise<void> = Promise.resolve();
    const whenLoaded = async () => {
        for (;;) {
            const pending = loading;
            await settled(pending); // 这次加载的失败由发起 show 的调用方报告；这里只等它落定
            if (pending === loading) return;
        }
    };
    // 高亮是换材质画的，不是场景里的东西：它跟着辅助物一起藏时，这个空物体的可见性说明这张图要不要高亮。
    let highlightSwitch: Object3D | undefined;
    /** 截图从哪个场景画（卡片图与看图命令共用）：和屏幕上同一个场景，辅助物藏起时高亮也不画。 */
    const shotStage = (): Omit<WorkShot, 'subject' | 'direction'> | null => {
        const now = view;
        if (disposed || !now || !root) return null;
        const {renderer, scene} = now,
            overlay = (highlightSwitch ??= new engine.THREE.Object3D());
        return {
            renderer,
            scene,
            camera: now.camera,
            hide: [overlay, ...(transform ? [transform.getHelper()] : []), ...(pivotBox ? [pivotBox] : [])],
            render: (camera, width, height, pixels) => {
                if (!overlay.visible) {
                    hoverHighlight?.clear();
                    selectedHighlight?.clear();
                }
                try {
                    for (const row of deformed) placeDeformedPreviewPart(row);
                    for (const pose of skinPoses) pose.apply();
                    if (glowVisible && glowRenderer) return glowRenderer.capture(camera, width, height, pixels);
                    const target = new engine.THREE.WebGLRenderTarget(width, height);
                    target.texture.colorSpace = renderer.outputColorSpace;
                    try {
                        renderer.setRenderTarget(target);
                        renderer.clear(true, true, true);
                        renderer.render(scene, camera);
                        renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
                    } finally {
                        target.dispose();
                    }
                } finally {
                    if (!overlay.visible) paintHighlights();
                }
            }
        };
    };
    /** 一处东西在画面里占的范围（世界坐标）：一个区域、一个挂上的部件，或一根骨骼和它下面的一段；null 是整只连同距离环。没画出来时是 null。 */
    const drawnBounds = (what: {region: EnemyPreviewRegion} | {attachment: string} | {bone: EnemyModelHost} | null): Box3 | null => {
        if (!root) return null;
        root.updateWorldMatrix(true, true);
        const box = new engine.THREE.Box3();
        if (!what) {
            box.setFromObject(root, true);
            if (rings) box.expandByObject(rings);
        } else if ('region' in what) return selectedRegionBounds(what.region);
        else if ('attachment' in what) {
            const node = modelRoots.get(what.attachment);
            if (node) box.setFromObject(node, true);
        } else {
            const nodes = [...sourceRoots.values()].flatMap(source => resolveRigidPreviewPath(source, what.bone.childPath, what.bone.childIndices) ?? []);
            for (const node of nodes) node.traverse(child => box.expandByPoint(child.getWorldPosition(new engine.THREE.Vector3())));
            // Bones are points: the flesh around them is about this thick.
            if (nodes.length) box.expandByScalar(0.15);
        }
        return box.isEmpty() ? null : box;
    };

    const applyTransform = (node: Object3D, value: ResourceTransform) => {
        const display = previewTransform(value);
        node.position.set(...display.position);
        node.quaternion.set(...display.rotation);
        node.scale.set(...display.scale);
        node.updateMatrixWorld(true);
    };
    const transformNode = (): Object3D | null => {
        if (!root || !transformTarget) return null;
        if (transformTarget === 'full') return root;
        if (transformTarget.startsWith(ENEMY_ATTACHMENT_HIT)) return modelRoots.get(transformTarget.slice(ENEMY_ATTACHMENT_HIT.length)) ?? null;
        const source = currentScene?.sources.find(row => row.tumor === transformTarget || row.regions?.includes(transformTarget as EnemyLimbRegion));
        return source ? (sourceRoots.get(source.key) ?? null) : null;
    };
    // 手柄挂在一个代理点上，代理点放在所摆对象画出来的部分的中心（选头部时就在头上，而不是在模型根所在的脚底）；
    // 拖代理点时按记下的相对矩阵把对象本身跟过去，存下来的仍是对象根的摆放。
    // 和装备工坊一样，所摆对象外面画一个包围盒，拖动时跟着走。
    let pivot: Object3D | undefined,
        pivotNode: Object3D | null = null,
        pivotOffset: Matrix4 | undefined,
        pivotWorld: Matrix4 | undefined,
        pivotBox: import('three').Box3Helper | undefined;
    function renderedBox(node: Object3D): Box3 {
        node.updateWorldMatrix(true, true);
        const box = pivotBox?.box.makeEmpty() ?? new engine.THREE.Box3(),
            vertex = new engine.THREE.Vector3();
        node.traverseVisible(child => {
            if (isMesh(child)) expandByRendered(box, child, vertex);
        });
        if (pivotBox) pivotBox.visible = !box.isEmpty();
        return box;
    }
    function placePivot(node: Object3D) {
        if (!pivot || !pivotOffset) return;
        const box = renderedBox(node),
            vertex = new engine.THREE.Vector3(),
            origin = new engine.THREE.Vector3();
        node.matrixWorld.decompose(origin, pivot.quaternion, pivot.scale);
        pivot.position.copy(box.isEmpty() ? origin : box.getCenter(vertex));
        pivot.updateMatrixWorld(true);
        pivotOffset.copy(pivot.matrixWorld).invert().multiply(node.matrixWorld);
        pivotNode = node;
    }
    function followPivot() {
        const node = pivotNode;
        if (!node || !pivot || !pivotOffset || !pivotWorld) return;
        pivot.updateMatrixWorld(true);
        pivotWorld.multiplyMatrices(pivot.matrixWorld, pivotOffset);
        if (node.parent) {
            node.parent.updateWorldMatrix(true, false);
            pivotWorld.premultiply(new engine.THREE.Matrix4().copy(node.parent.matrixWorld).invert());
        }
        pivotWorld.decompose(node.position, node.quaternion, node.scale);
        node.updateMatrixWorld(true);
        renderedBox(node);
    }
    const syncTransform = () => {
        const node = transformNode(),
            shown = transformTool !== 'select' && node ? node : null;
        if (!transform || !pivot) return;
        if (shown) {
            transform.enabled = true;
            transform.setMode(transformTool === 'select' ? 'translate' : transformTool);
            transform.setSpace(transformTool === 'scale' ? 'local' : 'world');
            if (!transform.dragging) placePivot(shown);
            if (transform.object !== pivot) transform.attach(pivot);
        } else {
            transform.detach();
            transform.enabled = false;
            pivotNode = null;
            if (pivotBox) pivotBox.visible = false;
        }
        host.dataset.gizmo = shown && transformTarget ? transformTarget : '';
        loop.invalidate();
    };
    const readTransform = (node: Object3D): ResourceTransform => {
        node.quaternion.normalize();
        return {
            position: [-node.position.x, node.position.y, node.position.z],
            rotation: [node.quaternion.x, -node.quaternion.y, -node.quaternion.z, node.quaternion.w],
            scale: node.scale.toArray()
        };
    };
    const readStageTransform = (node: Object3D, target: EnemyStageTarget): ResourceTransform => {
        const pivot = target.startsWith(ENEMY_ATTACHMENT_HIT) ? modelPivots.get(target.slice(ENEMY_ATTACHMENT_HIT.length)) : undefined;
        return pivot ? readEnemyAttachmentPivot(node, pivot) : readTransform(node);
    };
    const handleInput = (action: ViewportAction) => {
        if (action.type === 'cancel' && attachmentDrag) {
            attachmentDrag.gesture.cancel();
            options.onTransformPreview?.(attachmentDrag.target, null);
            attachmentDrag = null;
            loop.invalidate();
            return;
        }
        if (action.type === 'move' && action.handle === null && action.id.startsWith(ENEMY_ATTACHMENT_HIT)) {
            if (action.phase === 'start' && view) {
                const node = modelRoots.get(action.id.slice(ENEMY_ATTACHMENT_HIT.length));
                const gesture = node
                    ? beginEnemyAttachmentDrag(
                          node,
                          view.camera,
                          {x: action.at.x - action.totalDx, y: action.at.y - action.totalDy},
                          {width: viewport.clientWidth, height: viewport.clientHeight},
                          action.vertical
                      )
                    : null;
                if (node && gesture) {
                    attachmentDrag = {target: action.id as EnemyStageTarget, node, gesture};
                    setAnimationPlaying(false);
                    stopHoverPick();
                } else if (node) notify(t('enemy.partEditor.dragUnavailable'), {type: 'warning', id: 'enemy-drag-unavailable'});
            }
            const drag = attachmentDrag;
            if (!drag) return;
            if (action.phase === 'cancel') drag.gesture.cancel();
            else drag.gesture.move(action.at);
            const value = readStageTransform(drag.node, drag.target);
            if (action.phase === 'end' || action.phase === 'cancel') {
                attachmentDrag = null;
                if (action.phase === 'end') options.onTransform?.(drag.target, value);
                options.onTransformPreview?.(drag.target, null);
            } else options.onTransformPreview?.(drag.target, value);
            orbitPivot = null;
            loop.invalidate();
            return;
        }
        if (action.type === 'move') transform?.setRotationSnap(action.modifiers.shift ? Math.PI / 12 : null);
        if (controls?.handleAction(action)) return;
        if (action.type === 'tool') {
            options.onTool?.(action.tool === 'move' ? 'translate' : action.tool);
            return;
        }
        if (action.type === 'select') {
            if (action.id?.startsWith(ENEMY_ATTACHMENT_HIT) && options.onSelectAttachment) {
                options.onSelectAttachment(action.id.slice(ENEMY_ATTACHMENT_HIT.length));
                return;
            }
            const region = action.id && selectable.has(action.id as EnemyPreviewRegion) ? (action.id as EnemyPreviewRegion) : null;
            options.onSelect(region);
        }
    };
    const hitTest = (point: Point): Hit => {
        if (transform?.enabled && transform.object && transform.axis) return {kind: 'handle', id: transformTarget ?? 'transform', axis: transform.axis};
        const pick = pickAt(point);
        if (pick?.kind === 'attachment') return {kind: 'object', id: ENEMY_ATTACHMENT_HIT + pick.id, selected: pick.id === selectedAttachment};
        return pick ? {kind: 'object', id: pick.region, selected: pick.region === selectedRegion} : {kind: 'empty'};
    };
    const sourceUrl = (entry: EnemyVisualEntry) => '/' + previewOf(entry).location.path + '?v=' + entry.cacheRevision;
    /** 供体模型里身体表面的材质：最大那块单材质蒙皮网格的材质。 */
    const donorMaterial = (scene: Object3D): Material | null => {
        let best: Mesh | null = null,
            size = -1;
        scene.traverse(node => {
            if (isMesh(node) && isSkinnedMesh(node) && !Array.isArray(node.material) && !/^eggsack/i.test(node.name)) {
                const count = node.geometry.index?.count ?? node.geometry.attributes.position?.count ?? 0;
                if (count > size) {
                    best = node;
                    size = count;
                }
            }
        });
        return best ? ((best as Mesh).material as Material) : null;
    };

    async function showSources(scene: EnemyPreviewScene, catalog: ForgeContentCatalog, attachments: readonly EnemyModelAttachment[]) {
        const {sources} = scene;
        ghost = scene.ghost;
        orbitPivot = null;
        const modelAssemblies = modelAttachmentPreviewAssemblies(attachments);
        const materialKey = (source: EnemyPreviewScene['sources'][number]) =>
            Object.entries(source.materials)
                .map(([region, entry]) => region + '=' + entry!.assetId)
                .join(',');
        const next =
            sources
                .map(source =>
                    [
                        source.key,
                        source.entry.resource.reference.id,
                        source.entry.resource.reference.revision,
                        source.regions?.join('+') ?? '*',
                        source.tumor ?? '',
                        source.omitTumors.join('+'),
                        materialKey(source)
                    ].join(':')
                )
                .join('|') +
            '|models:' +
            JSON.stringify(attachments.map(({id, host, source, deform}) => [id, host, source, deform ?? false]));
        if (disposed) return;
        if (identity === next) {
            currentScene = scene;
            if (root) applyTransform(root, scene.whole);
            for (const source of sources) {
                const target = sourceRoots.get(source.key);
                if (target) applyTransform(target, source.local);
            }
            for (const assembly of modelAssemblies) {
                const target = modelRoots.get(assembly.id),
                    pivot = modelPivots.get(assembly.id);
                if (target && pivot) applyEnemyAttachmentPivot(target, assembly.transform, pivot);
            }
            syncTransform();
            applyLooks(modelAssemblies);
            return;
        }
        const previousAnimation = selectedAnimation,
            previousPlaying = animationPlaying,
            previousTime = animationTime();
        identity = next;
        current = sources[0]?.entry ?? null;
        const token = ++revision;
        request?.abort();
        request = new AbortController();
        const signal = request.signal;
        const uniqueEntries = [
            ...new Map(sources.flatMap(source => [source.entry, ...Object.values(source.materials)]).map(entry => [entry!.assetId, entry!])).values()
        ];
        const modelUrls = [...new Set(modelAssemblies.flatMap(assembly => assembly.parts.map(part => '/' + part.file + '?v=' + part.revision)))];
        const sceneUrls = [...uniqueEntries.map(sourceUrl), ...modelUrls];
        // 换一种拆法（选中、取消选中、按住看原版）用的都是已经载好的模型：直接在同一场景里重搭，不出加载提示、不重新取景。
        const missing = sceneUrls.some(url => !templates.has(url));
        if (missing) {
            host.dataset.previewState = 'loading';
            status.hidden = false;
            status.textContent = t('enemy.loadingModel');
        }
        try {
            await initialize();
            if (disposed || token !== revision) return;
            const activeView = view;
            if (!loader || !activeView) throw new WebGLUnavailableError();
            for (const entry of uniqueEntries) catalog.assertResourceAvailable(entry.resource.reference, 'preview');
            await loadTemplates(uniqueEntries, modelUrls, signal);
            if (disposed || token !== revision) return;
            const keptRegion = selectedRegion;
            clear(false);
            currentScene = scene;
            const composite = new engine.THREE.Group();
            try {
                const materials = new Map<string, Material>();
                for (const entry of new Map(sources.flatMap(source => Object.values(source.materials)).map(entry => [entry!.assetId, entry!])).values()) {
                    const donor = templates.get(sourceUrl(entry))!.scene;
                    const material = donorMaterial(donor);
                    if (!material) throw Error(t('enemy.appearanceMaterialUnavailable', {source: entry.name}));
                    if (hasWireframe(material)) material.wireframe = wire;
                    materials.set(entry.assetId, material);
                }
                for (const source of sources) {
                    const entry = source.entry,
                        template = templates.get(sourceUrl(entry))!,
                        scene = cloneTemplate(template.scene);
                    scene.traverse(node => {
                        const field = (ENEMY_PROPORTION_BONES as Record<string, EnemyProportionField>)[node.name];
                        if (field && (node as Bone).isBone) proportionBones.push({bone: node as Bone, field, base: node.scale.clone()});
                    });
                    const regions = previewRegions(
                        scene,
                        entry.anatomy === 'humanoid',
                        source.regions ? new Set(source.regions) : null,
                        source.tumor,
                        new Set(source.omitTumors)
                    );
                    let visibleMeshes = 0;
                    scene.traverse(node => {
                        if (isMesh(node) && node.visible) {
                            visibleMeshes++;
                            for (const material of meshMaterials(node)) if (hasWireframe(material)) material.wireframe = wire;
                        }
                    });
                    // 身体换成了没有这个肿瘤的模型时，这个肿瘤的摆放没有东西可画。
                    if (!visibleMeshes && source.tumor) {
                        disposeOwned(scene);
                        continue;
                    }
                    if (!visibleMeshes) {
                        disposeOwned(scene);
                        throw Error(t('enemy.appearancePartUnavailable', {source: entry.name}));
                    }
                    animationSources.push({root: scene, mixer: new engine.THREE.AnimationMixer(scene), clips: template.animations});
                    for (const [region, donor] of Object.entries(source.materials)) {
                        const material = materials.get(donor!.assetId)!;
                        for (const target of regions.get(region as EnemyLimbRegion) ?? []) if (isMesh(target)) target.material = material;
                    }
                    applyTransform(scene, source.local);
                    sourceRoots.set(source.key, scene);
                    // 没落进具体区域的网格点中时回到整只；shell 只用于高亮，点选落在更具体的区域上。
                    scene.traverse(node => selectableNodes.set(node, 'full'));
                    selectable.set('full', [...(selectable.get('full') ?? []), scene]);
                    for (const [region, targets] of regions) {
                        selectable.set(region, [...(selectable.get(region) ?? []), ...targets]);
                        if (region !== 'shell') for (const target of targets) target.traverse(node => selectableNodes.set(node, region));
                    }
                    composite.add(scene);
                }
                for (const assembly of modelAssemblies) {
                    if (assembly.host.kind !== 'enemy') continue;
                    const host = assembly.host;
                    if (assembly.missingParts) {
                        notify(t('enemy.modelAttachment.previewSourceMissing', {name: assembly.name, count: assembly.missingParts}), {
                            type: 'warning',
                            id: 'enemy-model-source-' + assembly.id
                        });
                    }
                    const candidates = host.childPath.length
                        ? [
                              ...new Set(
                                  [...sourceRoots.values()].flatMap(source => {
                                      const target = resolveRigidPreviewPath(source, host.childPath, host.childIndices);
                                      return target ? [target] : [];
                                  })
                              )
                          ]
                        : [composite];
                    if (candidates.length !== 1) {
                        notify(t('enemy.modelAttachment.previewPathMissing', {name: assembly.name}), {type: 'warning', id: 'enemy-model-host-' + assembly.id});
                        continue;
                    }
                    const wrapper = new engine.THREE.Group();
                    wrapper.name = 'model:' + assembly.id;
                    const content = new engine.THREE.Group();
                    content.name = 'model-content:' + assembly.id;
                    wrapper.add(content);
                    const leaves: Object3D[] = [];
                    modelLeaves.set(assembly.id, leaves);
                    const attachment = attachments.find(row => row.id === assembly.id),
                        bending: Object3D[] = [];
                    for (const [index, part] of assembly.parts.entries()) {
                        const scene = cloneTemplate(templates.get('/' + part.file + '?v=' + part.revision)!.scene);
                        if (attachment?.deform) bending.push(scene);
                        scene.traverse(node => {
                            if (isMesh(node)) for (const material of meshMaterials(node)) if (hasWireframe(material)) material.wireframe = wire;
                        });
                        const child = new engine.THREE.Group();
                        child.name = `${assembly.id}:${index}`;
                        child.matrix.fromArray(part.matrix);
                        child.matrixAutoUpdate = false;
                        child.add(scene);
                        content.add(child);
                        leaves[index] = child;
                    }
                    content.updateMatrixWorld(true);
                    const bounds = new engine.THREE.Box3().setFromObject(content, true),
                        pivot = bounds.isEmpty() ? new engine.THREE.Vector3() : bounds.getCenter(new engine.THREE.Vector3());
                    content.position.copy(pivot).multiplyScalar(-1);
                    applyEnemyAttachmentPivot(wrapper, assembly.transform, pivot);
                    candidates[0]!.add(wrapper);
                    modelRoots.set(assembly.id, wrapper);
                    attachmentNodes.set(wrapper, assembly.id);
                    modelPivots.set(assembly.id, pivot);
                    // 随骨骼变形：部件的蒙皮网格改用这只敌人的骨骼，骨骼对应与导出、游戏读同一份映射。
                    if (attachment?.deform && attachment.source.kind === 'native') {
                        const partModel = attachment.source.locator.resourceName;
                        const targets = sources.flatMap(source => {
                            const model = visualModelFile(source.entry),
                                root = sourceRoots.get(source.key);
                            return model && root && enemySkinMapping(partModel, model) ? [{root, pairs: enemySkinMapping(partModel, model)!}] : [];
                        });
                        const result = targets.length
                            ? bending.map(scene => deformPreviewPart(engine.THREE, scene, [targets[0]!.root], targets[0]!.pairs))
                            : ['target-bone-missing' as const];
                        for (const row of result) if (typeof row !== 'string') deformed.push(row);
                        if (result.some(row => typeof row === 'string'))
                            notify(t('enemy.modelAttachment.previewDeformMissing', {name: assembly.name}), {
                                type: 'warning',
                                id: 'enemy-model-deform-' + assembly.id
                            });
                    }
                    // 蒙皮模型：每根模型骨抄对应宿主骨的转动（和游戏里的 PoseCopy 同一语义），随预览动作动；对不上宿主骨时留在绑定姿态。
                    if (attachment?.skin) {
                        const binding = attachment.skin,
                            skinned = skinnedMeshOf(content),
                            body = [...sourceRoots.values()].find(source =>
                                binding.links.every(link => resolveRigidPreviewPath(source, link.host.childPath, link.host.childIndices))
                            );
                        const own = skinned?.skeleton.bones,
                            modelBones = own && binding.links.map(link => own.find(bone => bone.name === link.model));
                        const pose =
                            skinned && body && modelBones && !modelBones.includes(undefined)
                                ? createSkinPose({
                                      links: binding.links,
                                      modelBones: modelBones as Object3D[],
                                      modelRoot: skinned.parent!,
                                      hostRoot: body,
                                      hostBones: binding.links.map(link => resolveRigidPreviewPath(body, link.host.childPath, link.host.childIndices)!)
                                  })
                                : null;
                        if (pose) skinPoses.push(pose);
                    }
                }
            } catch (error) {
                disposeOwned(composite);
                throw error;
            }
            root = composite;
            applyTransform(root, scene.whole);
            (sizeStage ?? activeView.scene).add(root);
            applyProportions();
            resize();
            // 只有换了模型才重新取景；同一套模型换拆法时镜头不动。
            const framing = uniqueEntries
                .map(entry => entry.assetId)
                .sort()
                .join('+');
            if (framing !== framedAssets) {
                framedAssets = framing;
                frameModel();
            }
            trimTemplates(sceneUrls);
            const first = animationSources[0]?.clips ?? [],
                seen = new Set<string>();
            animationOptions = [];
            // The first clip of each name that every source has.
            for (const clip of first) {
                if (!clip.name || seen.has(clip.name) || !animationSources.every(source => source.clips.some(candidate => candidate.name === clip.name)))
                    continue;
                seen.add(clip.name);
                animationOptions.push({id: clip.name, duration: clip.duration, default: clip.name === current?.defaultAnimation});
            }
            const nextAnimation = animationOptions.some(option => option.id === previousAnimation)
                ? previousAnimation
                : (animationOptions.find(option => option.default)?.id ?? animationOptions[0]?.id ?? null);
            applyAnimation(nextAnimation, previousPlaying);
            if (nextAnimation === previousAnimation) seekAnimation(previousTime);
            syncTransform();
            pickDepth = new engine.THREE.Box3().setFromObject(root).getBoundingSphere(new engine.THREE.Sphere()).radius * TUMOR_PICK_DEPTH;
            // 重搭前选中的部位接着亮着：选中态归调用方管，这里只是不让重搭把它抹掉。
            if (keptRegion && selectable.has(keptRegion)) select(keptRegion);
            paint();
            applyLooks(modelAssemblies);
            host.dataset.previewAsset = [...new Set(sources.map(source => source.entry.assetId))].join('+');
            host.dataset.previewMaterials = sources
                .flatMap(source => Object.entries(source.materials).map(([region, donor]) => region + '=' + donor!.assetId))
                .join(',');
            host.dataset.previewBuilds = String(++builds);
            markReady();
            loop.invalidate();
        } catch (error) {
            if (disposed || token !== revision) return;
            clear();
            identity = '';
            host.dataset.previewState = 'failed';
            if (error instanceof WebGLUnavailableError) {
                // 3D 视图无法创建：不再在每次选择模型时重新尝试构建渲染器，改为在视口区域展示常驻提示。
                webglUnavailable = true;
                status.hidden = false;
                status.textContent = error.message;
            } else {
                status.hidden = true;
                console.error('Enemy preview failed:', error);
                notify(t('enemy.modelFailed'), {id: 'enemy-preview-error'});
            }
            options.onLoaded();
        }
    }

    return {
        /** 按来源加载：一个来源是整只模型，或只画它负责的几个肢体区域。 */
        show(scene: EnemyPreviewScene, catalog: ForgeContentCatalog, attachments: readonly EnemyModelAttachment[] = []) {
            const work = showSources(scene, catalog, attachments);
            loading = work;
            return work;
        },
        /** 预先把另一套场景（按住看原版时的原版）要用的模型载进缓存，切过去时不再加载；不改舞台上的东西。
         *  载不下来时不在这里报：真正切过去的那次 show 会照常显示加载并报错。 */
        preload(scene: EnemyPreviewScene | null, catalog: ForgeContentCatalog) {
            preloadRequest?.abort();
            preloadRequest = null;
            const entries = scene
                ? [
                      ...new Map(
                          scene.sources.flatMap(source => [source.entry, ...Object.values(source.materials)]).map(entry => [entry!.assetId, entry!])
                      ).values()
                  ]
                : [];
            preloaded = new Set(entries.map(sourceUrl));
            if (!entries.length || disposed || webglUnavailable) return;
            const request = (preloadRequest = new AbortController());
            // 预载失败不报：真正切换时的 show 会重新加载并报错
            void settled(
                (async () => {
                    await initialize();
                    if (disposed || request.signal.aborted) return;
                    for (const entry of entries) catalog.assertResourceAvailable(entry.resource.reference, 'preview');
                    await loadTemplates(entries, [], request.signal);
                })()
            );
        },
        /** 新增前读取同一份预览几何：可见中心对齐挂点所需的源根补偿，与受击网格（模型自身表面的简化副本），作为第一次保存的一部分。 */
        async initialAttachmentFit(source: ModelAttachmentSource): Promise<EnemyAttachmentFit> {
            await initialize();
            const activeLoader = loader;
            if (disposed || !activeLoader) throw new WebGLUnavailableError();
            const attachment: EnemyModelAttachment = {
                id: 'pending',
                host: {kind: 'enemy', childPath: []},
                source: structuredClone(source),
                transform: structuredClone(identityModelTransform),
                hit: null
            };
            const assembly = modelAttachmentPreviewAssemblies([attachment])[0]!;
            const urls = [...new Set(assembly.parts.map(part => '/' + part.file + '?v=' + part.revision))],
                release = await activeLoader.prepareAssets(urls),
                content = new engine.THREE.Group();
            try {
                for (const part of assembly.parts) {
                    const gltf = await activeLoader.loadAsync('/' + part.file + '?v=' + part.revision);
                    const child = new engine.THREE.Group();
                    child.matrix.fromArray(part.matrix);
                    child.matrixAutoUpdate = false;
                    child.add(gltf.scene);
                    content.add(child);
                }
                content.updateMatrixWorld(true);
                const bounds = new engine.THREE.Box3().setFromObject(content, true);
                if (bounds.isEmpty()) return {transform: structuredClone(identityModelTransform), hitMesh: null};
                const center = bounds.getCenter(new engine.THREE.Vector3());
                return {transform: centeredEnemyAttachmentTransform(center), hitMesh: await buildHitMesh(attachmentTriangles(content))};
            } finally {
                engine.dispose(content);
                release();
            }
        },
        /** 卡片预览图（U-STORAGE-UI）：等正在加载的来源落定，斜前方取景整只，不带选中、悬停与线框。舞台上没有模型时是 null。 */
        async capture(): Promise<Blob | null> {
            await whenLoaded();
            const {captureWorkShot, orbitDirection} = await import('../../shared/render/work-capture.ts');
            const stage = shotStage();
            if (!stage || !root) return null;
            if (wire) showWire(false);
            try {
                return captureWorkShot({...stage, subject: new engine.THREE.Box3().setFromObject(root, true), direction: orbitDirection(0.5, 0.1)});
            } finally {
                if (wire) showWire(true);
            }
        },
        whenLoaded,
        shotStage,
        drawnBounds,
        /** 把镜头带到这个范围。 */
        frameBounds(box: Box3) {
            if (!view || !controls) return;
            engine.frameBox(view, box, controls);
            loop.invalidate();
        },
        /** 现在播的动作、播不播，以及播到第几秒。 */
        animation: () => ({options: animationOptions, selected: selectedAnimation, playing: animationPlaying, time: animationTime()}),
        /** 停在动作的这一秒。 */
        holdAnimationAt(time: number) {
            setAnimationPlaying(false);
            seekAnimation(time);
        },
        select,
        setHover,
        hitTest,
        handleInput,
        hostFor,
        boneHost,
        boneChoices,
        selectionRect,
        revealSelection,
        observeSelection: selectionListeners.subscribe,
        /** 选中挂上的部件：它整个亮起（和选中部位同一种高亮）。 */
        selectAttachment(id: string | null) {
            if (selectedAttachment === id) return;
            selectedAttachment = id;
            paintHighlights();
        },
        /** 画布上一个屏幕点（clientX / clientY）点到的东西，右键菜单用。 */
        pickClient(point: {x: number; y: number}): EnemyPreviewPick | null {
            const rect = viewport.getBoundingClientRect();
            return pickAt({x: point.x - rect.left, y: point.y - rect.top});
        },
        /** 视口里的一点换成屏幕点（触屏长按的菜单位置）。 */
        toClient(point: {x: number; y: number}) {
            const rect = viewport.getBoundingClientRect();
            return {x: rect.left + point.x, y: rect.top + point.y};
        },
        /** 把镜头带到这个部件；它不在画面里（还没加载、挂点找不到）时什么也不做。 */
        frameAttachment(id: string) {
            const node = modelRoots.get(id);
            if (!node || !view || !controls) return false;
            const box = new engine.THREE.Box3().setFromObject(node);
            if (box.isEmpty()) return false;
            engine.frameBox(view, box, controls);
            loop.invalidate();
            return true;
        },
        setTransform(target: EnemyStageTarget | null, tool: EnemyPreviewTool) {
            transformTarget = target;
            transformTool = tool;
            syncTransform();
        },
        /** 每个部位自己的颜色与发光（按预览区域给）；整个换掉旧的一份。 */
        setPartLooks(looks: ReadonlyMap<EnemyPreviewRegion, ModelPartAppearance>) {
            if (JSON.stringify([...looks]) === JSON.stringify([...regionLooks])) return;
            regionLooks = new Map(looks);
            applyLooks(lookAssemblies);
        },
        /** 敌人自己的发光（默认色或某个状态色）；null 是不画。只是近似：游戏里以游戏为准。 */
        setEnemyGlow(glow: NonNullable<ModelPartAppearance['glow']> | null) {
            if (JSON.stringify(glow) === JSON.stringify(enemyGlow)) return;
            enemyGlow = glow;
            applyLooks(lookAssemblies);
        },
        /** 体型倍数：整只一起缩放，镜头不跟着拉远。 */
        setSize(factor: number) {
            const next = Number.isFinite(factor) && factor > 0 ? factor : 1;
            if (next === sizeFactor) return;
            sizeFactor = next;
            orbitPivot = null;
            if (sizeStage) {
                sizeStage.scale.setScalar(next);
                sizeStage.updateMatrixWorld(true);
            }
            loop.invalidate();
        },
        /** 地面上的距离环（米）：聚焦距离字段时画出，只看不拖；空表收起。 */
        setRings(next: readonly EnemyPreviewRing[]) {
            if (JSON.stringify(next) === JSON.stringify(ringSpec)) return;
            ringSpec = next;
            if (rings) {
                rings.removeFromParent();
                engine.dispose(rings);
                rings = undefined;
            }
            if (view && engine && next.length) {
                const group = new engine.THREE.Group();
                group.name = 'enemy-distance-rings';
                for (const ring of next) {
                    const radius = Math.max(ring.radius, 0.01),
                        points = [];
                    for (let index = 0; index <= 128; index++) {
                        const angle = (index / 128) * Math.PI * 2;
                        points.push(new engine.THREE.Vector3(Math.cos(angle) * radius, 0.02, Math.sin(angle) * radius));
                    }
                    const color = new engine.THREE.Color(ring.color);
                    const line = new engine.THREE.Line(
                        new engine.THREE.BufferGeometry().setFromPoints(points),
                        new engine.THREE.LineBasicMaterial({color, transparent: true, opacity: 0.95, depthTest: false})
                    );
                    line.renderOrder = 10;
                    group.add(line);
                    const disc = new engine.THREE.Mesh(
                        new engine.THREE.RingGeometry(Math.max(0, radius - Math.max(0.03, radius * 0.012)), radius, 128),
                        new engine.THREE.MeshBasicMaterial({color, transparent: true, opacity: 0.35, side: engine.THREE.DoubleSide, depthTest: false})
                    );
                    disc.rotation.x = -Math.PI / 2;
                    disc.position.y = 0.02;
                    disc.renderOrder = 10;
                    group.add(disc);
                }
                view.scene.add(group);
                rings = group;
                // 环常比敌人大得多：把镜头拉到能看见整圈和敌人。
                if (controls) {
                    const box = new engine.THREE.Box3().setFromObject(group);
                    if (root) box.union(new engine.THREE.Box3().setFromObject(root));
                    engine.frameBox(view, box, controls);
                }
            }
            loop.invalidate();
        },
        /** 「预览裂纹」：这个部件显示到第几档裂纹（0 或 null 是完好），只是看的方式。 */
        setCrack(crack: {id: string; stage: number} | null) {
            const next = crack && crack.stage > 0 ? crack : null;
            if (next?.id === crackPreview?.id && next?.stage === crackPreview?.stage) return;
            crackPreview = next;
            applyLooks(lookAssemblies);
        },
        setAnimation(id: string) {
            if (animationOptions.some(option => option.id === id)) applyAnimation(id, true);
        },
        setAnimationPlaying,
        /** 视口工具条「居中」始终取景整只；F / 双击由共享相机按当前选择取景。 */
        frame: () => frameModel(),
        /** 线框显示：只是看的方式，不进作品。 */
        setWire(value: boolean) {
            if (wire === value) return;
            wire = value;
            showWire(wire);
            loop.invalidate();
        },
        setProportions(value: EnemyProportions) {
            proportions = value;
            applyProportions();
        },
        clear() {
            ++revision;
            request?.abort();
            identity = '';
            clear();
            host.dataset.previewState = 'empty';
            status.hidden = false;
            status.textContent = t('enemy.previewUnavailable');
            loop.invalidate();
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            ++revision;
            selectionListeners.clear();
            stopWatchingContextLoss();
            request?.abort();
            observer.disconnect();
            intersection.disconnect();
            document.removeEventListener('visibilitychange', onVisibility);
            viewport.removeEventListener('pointermove', hoverMove);
            viewport.removeEventListener('pointerleave', hoverLeave);
            stopHoverPick();
            options.onViewport?.(null);
            loop.dispose();
            releasePreferences?.();
            controls?.dispose();
            unmountHelp();
            preloadRequest?.abort();
            clear();
            disposeTemplates();
            transform?.getHelper().removeFromParent();
            transform?.dispose();
            hoverHighlight?.dispose();
            selectedHighlight?.dispose();
            loader?.ktx2Loader?.dispose();
            disposeGlow();
            view?.renderer.dispose();
            view?.renderer.forceContextLoss();
            host.replaceChildren();
        }
    };
}
