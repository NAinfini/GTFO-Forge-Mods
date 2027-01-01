import * as React from 'react';
import type {TransformControls} from 'three/addons/controls/TransformControls.js';
import {createTransformGizmo} from '../../shared/render/transform-gizmo.ts';
import {
    Box3,
    Box3Helper,
    Color,
    Euler,
    MathUtils,
    Matrix4,
    Quaternion,
    Raycaster,
    Vector2,
    Vector3,
    type LineBasicMaterial,
    type Mesh,
    type Material,
    type Object3D
} from 'three';
import type {WeaponAimPose} from '../../forge/equipment/weapon-aim.ts';
import {makeView} from '../../shared/render/review-render.ts';
import {frame, updateClipping} from '../../shared/render/review-camera.ts';
import {createPreviewLoop, bindPreviewPreferences} from '../../shared/render/preview-loop.ts';
import {modelLoader} from '../../shared/render/model-loader.ts';
import {ViewportCamera} from '../../shared/render/viewport-camera.ts';
import {WebGLUnavailableError, watchWebGLContext} from '../../shared/render/webgl-error.ts';
import {captureWorkShot, orbitDirection, type WorkShot} from '../../shared/render/work-capture.ts';
import {onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {applyPartPoses, assemble, disposeAssembly, exportAssembly, readPartPose, type FailedPart} from './workshop-model.ts';
import {isConsumableProject, type EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {Maximize, RefreshCw} from 'lucide-react';
import {Button} from '../../shared/ui/button.tsx';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {StageLoading} from '../../shared/ui/loading-state.tsx';
import {ToolbarButton, ToolbarGroup} from '../../shared/ui/toolbar.tsx';
import {ViewportHelp} from '../../shared/ui/viewport-input/viewport-help.tsx';
import {useEditorViewport} from '../../shared/editor/viewport.tsx';
import type {WorkshopCatalog, WorkshopNotice} from './workshop-types.ts';
import {createModelGlowRenderer} from '../../shared/render/model-glow.ts';
import {cloneMaterialWithShader} from '../../shared/render/material-clone.ts';

type View = ReturnType<typeof makeView>;
type Root = Awaited<ReturnType<typeof assemble>>['group'];
interface Engine {
    view: View;
    host: HTMLDivElement;
    controls: ViewportCamera;
    transform: TransformControls;
    loader: ReturnType<typeof modelLoader>;
    glow: ReturnType<typeof createModelGlowRenderer>;
    glowVisible: boolean;
    draw: () => void;
    /** The slot under a viewport point, or null. */
    pick: (point: {x: number; y: number}) => string | null;
    /** The box around the selected part, as the room editor draws around its selection. */
    selection: Box3Helper;
    root: Root | null;
    ready: boolean;
    preserveView: boolean;
    wire: boolean;
    highlighted: Map<Mesh, {original: Material | Material[]; tinted: Material[]}>;
    /** Assembly warnings stay while a pose-only edit swaps the pose warnings. */
    warnings: WorkshopNotice[];
    /** Settles when the assembly now being built is on stage (or failed). */
    assembling: Promise<void>;
    /** The orbit camera as it was before the first-person aim view took over; null while the orbit camera is live. */
    aim: AimRestore | null;
}
interface AimRestore {
    position: Vector3;
    quaternion: Quaternion;
    fov: number;
    near: number;
    far: number;
    target: Vector3;
    controlsEnabled: boolean;
}
/** 视口工具：选择只点选部件，移动 / 旋转 / 缩放在选中部件上显示把手。 */
export type StageTool = 'select' | 'translate' | 'rotate' | 'scale';
/** A part's pose as the handle left it, in native units; the page records it as one edit. `slot` is the selection
 *  key, so an added part (`extra:<id>`) comes back with its own key rather than its catalog slot's. */
export interface StagePose {
    slot: string;
    component: number;
    pose: ReturnType<typeof readPartPose>;
}

/** What the page shows about the assembly: the checks list reads `warnings`, the exports read `ready`. */
export interface StageStatus {
    busy: boolean;
    ready: boolean;
    warnings: WorkshopNotice[];
    loading: WorkshopNotice | null;
    /** 读不出模型的部件：只有它们自己的部位标红，其余部件照常在台上。 */
    failed: readonly FailedPart[];
}
export interface StageHandle {
    /** Frames the whole assembly again. */
    center(): void;
    /** Frames the box, else the selected part, or the whole assembly when nothing is selected. */
    frame(box?: Box3): void;
    /** Assembles again, so parts whose model could not be read are read once more. */
    retryParts(): void;
    /** Moves the camera to one of the authored comparison views. */
    view(preset: 'side' | 'top'): void;
    /** A GLB of the assembly as it is on screen, with its own materials and wireframe off. */
    exportModel(name: string): Promise<ArrayBuffer>;
    /** The assembly's card picture (U-STORAGE-UI): a side view once the current parts are on stage, without the
     *  selection, handle, highlight or wireframe. Null when there is nothing to show. */
    capture(): Promise<Blob | null>;
    /** What a picture of the stage is drawn from, as it stands on screen; null while nothing is assembled. */
    shot(): Omit<WorkShot, 'subject' | 'direction'> | null;
    /** World bounds of a part, added part or model as drawn, of the whole assembly for null; null when it has nothing drawn. */
    bounds(slot: string | null): Box3 | null;
    /** Resolves once the current parts are on stage (or could not be put there). */
    settled(): Promise<void>;
}

export const noticeText = (notice: WorkshopNotice) => (typeof notice === 'string' ? notice : t(notice.key, notice.params));
/** 每件装备视口顶上的「全貌」：把整件装备重新放满视口。 */
export function WorkshopViewControls({stageRef}: {stageRef: React.RefObject<StageHandle | null>}) {
    return (
        <ToolbarGroup label={t('workshop.preview.title')}>
            <ToolbarButton
                render={
                    <Button id="reset-view" variant="ghost" size="sm" onClick={() => stageRef.current?.center()}>
                        <Maximize />
                        <span className="@max-[640px]:sr-only">{t('workshop.ui.resetView')}</span>
                        <Kbd className="border-0 bg-transparent px-0 text-fg-3 shadow-none @max-[760px]:hidden">Home</Kbd>
                    </Button>
                }
            />
        </ToolbarGroup>
    );
}
const materials = (node: Mesh): Material[] => ([] as Material[]).concat(node.material);

function clearHighlight(engine: Engine) {
    for (const [mesh, {original, tinted}] of engine.highlighted) {
        mesh.material = original;
        for (const material of materials(mesh)) (material as Material & {wireframe: boolean}).wireframe = engine.wire;
        for (const material of tinted) material.dispose();
    }
    engine.highlighted.clear();
    delete engine.host.dataset.highlightedPart;
}

/** The part wrapper that owns a node: attached parts have their own wrapper, so the nearest one wins. */
function ownerOf(node: Object3D | null): Object3D | null {
    while (node && !node.userData.workshopPart) node = node.parent;
    return node;
}
function wrapperFor(root: Root | null, slot: string | null): Object3D | null {
    let found: Object3D | null = null;
    if (slot)
        root?.traverse(node => {
            if (!found && node.userData.workshopSlot === slot) found = node;
        });
    return found;
}
const modelFor = (root: Root | null, id: string) => {
    let found: Object3D | null = null;
    root?.traverse(node => {
        if (node.userData.modelAttachment === id) found = node;
    });
    return found as Object3D | null;
};
/** Frames the selected part's own visible meshes; parts attached to it have their own box. */
function frameSelection(engine: Engine, wrapper: Object3D | null) {
    const box = engine.selection.box.makeEmpty(),
        bounds = new Box3();
    wrapper?.updateWorldMatrix(true, true);
    wrapper?.traverseVisible(node => {
        const mesh = node as Mesh;
        if (!mesh.isMesh || ownerOf(mesh) !== wrapper) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.union(bounds.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
    });
    engine.selection.visible = !box.isEmpty() && !engine.aim;
    engine.host.dataset.selectedSlot = engine.selection.visible ? String(wrapper!.userData.workshopSlot) : '';
}
/** Tint only this slot's own meshes; attached slots and added parts have their own workshopPart owner. */
function highlightPart(engine: Engine, slotKey: string | null) {
    clearHighlight(engine);
    const accent = new Color('#ffbd59');
    let partKey: string | null = null;
    if (slotKey)
        engine.root?.traverseVisible(node => {
            const mesh = node as Mesh;
            if (!mesh.isMesh) return;
            const owner = ownerOf(node.parent);
            if (owner?.userData.workshopSlot !== slotKey) return;
            partKey = owner.userData.workshopPart as string;
            const original = mesh.material;
            const tinted = materials(mesh).map(material => {
                const copy = cloneMaterialWithShader(material) as Material & {color?: Color; emissive?: Color; emissiveIntensity?: number};
                copy.color?.lerp(accent, 0.45);
                if (copy.emissive) {
                    copy.emissive.copy(accent);
                    copy.emissiveIntensity = 0.65;
                }
                return copy;
            });
            mesh.material = Array.isArray(original) ? tinted : tinted[0];
            engine.highlighted.set(mesh, {original, tinted});
        });
    if (engine.highlighted.size && partKey) engine.host.dataset.highlightedPart = partKey;
    engine.draw();
}

function applyWire(engine: Engine) {
    engine.root?.traverse(node => {
        if ((node as Mesh).isMesh) for (const material of materials(node as Mesh)) (material as Material & {wireframe: boolean}).wireframe = engine.wire;
    });
    engine.draw();
}

/** Frames the selected part, or the whole assembly when nothing is selected. */
function frameSelected(engine: Engine) {
    if (engine.selection.visible && !engine.selection.box.isEmpty()) {
        engine.controls.frame(engine.selection.box);
        engine.draw();
    } else centerAssembly(engine);
}

/** Frames the assembly so its projected bounds fill most of the stage, then re-clips. */
function centerAssembly(engine: Engine) {
    const {view, controls, root} = engine;
    if (!root || engine.aim) return;
    frame(view, root, controls, Math.PI / 2, 0.12);
    const bounds = new Box3().setFromObject(root),
        point = new Vector3();
    let fit = 0;
    for (const x of [bounds.min.x, bounds.max.x])
        for (const y of [bounds.min.y, bounds.max.y])
            for (const z of [bounds.min.z, bounds.max.z]) {
                point.set(x, y, z).project(view.camera);
                fit = Math.max(fit, Math.abs(point.x) / 0.82, Math.abs(point.y) / 0.72);
            }
    view.camera.position.sub(controls.target).multiplyScalar(Math.max(fit, 0.2)).add(controls.target);
    controls.update();
    updateClipping(view);
    engine.draw();
}

/** First-person aim view: the camera is the player's eye at the origin looking along +Z, and the assembly sits at
 *  the pose ItemFPSSettings gives it (native metres and degrees, Euler order YXZ). The part poses are written
 *  as the game's own numbers, so the right-handed scene is mirrored once in X to show the picture the game's
 *  left-handed camera shows. The aim point of the sight is the screen centre. */
const aimMirror = new Matrix4().makeScale(-1, 1, 1);
function placeAim(engine: Engine, aim: WeaponAimPose) {
    const {view, controls, root} = engine;
    if (!engine.aim)
        engine.aim = {
            position: view.camera.position.clone(),
            quaternion: view.camera.quaternion.clone(),
            fov: view.camera.fov,
            near: view.camera.near,
            far: view.camera.far,
            target: controls.target.clone(),
            controlsEnabled: controls.enabled
        };
    controls.enabled = false;
    engine.selection.visible = false;
    engine.transform.detach();
    const camera = view.camera;
    camera.position.set(0, 0, 0);
    camera.up.set(0, 1, 0);
    // The orbit controls turn the camera to their target on every draw.
    controls.target.set(0, 0, 1);
    camera.lookAt(controls.target);
    camera.fov = aim.fov;
    camera.near = 0.02;
    camera.far = 20;
    camera.updateProjectionMatrix();
    if (root) {
        const [x, y, z] = aim.euler.map(degrees => MathUtils.degToRad(degrees)) as [number, number, number];
        root.matrixAutoUpdate = false;
        root.matrix
            .copy(aimMirror)
            .multiply(new Matrix4().compose(new Vector3(...aim.position), new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ')), new Vector3(1, 1, 1)));
        root.matrixWorldNeedsUpdate = true;
    }
    engine.draw();
}
function leaveAim(engine: Engine) {
    const saved = engine.aim;
    if (!saved) return;
    engine.aim = null;
    const {view, controls, root} = engine;
    if (root) {
        root.matrixAutoUpdate = true;
        root.position.set(0, 0, 0);
        root.quaternion.identity();
        root.scale.set(1, 1, 1);
        root.updateMatrix();
    }
    const camera = view.camera;
    camera.position.copy(saved.position);
    camera.quaternion.copy(saved.quaternion);
    camera.fov = saved.fov;
    camera.near = saved.near;
    camera.far = saved.far;
    camera.updateProjectionMatrix();
    controls.target.copy(saved.target);
    controls.enabled = saved.controlsEnabled;
    controls.update();
    updateClipping(view);
    engine.draw();
}

type StageProps = {
    catalog: WorkshopCatalog;
    state: EquipmentProject;
    wire: boolean;
    highlightedSlot: string | null;
    /** The slot selected in the part list; a transform tool puts its handle on this part. */
    selectedSlot: string | null;
    tool: StageTool;
    /** False while comparing with the original or exporting: parts can still be picked, not moved. */
    editable: boolean;
    onSelectSlot: (slot: string) => void;
    onHoverSlot: (slot: string | null) => void;
    onTool: (tool: StageTool) => void;
    onPose: (pose: StagePose) => void;
    onStatus: (status: StageStatus) => void;
    onError: (error: unknown) => void;
    /** The first-person aim view: the gun at its hold pose in front of the player's eye, the screen centre marked. Null shows the orbit view. */
    aim?: WeaponAimPose | null;
    className?: string;
};

/** The 3D assembly preview. It owns the WebGL view, reassembles only when the parts change and applies poses in
 *  place; clicking a part selects its slot, and a transform tool drags the selected part's pose. */
export const WorkshopStage = React.forwardRef<StageHandle, StageProps>(function WorkshopStage(
    {catalog, state, wire, highlightedSlot, selectedSlot, tool, editable, onSelectSlot, onHoverSlot, onTool, onPose, onStatus, onError, aim = null, className},
    ref
) {
    const host = React.useRef<HTMLDivElement>(null);
    const engine = React.useRef<Engine | null>(null);
    const [webgl, setWebgl] = React.useState<string | null>(null);
    const [attempt, setAttempt] = React.useState(0),
        [failed, setFailed] = React.useState(false);
    // 只重新装配（读不出的部件再读一次），不重建预览。
    const [reload, setReload] = React.useState(0);
    const pending = React.useRef(true);
    const [status, setStatus] = React.useState<StageStatus>({
        busy: true,
        ready: false,
        warnings: [],
        loading: {key: 'workshop.preview.loadingInitial'},
        failed: []
    });
    const report = React.useRef({onStatus, onError, onSelectSlot, onHoverSlot, onTool, onPose});
    report.current = {onStatus, onError, onSelectSlot, onHoverSlot, onTool, onPose};
    const gizmo = React.useRef({selectedSlot, tool, editable});
    gizmo.current = {selectedSlot, tool, editable};
    const aimLatest = React.useRef(aim);
    aimLatest.current = aim;
    const highlight = React.useRef(highlightedSlot);
    highlight.current = highlightedSlot;
    React.useEffect(() => {
        report.current.onStatus(status);
    }, [status]);
    const input = useEditorViewport({
        mode: '3d',
        camera: 'model',
        boxSelect: false,
        hitTest: point => {
            const current = engine.current;
            if (!current) return {kind: 'empty'};
            if (current.transform.axis) return {kind: 'handle', id: 'transform', axis: current.transform.axis};
            const id = current.pick(point);
            return id ? {kind: 'object', id, selected: gizmo.current.selectedSlot === id} : {kind: 'empty'};
        },
        hasSelection: () => gizmo.current.selectedSlot !== null,
        onAction: action => {
            if (engine.current?.controls.handleAction(action)) return;
            if (action.type === 'select' && action.id) report.current.onSelectSlot(action.id);
            else if (action.type === 'tool' && (action.tool === 'select' || gizmo.current.editable))
                report.current.onTool(action.tool === 'move' ? 'translate' : action.tool);
        }
    });

    React.useLayoutEffect(() => {
        const element = host.current;
        if (!element) return;
        let view: View;
        try {
            view = makeView(800, 500);
        } catch (error) {
            if (!(error instanceof WebGLUnavailableError)) throw error;
            setWebgl(error.message || t('webgl.unavailable'));
            setStatus({busy: false, ready: false, warnings: [], loading: t('webgl.unavailable'), failed: []});
            return;
        }
        const canvas = view.renderer.domElement,
            transform = createTransformGizmo(view.camera, canvas),
            loader = modelLoader(view.renderer);
        element.append(canvas);
        let closed = false,
            current!: Engine;
        // 选中框画在模型之上：藏在枪身里的小部件（手电、瞄具）也看得见选中的是谁。
        const selection = new Box3Helper(new Box3(), new Color('#ffbd59')),
            orbitPivot = new Vector3();
        selection.visible = false;
        selection.renderOrder = 1;
        (selection.material as LineBasicMaterial).depthTest = false;
        const raycaster = new Raycaster(),
            pointer = new Vector2();
        raycaster.firstHitOnly = true;
        const pick = (point: {x: number; y: number}): string | null => {
            if (!current.root || !current.ready) return null;
            pointer.set((point.x / Math.max(1, canvas.clientWidth)) * 2 - 1, 1 - (point.y / Math.max(1, canvas.clientHeight)) * 2);
            raycaster.setFromCamera(pointer, view.camera);
            const hit = raycaster.intersectObject(current.root, true).find(item => (item.object as Mesh).isMesh && item.object.visible);
            return (ownerOf(hit?.object ?? null)?.userData.workshopSlot as string | undefined) ?? null;
        };
        // 指针与按键由外壳的 useEditorViewport 统一接（撤销、重做、保存、「?」走外壳）；相机只处理转到它手里的动作。
        const controls = new ViewportCamera(view.camera, canvas, {
            mode: 'model',
            input: false,
            orbitTarget: () => (selection.visible ? selection.box.getCenter(orbitPivot) : null),
            onFrame: target => (target === 'selection' ? frameSelected(current) : centerAssembly(current))
        });
        const glow = createModelGlowRenderer(view.renderer, view.scene);
        const loop = createPreviewLoop(() => {
            const moving = controls.update();
            if (!closed) glow.render(view.camera, current.glowVisible);
            return moving;
        });
        current = {
            view,
            host: element,
            controls,
            transform,
            selection,
            loader,
            glow,
            glowVisible: false,
            draw: () => loop.invalidate(),
            pick,
            root: null,
            ready: false,
            preserveView: false,
            wire: false,
            highlighted: new Map(),
            warnings: [],
            assembling: Promise.resolve(),
            aim: null
        };
        engine.current = current;
        input.viewportRef(canvas);
        view.scene.add(transform.getHelper(), selection);
        controls.bindTransform(transform);
        const unbindPreferences = bindPreviewPreferences(view, controls, current.draw);
        controls.addEventListener('change', () => {
            updateClipping(view);
            current.draw();
        });
        let dragStart: string | null = null,
            hovered: string | null = null,
            hoverFrame = 0;
        const hover = (slot: string | null) => {
            if (slot !== hovered) {
                hovered = slot;
                element.dataset.hoveredSlot = slot ?? '';
                report.current.onHoverSlot(slot);
            }
        };
        transform.addEventListener('change', current.draw);
        transform.addEventListener('objectChange', () => {
            const wrapper = transform.object;
            if (wrapper?.userData.workshopItem && transform.getMode() === 'scale') {
                const axis = transform.axis ?? 'XYZ';
                const scale = axis.includes('X') ? wrapper.scale.x : axis.includes('Y') ? wrapper.scale.y : wrapper.scale.z;
                wrapper.scale.setScalar(scale);
            }
            frameSelection(current, wrapper ?? null);
        });
        transform.addEventListener('dragging-changed', event => {
            element.dataset.dragging = event.value ? 'true' : '';
            const wrapper = transform.object;
            if (event.value) {
                hover(null);
                dragStart = wrapper ? JSON.stringify(readPartPose(wrapper)) : null;
                return;
            }
            if (!wrapper) {
                dragStart = null;
                return;
            }
            const pose = readPartPose(wrapper),
                changed = dragStart !== null && JSON.stringify(pose) !== dragStart;
            dragStart = null;
            // 拖完一次记一步；Esc / blur 恢复原位，不制造一次空编辑。
            if (changed) report.current.onPose({slot: wrapper.userData.workshopSlot as string, component: wrapper.userData.workshopComponent as number, pose});
        });
        // Shift 旋转每次 15°，和房间编辑器同一条规则。
        const snap = (event: KeyboardEvent) => {
            transform.setRotationSnap(event.shiftKey ? MathUtils.degToRad(15) : null);
        };
        window.addEventListener('keydown', snap);
        window.addEventListener('keyup', snap);
        // 悬停保留领域高亮；点选、拖拽阈值和指针所有权都由共享输入处理。
        const onMove = (event: PointerEvent) => {
            if (event.buttons || transform.dragging) return;
            const rect = canvas.getBoundingClientRect(),
                point = {x: event.clientX - rect.left, y: event.clientY - rect.top};
            cancelAnimationFrame(hoverFrame);
            hoverFrame = requestAnimationFrame(() => hover(transform.axis ? null : pick(point)));
        };
        const onLeave = () => {
            cancelAnimationFrame(hoverFrame);
            hover(null);
        };
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerleave', onLeave);
        document.addEventListener('visibilitychange', current.draw);
        const resize = new ResizeObserver(() => {
            const {width, height} = element.getBoundingClientRect();
            if (!width || !height) return;
            view.renderer.setSize(width, height, false);
            view.camera.aspect = width / height;
            view.camera.updateProjectionMatrix();
            if (current.aim) {
                current.draw();
                return;
            }
            if (current.root && current.ready && !current.preserveView) centerAssembly(current);
            else updateClipping(view);
            // setSize clears the drawing buffer even when the framing leaves the camera unchanged.
            current.draw();
        });
        resize.observe(element);
        // A language switch reflows the page; the camera the author set stays where it is.
        let frames = 0;
        const unsubscribeLanguage = onLanguageChange(() => {
            current.preserveView = true;
            cancelAnimationFrame(frames);
            frames = requestAnimationFrame(() => {
                frames = requestAnimationFrame(() => {
                    current.preserveView = false;
                });
            });
        });
        const stopWatchingContext = watchWebGLContext(view.renderer, {
            restored: current.draw,
            lost: () => {
                if (!closed) setWebgl(t('webgl.unavailable'));
            }
        });
        return () => {
            closed = true;
            engine.current = null;
            input.viewportRef(null);
            stopWatchingContext();
            unsubscribeLanguage();
            cancelAnimationFrame(frames);
            cancelAnimationFrame(hoverFrame);
            resize.disconnect();
            document.removeEventListener('visibilitychange', current.draw);
            window.removeEventListener('keydown', snap);
            window.removeEventListener('keyup', snap);
            canvas.removeEventListener('pointermove', onMove);
            canvas.removeEventListener('pointerleave', onLeave);
            unbindPreferences();
            loop.dispose();
            controls.dispose();
            transform.detach();
            transform.getHelper().removeFromParent();
            transform.dispose();
            selection.removeFromParent();
            selection.geometry.dispose();
            (selection.material as LineBasicMaterial).dispose();
            clearHighlight(current);
            if (current.root) {
                current.root.removeFromParent();
                disposeAssembly(current.root);
                current.root = null;
            }
            loader.dispose();
            glow.dispose();
            view.renderer.dispose();
            view.renderer.forceContextLoss();
            view.renderer.domElement.remove();
        };
    }, [attempt]);

    // Only the parts change the model; a pose is applied in place, a rename or a stat edit keeps it.
    const itemProject = isConsumableProject(state);
    const modelAttachments = state.modelAttachments ?? [];
    const attachmentKey = modelAttachments.map(({id, host, source, appearance}) => [id, host, source, appearance]);
    const assemblyKey = JSON.stringify(
        itemProject
            ? ['item', state.item, attachmentKey]
            : [
                  state.templateId,
                  state.parts,
                  (state.extraParts ?? []).map(extra => [extra.id, extra.part, extra.parent]),
                  attachmentKey,
                  state.surfaces ?? null
              ]
    );
    const poseKey = JSON.stringify([
        state.partTransforms ?? {},
        itemProject ? [] : (state.extraParts ?? []),
        modelAttachments.map(({id, transform, replaces}) => [id, transform, replaces ?? null]),
        itemProject ? null : (state.flashlightMount ?? null),
        itemProject ? null : (state.nativeTables?.FlashlightSettings?.angle ?? null),
        // 顶替部件：被顶替的原版部件不画；整把枪：手的微调或这把枪的零件一改，模型重新按规则摆；事实点与跟随的模型一改，小球和显示跟着改。
        itemProject ? null : [state.wholeGun ?? null, state.parts, state.partPoints ?? null, state.gunFollowers ?? null]
    ]);
    const latest = React.useRef(state);
    latest.current = state;
    React.useEffect(() => {
        const current = engine.current;
        if (!current) return;
        const controller = new AbortController();
        let live = true;
        pending.current = true;
        setFailed(false);
        current.ready = false;
        host.current!.dataset.loaded = '';
        setStatus(previous => ({...previous, busy: true, ready: false, warnings: [], loading: {key: 'workshop.preview.loadingAssembly'}, failed: []}));
        clearHighlight(current);
        current.transform.detach();
        frameSelection(current, null);
        if (current.root) {
            current.root.removeFromParent();
            disposeAssembly(current.root);
            current.root = null;
            current.glowVisible = false;
            current.draw();
        }
        current.assembling = assemble(catalog, structuredClone(latest.current), current.loader, controller.signal)
            .then(
                result => {
                    if (!live || engine.current !== current) {
                        disposeAssembly(result.group);
                        return;
                    }
                    pending.current = false;
                    current.root = result.group;
                    current.view.scene.add(result.group);
                    current.glowVisible = result.glow;
                    // 装配期间姿态可能又改了：按最新的姿态再落一次。
                    const poseWarnings = applyPartPoses(result.group, latest.current);
                    const warnings: WorkshopNotice[] = [...result.warnings];
                    const ready = result.ready;
                    if (ready) {
                        current.ready = true;
                        if (aimLatest.current) placeAim(current, aimLatest.current);
                        else centerAssembly(current);
                        applyWire(current);
                        highlightPart(current, highlight.current);
                    } else if (!itemProject && !result.failed.length) warnings.push({key: 'workshop.error.modelPartRequired'});
                    current.warnings = warnings;
                    warnings.push(...poseWarnings);
                    syncSelection(current);
                    host.current!.dataset.loaded = ready ? 'true' : '';
                    setStatus({
                        busy: false,
                        ready,
                        warnings,
                        loading: ready
                            ? null
                            : {
                                  key: itemProject
                                      ? 'workshop.consumable.modelMissing'
                                      : result.failed.length
                                        ? 'workshop.preview.loadingFailed'
                                        : 'workshop.preview.loadingEmpty'
                              },
                        failed: result.failed
                    });
                },
                error => {
                    if (!live || engine.current !== current) return;
                    pending.current = false;
                    setFailed(true);
                    report.current.onError(error);
                    setStatus({
                        busy: false,
                        ready: false,
                        warnings: [],
                        loading: {key: itemProject ? 'workshop.consumable.modelFailed' : 'workshop.preview.loadingFailed'},
                        failed: []
                    });
                }
            )
            .finally(() => {
                if (live && engine.current === current) current.draw();
            });
        return () => {
            live = false;
            controller.abort();
        };
    }, [assemblyKey, catalog, attempt, reload]);

    React.useEffect(() => {
        const current = engine.current;
        if (!current?.root || !current.ready) return;
        const poseWarnings = applyPartPoses(current.root, latest.current);
        setStatus(previous => ({...previous, warnings: [...current.warnings, ...poseWarnings]}));
        syncSelection(current);
    }, [poseKey]);
    /** The selected part is boxed with every tool; its handle shows while a transform tool is active and the part has a model. */
    function syncSelection(current: Engine) {
        const {selectedSlot: slot, tool: mode, editable: allowed} = gizmo.current;
        const wrapper = current.ready ? wrapperFor(current.root, slot) : null;
        frameSelection(current, wrapper);
        // 空槽的包装里没有模型，不给它假把手。
        const shown = allowed && mode !== 'select' && wrapper && wrapper.children.length > 0 ? wrapper : null;
        if (mode !== 'select') {
            current.transform.setMode(mode);
            current.transform.setSpace(mode === 'scale' ? 'local' : 'world');
        }
        if (shown) {
            if (current.transform.object !== shown) current.transform.attach(shown);
        } else current.transform.detach();
        current.host.dataset.tool = mode;
        current.host.dataset.gizmo = shown ? String(shown.userData.workshopSlot) : '';
        current.draw();
    }
    React.useEffect(() => {
        const current = engine.current;
        if (current) syncSelection(current);
    }, [selectedSlot, tool, editable]);
    // The aim view follows the author's hold-pose values live; leaving it restores the orbit camera the author had.
    const aimKey = JSON.stringify(aim);
    React.useEffect(() => {
        const current = engine.current;
        if (!current) return;
        if (aim) {
            if (current.root && current.ready) placeAim(current, aim);
        } else {
            leaveAim(current);
            syncSelection(current);
        }
    }, [aimKey, attempt]);
    React.useEffect(() => {
        const current = engine.current;
        if (!current) return;
        current.wire = wire;
        applyWire(current);
    }, [wire, attempt]);
    React.useEffect(() => {
        const current = engine.current;
        if (current) highlightPart(current, highlightedSlot);
    }, [highlightedSlot]);

    /** Waits for the assembly on stage; one started meanwhile is waited for too. */
    async function settled() {
        for (let current = engine.current; current; ) {
            const pending = current.assembling;
            await pending;
            if (engine.current !== current || current.assembling === pending) break;
        }
    }
    React.useImperativeHandle(
        ref,
        () => ({
            center() {
                const current = engine.current;
                if (current?.root && current.ready) centerAssembly(current);
            },
            frame(box) {
                const current = engine.current;
                if (!current?.root || !current.ready) return;
                if (box) {
                    current.controls.frame(box);
                    current.draw();
                } else frameSelected(current);
            },
            retryParts() {
                setReload(value => value + 1);
            },
            view(preset) {
                const current = engine.current;
                if (!current?.root || !current.ready) return;
                frame(current.view, current.root, current.controls, Math.PI / 2, preset === 'top' ? Math.PI / 2 - 0.04 : 0.12);
                updateClipping(current.view);
                current.draw();
            },
            async exportModel(name) {
                const current = engine.current;
                if (!current?.root || !current.ready) throw Error(t('workshop.preview.loadingEmpty'));
                // Hover is preview-only: neither the tint nor its temporary materials enter the export.
                clearHighlight(current);
                const snapshot = current.root.clone(true);
                snapshot.name = name;
                // The aim view moves and mirrors the live root; the export is always the assembly itself.
                snapshot.matrixAutoUpdate = true;
                snapshot.position.set(0, 0, 0);
                snapshot.quaternion.identity();
                snapshot.scale.set(1, 1, 1);
                snapshot.updateMatrix();
                // The clone shares materials with the preview; export its own copies without wireframe.
                snapshot.traverse(node => {
                    const mesh = node as Mesh;
                    if (mesh.isMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(material => material.clone()) : mesh.material.clone();
                });
                highlightPart(current, highlight.current);
                snapshot.traverse(node => {
                    if ((node as Mesh).isMesh) for (const material of materials(node as Mesh)) (material as Material & {wireframe: boolean}).wireframe = false;
                });
                try {
                    const data = await exportAssembly(snapshot);
                    if (!(data instanceof ArrayBuffer)) throw Error('Expected a binary GLB export');
                    return data;
                } finally {
                    snapshot.traverse(node => {
                        if ((node as Mesh).isMesh) for (const material of materials(node as Mesh)) material.dispose();
                    });
                }
            },
            settled,
            shot() {
                const current = engine.current;
                return current?.root && current.ready
                    ? {
                          renderer: current.view.renderer,
                          scene: current.view.scene,
                          camera: current.view.camera,
                          hide: [current.selection, current.transform.getHelper()],
                          ...(current.glowVisible ? {render: current.glow.capture} : {})
                      }
                    : null;
            },
            bounds(slot) {
                const current = engine.current,
                    object = current?.ready ? (slot === null ? current.root : (wrapperFor(current.root, slot) ?? modelFor(current.root, slot))) : null;
                if (!object) return null;
                object.updateWorldMatrix(true, true);
                const box = new Box3().setFromObject(object);
                return box.isEmpty() ? null : box;
            },
            async capture() {
                // A save right after a part change arrives before the new assembly is built.
                await settled();
                const current = engine.current;
                if (!current?.root || !current.ready || current.aim) return null;
                clearHighlight(current);
                const wired = current.wire;
                if (wired) {
                    current.wire = false;
                    applyWire(current);
                }
                try {
                    return captureWorkShot({
                        renderer: current.view.renderer,
                        scene: current.view.scene,
                        camera: current.view.camera,
                        subject: new Box3().setFromObject(current.root),
                        direction: orbitDirection(Math.PI / 2, 0.12),
                        hide: [current.selection, current.transform.getHelper()],
                        ...(current.glowVisible ? {render: current.glow.capture} : {})
                    });
                } finally {
                    if (wired) {
                        current.wire = true;
                        applyWire(current);
                    }
                    highlightPart(current, highlight.current);
                }
            }
        }),
        []
    );

    const overlay = webgl ?? (status.loading ? noticeText(status.loading) : null);
    const retry = () => {
        if (!failed || pending.current) return;
        pending.current = true;
        setFailed(false);
        setStatus({busy: true, ready: false, warnings: [], loading: {key: 'workshop.preview.loadingAssembly'}, failed: []});
        // A rejected decoder initialization belongs to its loader. Recreate only the
        // disposable preview; the latest equipment and poses remain in the editor.
        setAttempt(value => value + 1);
    };
    return (
        <div className={className}>
            <div
                ref={host}
                id="assembly-stage"
                aria-label={t('workshop.preview.stageAria')}
                role="img"
                className="absolute inset-0 [&>canvas]:block [&>canvas]:size-full [&>canvas]:touch-none"
            />
            {aim && (
                <div aria-hidden data-aim-crosshair="" className="pointer-events-none absolute inset-0 grid place-items-center">
                    <div className="relative size-8 [&>span]:absolute [&>span]:bg-accent/80">
                        <span className="top-0 left-1/2 h-2.5 w-px -translate-x-1/2" />
                        <span className="bottom-0 left-1/2 h-2.5 w-px -translate-x-1/2" />
                        <span className="top-1/2 left-0 h-px w-2.5 -translate-y-1/2" />
                        <span className="top-1/2 right-0 h-px w-2.5 -translate-y-1/2" />
                    </div>
                </div>
            )}
            {!aim && <ViewportHelp mode="model" className="bottom-16" />}
            {overlay && !failed && !webgl && (
                <div id="loading" className="pointer-events-none absolute inset-0">
                    <StageLoading label={overlay} />
                </div>
            )}
            {overlay && (failed || webgl) && (
                <div id="loading" role="status" className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center text-ui text-fg-3">
                    <div className="grid justify-items-center gap-3">
                        <p className="m-0">{overlay}</p>
                        {failed && !webgl && (
                            <Button size="sm" className="pointer-events-auto" onClick={retry}>
                                <RefreshCw />
                                {t('workshop.library.retry')}
                            </Button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
});
