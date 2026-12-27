import * as THREE from 'three';
import {reflectGeometry} from '../../shared/render/map-item-batches.ts';
import type {mainThreadBudget} from '../../forge/lib/main-thread-budget.ts';

// 攻略整关 3D 的批量绘制：每个 Low 模型只解析一次（单份几何、完整贴图），它在整关里的每处摆放是一个实例。
// 解析出的网格按「材质参数 + 顶点属性组成」分组，每组一个 three 自带的 BatchedMesh（同一个几何只存一份，多重绘制一次画完），
// 整页绘制次数约等于不同材质组合的个数。模型边下载边加入：先到的近处房间先画出来，晚到的补进同一组。

/** 站在关卡里时只画镜头周围这个距离（米）以内的摆放；整关全画时大关卡每帧要画上千万个三角形。 */
const NEAR_REACH = 48;
/** 俯瞰时屏幕上投影半径小于这个像素数的小件不画。 */
const MIN_PIXEL_RADIUS = 2;
/** 镜头离某一间房的包围盒在这个距离（米）以内，就算「站在关卡里」。 */
const INSIDE_DISTANCE = 2;

/** 一个模型在整关里的全部摆放：每处一个世界矩阵（16 个数），所属区域与房间格（下标）。 */
export interface GuideModelInstances {
    matrices: Float32Array;
    zones: Uint16Array;
    cells: Uint16Array;
}
interface Batch {
    mesh: THREE.BatchedMesh;
    material: THREE.Material;
    index: number;
    /** 每个实例所属区域、世界包围球（x y z 半径）、是否在距离内、是否画。 */
    zones: Uint16Array;
    spheres: Float32Array;
    near: Uint8Array;
    visible: Uint8Array;
    byZone: Map<number, number[]>;
    /** The vertex and index room asked of the mesh so far (the mesh keeps these private). */
    vertexCapacity: number;
    indexCapacity: number;
}
export interface GuideBatchedScene {
    root: THREE.Group;
    /** 批数（≈ 整页绘制次数里属于场景几何的部分）、实例数、三角面数；性能测量随就绪标记读走。 */
    readonly stats: {batches: number; instances: number; triangles: number};
    /** 把一个解析好的模型的全部摆放加进去（分片做完，每片之后让出主线程）。模型本身之后可以丢掉。 */
    addModel(template: THREE.Object3D, instances: GuideModelInstances, budget: ReturnType<typeof mainThreadBudget>): Promise<void>;
    /** 等已建的组都挂进场景（着色器编译完）。 */
    settled(): Promise<void>;
    /** 点中的是哪个区域。 */
    hitZone(hit: THREE.Intersection): string | null;
    /** 已加入的几何里这个区域、这个房间格占的范围。 */
    zoneBounds(zone: string): THREE.Box3 | null;
    cellBounds(cell: number): THREE.Box3 | null;
    /** 这些区域的摆放染成对应颜色（向它靠拢 mix）；不在表里的恢复原色。 */
    tint(colors: ReadonlyMap<string, THREE.Color>, mix: number): void;
    /** 镜头动了或有新摆放时重新决定哪些摆放画；有变化时返回 true（调用方请求重绘）。 */
    update(camera: THREE.Camera, screenHeight: number): boolean;
    dispose(): void;
}

const textureSlots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'lightMap', 'bumpMap', 'displacementMap'];
function textureKey(texture: THREE.Texture | null | undefined): string {
    return texture
        ? `${texture.source.uuid}:${texture.channel}:${texture.offset.toArray()}:${texture.repeat.toArray()}:${texture.rotation}:${texture.wrapS},${texture.wrapT}:${texture.flipY}:${texture.colorSpace}`
        : '-';
}
const materialKeys = new WeakMap<THREE.Material, string>(),
    geometryKeys = new WeakMap<THREE.BufferGeometry, string>();
/** 两个材质画出来一样的充要条件：类、着色器缓存键、宏、全部标量参数、颜色、向量与贴图（按贴图文件的解码源）一致。
 *  自定义着色器或改写了编译钩子的材质，参数不全在字段里，只与自己合组。每个材质只算一次。 */
