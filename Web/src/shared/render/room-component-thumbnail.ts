import * as THREE from 'three';
import {bakeRoomEnvironment, configureRenderer} from './webgl-support.ts';
import {unityQuaternion} from '../../forge/rotation.ts';
import {roomTransformToGltf} from '../../forge/room/room-library-sources.ts';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import {modelLoader} from './model-loader.ts';
import {sharedOffscreenRenderer} from './offscreen-renderer.ts';
import {loadLowModelCatalog} from './low-model-catalog.ts';
import {tokenColor} from '../visual/token-color.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import type {RoomComponentEntry} from '../../forge/room/room-component-catalog.ts';
import {blankRoomPieceDraws, loadRoomComponentDraws} from '../../forge/room/room-component-draws.ts';
import {blankRoomNewPiece} from '../../forge/room/room-component-add.ts';
import {blankRoomPieceFacing} from '../../forge/room/blank-room-parts.ts';
import {createLeaseCache} from '../../forge/model-lease-cache.ts';
import {dispose} from './review-render.ts';
import {evictOnFailure, serialQueue} from '../../forge/storage/transaction-settle.ts';

// 整件预制件的卡片图：一个整件由很多网格拼成（大型结构上百件），模型库里每个网格只有自己的一张小图。卡片第一次露出来时
// 把整件画出来——每个渲染器按预制件自己的层级摆放（和放进房间后的视口同一组 draws），离屏渲染一张图，同一件只画一次。
// 和房间、审阅缩略图共用一个离屏 WebGL 上下文，按顺序一张一张画。

const width = 320,
    height = 320;
const shots = new Map<string, Promise<string | null>>();
// Decoded models are reused between pictures, up to the cache's limit; an evicted one frees its geometry, materials and textures.
let scenes: ReturnType<typeof createLeaseCache<string, THREE.Object3D>> | null = null;
const queue = serialQueue();
let models: Promise<Map<string, {assetId: string; available: boolean; url: string}>> | null = null;
let loader: ReturnType<typeof modelLoader> | null = null;

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xe1f7ff, 0x87929a, 2.2));
scene.environmentIntensity = 0.7;
const key = new THREE.DirectionalLight(0xffeddb, 2.6),
    fill = new THREE.DirectionalLight(0xd6eaff, 1.1);
scene.add(key, key.target, fill, fill.target);
const camera = new THREE.PerspectiveCamera(35, width / height, 0.05, 5000);

function libraryModels() {
    return (models ??= loadLowModelCatalog().then(
        catalog =>
            new Map(
                catalog
                    .filter(model => model.assetId && model.level === 'low')
                    .map(model => [
                        model.assetId!,
                        {
                            assetId: model.assetId!,
                            available: model.available,
                            url: '/' + (model.modelUrl ?? modelFile(model.id)).replace(/^\//, '') + '?v=' + model.revision
                        }
                    ])
            )
    ));
}
function modelScene(url: string) {
    scenes ??= createLeaseCache<string, THREE.Object3D>({
        load: async (model, signal) => {
            loader ??= modelLoader(sharedOffscreenRenderer());
            return (await loader.loadAsync(model, {signal})).scene;
        },
        clone: cloneSkeleton,
        dispose
    });
    return scenes.acquire(url);
}

/** The whole picture of a prefab component drawn by several meshes, once per component; null when none of its meshes can be drawn. */
export function roomComponentThumbnail(entry: RoomComponentEntry): Promise<string | null> {
    let shot = shots.get(entry.id);
    if (!shot) {
        shot = queue(() => render(entry));
        shots.set(entry.id, shot);
        void evictOnFailure(shot, () => shots.delete(entry.id));
    }
    return shot;
}

async function render(entry: RoomComponentEntry): Promise<string | null> {
    const [byAsset] = await Promise.all([libraryModels(), loadRoomComponentDraws([entry])]),
        draws = blankRoomPieceDraws({}, entry, byAsset);
    if (!draws.length) return null;
    const group = new THREE.Group(),
        leases: (() => void)[] = [];
    try {
        // The component stands as a new piece of it is added, and the camera looks at the side its surface faces.
        const piece = blankRoomNewPiece({parts: []}, entry, [0, 0, 0]),
            facing = blankRoomPieceFacing(piece, entry)?.facing;
        group.quaternion.set(...roomTransformToGltf({position: [0, 0, 0], rotation: unityQuaternion(piece.rotation), scale: [1, 1, 1]}).rotation);
        for (const draw of draws) {
            const {value, release} = await modelScene(draw.model.url);
            leases.push(release);
            const holder = new THREE.Group();
            holder.matrixAutoUpdate = false;
            holder.matrix.fromArray(draw.geometryTransform ?? new THREE.Matrix4().elements);
            holder.add(value);
            group.add(holder);
        }
        return objectThumbnail(group, facing && facingView(new THREE.Vector3(-facing[0], facing[1], facing[2])));
    } finally {
        for (const release of leases) release();
    }
}

const oblique = new THREE.Vector3(0.7, 0.55, 0.9).normalize(),
    level = new THREE.Vector3(0.7, 0, 0.9).normalize();
/** Where the camera looks from at a surface facing `facing` (glTF frame): a floor from above and a ceiling from below, both at a slant,
 *  a wall from straight in front of its drawn side, a little to one side and above. */
function facingView(facing: THREE.Vector3): THREE.Vector3 {
    if (Math.abs(facing.y) >= 0.5) return facing.clone().addScaledVector(level, 0.8).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(facing);
    return facing
        .clone()
        .addScaledVector(side, 0.35)
        .add(new THREE.Vector3(0, 0.25, 0))
        .normalize();
}

/** 一件东西在离屏渲染器上取景的一张图，默认斜前上方，`direction` 是从中心指向镜头的方向。同步画完，不会和别的图交错。 */
export function objectThumbnail(group: THREE.Object3D, direction = oblique): string | null {
    scene.background = new THREE.Color(tokenColor('--ui-bg-stage-3d').hex);
    const renderer = sharedOffscreenRenderer();
    // The room viewport's environment: without it a metal part is a black silhouette.
    scene.environment ??= bakeRoomEnvironment(renderer);
    scene.add(group);
    try {
        group.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(group, true);
        if (box.isEmpty()) return null;
        const center = box.getCenter(new THREE.Vector3()),
            radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.05);
        const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
        camera.position.copy(center).addScaledVector(direction, distance * 0.92);
        camera.near = Math.max(0.01, distance - radius * 2);
        camera.far = distance + radius * 2;
        camera.lookAt(center);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        // The key light comes from the camera's side, so a ceiling seen from below is lit too.
        key.position.copy(center).add(
            direction
                .clone()
                .add(new THREE.Vector3(-0.5, 0.45, 0))
                .multiplyScalar(radius * 2)
        );
        key.target.position.copy(center);
        fill.position.copy(center).add(new THREE.Vector3(0.8, 0.4, -0.9).multiplyScalar(radius * 2));
        fill.target.position.copy(center);
        renderer.setPixelRatio(1);
        renderer.setSize(width, height, false);
        configureRenderer(renderer, {exposure: 1.2});
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/webp', 0.86);
    } finally {
        group.removeFromParent();
    }
}
