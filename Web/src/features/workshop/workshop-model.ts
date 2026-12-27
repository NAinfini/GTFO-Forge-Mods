import {readPublicData} from '../../forge/public-data.ts';
import {
    Box3,
    ConeGeometry,
    Euler,
    Group,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    SphereGeometry,
    Vector3,
    Quaternion,
    type Object3DEventMap,
    type Texture
} from 'three';
import {dispose} from '../../shared/render/review-render.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {createWebGLRenderer} from '../../shared/render/webgl-support.ts';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import {createLeaseCache} from '../../forge/model-lease-cache.ts';
import {flashlightPartComponent} from '../../forge/equipment/flashlight-mount.ts';
import {
    gearPartComponentName,
    gearPartMaximumPathSegments,
    gearPartTransformFor,
    readGearPartExtraPose,
    type GearPartChildRead,
    type GearPartTransformRead
} from '../../forge/equipment/gear-part-transforms.ts';
import type {WorkshopCatalog, WorkshopPart, WorkshopPartModel} from './workshop-types.ts';
import {
    extraSlotKey,
    isConsumableProject,
    projectSlots,
    type EquipmentProject,
    type WorkshopExtraPart,
    type WorkshopState
} from '../../forge/equipment/workshop-data.ts';
import {gunHoldOnPreset, gunHoldRules, gunLengthInRange, solveGunHold, type GunVector} from '../../forge/equipment/gun-hold.ts';
import {wholeGunAttachment, wholeGunPoint, wholeGunPreset} from '../../forge/equipment/whole-gun.ts';
import {itemPreviewModel} from '../../forge/equipment/equipment-models.ts';
import {itemAppearanceComponent, itemAppearanceSlot} from '../../forge/equipment/consumable-data.ts';
import {assetPaths} from '../../forge/asset-paths.ts';
import {parseReviewModels} from '../../forge/review-catalog.ts';
import type {ModelLoader} from '../../shared/render/model-loader.ts';
import type {RenderNode} from '../../shared/render/render-types.ts';
import {
    modelAttachmentPreviewAssemblies,
    resolveRigidPreviewPath,
    type ModelAttachmentPreviewAssembly
} from '../../shared/render/model-attachment/model-attachment-preview.ts';
import {nativeHierarchyIdentity, readModelPose} from '../../shared/render/model-attachment/model-hierarchy.ts';
import {paintModelPart} from '../../shared/render/model-part-appearance.ts';
import {modelLookGlows} from '../../shared/render/model-glow.ts';
import {gearSurface, sourcesGlow} from './workshop-surfaces.ts';
import {errorMessage} from '../../forge/json.ts';
import {isRelative} from '../../forge/lib/posix-path.ts';

type ModelLease = {value: Group; release: () => void};
interface WorkshopModelCache {
    acquire(url: string, signal?: AbortSignal): Promise<ModelLease>;
    has(url: string): boolean;
    prepare(models: WorkshopPartModel[], signal: AbortSignal): Promise<() => void>;
}
interface AssemblyEntry {
    part: WorkshopPart;
    wrapper: Group;
}
/** 读不出模型的一件部件：它的选择键（部位或 `extra:<id>`）、零件名与原因。 */
export interface FailedPart {
    slot: string;
    part: string;
    message: string;
}

const caches = new WeakMap<ModelLoader, WorkshopModelCache>();
const assemblyLeases = new WeakMap<Group, ModelLease[]>();
const assemblyLooks = new WeakMap<Group, (() => void)[]>();
const modelUrl = (model: WorkshopPartModel): string => '/' + model.file + (model.file.includes('?') ? '&' : '?') + 'v=' + model.revision;

export const readPartPose = readModelPose;
function cloneGroup(root: Group): Group {
    const copy = cloneSkeleton(root);
    if (!(copy instanceof Group)) throw Error('Workshop model root is not a group');
    return copy;
}
function cachedModels(loader: ModelLoader): WorkshopModelCache {
    const existing = caches.get(loader);
    if (existing) return existing;
    const cache = createLeaseCache<string, Group>({
        load: async (url, signal) => {
            signal.throwIfAborted();
            const gltf = await loader.loadAsync(url, {signal});
            return gltf.scene;
        },
        clone: cloneGroup,
        dispose
    });
    const result: WorkshopModelCache = {
        ...cache,
        async prepare(models, signal) {
            // Pending cache entries still need their prepared inputs until decoding finishes.
            const {running, waiting} = cache.stats(),
                pending = running > 0 || waiting > 0;
            const urls = models
                .filter(model => pending || !cache.has(modelUrl(model)))
                .flatMap(model => [modelUrl(model), ...model.textures.map(texture => '/' + texture)]);
            return loader.prepareAssets(urls, signal);
        }
    };
    caches.set(loader, result);
    return result;
}
export function disposeAssembly(group: Group): void {
    for (const release of assemblyLooks.get(group)?.reverse() ?? []) release();
    assemblyLooks.delete(group);
    const leases = assemblyLeases.get(group);
    if (leases) {
        group.traverse((node: RenderNode) => node.skeleton?.dispose());
        for (const lease of leases) lease.release();
        assemblyLeases.delete(group);
    } else dispose(group);
}

