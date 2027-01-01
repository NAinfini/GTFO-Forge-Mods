import {useEffect, useImperativeHandle, useRef, type Ref} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {watchWebGLContext} from '../../shared/render/webgl-error.ts';
import {createPreviewLoop, bindPreviewPreferences} from '../../shared/render/preview-loop.ts';
import {flattenComposedModel, type ComposedModel, type ModelPartAppearance} from '../../forge/composed-model.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {evictOnFailure} from '../../forge/storage/transaction-settle.ts';

/** Preview files of vanilla room parts, read once the first time a model that holds one is drawn. */
let roomPartFiles: Promise<Map<string, {file: string; revision: string}>> | undefined;
import {canonicalResourceJson} from '../../forge/json.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {modelMatrixToPreview} from '../../shared/render/model-attachment/model-preview-matrix.ts';
import {paintModelPart} from '../../shared/render/model-part-appearance.ts';
import {ViewportHelp} from '../../shared/ui/viewport-input/viewport-help.tsx';
import {captureWorkShot, type WorkShot} from '../../shared/render/work-capture.ts';
import {importedModelPreviewFile} from '../../shared/render/imported-model-scene.ts';
import {useEditorViewport} from '../../shared/editor/viewport.tsx';
import {useViewportInput, type ViewportInput} from '../../shared/ui/viewport-input/use-viewport-input.ts';
import type {Hit, Point, ViewportAction} from '../../shared/ui/viewport-input/actions.ts';

export type ModelWorkshopTool = 'select' | 'translate' | 'rotate' | 'scale';
interface StageProps {
    model: ComposedModel;
    library: readonly ModelLibraryEntry[];
    selected: string | null;
    tool?: ModelWorkshopTool;
    /** Every selected part, outlined; `selected` is the one the handles move. */
    selection?: readonly string[];
    onStatus?: (message: string | null) => void;
    onSelect?: (id: string | null, mode: 'replace' | 'toggle') => void;
    onTransform?: (id: string, transform: ResourceTransform) => void;
    onTool?: (tool: ModelWorkshopTool) => void;
    /** Alt+方向键微移：`delta` 是作品坐标里的一步（单位步数，按视角取最近的世界轴），调用方乘上步长。 */
    onNudge?: (delta: Vector) => void;
    /** 吸附：移动按 snapStep、旋转 15°、大小 0.1；按住 Ctrl 临时反过来。 */
    snap?: boolean;
    /** 移动吸附的步长（米），跟着选中零件的大小走，见 modelSnapStep。 */
    snapStep?: number;
    /** 选中零件和整件的外形尺寸（米），摆放或选择变化后报一次。 */
    onMeasure?: (sizes: {selected: Vector | null; whole: Vector | null}) => void;
    /** The top-level parts whose model could not be shown, after every load settles. */
    onFailed?: (partIds: readonly string[]) => void;
    /** Every part has finished loading (shown or failed): the picture is as complete as it will get. */
    onLoaded?: () => void;
    ref?: Ref<ModelStageHandle>;
}
type Vector = [number, number, number];
export type ModelView = 'front' | 'side' | 'top' | 'perspective';
/** 外形包围盒，作品坐标（米）。 */
export interface ModelBox {
    min: Vector;
    max: Vector;
}
export interface ModelStageHandle {
    /** A card picture of the whole assembly; null when there is nothing to show. */
    capture(): Promise<Blob | null>;
    /** What a picture is drawn from: the scene without its editing helpers; null until the 3D view is up. */
    shot(): StageShot | null;
    /** Resolves once every part of the model shown now has loaded or failed; null until the 3D view is up. */
    settled(): Promise<void> | null;
    frame(selected: boolean): void;
    view(view: ModelView): void;
    /** 一件零件（id 为 null 时是整件）的外形包围盒；还没加载出来是 null。`pose`：按这个摆法量，不按画面上的。 */
    box(id: string | null, pose?: ResourceTransform): ModelBox | null;
    /** 新零件放在哪：贴在选中零件旁边，没有选中时是视口中心对着的地面点。 */
    placement(): Vector;
}
const sourceKey = (source: {resource: {id: string; revision: string}; selection: unknown}) =>
    canonicalResourceJson({resource: source.resource, selection: source.selection});
type StageShot = Omit<WorkShot, 'subject' | 'direction'>;
interface StageController {
    shot(): StageShot;
    settled(): Promise<void>;
    sync(props: StageProps): void;
    frame(selected: boolean): void;
    view(view: ModelView): void;
    box(id: string | null, pose?: ResourceTransform): ModelBox | null;
    placement(): Vector;
    capture(): Promise<Blob | null>;
    dispose(): void;
}

