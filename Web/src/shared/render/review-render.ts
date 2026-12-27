import type {RenderNode} from './render-types.ts';
import {tokenColor} from '../visual/token-color.ts';
import {isTexture} from './render-types.ts';
import * as THREE from 'three';
import {configureRenderer, createWebGLRenderer} from './webgl-support.ts';
import {nativeTextureFile} from './native-material-inputs.ts';
import type {ReviewModel} from '../../forge/review-catalog.ts';

export interface LoadedTextureStats {
    count: number;
    max: number;
    nativeSourceBytes: number;
    nativeGpuBytes: number | undefined;
}

type NativeTextureFile = (texture: THREE.Texture) => Readonly<{path: string; bytes: number}> | undefined;
const textureSize = (texture: THREE.Texture) => {
    const image = Array.isArray(texture.image) ? texture.image[0] : texture.image;
    const mip = texture.mipmaps?.[0] as {width?: number; height?: number} | undefined;
    return {width: Number(image?.width ?? mip?.width ?? 0), height: Number(image?.height ?? mip?.height ?? 0)};
};
const compressedBytes = (texture: THREE.Texture): number | undefined => {
    const mipmaps = texture.mipmaps ?? [];
    if (!mipmaps.length) return undefined;
    let bytes = 0;
    for (const mip of mipmaps) {
        const data = (mip as {data?: ArrayBuffer | ArrayBufferView}).data;
        if (!(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) return undefined;
        bytes += data.byteLength;
    }
    return bytes;
};

/** Statistics for the resources held by the model currently on the stage. Texture sources,
 * rather than material references, are unique because cloned textures share their decoded source. */
export function loadedTextureStats(root: THREE.Object3D, fileForTexture: NativeTextureFile = nativeTextureFile): LoadedTextureStats {
    const textures = new Map<THREE.Source, {texture: THREE.Texture; file: ReturnType<NativeTextureFile>}>();
    root.traverse((node: RenderNode) => {
        const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
        for (const material of materials)
            for (const value of Object.values(material))
                if (isTexture(value)) {
                    const file = fileForTexture(value),
                        previous = textures.get(value.source);
                    if (!previous || (!previous.file && file)) textures.set(value.source, {texture: value, file});
                }
    });
    let max = 0,
        nativeSourceBytes = 0,
        nativeGpuBytes = 0,
        nativeGpuComplete = true;
    const nativeFiles = new Set<string>();
    for (const {texture, file} of textures.values()) {
        const size = textureSize(texture);
        max = Math.max(max, size.width, size.height);
        if (!file || nativeFiles.has(file.path)) continue;
        nativeFiles.add(file.path);
        nativeSourceBytes += file.bytes;
        const gpu = compressedBytes(texture);
        if (gpu === undefined) nativeGpuComplete = false;
        else nativeGpuBytes += gpu;
    }
    return {count: textures.size, max, nativeSourceBytes, nativeGpuBytes: nativeGpuComplete ? nativeGpuBytes : undefined};
}

export function makeView(width: number, height: number, renderer = createWebGLRenderer({antialias: true, preserveDrawingBuffer: true}, true)) {
    try {
        renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        renderer.setSize(width, height, false);
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        configureRenderer(renderer, {exposure: 1.25});
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(tokenColor('--ui-bg-stage-3d').hex);
        scene.add(new THREE.HemisphereLight(0xe5edff, 0x6e6354, 2.4));
        const lights: readonly [number, number, number, number][] = [
            [3, 5, 4, 3],
            [-4, 2, -3, 2]
        ];
        for (const [x, y, z, intensity] of lights) {
            const light = new THREE.DirectionalLight(0xffffff, intensity);
            light.position.set(x, y, z);
            scene.add(light);
        }
        return {renderer, scene, camera: new THREE.PerspectiveCamera(35, width / height, 0.01, 100)};
    } catch (error) {
        renderer.dispose();
        renderer.forceContextLoss();
        throw error;
    }
}
export function dispose(root: THREE.Object3D | readonly THREE.Object3D[]) {
    const geometries = new Set<import('three').BufferGeometry>(),
        materials = new Set<import('three').Material>(),
        textures = new Set<import('three').Texture>(),
        skeletons = new Set<import('three').Skeleton>();
    for (const scene of Array.isArray(root) ? root : [root])
        scene.traverse((o: RenderNode) => {
            if (o.geometry) geometries.add(o.geometry);
            const nodeMaterials = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
            for (const m of nodeMaterials) {
                materials.add(m);
                for (const v of Object.values(m)) if (isTexture(v)) textures.add(v);
            }
            if (o.skeleton) skeletons.add(o.skeleton);
        });
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    const sources = new Set<THREE.Source>();
    for (const t of textures) {
        t.dispose();
        sources.add(t.source);
    }
    for (const source of sources) source?.data?.close?.();
    for (const s of skeletons) s.dispose();
}

// Mother faces -Z in its native crawl posture; +Z shows its abdomen, not its face.
type ReviewOrientation = Pick<ReviewModel, 'id' | 'actorId' | 'assetId' | 'category'>;
const consumablesWithHelperGeometry = new Set(['item-157', 'item-159']);
export function prepareInspectionModel(root: THREE.Object3D, model: ReviewOrientation) {
    const id = model.assetId || model.id;
    if (!consumablesWithHelperGeometry.has(id)) return;
    root.traverse((node: RenderNode) => {
        const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
        if (materials.length && materials.every(material => material.name === 'Default-Material')) {
            node.visible = false;
            node.scale.setScalar(0);
        }
    });
}
export const modelFacingAngle = (model: ReviewOrientation) =>
    ['mother', 'big-mother', 'mega-mother'].includes(model.actorId || model.assetId || model.id) ? Math.PI : 0;
/** Website door assets do not share one native forward axis: the two weak 4x4 meshes face +Z,
 * while the other doors face -X. Supply markings are on the upward-facing panel. */
const doorFrontAngle = (model: ReviewOrientation) => (['weak-door-4x4', 'weak-door-damaged-4x4'].includes(model.assetId || model.id) ? 0 : -Math.PI / 2);
/** A supply pack is shown in its own mesh frame, from the front. Which side carries the marked panel is painted in the texture:
 *  nothing in the model data (nodes, extras, catalog rows) records it, so it cannot be derived. The Ammo Pack is the one pack
 *  whose panel is on the back; the others show theirs, or are best seen, from the front. */
const backMarkedSupplyIds = new Set(['item-101']);
const supplyAngle = (model: ReviewOrientation) => (backMarkedSupplyIds.has(model.assetId || model.id) ? Math.PI : 0);
const syringeIds = new Set(['item-140', 'item-142']);
const longConsumableIds = new Set(['item-113', 'item-114', 'item-130', 'item-136', 'item-167', 'item-174']);
const sideConsumableIds = new Set(['item-116']);
const topConsumableIds = new Set(['item-115']);
const consumableAngle = (model: ReviewOrientation) => {
    const id = model.assetId || model.id;
    return syringeIds.has(id) || sideConsumableIds.has(id) || topConsumableIds.has(id) ? 0 : longConsumableIds.has(id) ? Math.PI * 0.08 : Math.PI * 0.35;
};
const consumableElevation = (model: ReviewOrientation) => {
    const id = model.assetId || model.id;
    return syringeIds.has(id)
        ? 0
        : topConsumableIds.has(id)
          ? Math.PI * 0.25
          : sideConsumableIds.has(id)
            ? Math.PI * 0.1
            : longConsumableIds.has(id)
              ? Math.PI * 0.06
              : Math.PI / 12;
};
const sideObjectiveIds = new Set(['item-137', 'item-141', 'item-143', 'item-170', 'item-175', 'item-177']);
const objectiveAngle = (model: ReviewOrientation) => (sideObjectiveIds.has(model.assetId || model.id) ? 0 : Math.PI * 0.25);
const objectiveElevation = (model: ReviewOrientation) => (sideObjectiveIds.has(model.assetId || model.id) ? Math.PI * 0.08 : Math.PI * 0.1);
export const inspectionAngle = (model: ReviewOrientation) =>
    model.category === 'doors'
        ? doorFrontAngle(model)
        : model.category === 'supplies'
          ? supplyAngle(model)
          : model.category === 'consumables'
            ? consumableAngle(model)
            : model.category === 'objectives'
              ? objectiveAngle(model)
              : model.category === 'keys'
                ? -Math.PI / 2
                : model.category?.startsWith('architecture-')
                  ? Math.PI / 4
                  : ['weapons', 'tools', 'components'].includes(model.category ?? '')
                    ? Math.PI * 0.4
                    : modelFacingAngle(model);
export const inspectionElevation = (model: ReviewOrientation) =>
    model.category === 'architecture-ceilings'
        ? -Math.PI / 3
        : ['terrain', 'floors', 'architecture-floors', 'architecture-terrain', 'architecture-platforms', 'architecture-stairs'].includes(model.category ?? '')
          ? Math.PI / 3
          : model.category === 'consumables'
            ? consumableElevation(model)
            : model.category === 'objectives'
              ? objectiveElevation(model)
              : model.category?.startsWith('architecture-')
                ? Math.PI / 10
                : 0;