function materialKey(material: THREE.Material): string {
    let key = materialKeys.get(material);
    if (key) return key;
    if (material instanceof THREE.ShaderMaterial || material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) key = 'own:' + material.uuid;
    else {
        const parts = [
            material.constructor.name,
            material.customProgramCacheKey(),
            JSON.stringify((material as THREE.Material & {defines?: object}).defines ?? null)
        ];
        for (const [name, value] of Object.entries(material)) {
            if (name === 'uuid' || name === 'id' || name === 'name' || name === '_version' || typeof value === 'function') continue;
            if (value === null || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') parts.push(name + '=' + value);
            else if (value instanceof THREE.Texture) parts.push(name + '=' + textureKey(value));
            else if (value instanceof THREE.Color) parts.push(name + '=' + value.getHexString());
            else if (value instanceof THREE.Vector2 || value instanceof THREE.Vector3) parts.push(name + '=' + value.toArray());
        }
        for (const slot of textureSlots) parts.push(slot + '=' + textureKey((material as unknown as Record<string, THREE.Texture | null | undefined>)[slot]));
        key = parts.join('|');
    }
    materialKeys.set(material, key);
    return key;
}
/** 几何的顶点属性组成：BatchedMesh 要求同一批的几何属性名、分量数、数据类型、是否归一化与是否带索引完全一致。 */
function geometrySignature(geometry: THREE.BufferGeometry): string {
    let key = geometryKeys.get(geometry);
    if (key) return key;
    key =
        Object.keys(geometry.attributes)
            .sort()
            .map(name => {
                const attribute = geometry.attributes[name]!;
                return `${name}:${attribute.itemSize}:${attribute.array.constructor.name}:${attribute.normalized}`;
            })
            .join(',') + (geometry.index ? `|i${geometry.index.array.BYTES_PER_ELEMENT}` : '|n');
    geometryKeys.set(geometry, key);
    return key;
}

/** 蒙皮或变形的网格（门扇）按模型的默认姿势（关着）把顶点算进模型坐标，成为一份普通的静态几何。 */
function posedGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
    if (mesh instanceof THREE.SkinnedMesh) mesh.skeleton.update();
    const geometry = mesh.geometry.clone(),
        position = geometry.getAttribute('position'),
        point = new THREE.Vector3(),
        world = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++)
        mesh.getVertexPosition(i, point)
            .applyMatrix4(mesh.matrixWorld)
            .toArray(world, i * 3);
    for (const name of ['skinIndex', 'skinWeight', 'tangent', 'normal']) geometry.deleteAttribute(name);
    for (const name of Object.keys(geometry.morphAttributes)) delete geometry.morphAttributes[name as keyof typeof geometry.morphAttributes];
    geometry.setAttribute('position', new THREE.BufferAttribute(world, 3));
    if (mesh.matrixWorld.determinant() < 0 && geometry.index) {
        const index = geometry.index;
        for (let i = 0; i < index.count; i += 3) {
            const a = index.getX(i);
            index.setX(i, index.getX(i + 2));
            index.setX(i + 2, a);
        }
    }
    geometry.computeVertexNormals();
    return geometry;
}
/** 多材质网格按几何分组拆成每个材质一份只带该组索引的几何（顶点数据共用）。 */
function groupGeometry(geometry: THREE.BufferGeometry, group: {start: number; count: number}): THREE.BufferGeometry {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
    const source = geometry.index;
    if (source) {
        const indices = new (source.array.constructor as Uint16ArrayConstructor)(group.count);
        for (let i = 0; i < group.count; i++) indices[i] = source.getX(group.start + i);
        part.setIndex(new THREE.BufferAttribute(indices, 1));
    } else {
        const count = geometry.getAttribute('position').count,
            indices = new (count > 65535 ? Uint32Array : Uint16Array)(group.count);
        for (let i = 0; i < group.count; i++) indices[i] = group.start + i;
        part.setIndex(new THREE.BufferAttribute(indices, 1));
    }
    return part;
}
/** 模型里要画的每一份「几何 × 材质 × 模型内矩阵」；临时拆出来的几何记在 owned，模型加完就释放。 */
function drawables(template: THREE.Object3D, owned: THREE.BufferGeometry[]) {
    template.updateMatrixWorld(true);
    const list: {geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4}[] = [];
    const push = (geometry: THREE.BufferGeometry, material: THREE.Material | undefined, local: THREE.Matrix4) => {
        if (material && material.visible && material.colorWrite && geometry.getAttribute('position')) list.push({geometry, material, local});
    };
    template.traverseVisible(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
        // 蒙皮或变形的网格在模型坐标里只有一份；多材质网格按几何分组拆开，每组一份只带该组索引的几何。
        if (object instanceof THREE.SkinnedMesh || object.morphTargetInfluences?.length) {
            const flat = posedGeometry(object),
                identity = new THREE.Matrix4();
            owned.push(flat);
            if (!Array.isArray(object.material)) push(flat, materials[0], identity);
            else
                for (const group of flat.groups) {
                    const slice = groupGeometry(flat, group);
                    owned.push(slice);
                    push(slice, materials[group.materialIndex ?? 0], identity);
                }
            return;
        }
        const source: THREE.BufferGeometry = object.geometry;
        let geometries: THREE.BufferGeometry[] = [source],
            groupMaterials = [materials[0]];
        if (Array.isArray(object.material)) {
            geometries = source.groups.map(group => groupGeometry(source, group));
            owned.push(...geometries);
            groupMaterials = source.groups.map(group => materials[group.materialIndex ?? 0]);
        }
        const locals =
            object instanceof THREE.InstancedMesh
                ? Array.from({length: object.count}, (_, i) => {
                      const local = new THREE.Matrix4();
                      object.getMatrixAt(i, local);
                      return local.premultiply(object.matrixWorld);
                  })
                : [object.matrixWorld.clone()];
        geometries.forEach((geometry, index) => {
            for (const local of locals) push(geometry, groupMaterials[index], local);
        });
    });
    return list;
}
const white = new THREE.Color(1, 1, 1);
function grown<T extends Uint16Array | Uint8Array | Float32Array>(array: T, length: number, fill = 0): T {
    const next = new (array.constructor as new (length: number) => T)(length);
    if (fill) next.fill(fill);
    next.set(array);
    return next;
}