export async function exportAssembly(root: Object3D<Object3DEventMap> | Object3D<Object3DEventMap>[]) {
    const [{GLTFExporter}, {decompress}] = await Promise.all([
        import('three/addons/exporters/GLTFExporter.js'),
        import('three/addons/utils/WebGLTextureUtils.js')
    ]);
    let renderer: ReturnType<typeof createWebGLRenderer> | undefined;
    const readable: Texture[] = [];
    try {
        const exporter = new GLTFExporter().setTextureUtils({
            decompress(texture, maxSize) {
                // Texture blitting changes renderer size and draws into its canvas.
                // A dedicated context keeps the visible preview and export pixels intact.
                renderer ??= createWebGLRenderer({antialias: false}, true);
                const decoded = decompress(texture, maxSize, renderer);
                readable.push(decoded);
                return decoded;
            }
        });
        return await exporter.parseAsync(root, {binary: true});
    } finally {
        readable.forEach(texture => texture.dispose());
        renderer?.dispose();
        renderer?.forceContextLoss();
    }
}

function findAnchor(group: Object3D, name: string): Object3D | undefined {
    let found: Object3D | undefined;
    group.traverse(node => {
        const source = typeof node.userData.name === 'string' ? node.userData.name : node.name;
        if (!found && (source === name || (source.startsWith(name + '.') && /^\d+$/.test(source.slice(name.length + 1))))) found = node;
    });
    return found;
}

