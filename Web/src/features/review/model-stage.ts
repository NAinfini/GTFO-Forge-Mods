import {createListeners} from '../../forge/lib/listeners.ts';
import {responseError} from '../../shared/api/response-error.ts';
import {getPreferences, onPreferencesChange} from '../../shared/lib/preferences.ts';
import {createPreviewLoop, bindPreviewPreferences} from '../../shared/render/preview-loop.ts';
import {WebGLUnavailableError, watchWebGLContext} from '../../shared/render/webgl-error.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {familyId, reviewAction, type ReviewActionSource, type ReviewModel} from '../../forge/review-catalog.ts';
import {inspectionActions} from './review-actions.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import {createLeaseCache} from '../../forge/model-lease-cache.ts';
import {SceneLoadProgress} from '../../shared/render/load-progress.ts';
import type {Box3, Material} from 'three';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import type {LoadedTextureStats} from '../../shared/render/review-render.ts';
import type {WorkShot} from '../../shared/render/work-capture.ts';
import {errorMessage} from '../../forge/json.ts';

// The model library's 3D preview. The page owns one stage for its whole life: the WebGL view is
// created when a model opens (the 3D engine is a lazy import, so the catalogue never loads
// three.js) and is released when the detail closes. React reads the
// playback state through subscribe/getSnapshot and drives the stage through the commands below.

type Engine = typeof import('./review-engine.ts');
type View = ReturnType<Engine['makeView']>;
type CameraControls = InstanceType<Engine['ViewportCamera']>;
type Preview = {gltf: GLTF; materials: Set<Material>};

/** Copy the page renders in the reader's language: a locale key, text that is data, or a " · " join. */
export type StageText = {key: string; params?: Record<string, unknown>} | {raw: string} | {join: StageText[]};
export interface StageAction {
    key: string;
    type: 'pose' | 'native' | 'clip';
    category: string;
    pose?: string;
    label?: string;
    name?: string;
    duration?: number;
    index?: number;
}
export interface StageSnapshot {
    /** The model on screen once it finished loading. */
    modelId: string | null;
    status: 'idle' | 'loading' | 'ready' | 'empty' | 'failed' | 'webgl';
    /** Why the 3D view cannot be shown, when status is 'webgl'. */
    webgl: string | null;
    actions: StageAction[];
    selected: string | null;
    motion: StageText | null;
    playback: null | {status: StageText | null; restartable: boolean};
    animation: string | null;
    skins: boolean;
    wire: boolean;
    bones: boolean;
    loop: boolean;
    textures: LoadedTextureStats | null;
}

export const modelUrl = (model: ReviewModel) => '/' + modelFile(model.id) + '?v=' + model.revision;
const idle: Omit<StageSnapshot, 'loop'> = {
    modelId: null,
    status: 'idle',
    webgl: null,
    actions: [],
    selected: null,
    motion: null,
    playback: null,
    animation: null,
    skins: false,
    wire: false,
    bones: false,
    textures: null
};
const rest: StageText = {key: 'review.pose.sourceRest'};
const defaultPoseName = 'Relax Pose',
    defaultPoseKey = 'pose:' + defaultPoseName;