/** 移动吸附步长：约为选中零件最长边的 1/20，取 0.1、0.05、0.02… 这样的整齐值；没有选中时按 2 m 算。 */
export function modelSnapStep(size: readonly number[] | null): number {
    const target = (size ? Math.max(...size) : 2) / 20;
    return [0.1, 0.05, 0.02, 0.01, 0.005, 0.002].find(step => step <= target) ?? 0.001;
}

/** 视口输入交给场景里的哪段代码：场景建好前什么都不做。 */
interface StageInputBridge {
    hitTest: (point: Point) => Hit;
    onAction: (action: ViewportAction) => void;
}
function stageInputOptions(bridge: {current: StageInputBridge}, hasSelection: () => boolean) {
    return {
        mode: '3d' as const,
        camera: 'model' as const,
        boxSelect: false,
        hitTest: (point: Point) => bridge.current.hitTest(point),
        hasSelection,
        onAction: (action: ViewportAction) => bridge.current.onAction(action)
    };
}
const idleBridge: StageInputBridge = {hitTest: () => ({kind: 'empty'}), onAction: () => {}};

/** 模型工坊里的视口：撤销、重做、保存、「?」由外壳的 useEditorViewport 接，视口有焦点时也能撤销拖动。 */
export function ModelWorkshopStage(props: StageProps) {
    const bridge = useRef(idleBridge),
        latest = useRef(props);
    latest.current = props;
    const input = useEditorViewport(stageInputOptions(bridge, () => latest.current.selected !== null));
    return <StageView props={props} bridge={bridge} input={input} />;
}

/** 编辑器外的只看预览（作品详情）：没有撤销历史，输入照常转视角。 */
export function ModelPreviewStage(props: StageProps) {
    const bridge = useRef(idleBridge),
        latest = useRef(props);
    latest.current = props;
    const input = useViewportInput(stageInputOptions(bridge, () => latest.current.selected !== null));
    return <StageView props={props} bridge={bridge} input={input} />;
}