// Source parts use Blender's +90° X basis. Match the versioned attachment nodes,
// preserving model scale when parenting under a socket (the same contract as Replay).
// Every part wrapper stands for the game's part transform: a root part sits in the weapon frame, an
// attached part under a socket carrying its align's game frame (the align's world pose without the
// source basis and centimetre scale), so a pose edit is a plain local write, as the mod applies it.
export async function assemble(catalog: WorkshopCatalog, state: EquipmentProject, loader: ModelLoader, signal: AbortSignal) {
    const group = new Group();
    group.name = state.name;
    const leases: ModelLease[] = [],
        looks: (() => void)[] = [];
    assemblyLeases.set(group, leases);
    assemblyLooks.set(group, looks);
    const modelAssemblies = modelAttachmentPreviewAssemblies(state.modelAttachments ?? [], 'unity-left-handed-meters');
    let modelGlow = false;
    const attachmentModels = modelAssemblies.flatMap(assembly =>
        assembly.parts.map(part => ({file: part.file, revision: part.revision, textures: []}) as WorkshopPartModel)
    );
    const cache = cachedModels(loader);
    const loadAttachment = async (recipe: ModelAttachmentPreviewAssembly) => {
        const wrapper = new Group();
        wrapper.name = 'model:' + recipe.id;
        wrapper.userData.modelAttachment = recipe.id;
        await Promise.all(
            recipe.parts.map(async (part, index) => {
                const model = {file: part.file, revision: part.revision, textures: []} as WorkshopPartModel,
                    lease = await cache.acquire(modelUrl(model), signal);
                leases.push(lease);
                looks.push(paintModelPart(lease.value, part.appearance));
                const child = new Group();
                child.name = recipe.id + ':' + index;
                child.matrix.fromArray(part.matrix);
                child.matrixAutoUpdate = false;
                child.add(lease.value);
                wrapper.add(child);
            })
        );
        return {recipe, wrapper};
    };
    if (isConsumableProject(state)) {
        const model = itemPreviewModel(parseReviewModels(await readPublicData(assetPaths.catalogs + '/low-models.json', signal)), state.item);
        signal.throwIfAborted();
        const releaseResources = await cache.prepare([...(model ? [model] : []), ...attachmentModels], signal);
        let loadedAttachments: PromiseSettledResult<Awaited<ReturnType<typeof loadAttachment>>>[] = [];
        try {
            if (model) {
                const lease = await cache.acquire(modelUrl(model), signal);
                leases.push(lease);
                const wrapper = new Group();
                wrapper.name = itemAppearanceSlot;
                wrapper.userData.workshopPart = itemAppearanceSlot;
                wrapper.userData.workshopSlot = itemAppearanceSlot;
                wrapper.userData.workshopComponent = itemAppearanceComponent;
                wrapper.userData.workshopName = state.name;
                wrapper.userData.workshopItem = true;
                wrapper.add(lease.value);
                group.add(wrapper);
            }
            loadedAttachments = await Promise.allSettled(modelAssemblies.map(loadAttachment));
        } catch (error) {
            disposeAssembly(group);
            throw error;
        } finally {
            releaseResources();
        }
        const failure = loadedAttachments.find(result => result.status === 'rejected');
        if (failure?.status === 'rejected') {
            disposeAssembly(group);
            throw failure.reason;
        }
        const warnings: {key: string; params: Record<string, string | number>}[] = model ? [] : [{key: 'workshop.consumable.modelMissing', params: {}}];
        let mounted = 0;
        for (const {recipe, wrapper} of loadedAttachments.flatMap(result => (result.status === 'fulfilled' ? [result.value] : []))) {
            if (recipe.missingParts) {
                warnings.push({key: 'workshop.modelAttachment.previewSourceMissing', params: {name: recipe.name, count: recipe.missingParts}});
                continue;
            }
            if (recipe.host.kind !== 'weapon' || recipe.host.part !== 'BaseItem') {
                warnings.push({key: 'workshop.modelAttachment.previewHostMissing', params: {name: recipe.name}});
                continue;
            }
            const target = resolveRigidPreviewPath(group, recipe.host.childPath, recipe.host.childIndices);
            if (!target) {
                warnings.push({key: 'workshop.modelAttachment.previewPathMissing', params: {name: recipe.name}});
                continue;
            }
            target.add(wrapper);
            mounted++;
            if (recipe.parts.some(part => modelLookGlows(part.appearance))) modelGlow = true;
        }
        group.updateMatrixWorld(true);
        return {
            group,
            warnings,
            poseWarnings: applyPartPoses(group, state),
            parts: [],
            failed: [] as FailedPart[],
            ready: !!model || mounted > 0,
            glow: modelGlow
        };
    }
    const slots = projectSlots(catalog, state);
    const selected = slots
        .map(slot => catalog.parts.find(part => part.key === state.parts[slot.key]))
        .filter((part): part is WorkshopPart => part !== undefined);
    // 整把枪与原版零件的表面（新加部件沿用整把枪的）：零件自己没写的项沿用整把枪的。
    const surface = (slot: string) => gearSurface(state, slot);
    if (sourcesGlow(state)) modelGlow = true;
    // 新加部件只有带模型的才进预览；没有模型的由 validateState 提示。
    const extras = (state.extraParts ?? []).flatMap(extra => {
        const part = catalog.parts.find(row => row.key === extra.part);
        return part?.model && !part.empty ? [{extra, part}] : [];
    });
    // 每个部件各自准备与读取：一个部件的模型读不出来，只少它一件，其余照常装上；失败的部件报回它的部位。
    const wrap = async (part: WorkshopPart, slot: string, extra?: string): Promise<AssemblyEntry> => {
        const wrapper = new Group();
        wrapper.name = extra === undefined ? part.key : slot;
        wrapper.userData.workshopPart = part.key;
        wrapper.userData.workshopSlot = slot;
        wrapper.userData.workshopComponent = part.component;
        wrapper.userData.workshopName = part.name;
        if (extra !== undefined) wrapper.userData.workshopExtra = extra;
        if (part.model) {
            const release = await cache.prepare([part.model], signal);
            try {
                const lease = await cache.acquire(modelUrl(part.model), signal);
                leases.push(lease);
                looks.push(paintModelPart(lease.value, surface(slot)));
                wrapper.add(lease.value);
            } finally {
                release();
            }
        }
        return {part, wrapper};
    };
    const prepareAttachment = async (recipe: ModelAttachmentPreviewAssembly) => {
        const release = await cache.prepare(
            recipe.parts.map(part => ({file: part.file, revision: part.revision, textures: []}) as WorkshopPartModel),
            signal
        );
        try {
            return await loadAttachment(recipe);
        } finally {
            release();
        }
    };
    const sources: {part: WorkshopPart; slot: string; extra?: string}[] = [
        ...selected.map(part => ({part, slot: part.slot})),
        ...extras.map(({extra, part}) => ({part, slot: extraSlotKey(extra.id), extra: extra.id}))
    ];
    const [loaded, loadedAttachments] = await Promise.all([
        Promise.allSettled(sources.map(({part, slot, extra}) => wrap(part, slot, extra))),
        Promise.allSettled(modelAssemblies.map(prepareAttachment))
    ]);
    if (signal.aborted) {
        disposeAssembly(group);
        signal.throwIfAborted();
    }
    const failed: FailedPart[] = [];
    const entries: AssemblyEntry[] = [],
        added: {entry: AssemblyEntry; extra: WorkshopExtraPart}[] = [];
    loaded.forEach((result, index) => {
        const source = sources[index]!;
        if (result.status === 'rejected') {
            failed.push({slot: source.slot, part: source.part.name, message: errorMessage(result.reason)});
            return;
        }
        if (source.extra === undefined) entries.push(result.value);
        else added.push({entry: result.value, extra: extras.find(item => item.extra.id === source.extra)!.extra});
    });
    for (const entry of entries) group.add(entry.wrapper);
    const anchors = new Map<string, {node: Object3D; part: WorkshopPart}>(),
        warnings: {key: string; params: Record<string, string | number>}[] = [];
    loadedAttachments.forEach((result, index) => {
        if (result.status === 'rejected') warnings.push({key: 'workshop.modelAttachment.previewFailed', params: {name: modelAssemblies[index]!.name}});
    });
    const template = catalog.templates.find(row => String(row.id) === String(state.templateId));
    const names: Record<number, string> = {
        12: 'FrontPart',
        16: 'ReceiverPart',
        19: 'StockPart',
        21: 'SightPart',
        23: 'MagPart',
        25: 'FlashlightPart',
        27: 'ToolMainPart',
        30: 'ToolGripPart',
        33: 'ToolDeliveryPart',
        37: 'ToolPayloadPart',
        40: 'ToolTargetingPart',
        42: 'ToolScreenPart',
        44: 'MeleeHeadPart',
        46: 'MeleeNeckPart',
        48: 'MeleeHandlePart',
        50: 'MeleePommelPart'
    };
    const priorities = template?.category.PartAlignPriority ?? [];
    for (const {part, wrapper} of entries) {
        for (const align of part.aligns ?? []) {
            if (!slots.some(slot => slot.align === align.alignType)) continue;
            const node = findAnchor(wrapper, align.alignName);
            if (!node) {
                warnings.push({key: 'workshop.model.missingAnchor', params: {part: part.name, anchor: align.alignName}});
                continue;
            }
            const previous = anchors.get(align.alignType);
            const order: string[] = priorities.filter(priority => priority.AlignType === align.alignType).flatMap(priority => priority.PartPrio.map(String));
            const oldRank = previous ? order.indexOf(names[previous.part.component] ?? '') : -1,
                newRank = order.indexOf(names[part.component] ?? '');
            if (!previous || oldRank < 0 || (newRank >= 0 && newRank < oldRank)) anchors.set(align.alignType, {node, part});
        }
    }
    const bySlot = new Map(entries.map(entry => [entry.part.slot, entry]));
    // Parents first, so a sight on a receiver follows its final sentry attachment. A melee head
    // hangs on its neck's Head_align; handle, neck and pommel share the weapon origin.
    for (const key of ['receiver', 'front', 'mag', 'sight', 'flashlight', 'payload', 'screen', 'targeting', 'head']) {
        const entry = bySlot.get(key);
        if (!entry || entry.part.empty) continue;
        const slot = slots.find(candidate => candidate.key === key);
        if (!slot) {
            warnings.push({key: 'workshop.model.fallbackOrigin', params: {part: entry.part.name, anchor: key}});
            continue;
        }
        const align = slot.align;
        if (typeof align !== 'string') {
            warnings.push({key: 'workshop.model.fallbackOrigin', params: {part: entry.part.name, anchor: key}});
            continue;
        }
        const target = anchors.get(align)?.node;
        if (!target) {
            // 没有锤颈的近战（刀、矛、棍）锤头本来就在原点。
            if (!['receiver', 'front', 'head'].includes(key))
                warnings.push({key: 'workshop.model.fallbackOrigin', params: {part: entry.part.name, anchor: align}});
            continue;
        }
        let parent: Object3D | null = target,
            cycle = false;
        while (parent) {
            if (parent === entry.wrapper) cycle = true;
            parent = parent.parent;
        }
        if (cycle) {
            disposeAssembly(group);
            throw Error(t('workshop.model.anchorCycle', {part: entry.part.name}));
        }
        group.updateMatrixWorld(true);
        const socket = new Group();
        socket.name = align + ':socket';
        socket.position.copy(target.getWorldPosition(new Vector3()));
        socket.quaternion.copy(target.getWorldQuaternion(new Quaternion()));
        socket.rotateX(-Math.PI / 2);
        target.attach(socket);
        socket.add(entry.wrapper);
    }
    // 新加部件挂在装备根或某个原有部件的包装下：包装就是游戏里那个部件的 transform，模组也挂在同一个节点下。
    for (const {entry, extra} of added) {
        const parent = extra.parent === null ? group : entries.find(candidate => candidate.part.component === extra.parent && !candidate.part.empty)?.wrapper;
        if (!parent) warnings.push({key: 'workshop.model.extraParentMissing', params: {part: entry.part.name}});
        (parent ?? group).add(entry.wrapper);
    }
    for (const {recipe, wrapper} of loadedAttachments.flatMap(result => (result.status === 'fulfilled' ? [result.value] : []))) {
        if (recipe.missingParts) {
            warnings.push({key: 'workshop.modelAttachment.previewSourceMissing', params: {name: recipe.name, count: recipe.missingParts}});
            continue;
        }
        if (recipe.host.kind !== 'weapon') continue;
        const part = recipe.host.part,
            host = part === 'BaseItem' ? group : entries.find(entry => gearPartComponentName(entry.part.component) === part)?.wrapper;
        if (!host) {
            warnings.push({key: 'workshop.modelAttachment.previewHostMissing', params: {name: recipe.name}});
            continue;
        }
        const target = resolveRigidPreviewPath(host, recipe.host.childPath, recipe.host.childIndices);
        if (!target) {
            warnings.push({key: 'workshop.modelAttachment.previewPathMissing', params: {name: recipe.name}});
            continue;
        }
        target.add(wrapper);
        if (recipe.parts.some(part => modelLookGlows(part.appearance))) modelGlow = true;
    }
    group.updateMatrixWorld(true);
    const poseWarnings = applyPartPoses(group, state);
    return {
        group,
        warnings,
        poseWarnings,
        parts: entries.map(entry => entry.part),
        failed,
        ready: entries.some(entry => entry.part.model && entry.wrapper.children.length > 0),
        glow: modelGlow
    };
}
type Notice = {key: string; params: Record<string, string | number>};
/** Nodes a pose has rewritten, with the values they had before, so the next pose starts from vanilla. */
const posed = new WeakMap<Object3D, Map<Object3D, {position: Vector3; quaternion: Quaternion; scale: Vector3; visible: boolean}>>();
/**
 * Applies the project's poses to an assembled group in place, after undoing the previous ones. Poses are
 * written after the attachments, as the mod writes them (OnAllPartsSpawned): local absolute values in the
 * game's own YXZ euler order. A pose-only edit therefore never reloads models or moves the camera.
 */