export class ModelStage {
    /** Real download progress of the model on screen (bytes, files); the detail view draws it over the stage. */
    readonly progress = new SceneLoadProgress();
    private snapshot: StageSnapshot = {...idle, loop: true};
    private listeners = createListeners();
    private engine: Engine | undefined;
    private view: View | undefined;
    controls: CameraControls | undefined;
    loader: any;
    private initializing: Promise<boolean> | undefined;
    private viewGeneration = 0;
    private unwatch = () => {};
    private host: HTMLElement | null = null;
    private observers: {disconnect(): void}[] = [];
    private visible = true;
    closed = false;
    /** Set once WebGL could not be created: the stage stops retrying and keeps showing why. */
    private unavailable: string | null = null;
    private request = 0;
    actionRequest = 0;
    private previewFetch: AbortController | undefined;
    actionFetch: AbortController | null = null;
    private libraries = new Map<string, any>();
    private model: ReviewModel | null = null;
    private root: any = null;
    private previewCache: ReturnType<typeof createLeaseCache<string, Preview>> | undefined;
    private previewModels = new Map<string, ReviewModel>();
    private releasePreview: (() => void) | undefined;
    helper: any = null;
    rig: any = null;
    tentacles: any = null;
    mixer: any = null;
    player: any = null;
    private clips: any[] = [];
    rest: any[] = [];
    sourceActions: ReviewActionSource[] = [];
    entries: StageAction[] = [];
    private activeSource: any = null;
    activeClip: any = null;
    private actionTime = 0;
    /** The action stands still at the moment `holdAt` or `setPlaying` left it. */
    private held = false;
    motionTime = 0;
    lastFrame: number | undefined;
    private autoplay = getPreferences().autoplay;
    private loop = createPreviewLoop((now: number) => this.frame(now));
    private stopPreferences = onPreferencesChange(() => this.preferencesChanged());
    constructor(private onError: (error: unknown) => void) {
        document.addEventListener('visibilitychange', this.onVisibility);
    }

    subscribe = this.listeners.subscribe;
    getSnapshot = () => this.snapshot;
    private set(patch: Partial<StageSnapshot>) {
        this.snapshot = {...this.snapshot, ...patch};
        this.listeners.emit();
    }

    /** Puts the canvas into the detail view's stage box and follows its size and visibility. */
    attach(host: HTMLElement) {
        if (this.closed) return;
        if (!this.host) this.loop = createPreviewLoop((now: number) => this.frame(now));
        for (const observer of this.observers.splice(0)) observer.disconnect();
        this.host = host;
        if (this.view) host.append(this.view.renderer.domElement);
        const resize = new ResizeObserver(() => this.resize());
        resize.observe(host);
        const intersection = new IntersectionObserver(([entry]) => {
            this.visible = entry.isIntersecting;
            this.lastFrame = undefined;
            this.invalidate();
        });
        intersection.observe(host);
        this.observers = [resize, intersection];
        if (this.unavailable) this.set({status: 'webgl', webgl: this.unavailable});
    }
    /** The detail view closed: release its leases, decoded templates and WebGL context. */
    detach() {
        ++this.request;
        this.progress.cancel();
        this.stopPlayback();
        this.release();
        for (const observer of this.observers.splice(0)) observer.disconnect();
        this.teardownView();
        this.host = null;
        this.model = null;
        this.loop.dispose();
        this.set({...idle});
    }
    dispose() {
        if (this.closed) return;
        this.detach();
        this.closed = true;
        this.libraries.clear();
        this.stopPreferences();
        document.removeEventListener('visibilitychange', this.onVisibility);
        this.listeners.clear();
    }

    private onVisibility = () => {
        this.lastFrame = undefined;
        this.resize();
        this.invalidate();
    };
    private invalidate() {
        if (!this.closed && this.host && this.visible) this.loop.invalidate();
    }
    // The drawing buffer and the canvas box are sized together here (setSize(...,true) writes the inline box).
    private resize() {
        const host = this.host,
            view = this.view;
        if (!host || !view) return;
        const width = host.clientWidth,
            height = host.clientHeight;
        if (!width || !height) return;
        view.renderer.setSize(width, height, true);
        view.camera.aspect = width / height;
        view.camera.updateProjectionMatrix();
        this.invalidate();
    }
    private frame(now: number) {
        const view = this.view;
        if (this.closed) return false;
        if (!view || !this.host || document.hidden || !this.visible) {
            this.lastFrame = undefined;
            return false;
        }
        const loop = this.snapshot.loop;
        if (this.lastFrame !== undefined && !this.held) {
            const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
            this.motionTime += dt;
            if (this.activeSource) {
                this.actionTime += dt;
                this.player.update(this.actionTime, loop);
            } else this.mixer?.update(dt);
        }
        this.lastFrame = now;
        if (!this.activeSource) this.tentacles?.update(this.motionTime);
        view.renderer.render(view.scene, view.camera);
        const moving =
            !this.held &&
            (this.activeSource ? loop || this.actionTime < this.activeSource.duration : this.activeClip?.isRunning() || this.tentacles?.count > 0);
        if (!this.root || !moving) this.lastFrame = undefined;
        return !!(this.root && moving);
    }