/**
 * 整关的批量场景，开始时是空的：`addModel` 每加入一个模型，它的网格按材质归进各组（某组第一次出现才建，容量不够时翻倍扩容）。
 * 新组先分帧上传贴图、异步编译着色器，再挂进场景。`zoneNames` 是区域下标对应的区域 id，`cellCount` 是房间格数。
 */
export function createGuideBatchedScene({
    zoneNames,
    cellCount,
    renderer,
    camera,
    scene
}: {
    zoneNames: readonly string[];
    cellCount: number;
    renderer: THREE.WebGLRenderer;
    camera: THREE.Camera;
    scene: THREE.Scene;
}): GuideBatchedScene {
    const root = new THREE.Group();
    root.name = 'guide-batched';
    root.matrixAutoUpdate = false;
    const zoneIds = new Map(zoneNames.map((zone, index) => [zone, index])),
        groups = new Map<string, Batch>(),
        batches: Batch[] = [],
        byMesh = new Map<THREE.Object3D, Batch>();
    const cellBoxes = Array.from({length: cellCount}, () => new THREE.Box3()),
        zoneBoxes = new Map<number, THREE.Box3>();
    /** 每个房间格里的实例（批下标、实例号交替存放）。 */
    const cellMembers = Array.from({length: cellCount}, () => [] as number[]),
        cellShown = new Uint8Array(cellCount).fill(1);
    const pending = new Set<Promise<void>>(),
        tints = new Map<number, THREE.Color>();
    const stats = {batches: 0, instances: 0, triangles: 0};
    let added = false,
        disposed = false;
    const sphere = new THREE.Sphere(),
        world = new THREE.Matrix4(),
        mirror = new THREE.Matrix4().makeScale(-1, 1, 1),
        corner = new THREE.Vector3();

    /** 挂进场景前：贴图一帧一张传上显卡，着色器后台编译（KHR_parallel_shader_compile），首次绘制时不再同步编译。 */
    async function attach(batch: Batch) {
        const textures = Object.values(batch.material).filter((value): value is THREE.Texture => value instanceof THREE.Texture);
        for (const texture of textures) {
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
            if (disposed) return;
            renderer.initTexture(texture);
        }
        try {
            await renderer.compileAsync(batch.mesh, camera, scene);
        } catch {
            /* 编译失败时首次绘制再编译，报错由渲染器给出 */
        }
        if (disposed) return;
        root.add(batch.mesh);
        added = true;
    }
    function batchFor(material: THREE.Material, geometry: THREE.BufferGeometry, instances: number): Batch {
        const key = materialKey(material) + '#' + geometrySignature(geometry);
        let batch = groups.get(key);
        if (batch) return batch;
        const vertices = geometry.getAttribute('position').count,
            indices = geometry.index?.count ?? 0,
            capacity = Math.ceil(instances * 1.5) + 8;
        const vertexCapacity = Math.ceil(vertices * 1.5),
            indexCapacity = Math.max(1, Math.ceil(indices * 1.5));
        const mesh = new THREE.BatchedMesh(capacity, vertexCapacity, indexCapacity, material);
        // 视锥与距离由房间格统一判断（见 update）；BatchedMesh 自己的逐实例视锥判断与整体包围球都不用（实例边加边变，包围球会过期）。
        mesh.perObjectFrustumCulled = false;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        // 不透明组按提交顺序画（深度缓冲管遮挡），只有透明组逐帧按距离排序。
        mesh.sortObjects = material.transparent;
        batch = {
            mesh,
            material,
            index: batches.length,
            zones: new Uint16Array(capacity),
            spheres: new Float32Array(capacity * 4),
            near: new Uint8Array(capacity).fill(1),
            visible: new Uint8Array(capacity).fill(1),
            byZone: new Map(),
            vertexCapacity,
            indexCapacity
        };
        groups.set(key, batch);
        batches.push(batch);
        byMesh.set(mesh, batch);
        stats.batches++;
        const task = attach(batch).finally(() => pending.delete(task));
        pending.add(task);
        return batch;
    }
    function addGeometry(batch: Batch, geometry: THREE.BufferGeometry): number {
        const mesh = batch.mesh,
            vertices = geometry.getAttribute('position').count,
            indices = geometry.index?.count ?? 0;
        if (mesh.unusedVertexCount < vertices || (!!geometry.index && mesh.unusedIndexCount < indices)) {
            const usedVertices = batch.vertexCapacity - mesh.unusedVertexCount,
                usedIndices = batch.indexCapacity - mesh.unusedIndexCount;
            batch.vertexCapacity = Math.max(usedVertices + vertices, usedVertices * 2);
            batch.indexCapacity = Math.max(1, usedIndices + indices, usedIndices * 2);
            mesh.setGeometrySize(batch.vertexCapacity, batch.indexCapacity);
        }
        return mesh.addGeometry(geometry);
    }
    const expand = (box: THREE.Box3) =>
        box.expandByPoint(corner.copy(sphere.center).addScalar(-sphere.radius)).expandByPoint(corner.copy(sphere.center).addScalar(sphere.radius));
    function addInstance(batch: Batch, geometryId: number, matrix: THREE.Matrix4, bounds: THREE.Sphere, zone: number, cell: number) {
        const mesh = batch.mesh;
        if (mesh.instanceCount >= mesh.maxInstanceCount) {
            const next = mesh.maxInstanceCount * 2;
            mesh.setInstanceCount(next);
            batch.zones = grown(batch.zones, next);
            batch.spheres = grown(batch.spheres, next * 4);
            batch.near = grown(batch.near, next, 1);
            batch.visible = grown(batch.visible, next, 1);
        }
        const id = mesh.addInstance(geometryId);
        mesh.setMatrixAt(id, matrix);
        mesh.setColorAt(id, tints.get(zone) ?? white);
        sphere.copy(bounds).applyMatrix4(matrix);
        batch.spheres[id * 4] = sphere.center.x;
        batch.spheres[id * 4 + 1] = sphere.center.y;
        batch.spheres[id * 4 + 2] = sphere.center.z;
        batch.spheres[id * 4 + 3] = sphere.radius;
        batch.zones[id] = zone;
        batch.near[id] = 1;
        batch.visible[id] = 1;
        const list = batch.byZone.get(zone);
        if (list) list.push(id);
        else batch.byZone.set(zone, [id]);
        cellMembers[cell]!.push(batch.index, id);
        expand(cellBoxes[cell]!);
        let box = zoneBoxes.get(zone);
        if (!box) zoneBoxes.set(zone, (box = new THREE.Box3()));
        expand(box);
        stats.instances++;
    }

    const eye = new THREE.Vector3(),
        seen = new THREE.Vector3(Infinity, 0, 0),
        center = new THREE.Vector3(),
        level = new THREE.Box3(),
        frustum = new THREE.Frustum(),
        projection = new THREE.Matrix4();
    const lastView = new THREE.Matrix4(),
        lastProjection = new THREE.Matrix4();
    let lastHeight = 0;
    return {
        root,
        stats,
        async addModel(template, instances, budget) {
            const owned: THREE.BufferGeometry[] = [];
            try {
                const parts = drawables(template, owned),
                    count = instances.zones.length;
                for (const {geometry, material, local} of parts) {
                    if (disposed) return;
                    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
                    let plain: {batch: Batch; id: number} | undefined, mirrored: {batch: Batch; id: number; geometry: THREE.BufferGeometry} | undefined;
                    const triangles = (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
                    for (let i = 0; i < count; i++) {
                        world.fromArray(instances.matrices, i * 16).multiply(local);
                        // 镜像的摆放：几何沿 x 翻转并反转绕序，否则背面剔除会把它画反。
                        if (world.determinant() < 0) {
                            if (!mirrored) {
                                const flipped = reflectGeometry(geometry);
                                owned.push(flipped);
                                flipped.computeBoundingSphere();
                                const batch = batchFor(material, flipped, count);
                                mirrored = {batch, id: addGeometry(batch, flipped), geometry: flipped};
                            }
                            world.multiply(mirror);
                            addInstance(mirrored.batch, mirrored.id, world, mirrored.geometry.boundingSphere!, instances.zones[i]!, instances.cells[i]!);
                        } else {
                            if (!plain) {
                                const batch = batchFor(material, geometry, count);
                                plain = {batch, id: addGeometry(batch, geometry)};
                            }
                            addInstance(plain.batch, plain.id, world, geometry.boundingSphere!, instances.zones[i]!, instances.cells[i]!);
                        }
                        stats.triangles += triangles;
                        if (budget.exhausted()) await budget.yield();
                    }
                }
                added = true;
            } finally {
                for (const geometry of owned) geometry.dispose();
            }
        },
        async settled() {
            while (pending.size) await Promise.all(pending);
        },
        hitZone(hit) {
            const batch = byMesh.get(hit.object),
                id = (hit as THREE.Intersection & {batchId?: number}).batchId;
            return batch && id !== undefined ? (zoneNames[batch.zones[id]!] ?? null) : null;
        },
        zoneBounds(zone) {
            const index = zoneIds.get(zone),
                box = index === undefined ? undefined : zoneBoxes.get(index);
            return box && !box.isEmpty() ? box.clone() : null;
        },
        cellBounds(cell) {
            const box = cellBoxes[cell];
            return box && !box.isEmpty() ? box.clone() : null;
        },
        tint(colors, mix) {
            const wanted = new Map<number, THREE.Color>();
            for (const [zone, color] of colors) {
                const index = zoneIds.get(zone);
                if (index !== undefined) wanted.set(index, white.clone().lerp(color, mix));
            }
            for (const index of new Set([...tints.keys(), ...wanted.keys()])) {
                const before = tints.get(index),
                    after = wanted.get(index);
                if (before && after && before.equals(after)) continue;
                for (const batch of batches) for (const id of batch.byZone.get(index) ?? []) batch.mesh.setColorAt(id, after ?? white);
            }
            tints.clear();
            for (const [index, color] of wanted) tints.set(index, color);
        },
        update(view, screenHeight) {
            view.updateMatrixWorld();
            if (!added && screenHeight === lastHeight && lastView.equals(view.matrixWorld) && lastProjection.equals(view.projectionMatrix)) return false;
            const fresh = added;
            added = false;
            lastHeight = screenHeight;
            lastView.copy(view.matrixWorld);
            lastProjection.copy(view.projectionMatrix);
            view.getWorldPosition(eye);
            frustum.setFromProjectionMatrix(projection.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
            const inside = cellBoxes.some(box => !box.isEmpty() && box.distanceToPoint(eye) <= INSIDE_DISTANCE);
            level.makeEmpty();
            for (const box of cellBoxes) if (!box.isEmpty()) level.union(box);
            level.getCenter(center);
            // 距离：镜头挪了一段（站在里面半米，俯瞰按离关卡远近）或加入了新摆放时，按距离与屏幕像素重新判断每个实例。
            const reach = inside ? 0.5 : Math.max(0.5, eye.distanceTo(center) * 0.02),
                moved = fresh || eye.distanceToSquared(seen) >= reach * reach;
            if (moved) {
                seen.copy(eye);
                // 每个实例的屏幕半径 = 半径 / (距离 × 2tan(fov/2)) × 画面高度。
                const pixels = view instanceof THREE.PerspectiveCamera ? screenHeight / (2 * Math.tan(THREE.MathUtils.degToRad(view.fov) / 2)) : 0;
                for (const {spheres, near, mesh} of batches)
                    for (let id = 0, count = mesh.instanceCount; id < count; id++) {
                        const dx = spheres[id * 4]! - eye.x,
                            dy = spheres[id * 4 + 1]! - eye.y,
                            dz = spheres[id * 4 + 2]! - eye.z,
                            radius = spheres[id * 4 + 3]!;
                        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
                        near[id] = (
                            inside ? distance - radius <= NEAR_REACH : !pixels || distance <= radius || (radius / distance) * pixels >= MIN_PIXEL_RADIUS
                        )
                            ? 1
                            : 0;
                    }
            }
            // 视锥：按房间格判断；格子进出视野或距离结果变了才逐个改实例。
            let changed = fresh;
            for (let cell = 0; cell < cellCount; cell++) {
                const box = cellBoxes[cell]!,
                    shown = box.isEmpty() || frustum.intersectsBox(box) ? 1 : 0;
                if (!moved && shown === cellShown[cell]) continue;
                cellShown[cell] = shown;
                const members = cellMembers[cell]!;
                for (let at = 0; at < members.length; at += 2) {
                    const batch = batches[members[at]!]!,
                        id = members[at + 1]!,
                        show = shown && batch.near[id] ? 1 : 0;
                    if (batch.visible[id] === show) continue;
                    batch.visible[id] = show;
                    batch.mesh.setVisibleAt(id, !!show);
                    changed = true;
                }
            }
            return changed;
        },
        dispose() {
            disposed = true;
            root.removeFromParent();
            // 材质与贴图只归这些组用（模型本身加完就丢了）。
            for (const batch of batches) {
                batch.mesh.dispose();
                for (const value of Object.values(batch.material)) if (value instanceof THREE.Texture) value.dispose();
                batch.material.dispose();
            }
            batches.length = 0;
            groups.clear();
            byMesh.clear();
        }
    };
}