export function applyPartPoses(group: Object3D, state: EquipmentProject): Notice[] {
    const saved = posed.get(group) ?? new Map();
    posed.set(group, saved);
    for (const [node, value] of saved) {
        node.position.copy(value.position);
        node.quaternion.copy(value.quaternion);
        node.scale.copy(value.scale);
        node.visible = value.visible;
    }
    saved.clear();
    const wrappers: Object3D[] = [],
        modelWrappers: Object3D[] = [],
        warnings: Notice[] = [];
    group.traverse(node => {
        if (node.userData.workshopPart) wrappers.push(node);
        if (node.userData.modelAttachment) modelWrappers.push(node);
    });
    const write = (node: Object3D, transform: GearPartTransformRead) => {
        if (!saved.has(node))
            saved.set(node, {position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(), visible: node.visible});
        writeGearPartTransform(node, transform);
    };
    for (const wrapper of modelWrappers) {
        const attachment = state.modelAttachments?.find(value => value.id === wrapper.userData.modelAttachment);
        if (!attachment) continue;
        if (!saved.has(wrapper))
            saved.set(wrapper, {
                position: wrapper.position.clone(),
                quaternion: wrapper.quaternion.clone(),
                scale: wrapper.scale.clone(),
                visible: wrapper.visible
            });
        wrapper.position.set(...attachment.transform.position);
        wrapper.quaternion.set(...attachment.transform.rotation);
        wrapper.scale.set(...attachment.transform.scale);
    }
    for (const wrapper of wrappers) {
        const extraId = wrapper.userData.workshopExtra as string | undefined;
        if (extraId !== undefined) {
            // 新加部件的姿态总是完整的绝对值，与模组写的一样；找不到（刚被删、还没重新装配）就留在单位姿态。
            const extra = isConsumableProject(state) ? undefined : state.extraParts?.find(item => item.id === extraId);
            write(wrapper, extra ? readGearPartExtraPose(extra, extraId).pose : {localPosition: [0, 0, 0], localEulerAngles: [0, 0, 0], localScale: [1, 1, 1]});
            continue;
        }
        const transform = gearPartTransformFor(state, wrapper.userData.workshopComponent as number);
        if (!transform) continue;
        write(wrapper, transform);
        applyGearPartChildren(wrapper, transform.children ?? [], warnings, wrapper.userData.workshopName as string, write);
    }
    applyFlashlightGuide(group, state);
    const keep = (node: Object3D) => {
        if (!saved.has(node))
            saved.set(node, {position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(), visible: node.visible});
    };
    if (!isConsumableProject(state)) {
        applyReplacedParts(state, wrappers, keep);
        applyWholeGun(group, state, [...wrappers, ...modelWrappers], keep, warnings);
    }
    group.updateMatrixWorld(true);
    return warnings;
}
/** 被模型顶替的原版部件不画：只藏这个部件自己的网格，挂在它下面的其他部件与模型照常（与模组隐藏那个部件的渲染器一致）。 */
function applyReplacedParts(state: WorkshopState, wrappers: readonly Object3D[], keep: (node: Object3D) => void): void {
    const replaced = new Set((state.modelAttachments ?? []).flatMap(row => (row.replaces && row.replaces !== 'BaseItem' ? [row.replaces] : [])));
    if (!replaced.size) return;
    for (const wrapper of wrappers) {
        if (wrapper.userData.workshopExtra !== undefined || !replaced.has(gearPartComponentName(wrapper.userData.workshopComponent as number))) continue;
        wrapper.traverse(node => {
            if (!(node as Mesh).isMesh) return;
            let owner: Object3D | null = node;
            while (owner && !owner.userData.workshopPart && !owner.userData.modelAttachment) owner = owner.parent;
            if (owner === wrapper) {
                keep(node);
                node.visible = false;
            }
        });
    }
}
const wholeGunMarker = 'wholeGun:marker';
const gunMarkerKeys = ['rightHand', 'leftHand', 'muzzle', 'sight', 'shellEject', 'flashlight'] as const;
type GunMarkerKey = (typeof gunMarkerKeys)[number];
let markerShape: {geometry: SphereGeometry; materials: Record<GunMarkerKey, MeshBasicMaterial>} | undefined;
/**
 * 整枪模式的预览：原版零件与其余附件隐藏，这个模型按 `gun-hold.json` 的同一条规则摆（`solveGunHold`，预设顶替原版枪的手节点），
 * 手直接用模型自己的 `RightHand` / `LeftHand` 插槽（没有就不画，左手不在这里推导），枪口、瞄准点等模型事实点照旧各画一个小球
 * （模型自己的坐标里）。与 ForgeVisual `GunMount` 在游戏里的摆法一致：模型根就是装配坐标系，按规则比例缩放、移到解出的原点，不转。
 */