    private ensureView(): Promise<boolean> {
        if (this.view) return Promise.resolve(true);
        if (this.unavailable) {
            this.set({status: 'webgl', webgl: this.unavailable});
            return Promise.resolve(false);
        }
        if (this.initializing) return this.initializing;
        const generation = this.viewGeneration;
        const pending = this.createView(generation).finally(() => {
            if (this.initializing === pending) this.initializing = undefined;
        });
        this.initializing = pending;
        return pending;
    }
    private async createView(generation: number) {
        const [imported, {clone}] = await Promise.all([import('./review-engine.ts'), import('three/addons/utils/SkeletonUtils.js')]);
        if (this.closed || !this.host || !this.model?.available || generation !== this.viewGeneration) return false;
        this.engine = imported;
        const engine = this.engine;
        try {
            this.view = engine.makeView(800, 500);
            const view = this.view;
            this.loader = engine.modelLoader(view.renderer, this.progress);
            const loader = this.loader;
            this.previewCache = createLeaseCache<string, Preview>({
                load: async (url, signal) => {
                    signal.throwIfAborted();
                    const model = this.previewModels.get(url)!;
                    const releaseAssets = model.level === 'low' ? await this.prepareLow(model, signal) : () => {};
                    try {
                        return {gltf: await loader.loadAsync(url, {signal}), materials: new Set<Material>()};
                    } finally {
                        releaseAssets();
                    }
                },
                clone: ({gltf}) => {
                    const scenes = gltf.scenes.map(scene => clone(scene) as typeof scene),
                        materials = new Set<Material>();
                    for (const scene of scenes) for (const material of engine.cloneModelMaterials(scene).materials) materials.add(material);
                    return {gltf: {...gltf, scenes, scene: scenes[gltf.scenes.indexOf(gltf.scene)]!}, materials};
                },
                dispose: ({gltf}) => engine.dispose(gltf.scenes),
                onEvict: url => {
                    this.previewModels.delete(url);
                }
            });
            view.renderer.domElement.setAttribute('aria-label', t('review.ui.interactive3dModelAria'));
            this.controls = new engine.ViewportCamera(view.camera, view.renderer.domElement, {mode: 'model', onFrame: () => this.frameModel()});
            this.controls.addEventListener('change', () => {
                engine.updateClipping(view);
                this.invalidate();
            });
            const unbind = bindPreviewPreferences(view, this.controls, () => this.invalidate());
            this.unwatch = unbind;
            const unwatch = watchWebGLContext(view.renderer, {
                restored: () => this.invalidate(),
                lost: () => {
                    ++this.request;
                    this.stopPlayback();
                    this.release();
                    this.unavailable = t('webgl.unavailable');
                    this.teardownView();
                    this.set({...idle, status: 'webgl', webgl: this.unavailable});
                }
            });
            this.unwatch = () => {
                unwatch();
                unbind();
            };
            this.host.append(view.renderer.domElement);
            this.resize();
            return true;
        } catch (error) {
            this.teardownView();
            if (!(error instanceof WebGLUnavailableError)) throw error;
            // No retry on every click: the stage says why once and keeps saying it.
            this.unavailable = error.message;
            this.set({status: 'webgl', webgl: error.message});
            return false;
        }
    }
    private teardownView() {
        ++this.viewGeneration;
        this.initializing = undefined;
        this.unwatch();
        this.unwatch = () => {};
        this.controls?.dispose();
        this.loader?.dispose();
        this.previewCache?.clear();
        this.previewCache = undefined;
        this.previewModels.clear();
        const view = this.view;
        this.view = undefined;
        this.controls = undefined;
        this.loader = undefined;
        if (view) {
            view.renderer.dispose();
            view.renderer.forceContextLoss();
            view.renderer.domElement.remove();
        }
    }
    private release() {
        this.previewFetch?.abort();
        this.previewFetch = undefined;
        const scene = this.view?.scene;
        if (this.helper) {
            scene?.remove(this.helper);
            this.helper.dispose();
            this.helper = null;
        }
        if (this.mixer) {
            this.mixer.stopAllAction();
            this.mixer.uncacheRoot(this.root);
            this.mixer = null;
        }
        this.clips = [];
        this.rest = [];
        this.player = null;
        this.sourceActions = [];
        this.entries = [];
        if (this.root) scene?.remove(this.root);
        this.releasePreview?.();
        this.releasePreview = undefined;
        this.root = null;
        this.rig = null;
        this.tentacles = null;
        this.view?.renderer.renderLists.dispose();
        this.lastFrame = undefined;
    }

