import {readPublicData} from '../../../forge/public-data.ts';
import {tokenColor} from '../../../shared/visual/token-color.ts';
import {t as englishErrorText} from '../../../shared/i18n/i18n.ts';
import {isInstancedMeshNode, isMeshNode, isTexture} from '../../../shared/render/render-types.ts';
import {dispose} from '../../../shared/render/review-render.ts';
import {mapPartMatrix} from '../../../forge/map/map-part-matrix.ts';
import * as THREE from 'three';
import {configureRenderer} from '../../../shared/render/webgl-support.ts';
import {modelLoader} from '../../../shared/render/model-loader.ts';
import {sharedOffscreenRenderer} from '../../../shared/render/offscreen-renderer.ts';
import {roomAssetCatalog, type MapModelSource} from '../../../forge/map/map-catalog.ts';
import {roomPreviewProject} from '../../../shared/render/map-room-viewer.ts';
import {resourcePath} from '../../../forge/resource-schema.ts';
import type {MapRoomPart} from '../../../forge/map/map-types.ts';
import {parseRoomThumbnailSource, type LayoutImage, type LayoutOptions, type RoomThumbnailSource} from './map-room-thumbnail-model.ts';
import {assetPaths, modelFile} from '../../../forge/asset-paths.ts';
import {serialQueue} from '../../../forge/storage/transaction-settle.ts';
export {type LayoutImage, type LayoutOptions, type RoomThumbnailSource} from './map-room-thumbnail-model.ts';

const cache = new Map<string, THREE.Group>();
// The renderer (and the WebGL context it needs), the model loader built on it, and the room-asset
// catalog fetch are all only created on the first actual thumbnail request: constructing them at
// module load time used to make importing this module fail outright whenever WebGL was
// unavailable, which took the importing page down with it. It is the same offscreen context
// review-thumbnail.ts uses.
let renderer: THREE.WebGLRenderer | null = null,
    loader: ReturnType<typeof modelLoader> | null = null;
function ensureRenderer(): {renderer: THREE.WebGLRenderer; loader: ReturnType<typeof modelLoader>} {
    if (!renderer || !loader) {
        renderer = sharedOffscreenRenderer();
        renderer.setSize(1536, 1152);
        renderer.setPixelRatio(1);
        renderer.localClippingEnabled = true;
        configureRenderer(renderer, {exposure: 1.25});
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        loader = modelLoader(renderer);
    }
    return {renderer, loader};
}
let modelsPromise: Promise<Map<string, MapModelSource>> | null = null;
function ensureModels(): Promise<Map<string, MapModelSource>> {
    return (modelsPromise ??= roomAssetCatalog.load().then(
        manifest => new Map(manifest.models.map(model => [model.assetId || model.id, model])),
        error => {
            modelsPromise = null;
            throw error;
        }
    ));
}
const scene = new THREE.Scene();
scene.background = new THREE.Color(tokenColor('--ui-bg-stage-3d').hex);
scene.add(new THREE.HemisphereLight(0xe1f7ff, 0x87929a, 2));
const light = new THREE.DirectionalLight(0xffeddb, 3);
light.castShadow = true;
light.shadow.mapSize.set(2048, 2048);
light.shadow.normalBias = 0.06;
light.shadow.bias = -0.0001;
scene.add(light, light.target);
const fill = new THREE.DirectionalLight(0xd6eaff, 1.2);
fill.position.set(-30, 25, -40);
scene.add(fill);
const camera = new THREE.PerspectiveCamera(38, 4 / 3, 0.1, 3000);
const sectionPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 3.5);
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1.5);
const renderQueue = serialQueue();
export function renderRoomThumbnail(template: RoomThumbnailSource, extraModels?: readonly MapModelSource[]): Promise<string>;
export function renderRoomThumbnail(template: RoomThumbnailSource, extraModels: readonly MapModelSource[], layout: LayoutOptions): Promise<LayoutImage>;
export function renderRoomThumbnail(
    template: RoomThumbnailSource,
    extraModels: readonly MapModelSource[] = [],
    layout?: LayoutOptions
): Promise<string | LayoutImage> {
    return renderQueue(() => renderThumbnail(template, extraModels, layout));
}
type PlacedPart = MapRoomPart & {part: number};
interface VisibleInstance {
    box: THREE.Box3;
    part: number;
    landmark: boolean;
}