function applyWholeGun(group: Object3D, state: WorkshopState, nodes: readonly Object3D[], keep: (node: Object3D) => void, warnings: Notice[]): void {
    for (const node of nodes) for (const old of node.children.filter(child => child.name === wholeGunMarker)) node.remove(old);
    const attachment = wholeGunAttachment(state.modelAttachments ?? []);
    const wrapper = attachment && nodes.find(node => node.userData.modelAttachment === attachment.id);
    if (!attachment || !wrapper) {
        applyPartPointMarkers(state, nodes);
        return;
    }
    const preset = wholeGunPreset(state.parts),
        whole = state.wholeGun ?? {};
    // 游戏里 GunMount 隐藏原版枪的全部网格，只剩这个模型和声明了跟随原版节点的模型。
    const followers = nodes.filter(node => state.gunFollowers?.includes(node.userData.modelAttachment));
    for (const node of nodes)
        if (node !== wrapper && !followers.includes(node)) {
            keep(node);
            node.visible = false;
        }
    // 模型自身尺寸下、装配坐标系里沿枪管的长度（网格包围盒），与模组量的是同一个长度。
    group.updateMatrixWorld(true);
    const parentInverse = wrapper.parent!.matrixWorld.clone().invert(),
        box = new Box3();
    wrapper.traverse(node => {
        const mesh = node as Mesh;
        if (mesh.isMesh && mesh.geometry && node.name !== wholeGunMarker) {
            mesh.geometry.computeBoundingBox();
            box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(parentInverse.clone().multiply(mesh.matrixWorld)));
        }
    });
    if (box.isEmpty()) return;
    // 模型自己的手插槽：装配坐标系里的点给求解，模型坐标系里的点给小球。
    const socket = (name: string): {model?: GunVector; attachment?: GunVector} => {
        let found: Object3D | undefined;
        wrapper.traverse(node => {
            if (!found && node.name === name) found = node;
        });
        if (!found) return {};
        const world = found.getWorldPosition(new Vector3()),
            model = wrapper.worldToLocal(world.clone()),
            at = wholeGunPoint(attachment, [model.x, model.y, model.z]);
        return {model: [model.x, model.y, model.z], attachment: at};
    };
    const rightHand = socket('RightHand'),
        leftHand = socket('LeftHand');
    const point = (value: GunVector | undefined) => (value ? wholeGunPoint(attachment, value) : undefined);
    const hold = solveGunHold(
        gunHoldOnPreset(preset, {
            modelRight: {position: rightHand.attachment ?? [0, 0, 0]},
            modelLeft: {position: leftHand.attachment ?? [0, 0, 0]},
            ...(whole.muzzle ? {modelMuzzle: point(whole.muzzle)!} : {}),
            ...(whole.sight ? {modelSight: point(whole.sight)!} : {}),
            modelLength: box.max.z - box.min.z,
            rightAdjust: {offset: whole.adjust?.right?.offset ?? [0, 0, 0], angle: whole.adjust?.right?.angle ?? 0},
            leftAdjust: {offset: whole.adjust?.left?.offset ?? [0, 0, 0], angle: whole.adjust?.left?.angle ?? 0}
        })
    );
    keep(wrapper);
    const t = attachment.transform;
    wrapper.position
        .set(...t.position)
        .multiplyScalar(hold.scale)
        .add(new Vector3(...hold.origin));
    wrapper.quaternion.set(...t.rotation);
    wrapper.scale.set(...t.scale).multiplyScalar(hold.scale);
    if (!gunLengthInRange(hold.shownLength))
        warnings.push({
            key: 'workshop.wholeGun.lengthOut',
            params: {length: hold.shownLength.toFixed(2), min: gunHoldRules.length.min.toFixed(2), max: gunHoldRules.length.max.toFixed(2)}
        });
    drawGunMarkers(
        wrapper,
        {
            ...(rightHand.model ? {rightHand: rightHand.model} : {}),
            ...(leftHand.model ? {leftHand: leftHand.model} : {}),
            ...(whole.muzzle ? {muzzle: whole.muzzle} : {}),
            ...(whole.sight ? {sight: whole.sight} : {}),
            ...(whole.shellEject ? {shellEject: whole.shellEject} : {}),
            ...(whole.flashlight ? {flashlight: whole.flashlight} : {})
        },
        [t.scale[0] * hold.scale, t.scale[1] * hold.scale, t.scale[2] * hold.scale]
    );
    // 跟随节点的模型随原版节点动，放的时候和整把枪同一个比例与原点。
    for (const node of followers) {
        const row = state.modelAttachments?.find(item => item.id === node.userData.modelAttachment);
        if (!row) continue;
        keep(node);
        const own = row.transform;
        node.position
            .set(...own.position)
            .multiplyScalar(hold.scale)
            .add(new Vector3(...hold.origin));
        node.quaternion.set(...own.rotation);
        node.scale.set(...own.scale).multiplyScalar(hold.scale);
    }
    applyPartPointMarkers(state, nodes);
}
/** 枪口、手、瞄准点、抛壳口、手电各画一个小球（模型自己的坐标里）；`scale` 是模型的总缩放，抵消后屏幕上大小不变。 */
function drawGunMarkers(wrapper: Object3D, points: Partial<Record<GunMarkerKey, GunVector>>, scale: readonly [number, number, number]): void {
    markerShape ??= {
        geometry: new SphereGeometry(0.012, 12, 8),
        materials: {
            rightHand: new MeshBasicMaterial({color: 0x4ad0ff, depthTest: false}),
            leftHand: new MeshBasicMaterial({color: 0xffb84a, depthTest: false}),
            muzzle: new MeshBasicMaterial({color: 0xff5a5a, depthTest: false}),
            sight: new MeshBasicMaterial({color: 0x7dff7a, depthTest: false}),
            shellEject: new MeshBasicMaterial({color: 0xd9c26a, depthTest: false}),
            flashlight: new MeshBasicMaterial({color: 0xffffff, depthTest: false})
        }
    };
    for (const key of gunMarkerKeys) {
        const at = points[key];
        if (!at) continue;
        const marker = new Mesh(markerShape.geometry, markerShape.materials[key]);
        marker.name = wholeGunMarker;
        marker.renderOrder = 10;
        marker.raycast = () => {};
        marker.position.set(...at);
        marker.scale.set(1 / scale[0], 1 / scale[1], 1 / scale[2]);
        wrapper.add(marker);
    }
}
function applyPartPointMarkers(state: WorkshopState, nodes: readonly Object3D[]): void {
    const points = state.partPoints,
        row = points && state.modelAttachments?.find(item => item.id === points.attachment);
    const wrapper = row && nodes.find(node => node.userData.modelAttachment === row.id);
    if (wrapper) drawGunMarkers(wrapper, points!, row!.transform.scale);
}
/** 光锥的单位形状（顶点在原点、沿 +Z 张开，长 1、底半径 1）：全局共用一份，每次只改缩放，随装配销毁时不用释放。 */
let guideShape: {geometry: ConeGeometry; material: MeshBasicMaterial} | undefined;
const flashlightGuideName = 'flashlight:guide';
/** 默认张角：作者没改过手电设置里的角度时画的锥角。 */
const flashlightGuideAngle = 30;
/**
 * 手电配件上的光锥：画出光从哪里、朝哪里射出（作者的光源位置与朝向；没改过就是原版挂点，预览不知道它在哪，所以不画）。
 * 只是预览辅助，不进导出；配件没有模型（空槽）或工程不是武器时不画。位置与朝向直接写在配件的包装上，
 * 与模组把挂点写进配件本地坐标的方式一致。
 */