    /** The category file's Low row carries the file's size and textures, so the page reads no other catalogue. */
    private prepareLow(model: ReviewModel, signal: AbortSignal) {
        if (!model.textures) throw Error(t('review.previewCatalogChanged'));
        const file = {bytes: model.previewBytes ?? null, textures: model.textures};
        return this.loader.prepareAssets([modelUrl(model)], signal, new Map([['/' + modelFile(model.id), file]]));
    }
    private async actionLibrary(model: ReviewModel, signal: AbortSignal) {
        if (!model.sourceActionLibrary) return {actions: model.sourceActions || [], rig: null};
        const source = model.sourceActionLibrary,
            key = '/' + source.file + '?v=' + source.revision;
        if (!this.libraries.has(key)) {
            const response = await fetch(key, {signal});
            if (!response.ok) throw await responseError(response);
            const library = await response.json();
            signal.throwIfAborted();
            if (!Array.isArray(library.actions) || library.actions.length !== source.count || !library.actions.every(reviewAction) || !library.rig?.positions)
                throw Error(t('review.error.actionsInvalid'));
            this.libraries.set(key, library);
        }
        const library = this.libraries.get(key)!;
        // A clip with no pose of its own (the published data says why) is not an action on a full body.
        // Only characters carry the shared player library; an enemy lists its own vanilla clips alone.
        const shared = library.actions.filter((action: ReviewActionSource) => action.excluded === undefined);
        const native = model.sourceActions || [],
            nativeNames = new Set(native.map((action: any) => action.name));
        return {actions: [...native, ...shared.filter((action: any) => !nativeNames.has(action.name))], rig: library.rig};
    }

