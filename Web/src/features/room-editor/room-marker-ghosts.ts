import * as THREE from 'three';
import type {GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {loadLowModelCatalog} from '../../shared/render/low-model-catalog.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import {tokenColor} from '../../shared/visual/token-color.ts';
import type {RoomPlacementCategory} from '../../forge/room/room-placement-markers.ts';

// 摆放位的半透明实物预览：在摆放位上用这一类原版物品的真实模型（原样大小、按摆放位朝向）画一个「幽灵」，看得出放的是什么、占多大、朝哪边；
// 选中的那个更实、带一圈包围框。成组的类别画组里那一种物品，小件物品画一个弹药包；原版没有模型的运送箱和事件位置画一个同色半透明方块。
// 幽灵在 `root` 之外，不参与点选、取景和卡片截图。

/** The vanilla object a placement point stands for, by model library asset id. */
const ghostModels: Partial<Record<RoomPlacementCategory, string>> = {
    terminal: 'terminal',
    generator: 'generator',
    'generator-cluster': 'generator-machine',
    'bulkhead-controller': 'bulkhead-controller',
    disinfection: 'disinfect-station',
    container: 'resource-box',
    'container-secure': 'resource-locker',
    'container-cluster': 'resource-box',
    'small-item': 'item-101',
    'big-item': 'item-138',
    hsu: 'architecture-06a924ae992bd40d',
    'hsu-cluster': 'architecture-06a924ae992bd40d'
};
/** Categories with no vanilla model of their own: a plain box of this size (metres, X × Y × Z) standing on the point. */
const ghostBoxes: Partial<Record<RoomPlacementCategory, readonly [number, number, number]>> = {shuttlebox: [1.2, 0.9, 0.8], event: [0.8, 2, 0.8]};

export interface RoomMarkerGhost {
    id: string;
    category: RoomPlacementCategory;
    position: readonly [number, number, number];
    yaw: number;
    selected: boolean;
    color: string;
}
interface Loader {
    loadAsync(url: string): Promise<GLTF>;
}

const GHOST_OPACITY = 0.5,
    GHOST_SELECTED_OPACITY = 0.8;
/** A pin colour is a CSS token reference such as var(--ui-hue-room); three.js needs its resolved value. */
const resolveColor = (value: string): THREE.ColorRepresentation => {
    const token = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    return token ? tokenColor(token as Parameters<typeof tokenColor>[0]).hex : value;
};

/** `changed` runs after the ghosts are rebuilt: it redraws and lets the pins move above their new ghosts. */
export function createRoomMarkerGhosts(scene: THREE.Scene, loader: Loader, changed: () => void) {
    const group = new THREE.Group();
    group.name = 'Placement ghosts';
    scene.add(group);
    const tops = new Map<string, number>();
    const templates = new Map<string, Promise<THREE.Object3D | null>>(),
        owned: THREE.Object3D[] = [];
    const materials = new Map<string, THREE.Material>();
    // The box stands on the point: its base, not its centre, sits at the marker height.
    const boxGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
        boxMaterial = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.6});
    let generation = 0,
        disposed = false;
    const template = (assetId: string) => {
        let task = templates.get(assetId);
        if (!task) {
            task = loadLowModelCatalog()
                .then(catalog => {
                    const model = catalog.find(row => row.assetId === assetId && row.level === 'low' && row.available);
                    if (!model) return null;
                    return loader.loadAsync('/' + modelFile(model.id).replace(/^\//, '') + '?v=' + model.revision).then(gltf => {
                        owned.push(gltf.scene);
                        return gltf.scene;
                    });
                })
                .catch(() => null /* 低模读不出时标记用占位盒顶替 */);
            templates.set(assetId, task);
        }
        return task;
    };
    /** One translucent material per source material, tint and state: shared by every ghost of that kind. */
    const ghostMaterial = (source: THREE.Material, color: string, selected: boolean) => {
        const colour = resolveColor(color),
            key = source.uuid + '|' + String(colour) + '|' + selected;
        let material = materials.get(key);
        if (!material) {
            const copy = source.clone() as THREE.MeshStandardMaterial;
            copy.transparent = true;
            copy.opacity = selected ? GHOST_SELECTED_OPACITY : GHOST_OPACITY;
            copy.depthWrite = false;
            if (source === boxMaterial) copy.color.set(colour);
            if ('emissive' in copy) {
                copy.emissive = new THREE.Color(colour);
                copy.emissiveIntensity = selected ? 0.6 : 0.4;
            }
            material = copy;
            materials.set(key, material);
        }
        return material;
    };
    const clear = () => {
        for (const child of [...group.children]) {
            child.traverse(node => {
                if (node instanceof THREE.Box3Helper) {
                    node.geometry.dispose();
                    (node.material as THREE.Material).dispose();
                }
            });
            child.removeFromParent();
        }
    };
    return {
        group,
        set(ghosts: readonly RoomMarkerGhost[]) {
            const current = ++generation;
            void Promise.all(
                ghosts.map(async ghost => {
                    const assetId = ghostModels[ghost.category];
                    return {ghost, source: assetId ? await template(assetId) : null};
                })
            ).then(rows => {
                if (disposed || current !== generation) return;
                clear();
                tops.clear();
                for (const {ghost, source} of rows) {
                    const size = ghostBoxes[ghost.category];
                    if (!source && !size) continue;
                    const object = source ? source.clone(true) : new THREE.Mesh(boxGeometry, boxMaterial);
                    if (!source) object.scale.set(...size!);
                    object.name = 'Placement ghost ' + ghost.id;
                    object.traverse(node => {
                        const mesh = node as THREE.Mesh;
                        if (!mesh.isMesh) return;
                        mesh.material = Array.isArray(mesh.material)
                            ? mesh.material.map(material => ghostMaterial(material, ghost.color, ghost.selected))
                            : ghostMaterial(mesh.material, ghost.color, ghost.selected);
                        mesh.renderOrder = 2;
                        mesh.raycast = () => {};
                    });
                    // The scene shows the document's X mirrored: the yaw turns the other way.
                    const holder = new THREE.Group();
                    holder.position.set(-ghost.position[0], ghost.position[1], ghost.position[2]);
                    holder.rotation.y = (-ghost.yaw * Math.PI) / 180;
                    holder.add(object);
                    // Several vanilla pickups are centred on their origin: stand every ghost on the point, as the game lays it on the floor.
                    holder.updateMatrixWorld(true);
                    const local = new THREE.Box3().setFromObject(object);
                    if (Number.isFinite(local.min.y)) {
                        object.position.y -= local.min.y - ghost.position[1];
                        tops.set(ghost.id, local.max.y - local.min.y);
                    }
                    if (ghost.selected) {
                        holder.updateMatrixWorld(true);
                        const box = new THREE.Box3().setFromObject(object);
                        const helper = new THREE.Box3Helper(box, new THREE.Color(resolveColor(ghost.color)));
                        Object.assign(helper.material, {transparent: true, opacity: 0.9, depthTest: false});
                        helper.renderOrder = 3;
                        group.add(helper);
                    }
                    group.add(holder);
                }
                changed();
            });
        },
        /** How tall the ghost on this point stands (metres), 0 while it has none: its pin floats above it. */
        top: (id: string) => tops.get(id) ?? 0,
        dispose() {
            disposed = true;
            clear();
            group.removeFromParent();
            for (const material of materials.values()) material.dispose();
            materials.clear();
            boxGeometry.dispose();
            boxMaterial.dispose();
            for (const object of owned)
                object.traverse(node => {
                    const mesh = node as THREE.Mesh;
                    if (!mesh.isMesh) return;
                    mesh.geometry.dispose();
                    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
                });
        }
    };
}