export function applyFlashlightGuide(group: Object3D, state: EquipmentProject): void {
    let wrapper: Object3D | undefined;
    group.traverse(node => {
        if (node.userData.workshopComponent === flashlightPartComponent && node.userData.workshopPart && node.userData.workshopExtra === undefined)
            wrapper ??= node;
    });
    if (!wrapper) return;
    const old = wrapper.children.find(child => child.name === flashlightGuideName);
    if (old) wrapper.remove(old);
    const weapon = isConsumableProject(state) ? undefined : state,
        light = weapon?.flashlightMount?.light;
    // 原版外壳：配件包装里的第一个子节点就是它自己的模型（自制外观与新加部件都是后面才加的），隐藏它不动别的。
    const shell = wrapper.children.find(
        child => child.name !== flashlightGuideName && child.userData.modelAttachment === undefined && child.userData.workshopExtra === undefined
    );
    if (shell) shell.visible = weapon?.flashlightMount?.hideShell !== true;
    if (!weapon || !light || wrapper.children.length === 0) return;
    const angle = weapon.nativeTables?.FlashlightSettings?.angle;
    const half = (Math.min(80, Math.max(2, typeof angle === 'number' ? angle / 2 : flashlightGuideAngle / 2)) * Math.PI) / 180;
    if (!guideShape) {
        const geometry = new ConeGeometry(1, 1, 24, 1, true);
        geometry.translate(0, -0.5, 0);
        geometry.rotateX(-Math.PI / 2);
        guideShape = {geometry, material: new MeshBasicMaterial({color: 0xffd24a, transparent: true, opacity: 0.35, depthWrite: false})};
    }
    const length = 0.3,
        cone = new Mesh(guideShape.geometry, guideShape.material);
    cone.name = flashlightGuideName;
    cone.raycast = () => {};
    cone.scale.set(Math.tan(half) * length, Math.tan(half) * length, length);
    cone.position.set(...light.position);
    const [x, y, z] = light.rotation.map(degrees => (degrees * Math.PI) / 180) as [number, number, number];
    cone.quaternion.setFromEuler(new Euler(x, y, z, 'YXZ'));
    wrapper.add(cone);
}
/** Every node below one part, depth first: each node resolves its own path from the part, so a nested
 *  pose is addressed by its finished path exactly like the package's own child entries. */