    /** Opens a model. `preferred` is the action to keep when only the detail level changes. */
    async load(model: ReviewModel, preferred: string | null = null) {
        if (this.closed || !this.host) return;
        const token = ++this.request;
        this.stopPlayback();
        this.release();
        this.model = model;
        this.set({...idle, status: 'loading', skins: !!model.skins});
        if (this.view) this.view.renderer.domElement.hidden = !model.available;
        if (!model.available) {
            this.progress.cancel();
            this.set({status: 'empty'});
            this.invalidate();
            return;
        }
        this.progress.begin();
        this.progress.setPhase('models');
        this.progress.plan(modelUrl(model), model.bytes);
        try {
            const ready = await this.ensureView();
            if (token !== this.request) return;
            if (!ready) {
                this.progress.cancel();
                return;
            }
        } catch (error) {
            if (token === this.request) {
                this.progress.cancel();
                this.set({status: 'failed'});
                this.onError(error);
            }
            return;
        }
        const engine = this.engine!,
            view = this.view!;
        view.renderer.domElement.hidden = false;
        const controller = new AbortController();
        this.previewFetch = controller;
        const signal = controller.signal;
        let pendingRelease: (() => void) | undefined;
        const discard = () => {
            pendingRelease?.();
            pendingRelease = undefined;
        };
        signal.addEventListener('abort', discard, {once: true});
        try {
            const loadModel = async () => {
                const url = modelUrl(model);
                this.previewModels.set(url, model);
                const lease = await this.previewCache!.acquire(url, signal),
                    {gltf, materials} = lease.value;
                let released = false;
                pendingRelease = () => {
                    if (released) return;
                    released = true;
                    for (const material of materials) material.dispose();
                    for (const scene of gltf.scenes) scene.traverse((node: any) => node.skeleton?.dispose());
                    lease.release();
                };
                if (signal.aborted) {
                    discard();
                    signal.throwIfAborted();
                }
                return lease.value;
            };
            const [{gltf, materials}, library] = await Promise.all([loadModel(), this.actionLibrary(model, signal)]);
            if (token !== this.request) return;
            const root = gltf.scene;
            this.releasePreview = pendingRelease;
            pendingRelease = undefined;
            this.root = root;
            engine.prepareInspectionModel(root, model);
            this.clips = gltf.animations;
            root.updateMatrixWorld(true);
            root.traverse((node: any) =>
                this.rest.push({
                    node,
                    position: node.position.clone(),
                    quaternion: node.quaternion.clone(),
                    scale: node.scale.clone(),
                    matrix: node.matrix.clone(),
                    morphs: node.morphTargetInfluences?.slice(),
                    matrixAutoUpdate: node.matrixAutoUpdate
                })
            );
            if (library.actions.length) {
                this.sourceActions = library.actions;
                this.player = new engine.SourceAnimationPlayer(root, model.actorId || familyId(model), library.rig);
                // Shared human samples cannot move actors with no canonical rig bindings.
                // Keep their native transform clips, but do not advertise inert poses/actions.
                if (!this.player.rig.bones.length) this.sourceActions = this.sourceActions.filter((action: any) => !['pose', 'meme'].includes(action.category));
            }
            if (this.clips.length) this.mixer = new engine.THREE.AnimationMixer(root);
            engine.colorCharacterClothing(materials, model.actorId || model.id);
            this.tentacles = new engine.SoftTentacles(root);
            this.motionTime = 0;
            this.rig = new engine.ReviewPosture(root, familyId(model));
            view.scene.add(root);
            this.rig.apply();
            this.frameModel();
            this.helper = new engine.THREE.SkeletonHelper(root);
            this.helper.visible = false;
            view.scene.add(this.helper);
            this.entries = inspectionActions({native: this.sourceActions, clips: this.clips});
            this.progress.finish();
            this.set({
                status: 'ready',
                modelId: model.id,
                actions: this.entries,
                skins: !!model.skins,
                motion: rest,
                textures: engine.loadedTextureStats(root)
            });
            this.playInitial(preferred);
            this.invalidate();
        } catch (error) {
            if (token !== this.request) return;
            this.progress.cancel();
            this.stopPlayback();
            this.release();
            this.teardownView();
            this.set({status: 'failed'});
            this.onError(error);
            console.error(error);
        } finally {
            signal.removeEventListener('abort', discard);
            discard();
        }
    }