/** One viewport for its lifetime. Pose edits and selection keep the camera and loaded model bytes. */
function StageView({props, bridge, input}: {props: StageProps; bridge: {current: StageInputBridge}; input: ViewportInput}) {
    const host = useRef<HTMLDivElement>(null),
        controller = useRef<StageController | null>(null),
        latest = useRef(props);
    latest.current = props;
    const bindViewport = useRef(input.viewportRef);
    bindViewport.current = input.viewportRef;
    useImperativeHandle(
        props.ref,
        () => ({
            capture: () => controller.current?.capture() ?? Promise.resolve(null),
            shot: () => controller.current?.shot() ?? null,
            settled: () => controller.current?.settled() ?? null,
            frame: selected => controller.current?.frame(selected),
            view: view => controller.current?.view(view),
            box: (id, pose) => controller.current?.box(id, pose) ?? null,
            placement: () => controller.current?.placement() ?? [0, 0, 0]
        }),
        []
    );
    useEffect(() => {
        controller.current?.sync(props);
    }, [props.model, props.library, props.selected, props.selection, props.tool, props.snap, props.snapStep]);
    useEffect(() => {
        const container = host.current;
        if (!container) return;
        const lifetime = new AbortController();
        let dispose = () => {};
        void (async () => {
            try {
                const [engine, {ViewportCamera}, {createTransformGizmo}, {clone}, {createModelGlowRenderer, modelLookGlows}, {createWebGLRenderer}] =
                    await Promise.all([
                        import('../review/review-engine.ts'),
                        import('../../shared/render/viewport-camera.ts'),
                        import('../../shared/render/transform-gizmo.ts'),
                        import('three/addons/utils/SkeletonUtils.js'),
                        import('../../shared/render/model-glow.ts'),
                        import('../../shared/render/webgl-support.ts')
                    ]);
                lifetime.signal.throwIfAborted();
                const {THREE} = engine,
                    renderer = createWebGLRenderer({antialias: true, alpha: true});
                dispose = () => {
                    renderer.dispose();
                    renderer.forceContextLoss();
                    renderer.domElement.remove();
                };
                renderer.outputColorSpace = THREE.SRGBColorSpace;
                renderer.domElement.setAttribute('aria-label', t('modelWorkshop.preview'));
                renderer.domElement.tabIndex = 0;
                container.replaceChildren(renderer.domElement);
                const scene = new THREE.Scene(),
                    camera = new THREE.PerspectiveCamera(42, 1, 0.001, 10000),
                    glow = createModelGlowRenderer(renderer, scene);
                dispose = () => {
                    glow.dispose();
                    renderer.dispose();
                    renderer.forceContextLoss();
                    renderer.domElement.remove();
                };
                const gizmo = createTransformGizmo(camera, renderer.domElement, {flipX: true});
                scene.add(gizmo.getHelper());
                scene.add(new THREE.HemisphereLight(0xe8f1ff, 0x20242b, 2.2));
                const key = new THREE.DirectionalLight(0xffffff, 3.2);
                key.position.set(4, 7, 5);
                scene.add(key);
                const rim = new THREE.DirectionalLight(0x86b7c8, 1.4);
                rim.position.set(-4, 3, -5);
                scene.add(rim);
                const grid = new THREE.GridHelper(12, 24, 0x69747d, 0x394149);
                grid.material.transparent = true;
                grid.material.opacity = 0.35;
                scene.add(grid);
                const assembly = new THREE.Group(),
                    selection = new THREE.Box3Helper(new THREE.Box3(), 0xf5a623),
                    orbitPivot = new THREE.Vector3();
                selection.visible = false;
                for (const material of Array.isArray(selection.material) ? selection.material : [selection.material]) material.depthTest = false;
                selection.renderOrder = 10;
                scene.add(assembly, selection);
                const roots = new Map<string, InstanceType<typeof THREE.Group>>(),
                    loader = engine.modelLoader(renderer);
                const models = new Map<string, Promise<Awaited<ReturnType<typeof loader.loadAsync>>>>();
                const ray = new THREE.Raycaster(),
                    pointer = new THREE.Vector2();
                ray.firstHitOnly = true;
                let frameAssembly: (selected?: boolean, direction?: InstanceType<typeof THREE.Vector3>) => void = () => {};
                // 指针与按键由外面传进来的视口输入统一接；相机只处理转到它手里的动作。
                const controls = new ViewportCamera(camera, renderer.domElement, {
                    mode: 'model',
                    input: false,
                    orbitTarget: () => (selection.visible ? selection.box.getCenter(orbitPivot) : null),
                    onFrame: target => frameAssembly(target === 'selection')
                });
                bridge.current = {
                    hitTest: point => {
                        if (gizmo.axis) return {kind: 'handle', id: 'transform', axis: gizmo.axis};
                        ray.setFromCamera(
                            pointer.set(
                                (point.x / Math.max(1, renderer.domElement.clientWidth)) * 2 - 1,
                                1 - (point.y / Math.max(1, renderer.domElement.clientHeight)) * 2
                            ),
                            camera
                        );
                        let node: InstanceType<typeof THREE.Object3D> | undefined = ray.intersectObject(assembly, true)[0]?.object;
                        while (node && !node.userData.partId) node = node.parent ?? undefined;
                        const id = typeof node?.userData.partId === 'string' ? node.userData.partId : null;
                        return id ? {kind: 'object', id, selected: latest.current.selected === id} : {kind: 'empty'};
                    },
                    onAction: action => {
                        if (controls.handleAction(action)) return;
                        if (action.type === 'select') latest.current.onSelect?.(action.id, action.mode);
                        else if (action.type === 'nudge') {
                            // 前后左右按镜头朝向取最近的世界轴：向前是镜头看向的那条水平轴，向右是它右手边那条。
                            const look = camera.getWorldDirection(new THREE.Vector3()),
                                alongX = Math.abs(look.x) > Math.abs(look.z),
                                forward: [number, number] = alongX ? [Math.sign(look.x), 0] : [0, Math.sign(look.z) || 1];
                            latest.current.onNudge?.(
                                action.axis === 'y'
                                    ? [0, action.amount, 0]
                                    : action.axis === 'z'
                                      ? [forward[0] * action.amount, 0, forward[1] * action.amount]
                                      : [-forward[1] * action.amount, 0, forward[0] * action.amount]
                            );
                        } else if (action.type === 'tool' && (action.tool === 'select' || (latest.current.selected && latest.current.onTransform)))
                            latest.current.onTool?.(action.tool === 'move' ? 'translate' : action.tool);
                    }
                };
                bindViewport.current(renderer.domElement);
                let hasGlow = false;
                const loop = createPreviewLoop(() => {
                    const changed = controls.update();
                    glow.render(camera, hasGlow);
                    return changed;
                });
                const unbindPreferences = bindPreviewPreferences({renderer}, controls, loop.invalidate);
                controls.addEventListener('change', loop.invalidate);
                controls.bindTransform(gizmo);
                // 其余选中的零件用淡一些的框，手柄只在主选中上。
                const others: InstanceType<typeof THREE.Box3Helper>[] = [];
                const paintSelection = () => {
                    const root = latest.current.selected ? roots.get(latest.current.selected) : undefined;
                    if (root) {
                        root.updateWorldMatrix(true, true);
                        selection.box.setFromObject(root);
                        selection.visible = !selection.box.isEmpty();
                    } else selection.visible = false;
                    const rest = (latest.current.selection ?? [])
                        .filter(id => id !== latest.current.selected)
                        .flatMap(id => {
                            const found = roots.get(id);
                            return found ? [found] : [];
                        });
                    const size = (box: InstanceType<typeof THREE.Box3>): Vector | null => {
                        if (box.isEmpty()) return null;
                        const value = box.getSize(new THREE.Vector3());
                        return [value.x, value.y, value.z];
                    };
                    latest.current.onMeasure?.({
                        selected: selection.visible ? size(selection.box) : null,
                        whole: size(new THREE.Box3().setFromObject(assembly))
                    });
                    while (others.length < rest.length) {
                        const helper = new THREE.Box3Helper(new THREE.Box3(), 0xb98a3c);
                        for (const material of Array.isArray(helper.material) ? helper.material : [helper.material]) material.depthTest = false;
                        helper.renderOrder = 9;
                        others.push(helper);
                        scene.add(helper);
                    }
                    others.forEach((helper, index) => {
                        const found = rest[index];
                        if (found) {
                            found.updateWorldMatrix(true, true);
                            helper.box.setFromObject(found);
                            helper.visible = !helper.box.isEmpty();
                        } else helper.visible = false;
                    });
                    loop.invalidate();
                };
                // 外观：每片叶子记住自己的外观和换回原材质的函数；外观没变的叶子不重画。
                const leaves = new Map<string, {node: InstanceType<typeof THREE.Group>; look: string; restore: () => void}>();
                const paintLooks = (model: ComposedModel) => {
                    let looks: Map<string, ModelPartAppearance | undefined>;
                    try {
                        const flat = flattenComposedModel(model);
                        looks = new Map([...flat.parts, ...flat.importedParts].map(part => [part.authorPath.join('\0'), part.appearance]));
                    } catch {
                        hasGlow = false;
                        return;
                    }
                    hasGlow = [...looks.values()].some(modelLookGlows);
                    for (const [path, leaf] of leaves) {
                        const look = looks.get(path),
                            signature = look ? canonicalResourceJson(look) : '';
                        if (signature === leaf.look) continue;
                        leaf.restore();
                        leaf.look = signature;
                        leaf.restore = paintModelPart(leaf.node, look);
                    }
                    loop.invalidate();
                };
                const applyPose = (root: InstanceType<typeof THREE.Group>, value: ResourceTransform) => {
                    root.position.set(-value.position[0], value.position[1], value.position[2]);
                    root.quaternion.set(value.rotation[0], -value.rotation[1], -value.rotation[2], value.rotation[3]);
                    root.scale.set(...value.scale);
                    root.updateMatrixWorld(true);
                };
                // 吸附：默认开；按住 Ctrl 时临时反过来，松开恢复。
                let ctrl = false;
                let translationSnap: number | null = null;
                const applySnap = () => {
                    const on = (latest.current.snap ?? true) !== ctrl;
                    translationSnap = on ? (latest.current.snapStep ?? 0.1) : null;
                    gizmo.setTranslationSnap(null);
                    gizmo.setRotationSnap(on ? THREE.MathUtils.degToRad(15) : null);
                    gizmo.setScaleSnap(on ? 0.1 : null);
                };
                const onKey = (event: KeyboardEvent) => {
                    const next = event.ctrlKey || event.metaKey;
                    if (next !== ctrl) {
                        ctrl = next;
                        applySnap();
                    }
                };
                const onBlur = () => {
                    if (ctrl) {
                        ctrl = false;
                        applySnap();
                    }
                };
                addEventListener('keydown', onKey);
                addEventListener('keyup', onKey);
                addEventListener('blur', onBlur);
                // 手柄挂在零件包围盒中心的替身上：很多原版零件的原点在原角色脚下，挂在零件本身时手柄离零件很远、常在画面外。
                // 拖动替身时零件跟着它（包围盒中心不动地转和缩），存回去的仍是零件自己的摆放。
                const pivot = new THREE.Object3D(),
                    pivotOffset = new THREE.Matrix4(),
                    pivotWorld = new THREE.Matrix4(),
                    pivotParent = new THREE.Matrix4(),
                    pivotScratch = new THREE.Vector3();
                scene.add(pivot);
                let pivotTarget: InstanceType<typeof THREE.Object3D> | null = null;
                const placePivot = (root: InstanceType<typeof THREE.Object3D>) => {
                    root.updateWorldMatrix(true, true);
                    const bounds = new THREE.Box3().setFromObject(root);
                    root.matrixWorld.decompose(pivotScratch, pivot.quaternion, pivot.scale);
                    pivot.position.copy(bounds.isEmpty() ? pivotScratch : bounds.getCenter(pivotScratch));
                    pivot.updateMatrixWorld(true);
                    pivotOffset.copy(pivot.matrixWorld).invert().multiply(root.matrixWorld);
                    pivotTarget = root;
                };
                const followPivot = () => {
                    const root = pivotTarget;
                    if (!root) return;
                    pivot.updateMatrixWorld(true);
                    pivotWorld.multiplyMatrices(pivot.matrixWorld, pivotOffset);
                    if (root.parent) {
                        root.parent.updateWorldMatrix(true, false);
                        pivotWorld.premultiply(pivotParent.copy(root.parent.matrixWorld).invert());
                    }
                    pivotWorld.decompose(root.position, root.quaternion, root.scale);
                    // 移动吸附落在零件自己的位置上（和挂在零件本身时一样），替身再跟回零件。
                    if (gizmo.mode === 'translate' && translationSnap) {
                        const inverse = root.quaternion.clone().invert();
                        root.position
                            .applyQuaternion(inverse)
                            .divideScalar(translationSnap)
                            .round()
                            .multiplyScalar(translationSnap)
                            .applyQuaternion(root.quaternion);
                        root.updateMatrixWorld(true);
                        pivotWorld
                            .multiplyMatrices(root.matrixWorld, pivotParent.copy(pivotOffset).invert())
                            .decompose(pivot.position, pivot.quaternion, pivot.scale);
                        pivot.updateMatrixWorld(true);
                    }
                    root.updateMatrixWorld(true);
                };
                const syncPoses = () => {
                    applySnap();
                    for (const part of latest.current.model.parts) {
                        const root = roots.get(part.id);
                        if (root) applyPose(root, part.transform);
                    }
                    const selected = latest.current.selected ? roots.get(latest.current.selected) : undefined,
                        tool = latest.current.tool ?? 'select';
                    if (selected && tool !== 'select' && latest.current.onTransform) {
                        gizmo.setMode(tool);
                        gizmo.setSpace('local');
                        if (!gizmo.dragging) placePivot(selected);
                        gizmo.attach(pivot);
                    } else {
                        gizmo.detach();
                        pivotTarget = null;
                    }
                    paintSelection();
                };
                const transformedPose = (root: InstanceType<typeof THREE.Object3D>): ResourceTransform => ({
                    position: [-root.position.x, root.position.y, root.position.z],
                    rotation: [root.quaternion.x, -root.quaternion.y, -root.quaternion.z, root.quaternion.w],
                    scale: root.scale.toArray()
                });
                let dragStart: string | null = null;
                gizmo.addEventListener('dragging-changed', event => {
                    if (event.value && pivotTarget) dragStart = canonicalResourceJson(transformedPose(pivotTarget));
                    loop.invalidate();
                });
                gizmo.addEventListener('objectChange', () => {
                    followPivot();
                    paintSelection();
                });
                gizmo.addEventListener('mouseUp', () => {
                    const root = pivotTarget,
                        id = root?.userData.partId;
                    if (!root || typeof id !== 'string') return;
                    const pose = transformedPose(root),
                        changed = dragStart !== null && canonicalResourceJson(pose) !== dragStart;
                    dragStart = null;
                    if (changed) latest.current.onTransform?.(id, pose);
                });
                const perspective = new THREE.Vector3(0.72, 0.52, 1);
                frameAssembly = (selected = false, direction = perspective) => {
                    const box = new THREE.Box3();
                    if (selected) for (const id of latest.current.selection ?? []) if (roots.has(id)) box.expandByObject(roots.get(id)!);
                    if (box.isEmpty()) box.setFromObject(assembly);
                    if (box.isEmpty()) {
                        camera.position.set(2, 1.6, 3);
                        controls.target.set(0, 0, 0);
                    } else {
                        const size = box.getSize(new THREE.Vector3()),
                            center = box.getCenter(new THREE.Vector3()),
                            span = Math.max(size.x, size.y, size.z, 0.2),
                            distance = (span / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))) * 1.35;
                        camera.position
                            .copy(direction)
                            .normalize()
                            .multiplyScalar(distance * Math.hypot(0.72, 0.52, 1))
                            .add(center);
                        camera.near = Math.max(0.001, distance / 1000);
                        camera.far = Math.max(100, distance * 30);
                        camera.updateProjectionMatrix();
                        controls.target.copy(center);
                        grid.position.y = box.min.y;
                    }
                    controls.update();
                    loop.invalidate();
                };
                const onVisible = () => loop.invalidate();
                const views = {front: new THREE.Vector3(0, 0, 1), side: new THREE.Vector3(1, 0, 0), top: new THREE.Vector3(0, 1, 0.0001), perspective};
                const view = (name: ModelView) => frameAssembly(false, views[name]);
                const toModel = (box: InstanceType<typeof THREE.Box3>): ModelBox => ({
                    min: [-box.max.x, box.min.y, box.min.z],
                    max: [-box.min.x, box.max.y, box.max.z]
                });
                const box = (id: string | null, pose?: ResourceTransform): ModelBox | null => {
                    const root = id ? roots.get(id) : assembly;
                    if (!root) return null;
                    const shown = pose && {position: root.position.clone(), quaternion: root.quaternion.clone(), scale: root.scale.clone()};
                    if (pose) applyPose(root as InstanceType<typeof THREE.Group>, pose);
                    root.updateWorldMatrix(true, true);
                    const value = new THREE.Box3().setFromObject(root);
                    if (shown) {
                        root.position.copy(shown.position);
                        root.quaternion.copy(shown.quaternion);
                        root.scale.copy(shown.scale);
                        root.updateWorldMatrix(true, true);
                    }
                    return value.isEmpty() ? null : toModel(value);
                };
                const tidy = (value: Vector): Vector => value.map(part => Math.round(part * 1000) / 1000 || 0) as Vector;
                const placement = (): Vector =>
                    tidy(
                        ((): Vector => {
                            const chosen = latest.current.selected ? box(latest.current.selected) : null,
                                part = latest.current.model.parts.find(row => row.id === latest.current.selected);
                            if (chosen && part) {
                                const width = chosen.max[0] - chosen.min[0];
                                return [chosen.min[0] - Math.max(0.2, width * 0.6), part.transform.position[1], (chosen.min[2] + chosen.max[2]) / 2];
                            }
                            return [-controls.target.x, grid.position.y, controls.target.z];
                        })()
                    );
                const stopWatchingContext = watchWebGLContext(renderer, {
                    restored: loop.invalidate,
                    lost: () => latest.current.onStatus?.(t('webgl.unavailable'))
                });
                document.addEventListener('visibilitychange', onVisible);
                const observer = new ResizeObserver(() => {
                    renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight), false);
                    camera.aspect = Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight);
                    camera.updateProjectionMatrix();
                    loop.invalidate();
                });
                observer.observe(container);
                let structure = '',
                    generation = 0,
                    framed: string | null = null,
                    framedParts = 0;
                let previousLibrary: StageProps['library'] | undefined,
                    libraryVersion = 0;
                let entries = new Map<string, ModelLibraryEntry>(),
                    settled: Promise<void> = Promise.resolve();
                // 已搭好的零件：来源与零件库都没变的零件下一次直接沿用，只建新增或换了来源的。
                type BuiltPart = {key: string; root: InstanceType<typeof THREE.Group>; shown: number; failed: number};
                const built = new Map<string, BuiltPart>();
                // SkeletonUtils clones own their skeleton; geometry/materials belong to the loaded-source cache.
                const releaseClones = (root: InstanceType<typeof THREE.Object3D>) =>
                    root.traverse(node => {
                        if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
                    });
                const releaseLooks = () => {
                    for (const leaf of leaves.values()) leaf.restore();
                    leaves.clear();
                };
                let lookModel: ComposedModel | undefined;
                const sync = (state: StageProps) => {
                    syncPoses();
                    if (lookModel !== state.model) {
                        lookModel = state.model;
                        paintLooks(state.model);
                    }
                    const libraryChanged = previousLibrary !== state.library;
                    if (libraryChanged) {
                        previousLibrary = state.library;
                        libraryVersion++;
                        entries = new Map(state.library.filter(entry => entry.source).map(entry => [sourceKey(entry.source!), entry]));
                    }
                    const signature = canonicalResourceJson({parts: state.model.parts.map(part => ({id: part.id, source: part.source}))});
                    if (signature === structure && !libraryChanged) return;
                    structure = signature;
                    const version = ++generation,
                        model = state.model;
                    const sources = entries,
                        library = libraryVersion;
                    settled = (async () => {
                        const next = new THREE.Group(),
                            nextRoots = new Map<string, InstanceType<typeof THREE.Group>>(),
                            nextLeaves = new Map<string, InstanceType<typeof THREE.Group>>(),
                            kept = new Map<string, BuiltPart>(),
                            keys = new Map<string, string>();
                        try {
                            const whole = flattenComposedModel(model);
                            for (const part of model.parts) {
                                const key = library + ':' + canonicalResourceJson(part.source),
                                    old = built.get(part.id);
                                keys.set(part.id, key);
                                if (old?.key === key) {
                                    kept.set(part.id, old);
                                    continue;
                                }
                                const root = new THREE.Group();
                                root.userData.partId = part.id;
                                nextRoots.set(part.id, root);
                                next.add(root);
                                applyPose(root, part.transform);
                            }
                            // 只为要新建的零件加载叶子。
                            const fresh = <T extends {authorPath: string[]}>(rows: T[]) => rows.filter(row => nextRoots.has(row.authorPath[1]!));
                            const flat = {parts: fresh(whole.parts), roomParts: fresh(whole.roomParts), importedParts: fresh(whole.importedParts)};
                            const roomFiles = flat.roomParts.length
                                ? await (roomPartFiles ??= import('../../forge/room/room-library-sources.ts')
                                      .then(module => module.loadRoomPartPreviews())
                                      .catch(error => {
                                          roomPartFiles = undefined;
                                          throw error;
                                      }))
                                : new Map<string, {file: string; revision: string}>();
                            type Leaf = {authorPath: string[]; transforms: ResourceTransform[]};
                            const outcomes = await Promise.allSettled(
                                [
                                    ...flat.parts.map(part => ({
                                        part: part as Leaf,
                                        url: (() => {
                                            const entry = sources.get(sourceKey(part));
                                            return entry ? '/' + entry.preview.model + '?v=' + entry.preview.revision : null;
                                        })()
                                    })),
                                    ...flat.roomParts.map(part => ({
                                        part: part as Leaf,
                                        url: (() => {
                                            const found = roomFiles.get(part.locator.assetId);
                                            return found ? '/' + found.file + '?v=' + found.revision : null;
                                        })()
                                    })),
                                    ...flat.importedParts.map(part => ({
                                        part: part as Leaf,
                                        url: '/' + importedModelPreviewFile(part.resource, part.snapshot?.size) + '?v=' + part.resource.revision
                                    }))
                                ].map(async ({part, url}) => {
                                    if (!url) return false;
                                    let pending = models.get(url);
                                    if (!pending) {
                                        pending = loader.loadAsync(url, {signal: lifetime.signal});
                                        models.set(url, pending);
                                        void evictOnFailure(pending, () => {
                                            if (models.get(url) === pending) models.delete(url);
                                        });
                                    }
                                    const gltf = await pending;
                                    lifetime.signal.throwIfAborted();
                                    if (version !== generation) return false;
                                    const local = new THREE.Matrix4();
                                    for (const pose of part.transforms.slice(1))
                                        local.multiply(
                                            new THREE.Matrix4().compose(
                                                new THREE.Vector3(...pose.position),
                                                new THREE.Quaternion(...pose.rotation),
                                                new THREE.Vector3(...pose.scale)
                                            )
                                        );
                                    const leaf = new THREE.Group();
                                    leaf.matrix.fromArray(modelMatrixToPreview(local.elements));
                                    leaf.matrixAutoUpdate = false;
                                    leaf.add(clone(gltf.scene));
                                    nextRoots.get(part.authorPath[1]!)!.add(leaf);
                                    nextLeaves.set(part.authorPath.join('\0'), leaf);
                                    return true;
                                })
                            );
                            if (lifetime.signal.aborted || version !== generation) {
                                releaseClones(next);
                                return;
                            }
                            gizmo.detach();
                            // 换下来的零件：外观换回原材质、骨架释放；沿用的零件连同外观原样留着。
                            for (const [path, leaf] of leaves)
                                if (!kept.has(path.split('\0')[1]!)) {
                                    leaf.restore();
                                    leaves.delete(path);
                                }
                            for (const [id, part] of built)
                                if (!kept.has(id)) {
                                    releaseClones(part.root);
                                    built.delete(id);
                                }
                            const leafList: Leaf[] = [...flat.parts, ...flat.roomParts, ...flat.importedParts];
                            for (const [id, root] of nextRoots) built.set(id, {key: keys.get(id)!, root, shown: 0, failed: 0});
                            outcomes.forEach((result, index) => {
                                const part = built.get(leafList[index]!.authorPath[1]!)!;
                                if (result.status === 'rejected' || !result.value) part.failed++;
                                else part.shown++;
                            });
                            assembly.clear();
                            roots.clear();
                            for (const part of model.parts) {
                                const root = built.get(part.id)!.root;
                                assembly.add(root);
                                roots.set(part.id, root);
                            }
                            for (const [path, node] of nextLeaves) leaves.set(path, {node, look: '', restore: () => {}});
                            syncPoses();
                            paintLooks(latest.current.model);
                            const parts = [...built.values()],
                                failed = parts.reduce((sum, part) => sum + part.failed, 0),
                                total = parts.reduce((sum, part) => sum + part.shown + part.failed, 0);
                            latest.current.onStatus?.(failed ? t('modelWorkshop.previewIncomplete', {shown: total - failed, failed}) : null);
                            latest.current.onFailed?.([...built].filter(([, part]) => part.failed).map(([id]) => id));
                            latest.current.onLoaded?.();
                            const grown = model.parts.length > framedParts;
                            framedParts = model.parts.length;
                            if (total && (framed !== model.reference.id || grown)) {
                                framed = model.reference.id;
                                frameAssembly();
                            } else if (!framed) frameAssembly();
                            else loop.invalidate();
                        } catch {
                            releaseClones(next);
                            if (!lifetime.signal.aborted && version === generation) latest.current.onStatus?.(t('modelWorkshop.previewUnavailable'));
                        }
                    })();
                };
                dispose = () => {
                    removeEventListener('keydown', onKey);
                    removeEventListener('keyup', onKey);
                    removeEventListener('blur', onBlur);
                    bridge.current = idleBridge;
                    bindViewport.current(null);
                    generation++;
                    loop.dispose();
                    observer.disconnect();
                    unbindPreferences();
                    controls.dispose();
                    gizmo.dispose();
                    releaseLooks();
                    releaseClones(assembly);
                    assembly.clear();
                    stopWatchingContext();
                    document.removeEventListener('visibilitychange', onVisible);
                    loader.dispose();
                    engine.dispose(scene);
                    for (const pending of models.values())
                        void pending.then(
                            gltf => engine.dispose(gltf.scene),
                            () => {}
                        );
                    glow.dispose();
                    renderer.dispose();
                    renderer.forceContextLoss();
                    renderer.domElement.remove();
                    controller.current = null;
                };
                const shot = (): StageShot => ({
                    renderer,
                    scene,
                    camera,
                    hide: [grid, selection, ...others, gizmo.getHelper()],
                    render: hasGlow ? glow.capture : undefined
                });
                const capture = async (): Promise<Blob | null> => {
                    await settled;
                    lifetime.signal.throwIfAborted();
                    return captureWorkShot({
                        ...shot(),
                        subject: new THREE.Box3().setFromObject(assembly),
                        direction: new THREE.Vector3(-0.72, -0.52, -1)
                    });
                };
                controller.current = {sync, frame: frameAssembly, view, box, placement, capture, shot, settled: () => settled, dispose};
                sync(latest.current);
            } catch {
                dispose();
                if (!lifetime.signal.aborted) {
                    container.replaceChildren();
                    latest.current.onStatus?.(t('modelWorkshop.previewUnavailable'));
                }
            }
        })();
        return () => {
            lifetime.abort();
            dispose();
            bridge.current = idleBridge;
            bindViewport.current(null);
        };
    }, []);
    return (
        <>
            <div ref={host} data-model-workshop-stage="" className="absolute inset-0 overflow-hidden bg-stage-3d [&_canvas]:block [&_canvas]:size-full" />
            <ViewportHelp mode="model" />
        </>
    );
}
