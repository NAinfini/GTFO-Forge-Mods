import * as THREE from 'three';
import {mainThreadBudget} from '../../forge/lib/main-thread-budget.ts';
import {OneSidedLook, reflectGeometry} from '../../shared/render/map-item-batches.ts';

export interface RoomBatchPart {
    id: string;
    node: THREE.Object3D;
    residual: THREE.Matrix4;
    /** The game draws this part from its front only (OneSidedLook). */
    oneSided?: boolean;
}
type Entry = {part: RoomBatchPart; local: THREE.Matrix4};
// `boxes` caches each instance's world box (min xyz, max xyz) for picking; null after any instance moves. A one-sided batch carries `back`,
// its back faces drawn faint from the same instance matrices and colours.
type Batch = {
    mesh: THREE.InstancedMesh;
    entries: Entry[];
    mirrored: boolean;
    oneSided: boolean;
    back?: THREE.InstancedMesh;
    source: THREE.Mesh;
    peer?: Batch;
    boxes: Float32Array | null;
};
type Slot = {batch: Batch; index: number};
export interface RoomBatchBuildOptions {
    signal?: AbortSignal;
    priority?: (bounds: THREE.Box3) => number;
    prepare?: (chunk: THREE.Group) => Promise<unknown>;
    onChunk?: (ids: readonly string[]) => void;
}
const reflection = new THREE.Matrix4().makeScale(-1, 1, 1),
    hidden = new THREE.Matrix4().makeScale(0, 0, 0),
    neutral = new THREE.Color(1, 1, 1),
    accent = new THREE.Color(1.5, 1.1, 0.55);
const chunkSize = 32,
    chunkCapacity = 256;

/** Skins, lines and point clouds retain their own renderer. */
export function canBatchRoomSource(source: THREE.Object3D): boolean {
    let mesh = false,
        unsupported = false;
    source.traverse(object => {
        if (object instanceof THREE.SkinnedMesh || object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.InstancedMesh)
            unsupported = true;
        if (object instanceof THREE.Mesh) mesh = true;
    });
    return mesh && !unsupported;
}
export function roomBatchHitId(hit: THREE.Intersection): string | null {
    return hit.instanceId === undefined ? (hit.object.userData.roomPartId ?? null) : (hit.object.userData.roomPartIds?.[hit.instanceId] ?? null);
}
export function roomNodeVisible(node: THREE.Object3D): boolean {
    for (let cursor: THREE.Object3D | null = node; cursor; cursor = cursor.parent) if (!cursor.visible) return false;
    return true;
}
const probe = new THREE.Mesh(),
    instanceMatrix = new THREE.Matrix4(),
    instanceBox = new THREE.Box3(),
    sphere = new THREE.Sphere(),
    entry = new THREE.Vector3(),
    probeHits: THREE.Intersection[] = [];
/** Three's InstancedMesh raycast multiplies every instance's matrix and tests its bounding sphere on every ray; a room canvas casts rays for
 *  hover, clicks and placement points against thousands of instances. Each instance's world box is cached until an instance moves, so a ray
 *  only tests the triangles of instances whose box it crosses within `far`, exactly as Three would for them. */
function raycastBatch(batch: Batch, raycaster: THREE.Raycaster, intersects: THREE.Intersection[]): void {
    const {mesh} = batch;
    if (!mesh.count) return;
    if (!mesh.boundingSphere) mesh.computeBoundingSphere();
    if (!raycaster.ray.intersectsSphere(sphere.copy(mesh.boundingSphere!).applyMatrix4(mesh.matrixWorld))) return;
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    let boxes = batch.boxes;
    if (!boxes || boxes.length < mesh.count * 6) {
        boxes = batch.boxes = new Float32Array(mesh.instanceMatrix.count * 6);
        for (let index = 0; index < mesh.count; index++) {
            mesh.getMatrixAt(index, instanceMatrix);
            instanceMatrix.premultiply(mesh.matrixWorld);
            // A hidden instance has a zero matrix: an empty box no ray enters.
            if (instanceMatrix.determinant() === 0) instanceBox.makeEmpty();
            else instanceBox.copy(geometry.boundingBox!).applyMatrix4(instanceMatrix);
            instanceBox.min.toArray(boxes, index * 6);
            instanceBox.max.toArray(boxes, index * 6 + 3);
        }
    }
    probe.geometry = geometry;
    probe.material = mesh.material;
    for (let index = 0; index < mesh.count; index++) {
        instanceBox.min.fromArray(boxes, index * 6);
        instanceBox.max.fromArray(boxes, index * 6 + 3);
        if (instanceBox.isEmpty() || !raycaster.ray.intersectBox(instanceBox, entry) || raycaster.ray.origin.distanceTo(entry) > raycaster.far) continue;
        mesh.getMatrixAt(index, instanceMatrix);
        probe.matrixWorld.multiplyMatrices(mesh.matrixWorld, instanceMatrix);
        probe.raycast(raycaster, probeHits);
        for (const hit of probeHits) {
            hit.instanceId = index;
            hit.object = mesh;
            intersects.push(hit);
        }
        probeHits.length = 0;
    }
}