function applyGearPartChildren(
    wrapper: Object3D,
    children: readonly GearPartChildRead[],
    warnings: Notice[],
    partName: string,
    write: (node: Object3D, transform: GearPartTransformRead) => void,
    parentPath = ''
): void {
    for (const child of children) {
        const path = parentPath ? parentPath + '/' + child.path : child.path;
        const node = resolveGearPartChild(wrapper, path);
        // 缺失的节点按分支只报一次：它下面不可能再解析得到，不级联报错。
        if (!node) {
            warnings.push({key: 'workshop.model.missingChild', params: {part: partName, path}});
            continue;
        }
        write(node, child);
        applyGearPartChildren(wrapper, child.children ?? [], warnings, partName, write, path);
    }
}
/** The node a part-relative path names, walked one segment at a time so a missing level stops the walk
 *  instead of resolving some other node with the same leaf name. */
export function resolveGearPartChild(wrapper: Object3D, path: string): Object3D | undefined {
    const segments = path.split('/');
    if (segments.length > gearPartMaximumPathSegments || !isRelative(path)) return undefined;
    // The scene and converted source root are preview containers, not segments in Unity's part path.
    const roots = wrapper.children[0]?.children;
    if (roots?.length !== 1) return undefined;
    let node = roots[0]!,
        nativePath = '';
    for (const segment of segments) {
        nativePath = nativePath ? nativePath + '/' + segment : segment;
        const matches = node.children.filter(child => {
            const identity = nativeHierarchyIdentity(child);
            return identity?.name === segment && identity.path === nativePath;
        });
        if (matches.length !== 1) return undefined;
        node = matches[0]!;
    }
    return node;
}
/** A source root's own conversion, read once before any pose rewrites that root. */
const sourceBases = new WeakMap<Object3D, Matrix4>();
/** Writes native local values onto one node; fields the pose leaves out keep the node's own value. The part
 *  wrapper is already in game space. Inside the source model the root carries the conversion C (Blender's
 *  basis and centimetres), so each source frame is its game frame followed by C: a game local L is L·C on
 *  that root and C⁻¹·L·C below it. */