async function renderThumbnail(template: RoomThumbnailSource, extraModels: readonly MapModelSource[], layout?: LayoutOptions): Promise<string | LayoutImage> {
    const active = ensureRenderer(),
        models = await ensureModels();
    for (const model of extraModels) {
        const id = model.familyId || model.assetId || model.id;
        models.set(id, {...models.get(id), ...model});
    }
    const detail =
        template.project || template.room?.items
            ? template
            : await (async () => {
                  if (!template.detail) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailData'));
                  if (!resourcePath(template.detail) || !template.detail.startsWith(assetPaths.maps + '/rooms/'))
                      throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailData'));
                  return parseRoomThumbnailSource(await readPublicData(template.detail));
              })();
    const preview = roomPreviewProject(detail);
    const room = preview.rooms.find(value => value.id === preview.entryRoomId) || preview.rooms[0];
    if (!room) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailData'));
    const rooms = [room];
    const group = new THREE.Group(),
        placements = new Map<string, PlacedPart[]>();
    scene.add(group);
    const reflected = new Set<THREE.BufferGeometry>();
    const membership = new Map<number, number>();
    layout?.parts.forEach((part, index) => part.itemIndices.forEach(itemIndex => membership.set(itemIndex, index)));
    const partBounds = layout?.parts.map(() => new THREE.Box3()),
        visiblePartBounds = layout?.parts.map(() => new THREE.Box3()),
        fullBounds = new THREE.Box3();
    try {
        let itemIndex = 0;
        for (const currentRoom of rooms)
            for (const item of currentRoom.items) {
                const part = membership.get(itemIndex++) ?? -1,
                    key = item.assetId + '|' + part,
                    values = placements.get(key) ?? [];
                if (!placements.has(key)) placements.set(key, values);
                values.push({...item, part});
            }
        // 这间房缺的模型一起下载，不逐个等。
        const missing = new Set([...placements.values()].flatMap(items => (items[0] && !cache.has(items[0].assetId) ? [items[0].assetId] : [])));
        await Promise.all(
            [...missing].map(async id => {
                const model = models.get(id);
                if (!model) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailModel'));
                const url = new URL(model.modelUrl ? '/' + model.modelUrl : '/' + modelFile(model.id), location.href);
                url.searchParams.set('v', model.revision);
                cache.set(id, (await active.loader.loadAsync(url.href)).scene);
            })
        );
        for (const items of placements.values()) {
            const first = items[0];
            if (!first) continue;
            const id = first.assetId;
            const root = cache.get(id);
            if (!root) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailModel'));
            // 最近用过的排到最后：超出上限时先释放最久没用的。
            cache.delete(id);
            cache.set(id, root);
            const landmark = !!models.get(id)?.previewLandmark;
            root.updateMatrixWorld(true);
            // Section the enclosing architecture, while retaining original equipment at its native height.
            root.traverse(object => {
                if (!isMeshNode(object)) return;
                for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                    material.clippingPlanes = landmark ? [floorPlane] : [sectionPlane, floorPlane];
                    material.clipShadows = true;
                    material.side = THREE.DoubleSide;
                    for (const value of Object.values(material))
                        if (isTexture(value)) value.anisotropy = Math.min(8, active.renderer.capabilities.getMaxAnisotropy());
                }
                const normal: THREE.Matrix4[] = [],
                    mirrored: THREE.Matrix4[] = [],
                    reflection = new THREE.Matrix4().makeScale(-1, 1, 1);
                for (const item of items) {
                    const matrix = mapPartMatrix(item).multiply(object.matrixWorld);
                    if (matrix.determinant() < 0) mirrored.push(matrix.multiply(reflection));
                    else normal.push(matrix);
                }
                for (const [matrices, mirror] of [
                    [normal, false],
                    [mirrored, true]
                ] as const) {
                    if (!matrices.length) continue;
                    // InstancedMesh requires positive determinants. Reflect vertices and winding together.
                    let geometry = object.geometry;
                    if (mirror) {
                        geometry = geometry.clone().scale(-1, 1, 1);
                        for (const name of ['position', 'normal'] as const)
                            for (const attribute of geometry.morphAttributes[name] ?? [])
                                for (let index = 0; index < attribute.count; index++) attribute.setX(index, -attribute.getX(index));
                        if (!geometry.index) geometry.setIndex(Array.from({length: geometry.attributes.position?.count ?? 0}, (_, index) => index));
                        const index = geometry.getIndex();
                        if (!index) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailGeometry'));
                        for (let offset = 0; offset < index.count; offset += 3) {
                            const a = index.getX(offset);
                            index.setX(offset, index.getX(offset + 2));
                            index.setX(offset + 2, a);
                        }
                        reflected.add(geometry);
                    }
                    const instanced = new THREE.InstancedMesh(geometry, object.material, matrices.length);
                    matrices.forEach((matrix, index) => {
                        instanced.setMatrixAt(index, matrix);
                        if (object.morphTargetInfluences?.length) instanced.setMorphAt(index, object);
                    });
                    if (instanced.morphTexture) instanced.morphTexture.needsUpdate = true;
                    instanced.castShadow = instanced.receiveShadow = true;
                    instanced.userData.part = first.part;
                    instanced.userData.landmark = landmark;
                    group.add(instanced);
                    instanced.userData.floor = /^architecture-(floors|platforms|stairs)$/.test(models.get(id)?.category || '');
                }
            });
        }
        const heights = rooms.flatMap(value => (value.portals || value.connectors || []).map(portal => portal.height ?? 0)).sort((a, b) => a - b),
            height = heights.at(-1) ?? 0;
        // A documented section view exposes floors and interior walls beneath roofs.
        sectionPlane.constant = layout?.sectionHeight ?? template.sectionHeight ?? height + 3.5;
        // Below-floor shafts must not shrink the recognizable interior to a tiny part of the image.
        let bottom = (heights[0] ?? 0) - 1.5;
        const bounds = new THREE.Box3(),
            matrix = new THREE.Matrix4(),
            instances: VisibleInstance[] = [];
        group.traverse(object => {
            if (!isInstancedMeshNode(object)) return;
            object.geometry.computeBoundingBox();
            const sourceBounds = object.geometry.boundingBox;
            if (!sourceBounds) return;
            for (let index = 0; index < object.count; index++) {
                object.getMatrixAt(index, matrix);
                const box = sourceBounds.clone().applyMatrix4(matrix),
                    part = Number(object.userData.part),
                    landmark = object.userData.landmark === true;
                fullBounds.union(box);
                partBounds?.[part]?.union(box);
                if (object.userData.floor === true) bottom = Math.min(bottom, box.min.y - 0.1);
                instances.push({box, part, landmark});
            }
        });
        // Keep lower native floors and stair landings even when all doorways are upstairs.
        floorPlane.constant = -bottom;
        for (const {box, part, landmark} of instances) {
            const top = landmark ? Infinity : sectionPlane.constant;
            if (box.min.y > top || box.max.y < bottom) continue;
            box.max.y = Math.min(box.max.y, top);
            box.min.y = Math.max(box.min.y, bottom);
            bounds.union(box);
            visiblePartBounds?.[part]?.union(box);
        }
        if (bounds.isEmpty()) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailGeometry'));
        const target = bounds.getCenter(new THREE.Vector3()),
            direction = new THREE.Vector3(0.65, 1.5, 0.85).normalize();
        const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), direction).normalize(),
            up = new THREE.Vector3().crossVectors(direction, right);
        const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        let distance = 1;
        for (const x of [bounds.min.x, bounds.max.x])
            for (const y of [bounds.min.y, bounds.max.y])
                for (const z of [bounds.min.z, bounds.max.z]) {
                    const point = new THREE.Vector3(x, y, z).sub(target);
                    distance = Math.max(
                        distance,
                        Math.abs(point.dot(up)) / tangent + point.dot(direction),
                        Math.abs(point.dot(right)) / (tangent * camera.aspect) + point.dot(direction)
                    );
                }
        camera.position.copy(target).addScaledVector(direction, distance * 1.08);
        camera.lookAt(target);
        camera.updateMatrixWorld();
        const radius = bounds.getSize(new THREE.Vector3()).length() / 2;
        light.position.copy(target).add(new THREE.Vector3(-0.6, 1, 0.7).multiplyScalar(radius * 2));
        light.target.position.copy(target);
        Object.assign(light.shadow.camera, {left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 5});
        light.shadow.camera.updateProjectionMatrix();
        if (layout) {
            const partBoxes = partBounds,
                visibleBoxes = visiblePartBounds;
            if (!partBoxes || !visibleBoxes) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailGeometry'));
            // An oblique view shows wall heights. Its frame stays fixed when isolating a part.
            const center = bounds.getCenter(new THREE.Vector3()),
                viewDirection = new THREE.Vector3(0.8, 1.2, 1.1).normalize();
            const viewRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), viewDirection).normalize(),
                viewUp = new THREE.Vector3().crossVectors(viewDirection, viewRight);
            const corners = (box: THREE.Box3) =>
                [box.min.x, box.max.x].flatMap(x => [box.min.y, box.max.y].flatMap(y => [box.min.z, box.max.z].map(z => new THREE.Vector3(x, y, z))));
            let halfWidth = 0,
                halfHeight = 0;
            for (const corner of corners(bounds)) {
                corner.sub(center);
                halfWidth = Math.max(halfWidth, Math.abs(corner.dot(viewRight)));
                halfHeight = Math.max(halfHeight, Math.abs(corner.dot(viewUp)));
            }
            const width = Math.max(halfWidth * 2, (halfHeight * 2 * 4) / 3) * 1.12,
                depth = (width * 3) / 4;
            const planCamera = new THREE.OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 0.1, radius * 6 + 100);
            planCamera.position.copy(center).addScaledVector(viewDirection, radius * 3 + 50);
            planCamera.lookAt(center);
            planCamera.updateMatrixWorld();
            group.children.forEach(mesh => (mesh.visible = layout.selectedPart === undefined || mesh.userData.part === layout.selectedPart));
            active.renderer.render(scene, planCamera);
            const project = (point: number[]): [number, number] => {
                const projected = new THREE.Vector3().fromArray(point).project(planCamera);
                return [(projected.x + 1) * 512, (1 - projected.y) * 384];
            };
            const parts = layout.parts.map((part, index) => {
                const box = partBoxes[index],
                    visibleBox = visibleBoxes[index];
                if (!box || !visibleBox || box.isEmpty()) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailGeometry'));
                const visible = visibleBox.isEmpty() ? box.clone() : visibleBox,
                    points = corners(visible).map(value => project(value.toArray())),
                    xs = points.map(point => point[0]),
                    ys = points.map(point => point[1]),
                    x = Math.min(...xs),
                    y = Math.min(...ys);
                return {name: part.name, shared: !!part.shared, rect: [x, y, Math.max(...xs) - x, Math.max(...ys) - y], height: [box.min.y, box.max.y]};
            });
            const output = document.createElement('canvas');
            output.width = 1024;
            output.height = 768;
            const outputContext = output.getContext('2d');
            if (!outputContext) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailCanvas'));
            const capture = () => {
                outputContext.drawImage(active.renderer.domElement, 0, 0, 1024, 768);
                return output.toDataURL('image/webp', 0.94);
            };
            const image = capture(),
                partImages = layout.captureParts
                    ? layout.parts.map((_, index) => {
                          group.children.forEach(mesh => (mesh.visible = mesh.userData.part === index));
                          active.renderer.render(scene, planCamera);
                          return capture();
                      })
                    : undefined;
            return {
                image,
                ...(partImages ? {partImages} : {}),
                parts,
                doors: layout.doors.map(door => ({...door, point: project(door.position)})),
                sectionHeight: sectionPlane.constant,
                range: [fullBounds.min.y, fullBounds.max.y]
            } satisfies LayoutImage;
        }
        active.renderer.render(scene, camera);
        // Fit visible pixels: clipped cavern bounds otherwise leave the room tiny in its card.
        const canvas = document.createElement('canvas');
        canvas.width = 1536;
        canvas.height = 1152;
        const context = canvas.getContext('2d', {willReadFrequently: true});
        if (!context) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailCanvas'));
        context.drawImage(active.renderer.domElement, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data,
            [bgR = 0, bgG = 0, bgB = 0] = pixels;
        let leftPixel = canvas.width,
            topPixel = canvas.height,
            rightPixel = 0,
            bottomPixel = 0;
        for (let y = 0; y < canvas.height; y += 2)
            for (let x = 0; x < canvas.width; x += 2) {
                const index = (y * canvas.width + x) * 4;
                if (Math.abs((pixels[index] ?? 0) - bgR) + Math.abs((pixels[index + 1] ?? 0) - bgG) + Math.abs((pixels[index + 2] ?? 0) - bgB) < 30) continue;
                leftPixel = Math.min(leftPixel, x);
                rightPixel = Math.max(rightPixel, x);
                topPixel = Math.min(topPixel, y);
                bottomPixel = Math.max(bottomPixel, y);
            }
        if (rightPixel <= leftPixel || bottomPixel <= topPixel) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailGeometry'));
        const cropWidth = Math.max(rightPixel - leftPixel, ((bottomPixel - topPixel) * 4) / 3) * 1.1,
            cropHeight = (cropWidth * 3) / 4;
        // Cards show about 245×182; 512×384 covers a 2× display. Lossy .75 measured ≥34.9 dB PSNR against lossless (P4/N6).
        const output = document.createElement('canvas');
        output.width = 512;
        output.height = 384;
        const outputContext = output.getContext('2d');
        if (!outputContext) throw Error(englishErrorText('authoringMessages.englisherrors.thumbnailCanvas'));
        outputContext.fillStyle = 'rgb(' + bgR + ',' + bgG + ',' + bgB + ')';
        outputContext.fillRect(0, 0, 512, 384);
        outputContext.imageSmoothingQuality = 'high';
        outputContext.drawImage(
            canvas,
            (leftPixel + rightPixel - cropWidth) / 2,
            (topPixel + bottomPixel - cropHeight) / 2,
            cropWidth,
            cropHeight,
            0,
            0,
            512,
            384
        );
        return output.toDataURL('image/webp', 0.75).split(',')[1] ?? '';
    } finally {
        group.removeFromParent();
        group.traverse(object => {
            if (isInstancedMeshNode(object)) object.dispose();
        });
        reflected.forEach(geometry => geometry.dispose());
        // Keep the shared model cache bounded during hundreds of room renders.
        while (cache.size > 160) {
            const oldest = cache.entries().next().value;
            if (!oldest) break;
            const [id, root] = oldest;
            dispose(root);
            cache.delete(id);
        }
    }
}