/** Spatial batches use Three's frustum culling. Author nodes and picking IDs stay independent. */
export class RoomGeometryBatches {
    readonly root = new THREE.Group();
    private batches: Batch[] = [];
    private reflected = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    private sided = new OneSidedLook();
    private preparing = new Set<Promise<unknown>>();
    private slots = new Map<string, Slot[]>();
    private parts: readonly RoomBatchPart[] = [];
    private source: THREE.Object3D | null = null;
    private hover: ReadonlySet<string> = new Set();
    private revision = 0;
    constructor() {
        this.root.matrixAutoUpdate = false;
    }

    async rebuild(source: THREE.Object3D, parts: readonly RoomBatchPart[], options: RoomBatchBuildOptions = {}): Promise<void> {
        if (
            this.source === source &&
            this.parts.length === parts.length &&
            parts.every((part, index) => {
                const previous = this.parts[index];
                return (
                    part.id === previous.id && part.node === previous.node && part.residual.equals(previous.residual) && !!part.oneSided === !!previous.oneSided
                );
            })
        ) {
            this.update();
            options.onChunk?.(parts.map(part => part.id));
            return;
        }
        const revision = ++this.revision,
            budget = mainThreadBudget(options.signal);
        this.clear();
        this.source = null;
        this.parts = [];
        source.updateMatrixWorld(true);
        const current = () => {
            options.signal?.throwIfAborted();
            return revision === this.revision;
        };
        const cells = new Map<string, {parts: RoomBatchPart[]; bounds: THREE.Box3}>(),
            position = new THREE.Vector3(),
            world = new THREE.Matrix4();
        for (const part of parts) {
            position.setFromMatrixPosition(world.multiplyMatrices(part.node.matrixWorld, part.residual));
            const key = parts.length <= chunkCapacity ? 'all' : [position.x, position.y, position.z].map(value => Math.floor(value / chunkSize)).join(',');
            let cell = cells.get(key);
            if (!cell) {
                cell = {parts: [], bounds: new THREE.Box3()};
                cells.set(key, cell);
            }
            cell.parts.push(part);
            cell.bounds.expandByPoint(position);
            if (budget.exhausted()) {
                await budget.yield();
                if (!current()) return;
            }
        }
        const meshes: THREE.Mesh[] = [];
        source.traverse(object => {
            if (object instanceof THREE.Mesh && roomNodeVisible(object)) meshes.push(object);
        });
        const pending = [...cells.values()].flatMap(cell => {
            const chunks: {parts: RoomBatchPart[]; bounds: THREE.Box3}[] = [];
            for (let start = 0; start < cell.parts.length; start += chunkCapacity)
                chunks.push({parts: cell.parts.slice(start, start + chunkCapacity), bounds: cell.bounds});
            return chunks;
        });
        while (pending.length) {
            if (!current()) return;
            // A camera move promotes its newly visible neighbourhood between chunks.
            if (options.priority) pending.sort((a, b) => options.priority!(a.bounds) - options.priority!(b.bounds));
            const chunk = pending.shift()!,
                group = new THREE.Group(),
                built: Batch[] = [];
            group.matrixAutoUpdate = false;
            try {
                for (const object of meshes)
                    for (const oneSided of [false, true]) {
                        const normal: Entry[] = [],
                            mirrored: Entry[] = [];
                        for (const part of chunk.parts) {
                            if (!!part.oneSided !== oneSided) continue;
                            const local = part.residual.clone().multiply(object.matrixWorld);
                            world.multiplyMatrices(part.node.matrixWorld, local);
                            (world.determinant() < 0 ? mirrored : normal).push({part, local});
                            if (budget.exhausted()) {
                                await budget.yield();
                                if (!current()) return;
                            }
                        }
                        const a = normal.length ? this.createBatch(object, normal, false, oneSided, chunk.parts.length) : undefined;
                        const b = mirrored.length ? this.createBatch(object, mirrored, true, oneSided, chunk.parts.length) : undefined;
                        if (a) {
                            a.peer = b;
                            built.push(a);
                            group.add(a.mesh);
                        }
                        if (b) {
                            b.peer = a;
                            built.push(b);
                            group.add(b.mesh);
                        }
                    }
                if (options.prepare) {
                    const task = options.prepare(group);
                    this.preparing.add(task);
                    try {
                        await task;
                    } finally {
                        this.preparing.delete(task);
                    }
                }
                if (!current()) return;
                for (const batch of built) {
                    this.batches.push(batch);
                    this.root.add(batch.mesh);
                    batch.entries.forEach((entry, index) => {
                        const slots = this.slots.get(entry.part.id) ?? [];
                        slots.push({batch, index});
                        this.slots.set(entry.part.id, slots);
                    });
                }
                const ids = chunk.parts.map(part => part.id);
                options.onChunk?.(ids);
                this.paint(ids, 1);
            } finally {
                for (const batch of built) if (batch.mesh.parent === group) batch.mesh.dispose();
                group.clear();
            }
            if (budget.exhausted()) {
                await budget.yield();
                if (!current()) return;
            }
        }
        if (current()) {
            this.source = source;
            this.parts = parts;
        }
    }
    private createBatch(source: THREE.Mesh, entries: Entry[], mirrored: boolean, oneSided: boolean, capacity: number): Batch {
        let geometry = source.geometry;
        if (mirrored) {
            let copy = this.reflected.get(geometry);
            if (!copy) {
                copy = reflectGeometry(geometry);
                this.reflected.set(geometry, copy);
            }
            geometry = copy;
        }
        const mesh = new THREE.InstancedMesh(geometry, oneSided ? this.sided.front(source.material) : source.material, capacity),
            world = new THREE.Matrix4();
        mesh.name = source.name;
        mesh.matrixAutoUpdate = false;
        mesh.userData.roomPartIds = entries.map(entry => entry.part.id);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.setColorAt(0, neutral);
        // Morph textures need the reserved capacity too, including a peer first created by an edit.
        if (source.morphTargetInfluences?.length) mesh.setMorphAt(0, source);
        entries.forEach(({part, local}, index) => {
            world.multiplyMatrices(part.node.matrixWorld, local);
            if (mirrored) world.multiply(reflection);
            mesh.setMatrixAt(index, roomNodeVisible(part.node) ? world : hidden);
            if (source.morphTargetInfluences?.length) mesh.setMorphAt(index, source);
        });
        mesh.count = entries.length;
        if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
        const batch: Batch = {mesh, entries, mirrored, oneSided, source, boxes: null};
        mesh.raycast = (raycaster, intersects) => raycastBatch(batch, raycaster, intersects);
        if (oneSided) batch.back = this.sided.attachBack(mesh, source.material);
        return batch;
    }
    update(ids?: ReadonlySet<string>): void {
        const world = new THREE.Matrix4(),
            moved = new THREE.Matrix4(),
            color = new THREE.Color(),
            dirty = new Set<Batch>();
        const slots = ids ? [...ids].flatMap(id => this.slots.get(id) ?? []) : [...this.slots.values()].flat();
        for (const slot of slots) {
            let {batch, index} = slot;
            const entry = batch.entries[index];
            world.multiplyMatrices(entry.part.node.matrixWorld, entry.local);
            const determinant = world.determinant(),
                mirrored = determinant < 0;
            if (determinant !== 0 && mirrored !== batch.mirrored) {
                // Move only this slot when scaling crosses zero; other parts keep their mesh.
                let peer = batch.peer;
                if (!peer) {
                    peer = this.createBatch(batch.source, [], mirrored, batch.oneSided, batch.mesh.instanceMatrix.count);
                    peer.peer = batch;
                    batch.peer = peer;
                    this.batches.push(peer);
                    this.root.add(peer.mesh);
                }
                const last = batch.entries.length - 1;
                if (index !== last) {
                    const swapped = batch.entries[last];
                    batch.entries[index] = swapped;
                    batch.mesh.userData.roomPartIds[index] = swapped.part.id;
                    batch.mesh.getMatrixAt(last, moved);
                    batch.mesh.setMatrixAt(index, moved);
                    batch.mesh.getColorAt(last, color);
                    batch.mesh.setColorAt(index, color);
                    const swappedSlot = this.slots.get(swapped.part.id)!.find(value => value.batch === batch && value.index === last)!;
                    swappedSlot.index = index;
                }
                batch.entries.pop();
                batch.mesh.userData.roomPartIds.pop();
                batch.mesh.count--;
                dirty.add(batch);
                index = peer.entries.length;
                peer.entries.push(entry);
                peer.mesh.userData.roomPartIds.push(entry.part.id);
                peer.mesh.count++;
                slot.batch = peer;
                slot.index = index;
                batch = peer;
                if (batch.source.morphTargetInfluences?.length) {
                    batch.mesh.setMorphAt(index, batch.source);
                    batch.mesh.morphTexture!.needsUpdate = true;
                }
            }
            if (batch.mirrored) world.multiply(reflection);
            batch.mesh.setMatrixAt(index, roomNodeVisible(entry.part.node) ? world : hidden);
            batch.mesh.setColorAt(index, this.hover.has(entry.part.id) ? accent : neutral);
            dirty.add(batch);
        }
        for (const batch of dirty) {
            const {mesh} = batch;
            batch.boxes = null;
            if (batch.back) batch.back.count = mesh.count;
            mesh.instanceMatrix.needsUpdate = true;
            mesh.instanceColor!.needsUpdate = true;
            mesh.computeBoundingBox();
            mesh.computeBoundingSphere();
        }
    }
    highlight(ids: ReadonlySet<string>): void {
        const changed = new Set([...this.hover, ...ids]);
        this.hover = ids;
        this.paint(changed, 1);
    }
    private paint(ids: Iterable<string>, level: number): void {
        const color = neutral.clone().lerp(accent, level),
            dirty = new Set<THREE.InstancedMesh>();
        for (const id of ids)
            for (const {batch, index} of this.slots.get(id) ?? []) {
                batch.mesh.setColorAt(index, this.hover.has(id) ? color : neutral);
                dirty.add(batch.mesh);
            }
        for (const mesh of dirty) mesh.instanceColor!.needsUpdate = true;
    }
    tint(level: number): void {
        this.paint(this.hover, level);
    }
    bounds(ids?: ReadonlySet<string>): THREE.Box3 {
        const box = new THREE.Box3(),
            world = new THREE.Matrix4(),
            partBox = new THREE.Box3();
        const slots = ids ? [...ids].flatMap(id => this.slots.get(id) ?? []) : [...this.slots.values()].flat();
        for (const {batch, index} of slots) {
            const {part, local} = batch.entries[index];
            if (!roomNodeVisible(part.node)) continue;
            if (!batch.source.geometry.boundingBox) batch.source.geometry.computeBoundingBox();
            world.multiplyMatrices(part.node.matrixWorld, local);
            partBox.copy(batch.source.geometry.boundingBox!).applyMatrix4(world);
            box.union(partBox);
        }
        return box;
    }
    private clear(): void {
        for (const {mesh} of this.batches) mesh.dispose();
        for (const geometry of this.reflected.values()) geometry.dispose();
        // Three's compileAsync never settles once a material it compiles is disposed, and the room then never finishes loading.
        const sided = this.sided;
        this.sided = new OneSidedLook();
        if (this.preparing.size) void Promise.allSettled([...this.preparing]).then(() => sided.dispose());
        else sided.dispose();
        this.batches = [];
        this.slots.clear();
        this.reflected.clear();
        this.root.clear();
    }
    dispose(): void {
        this.revision++;
        this.clear();
        this.root.removeFromParent();
        this.source = null;
        this.parts = [];
    }
}