function writeGearPartTransform(node: Object3D, transform: GearPartTransformRead): void {
    if (transform.enabled !== undefined) node.visible = transform.enabled;
    if (!transform.localPosition && !transform.localScale && !transform.localEulerAngles) return;
    node.updateMatrix();
    const chain: Object3D[] = [];
    for (let at: Object3D | null = node; at && !at.userData.workshopPart; at = at.parent) chain.unshift(at);
    // chain[0] 是 glTF 场景组，chain[1] 是带换算的源模型根节点。
    const root = chain[1];
    let basis = root ? sourceBases.get(root) : new Matrix4();
    if (!basis && root) {
        basis = root.matrix.clone();
        sourceBases.set(root, basis);
    }
    const left = chain.length > 2 && basis ? basis : new Matrix4(),
        right = chain.length > 1 && basis ? basis : new Matrix4();
    const game = left.clone().multiply(node.matrix).multiply(right.clone().invert());
    const position = new Vector3(),
        rotation = new Quaternion(),
        scale = new Vector3();
    game.decompose(position, rotation, scale);
    if (transform.localPosition) position.set(...transform.localPosition);
    if (transform.localScale) scale.set(...transform.localScale);
    if (transform.localEulerAngles) {
        const [x, y, z] = transform.localEulerAngles.map(degrees => (degrees * Math.PI) / 180) as [number, number, number];
        rotation.setFromEuler(new Euler(x, y, z, 'YXZ'));
    }
    left.clone()
        .invert()
        .multiply(game.compose(position, rotation, scale))
        .multiply(right)
        .decompose(node.position, node.quaternion, node.scale);
}