    private frameModel(box?: Box3) {
        const engine = this.engine,
            view = this.view,
            model = this.model;
        if (!engine || !view || !this.root || !model) return;
        if (box) engine.frameBox(view, box, this.controls ?? null, engine.inspectionAngle(model), engine.inspectionElevation(model));
        else engine.frame(view, this.root, this.controls ?? null, engine.inspectionAngle(model), engine.inspectionElevation(model));
    }
    private restoreRest() {
        for (const {node, position, quaternion, scale, morphs, matrix, matrixAutoUpdate} of this.rest) {
            node.matrixAutoUpdate = matrixAutoUpdate;
            node.position.copy(position);
            node.quaternion.copy(quaternion);
            node.scale.copy(scale);
            node.matrix.copy(matrix);
            if (morphs) node.morphTargetInfluences.splice(0, morphs.length, ...morphs);
        }
        this.root?.updateMatrixWorld(true);
    }
    private stopPlayback() {
        ++this.actionRequest;
        this.actionFetch?.abort();
        this.actionFetch = null;
        this.activeSource = null;
        this.activeClip = null;
        this.actionTime = 0;
        this.held = false;
        this.mixer?.stopAllAction();
        this.restoreRest();
        this.set({selected: null, playback: null, animation: null, motion: rest});
        this.invalidate();
    }
    private playInitial(preferred: string | null) {
        const model = this.model!,
            entries = this.entries,
            defaultName = model.sourceAnimationDefault,
            preset = defaultName ? model.sourceAnimationPresets?.[defaultName] : undefined;
        const action =
            entries.find(entry => entry.key === preferred) ||
            entries.find(entry => preset && entry.name === preset) ||
            entries.find(entry => entry.key === defaultPoseKey);
        if (action && (preferred || getPreferences().autoplay || action.type === 'pose')) void this.choose(action.key);
        else if (entries.some(entry => entry.key === defaultPoseKey)) void this.choose(defaultPoseKey);
    }
    private preferencesChanged() {
        const next = getPreferences().autoplay;
        if (this.autoplay && !next && (this.activeSource || this.activeClip)) void this.stop();
        this.autoplay = next;
    }
    /** Back to the standing pose, or to the model's own rest pose when it has none. */
    async stop() {
        if (this.entries.some(entry => entry.key === defaultPoseKey)) await this.choose(defaultPoseKey);
        else this.stopPlayback();
    }
    /** Where the playing action is, in seconds; null while nothing with a length plays. */
    playing(): {time: number; duration: number; playing: boolean} | null {
        const duration: number | undefined = this.activeSource?.duration ?? this.activeClip?.getClip().duration;
        if (!duration) return null;
        const time = this.activeSource
            ? this.snapshot.loop && !this.held
                ? this.actionTime % duration
                : Math.min(this.actionTime, duration)
            : this.activeClip.time;
        return {time, duration, playing: !this.held};
    }
    setPlaying(playing: boolean) {
        this.held = !playing;
        this.lastFrame = undefined;
        this.invalidate();
    }
    /** Stops the playing action at this moment of it. */
    holdAt(time: number) {
        this.setPlaying(false);
        if (this.activeSource) {
            this.actionTime = time;
            this.player.update(time, false);
        } else if (this.activeClip) {
            this.activeClip.time = time;
            this.mixer.update(0);
        }
    }

    /** Plays or applies one row of the pose and action lists. */
    async choose(key: string) {
        const action = this.entries.find(entry => entry.key === key);
        if (!action) return;
        if (action.type === 'pose') await this.playPose(action.name!);
        else if (action.type === 'native') await this.playSource(action.name!);
        else this.playClip(action.index!);
    }
    /** Fetches and parses one action file (animation-glb.ts); a meme action plays the loaded prisoner's own clip when it has one. */
    private async loadAction(row: ReviewActionSource, signal: AbortSignal) {
        const own = row.characters?.[this.player.actorId] ?? row;
        const response = await fetch('/' + own.file + '?v=' + own.revision, {signal});
        if (!response.ok) throw await responseError(response);
        return this.engine!.parseSourceAnimation(await response.arrayBuffer());
    }
    private async playPose(name: string) {
        const action = this.sourceActions.find(row => row.name === name && row.category === 'pose');
        this.stopPlayback();
        this.set({selected: 'pose:' + name});
        if (!this.player || !action) return;
        const token = this.actionRequest,
            modelToken = this.request,
            controller = new AbortController();
        this.actionFetch = controller;
        try {
            const clip = await this.loadAction(action, controller.signal);
            if (token !== this.actionRequest || modelToken !== this.request) return;
            this.restoreRest();
            this.player.setClip(clip);
            for (const {bone} of this.player.rig.bones) bone.matrixAutoUpdate = false;
            this.player.update(0, false);
            this.actionFetch = null;
            this.set({selected: 'pose:' + name, animation: null, motion: action.label ? {key: action.label} : {raw: name}, playback: null});
            this.frameModel();
            this.invalidate();
        } catch (error) {
            if (token !== this.actionRequest || modelToken !== this.request) return;
            this.actionFetch = null;
            this.restoreRest();
            this.set({
                selected: null,
                motion: rest,
                playback: {
                    status: {key: 'review.action.couldNotLoad', params: {name, error: errorMessage(error)}},
                    restartable: false
                }
            });
            this.onError(error);
        }
    }
    private playClip(index: number) {
        const clip = this.clips[index];
        if (!clip) return;
        const loop = this.snapshot.loop;
        this.stopPlayback();
        const action = this.mixer.clipAction(clip);
        this.activeClip = action;
        action.setLoop(loop ? this.engine!.THREE.LoopRepeat : this.engine!.THREE.LoopOnce, loop ? Infinity : 1);
        action.clampWhenFinished = true;
        action.reset().play();
        this.mixer.update(0);
        const name: StageText = {raw: clip.name};
        this.set({
            selected: 'clip:' + clip.name,
            animation: clip.name,
            motion: name,
            playback: {status: {join: [name, {raw: clip.duration.toFixed(2) + ' s'}]}, restartable: true}
        });
        this.frameModel();
        this.invalidate();
    }
    private async playSource(name: string) {
        const action = this.sourceActions.find(row => row.name === name);
        const displayName = action?.label ? t(action.label) : name;
        this.stopPlayback();
        this.set({selected: 'native:' + name});
        if (!this.player || !action) {
            this.set({
                motion: {key: 'review.pose.sourceRest'},
                playback: {
                    status: {key: 'review.action.couldNotLoad', params: {name, error: t('review.action.sharedActionUnavailable')}},
                    restartable: false
                }
            });
            return;
        }
        const token = this.actionRequest,
            modelToken = this.request,
            controller = new AbortController();
        this.actionFetch = controller;
        this.set({
            motion: {key: 'review.action.loadingAction'},
            playback: {status: {key: 'review.action.loadingNamed', params: {name: displayName}}, restartable: false}
        });
        try {
            // A hand-layer action moves only its fingers over the published weapon-holding idle of its gear.
            const base = action.joints ? this.sourceActions.find(row => row.name === action.base) : undefined;
            if (action.joints && (!base || base.joints)) throw Error(t('review.error.actionsInvalid'));
            const [clip, baseClip] = await Promise.all([
                this.loadAction(action, controller.signal),
                base ? this.loadAction(base, controller.signal) : undefined
            ]);
            if (token !== this.actionRequest || modelToken !== this.request) return;
            this.restoreRest();
            this.player.setClip(clip, baseClip);
            // Restoring TRS returns control to glTF. The sampled rig writes bone matrices directly, so claim them only while it plays.
            for (const {bone} of this.player.rig.bones) bone.matrixAutoUpdate = false;
            this.activeSource = action;
            this.actionTime = 0;
            this.player.update(0, this.snapshot.loop);
            this.actionFetch = null;
            const motion = action.label ? {key: action.label} : {raw: action.name};
            const timing: StageText = {
                key: 'review.action.nameDurationFrames',
                params: {name: displayName, duration: action.duration.toFixed(2), frames: action.frames}
            };
            this.set({
                animation: action.name,
                motion,
                playback: {
                    status: action.joints ? {join: [timing, {key: 'review.action.handsOverHoldingPose'}]} : timing,
                    restartable: true
                }
            });
            this.frameModel();
            this.invalidate();
        } catch (error) {
            if (token !== this.actionRequest || modelToken !== this.request) return;
            this.activeSource = null;
            this.actionFetch = null;
            this.restoreRest();
            this.set({
                selected: null,
                motion: {key: 'review.pose.sourceRest'},
                playback: {
                    status: {key: 'review.action.couldNotLoad', params: {name: displayName, error: errorMessage(error)}},
                    restartable: false
                }
            });
            this.onError(error);
        }
    }
    /** Resolves once this model is up with the action it opens with; rejects with why it cannot be shown. */
    async whenShown(id: string, signal: AbortSignal) {
        for (;;) {
            signal.throwIfAborted();
            const {status, webgl, modelId} = this.snapshot;
            if (this.model?.id === id) {
                if (status === 'ready' && modelId === id && !this.actionFetch) return;
                if (status === 'webgl') throw Error(webgl!);
                if (status === 'empty') throw Error(t('review.lib.noPreview'));
                if (status === 'failed') throw Error(t('review.lib.previewFailed'));
            }
            await new Promise<void>(resolve => {
                const next = () => {
                    unsubscribe();
                    signal.removeEventListener('abort', next);
                    resolve();
                };
                const unsubscribe = this.subscribe(next);
                signal.addEventListener('abort', next);
            });
        }
    }
    /** What a picture of the model is drawn from; null while none is up. */
    shot(): Omit<WorkShot, 'subject' | 'direction'> | null {
        const view = this.view;
        if (!view || !this.root) return null;
        view.scene.updateMatrixWorld(true);
        return {renderer: view.renderer, scene: view.scene, camera: view.camera, hide: [this.helper]};
    }
    /** World bounds of the model in the pose it holds now. */
    box(): Box3 | null {
        if (!this.engine || !this.root) return null;
        this.root.updateMatrixWorld(true);
        return new this.engine.THREE.Box3().setFromObject(this.root, true);
    }
    /** Which way the front of the model points. Doors and supply packs open on their front; the opening view of the others may be turned to show more of them. */
    private facing() {
        if (!this.engine || !this.model) return 0;
        return ['doors', 'supplies'].includes(this.model.category ?? '') ? this.engine.inspectionAngle(this.model) : this.engine.modelFacingAngle(this.model);
    }
    /** The way one looks at the front of the model, as the Front button does. */
    front(): [number, number] {
        const angle = this.facing();
        return [-Math.sin(angle), -Math.cos(angle)];
    }
    frameWhole() {
        this.frameModel();
        this.invalidate();
    }
    restart() {
        const loop = this.snapshot.loop;
        if (this.activeSource) {
            this.actionTime = 0;
            this.player.update(0, loop);
        } else this.activeClip?.reset().play();
        this.lastFrame = undefined;
        this.invalidate();
    }
    setLoop(loop: boolean) {
        this.set({loop});
        this.activeClip?.setLoop(loop ? this.engine!.THREE.LoopRepeat : this.engine!.THREE.LoopOnce, loop ? Infinity : 1);
        this.invalidate();
    }
    view3d(side: 'front' | 'side' | 'back') {
        const engine = this.engine,
            view = this.view;
        if (!engine || !view || !this.root || !this.model) return;
        engine.frame(view, this.root, this.controls ?? null, this.facing() + {front: 0, side: Math.PI / 2, back: Math.PI}[side]);
        this.invalidate();
    }
    setWire(wire: boolean) {
        this.root?.traverse((node: any) => {
            if (node.isMesh) for (const material of [].concat(node.material) as any[]) material.wireframe = wire;
        });
        this.set({wire});
        this.invalidate();
    }
    setBones(bones: boolean) {
        if (!this.helper) return;
        this.helper.visible = bones;
        this.set({bones});
        this.invalidate();
    }
}
