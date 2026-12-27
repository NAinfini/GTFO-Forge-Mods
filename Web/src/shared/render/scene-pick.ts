import {
    BatchedMesh,
    Box3,
    BufferGeometry,
    InstancedMesh,
    Mesh,
    Ray,
    SkinnedMesh,
    Sphere,
    Vector3,
    type BufferAttribute,
    type InterleavedBufferAttribute,
    type Intersection,
    type Object3D,
    type Raycaster
} from 'three';
import {INTERSECTED, MeshBVH, NOT_INTERSECTED, ObjectBVH, SkinnedMeshBVH} from 'three-mesh-bvh';

/** The only place the site wires three-mesh-bvh in. Every `Mesh` raycast (including the per-instance
 *  raycasts of an InstancedMesh, which go through `Mesh.prototype.raycast`) tests a bounding volume
 *  hierarchy instead of every triangle. The tree is built the first time a ray reaches a geometry's
 *  bounding sphere, so opening a scene builds nothing and only geometry that is actually aimed at
 *  pays for it. A geometry whose positions, index or draw range change after its tree was built is
 *  treated as dynamic from then on and keeps three's own per-triangle test, so a tree is never stale.
 *  A plain mesh with morph targets is left to three, since its positions are not static; skinned
 *  meshes (morph weights included) have their own trees below. `raycaster.firstHitOnly` (declared by three-mesh-bvh) returns only
 *  the nearest hit of each mesh; callers set it where only the first hit along the ray matters.
 *
 *  An InstancedMesh whose copies are spread over a whole level has a bounding sphere nearly every ray
 *  enters, and three then tests every copy. Its copies get a tree of their own, in the mesh's frame,
 *  so moving the mesh keeps it valid; moving copies (a new instance matrix version) refits it and a
 *  new copy count or geometry rebuilds it. */

/** Below this many triangles three's own loop is as fast as a tree walk. */
const MIN_TRIANGLES = 64;
type Indexed = {
    tree: MeshBVH;
    position: BufferAttribute | InterleavedBufferAttribute;
    positionVersion: number;
    index: BufferAttribute | null;
    indexVersion: number;
    start: number;
    count: number;
};
const trees = new WeakMap<BufferGeometry, Indexed>(),
    dynamic = new WeakSet<BufferGeometry>();
const threeRaycast = Mesh.prototype.raycast;
const sphere = new Sphere(),
    ray = new Ray(),
    entry = new Vector3(),
    aim = new Ray();

const versionOf = (attribute: BufferAttribute | InterleavedBufferAttribute) =>
    (attribute as InterleavedBufferAttribute).isInterleavedBufferAttribute
        ? (attribute as InterleavedBufferAttribute).data.version
        : (attribute as BufferAttribute).version;
function current(geometry: BufferGeometry, indexed: Indexed): boolean {
    const position = geometry.getAttribute('position'),
        index = geometry.index;
    return (
        indexed.position === position &&
        indexed.positionVersion === versionOf(position) &&
        indexed.index === index &&
        indexed.indexVersion === (index?.version ?? 0) &&
        indexed.start === geometry.drawRange.start &&
        indexed.count === geometry.drawRange.count
    );
}
function treeFor(geometry: BufferGeometry): MeshBVH | null {
    if (dynamic.has(geometry)) return null;
    const indexed = trees.get(geometry);
    if (indexed) {
        if (current(geometry, indexed)) return indexed.tree;
        trees.delete(geometry);
        dynamic.add(geometry);
        return null;
    }
    const position = geometry.getAttribute('position');
    if (!position || geometry.morphAttributes.position) return null;
    const triangles = (geometry.index?.count ?? position.count) / 3;
    if (triangles < MIN_TRIANGLES) return null;
    // `indirect` leaves the geometry's own index untouched: the GPU copy and every other reader keep the original order.
    const tree = new MeshBVH(geometry, {indirect: true});
    trees.set(geometry, {
        tree,
        position,
        positionVersion: versionOf(position),
        index: geometry.index,
        indexVersion: geometry.index?.version ?? 0,
        start: geometry.drawRange.start,
        count: geometry.drawRange.count
    });
    return tree;
}
function pickRaycast(this: Mesh, raycaster: Raycaster, intersects: Intersection[]): void {
    const geometry = this.geometry;
    if (this.material === undefined || !geometry.getAttribute('position')) return;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    // The same bounding-sphere rejection three does first, so a tree is only built for geometry a ray can reach.
    sphere.copy(geometry.boundingSphere!).applyMatrix4(this.matrixWorld);
    ray.copy(raycaster.ray).recast(raycaster.near);
    if (!sphere.containsPoint(ray.origin)) {
        if (ray.intersectSphere(sphere, entry) === null || ray.origin.distanceToSquared(entry) > (raycaster.far - raycaster.near) ** 2) return;
    }
    const tree = treeFor(geometry);
    if (tree) tree.raycastObject3D(this, raycaster, intersects);
    else threeRaycast.call(this, raycaster, intersects);
}
Mesh.prototype.raycast = pickRaycast;

/** Below this many copies three's own loop over them is as fast as a tree walk. */
const MIN_INSTANCES = 16;
type Copies = {tree: ObjectBVH; geometry: BufferGeometry; positionVersion: number; count: number; matrixVersion: number};
const copies = new WeakMap<InstancedMesh, Copies>();
const threeInstancedRaycast = InstancedMesh.prototype.raycast;
function copiesFor(mesh: InstancedMesh): ObjectBVH {
    const geometry = mesh.geometry,
        positionVersion = versionOf(geometry.getAttribute('position')),
        matrixVersion = mesh.instanceMatrix.version;
    const known = copies.get(mesh);
    if (known && known.geometry === geometry && known.positionVersion === positionVersion && known.count === mesh.count) {
        if (known.matrixVersion !== matrixVersion) {
            known.tree.refit();
            known.matrixVersion = matrixVersion;
        }
        return known.tree;
    }
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    // ObjectBVH takes `matrixWorld` (the frame its boxes live in) although its declared options omit it.
    const tree = new ObjectBVH([mesh], {matrixWorld: mesh.matrixWorld} as ConstructorParameters<typeof ObjectBVH>[1]);
    copies.set(mesh, {tree, geometry, positionVersion, count: mesh.count, matrixVersion});
    return tree;
}
function pickInstancedRaycast(this: InstancedMesh, raycaster: Raycaster, intersects: Intersection[]): void {
    // The tree skips hidden objects, which three's own raycast does not, and takes child meshes along,
    // which a recursive intersectObject would then hit a second time.
    if (this.count < MIN_INSTANCES || !this.visible || this.children.length || this.material === undefined || !this.geometry.getAttribute('position')) {
        threeInstancedRaycast.call(this, raycaster, intersects);
        return;
    }
    if (!this.boundingSphere) this.computeBoundingSphere();
    sphere.copy(this.boundingSphere!).applyMatrix4(this.matrixWorld);
    if (!raycaster.ray.intersectsSphere(sphere)) return;
    copiesFor(this).raycast(raycaster, intersects);
}
InstancedMesh.prototype.raycast = pickInstancedRaycast;

type Posed = {tree: SkinnedMeshBVH; geometry: BufferGeometry; pose: Float32Array};
const posed = new WeakMap<SkinnedMesh, Posed>();
const threeSkinnedRaycast = SkinnedMesh.prototype.raycast;
/** The bind matrix, every bone's world matrix and the morph weights, side by side: the pose the triangles were bounded in. */
function poseOf(mesh: SkinnedMesh, target?: Float32Array): Float32Array {
    const bones = mesh.skeleton.bones,
        morphs = mesh.morphTargetInfluences ?? [],
        length = 16 + bones.length * 16 + morphs.length;
    const pose = target?.length === length ? target : new Float32Array(length);
    pose.set(mesh.bindMatrix.elements, 0);
    bones.forEach((bone, index) => pose.set(bone.matrixWorld.elements, 16 + index * 16));
    pose.set(morphs, 16 + bones.length * 16);
    return pose;
}
const samePose = (a: Float32Array, b: Float32Array) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};
let scratchPose: Float32Array = new Float32Array(0);
/** A skinned mesh is bounded in the pose (and morph weights) it was last aimed at; a new pose refits the tree before the ray is tested. */
function posedFor(mesh: SkinnedMesh): SkinnedMeshBVH {
    const known = posed.get(mesh);
    scratchPose = poseOf(mesh, scratchPose);
    if (known && known.geometry === mesh.geometry && known.pose.length === scratchPose.length) {
        if (!samePose(scratchPose, known.pose)) {
            known.tree.refit();
            known.pose.set(scratchPose);
        }
        return known.tree;
    }
    const tree = new SkinnedMeshBVH(mesh, {indirect: true});
    posed.set(mesh, {tree, geometry: mesh.geometry, pose: scratchPose.slice()});
    return tree;
}
function pickSkinnedRaycast(this: SkinnedMesh, raycaster: Raycaster, intersects: Intersection[]): void {
    const geometry = this.geometry,
        position = geometry.getAttribute('position');
    if (this.material === undefined || !position || (geometry.index?.count ?? position.count) / 3 < MIN_TRIANGLES) {
        threeSkinnedRaycast.call(this, raycaster, intersects);
        return;
    }
    if (!this.boundingSphere) this.computeBoundingSphere();
    sphere.copy(this.boundingSphere!).applyMatrix4(this.matrixWorld);
    ray.copy(raycaster.ray).recast(raycaster.near);
    if (!sphere.containsPoint(ray.origin)) {
        if (ray.intersectSphere(sphere, entry) === null || ray.origin.distanceToSquared(entry) > (raycaster.far - raycaster.near) ** 2) return;
    }
    posedFor(this).raycastObject3D(this, raycaster, intersects);
}
SkinnedMesh.prototype.raycast = pickSkinnedRaycast;

/** Snapshot of what a list tree was bounded from; any difference refits or rebuilds it before a ray is tested. */
type Position = BufferAttribute | InterleavedBufferAttribute;
/** What a list tree was bounded from, held in flat arrays so checking it touches no object property
 *  lookups beyond each geometry's position: the objects in order, their geometry and position
 *  attribute, the arrays three writes world matrices into, and each InstancedMesh with its matrix attribute. */
type ListTree = {
    tree: ObjectBVH | null;
    objects: Object3D[];
    geometries: (BufferGeometry | undefined)[];
    positions: (Position | undefined)[];
    worlds: number[][];
    instanced: {index: number; mesh: InstancedMesh | BatchedMesh}[];
    members: Set<Object3D>;
    rest: Object3D[];
    /** 16 world matrix elements and the position version per object, then instance matrix version and copy count per InstancedMesh. */
    state: Float64Array;
    /** The tree's bounds, for rejecting the whole tree with one ray test. */
    box: Box3;
};
const instancedOf = (object: Object3D) =>
    (object as InstancedMesh).isInstancedMesh || (object as BatchedMesh).isBatchedMesh ? (object as InstancedMesh | BatchedMesh) : null;
/** Copy count and matrix version: a new count rebuilds the list tree, moved copies refit it. A BatchedMesh's matrices live in its matrix texture. */
const copyCount = (mesh: InstancedMesh | BatchedMesh) =>
    (mesh as BatchedMesh).isBatchedMesh ? (mesh as BatchedMesh).instanceCount : (mesh as InstancedMesh).count;
const copyVersion = (mesh: InstancedMesh | BatchedMesh) =>
    (mesh as BatchedMesh).isBatchedMesh
        ? (mesh as unknown as {_matricesTexture: {version: number}})._matricesTexture.version
        : (mesh as InstancedMesh).instanceMatrix.version;
/** 0: unchanged, 1: moved (refit), 2: different objects, geometry, positions or copy count (rebuild). */
function compare(tree: ListTree, objects: readonly Object3D[]): 0 | 1 | 2 {
    const {state, positions, geometries, worlds, instanced} = tree,
        known = tree.objects;
    let moved: 0 | 1 = 0;
    for (let index = 0; index < objects.length; index++) {
        const object = objects[index]!,
            geometry = geometries[index];
        if (known[index] !== object || (object as Mesh).geometry !== geometry) return 2;
        const position = positions[index],
            base = index * 17;
        if (geometry && (geometry.attributes.position !== position || (position && versionOf(position) !== state[base + 16]))) return 2;
        const elements = worlds[index]!;
        for (let at = 0; at < 16; at++)
            if (state[base + at] !== elements[at]) {
                state[base + at] = elements[at]!;
                moved = 1;
            }
    }
    const offset = objects.length * 17;
    for (let at = 0; at < instanced.length; at++) {
        const {mesh} = instanced[at]!;
        if (copyCount(mesh) !== state[offset + at * 2 + 1]) return 2;
        const version = copyVersion(mesh);
        if (version !== state[offset + at * 2]) {
            state[offset + at * 2] = version;
            moved = 1;
        }
    }
    return moved;
}
function listTree(objects: readonly Object3D[]): ListTree {
    const meshes = objects.filter(object => (object as Mesh).isMesh);
    for (const mesh of meshes) if (!(mesh as Mesh).geometry.boundingBox) (mesh as Mesh).geometry.computeBoundingBox();
    const geometries = objects.map(object => (object as Mesh).geometry),
        positions = geometries.map(geometry => geometry?.attributes.position);
    const instanced = objects.flatMap((object, index) => {
        const mesh = instancedOf(object);
        return mesh ? [{index, mesh}] : [];
    });
    const state = new Float64Array(objects.length * 17 + instanced.length * 2);
    objects.forEach((object, index) => {
        const position = positions[index];
        state.set(object.matrixWorld.elements, index * 17);
        state[index * 17 + 16] = position ? versionOf(position) : -1;
    });
    instanced.forEach(({mesh}, at) => {
        state[objects.length * 17 + at * 2] = copyVersion(mesh);
        state[objects.length * 17 + at * 2 + 1] = copyCount(mesh);
    });
    return {
        tree: meshes.length ? new ObjectBVH(meshes) : null,
        objects: [...objects],
        geometries,
        positions,
        worlds: objects.map(object => object.matrixWorld.elements),
        instanced,
        members: new Set(meshes),
        rest: objects.filter(object => !(object as Mesh).isMesh),
        state,
        box: new Box3()
    };
}
const proxy = new Mesh(),
    local: Intersection[] = [],
    boxPoint = new Vector3(),
    byDistance = (a: Intersection, b: Intersection) => a.distance - b.distance;
const range = {vertexStart: 0, vertexCount: 0, reservedVertexCount: 0, indexStart: 0, indexCount: 0, reservedIndexCount: 0, start: 0, count: 0},
    batchedProxy = new BufferGeometry();
batchedProxy.boundingBox = new Box3();
batchedProxy.boundingSphere = new Sphere();

/** A tree over one geometry's range of a BatchedMesh's shared buffer, built the first time a ray reaches a copy of it and shared by all
 *  its copies. A range shorter than MIN_TRIANGLES gets none. Any change to the buffer's positions or index drops every tree of that mesh. */
const rangeTrees = new WeakMap<
    BatchedMesh,
    {position: Position; positionVersion: number; index: BufferAttribute | null; indexVersion: number; trees: Map<number, MeshBVH | null>}
>();
function rangeTree(batched: BatchedMesh, geometryId: number): MeshBVH | null {
    const geometry = batched.geometry,
        position = geometry.getAttribute('position'),
        index = geometry.index;
    let known = rangeTrees.get(batched);
    if (
        !known ||
        known.position !== position ||
        known.positionVersion !== versionOf(position) ||
        known.index !== index ||
        known.indexVersion !== (index?.version ?? 0)
    ) {
        known = {position, positionVersion: versionOf(position), index, indexVersion: index?.version ?? 0, trees: new Map()};
        rangeTrees.set(batched, known);
    }
    let tree = known.trees.get(geometryId);
    if (tree === undefined) {
        // `indirect` leaves the shared index untouched: the GPU copy and every other copy keep their order.
        tree = range.count / 3 < MIN_TRIANGLES ? null : new MeshBVH(geometry, {indirect: true, range: {start: range.start, count: range.count}});
        known.trees.set(geometryId, tree);
    }
    return tree;
}

/** A raycast over a long list of objects (a whole level) tests trees over them, each InstancedMesh or
 *  BatchedMesh copy a leaf, instead of every object's bounding sphere in turn. The result is what
 *  `raycaster.intersectObjects(objects,false)` returns, nearest first; `accept` leaves objects out the
 *  way filtering the list would. Each call compares the list, the objects' world and instance matrices
 *  and their geometry with what each tree was built from: moved objects refit it, anything else
 *  rebuilds it, so it is never stale. Sprites, lines and points keep three's own test.
 *
 *  Objects with many copies (a level's batches hold hundreds of thousands in all) each keep a tree of
 *  their own, so a batch that gains copies rebuilds only itself, and `prepare` can build them one
 *  after another in the background instead of the first ray paying for all of them at once. */

/** An object with at least this many copies gets its own tree. */
const HEAVY_COPIES = 256;
export function createObjectPick() {
    let current: ListTree | null = null;
    const heavyTrees = new WeakMap<Object3D, ListTree>();
    const isHeavy = (object: Object3D) => {
        const mesh = instancedOf(object);
        return mesh !== null && copyCount(mesh) >= HEAVY_COPIES;
    };
    function refreshed(known: ListTree | undefined, objects: readonly Object3D[]): ListTree {
        if (known && known.objects.length === objects.length) {
            const change = compare(known, objects);
            if (change === 1) {
                known.tree?.refit();
                known.tree?.getBoundingBox(known.box);
            }
            if (change !== 2) return known;
        }
        const built = listTree(objects);
        built.tree?.getBoundingBox(built.box);
        return built;
    }
    function treeFor(objects: readonly Object3D[]): ListTree {
        return (current = refreshed(current ?? undefined, objects));
    }
    function heavyTreeFor(object: Object3D): ListTree {
        const tree = refreshed(heavyTrees.get(object), [object]);
        heavyTrees.set(object, tree);
        return tree;
    }
    /** One visible BatchedMesh copy: its geometry's range of the shared buffer at that copy's matrix. A range of at least MIN_TRIANGLES
     *  triangles is tested through a tree over that range, shared by every copy of the geometry; a short one by three's own loop, bounded
     *  by that geometry as BatchedMesh.raycast does. Hits carry `batchId`. */
    function pickBatched(batched: BatchedMesh, instanceId: number, raycaster: Raycaster, intersects: Intersection[]) {
        if (!batched.getVisibleAt(instanceId)) return;
        const source = batched.geometry,
            geometryId = batched.getGeometryIdAt(instanceId);
        batched.getGeometryRangeAt(geometryId, range);
        proxy.material = batched.material;
        batched.getMatrixAt(instanceId, proxy.matrixWorld);
        proxy.matrixWorld.premultiply(batched.matrixWorld);
        local.length = 0;
        const tree = rangeTree(batched, geometryId);
        if (tree) {
            proxy.geometry = source;
            tree.raycastObject3D(proxy, raycaster, local);
        } else {
            batchedProxy.index = source.index;
            batchedProxy.attributes = source.attributes;
            batchedProxy.setDrawRange(range.start, range.count);
            batched.getBoundingBoxAt(geometryId, batchedProxy.boundingBox!);
            batched.getBoundingSphereAt(geometryId, batchedProxy.boundingSphere!);
            proxy.geometry = batchedProxy;
            threeRaycast.call(proxy, raycaster, local);
            batchedProxy.index = null;
            batchedProxy.attributes = {};
        }
        for (const hit of local) {
            (hit as Intersection & {batchId?: number}).batchId = instanceId;
            hit.object = batched;
            intersects.push(hit);
        }
    }
    function castTree(list: ListTree, raycaster: Raycaster, accept: (object: Object3D) => boolean, intersects: Intersection[]) {
        const {tree, members} = list,
            reach = raycaster.far - raycaster.near,
            origin = aim.copy(raycaster.ray).recast(raycaster.near).origin;
        tree?.shapecast({
            intersectsBounds: box => {
                if (box.containsPoint(origin)) return INTERSECTED;
                return aim.intersectBox(box, boxPoint) && origin.distanceTo(boxPoint) <= reach ? INTERSECTED : NOT_INTERSECTED;
            },
            intersectsObject: (object, instanceId) => {
                // The tree also holds child meshes of listed objects; only listed ones are picked.
                if (!members.has(object) || !object.layers.test(raycaster.layers) || !accept(object)) return;
                if ((object as BatchedMesh).isBatchedMesh) {
                    pickBatched(object as BatchedMesh, instanceId, raycaster, intersects);
                    return;
                }
                if (!(object as InstancedMesh).isInstancedMesh) {
                    object.raycast(raycaster, intersects);
                    return;
                }
                const instanced = object as InstancedMesh;
                proxy.geometry = instanced.geometry;
                proxy.material = instanced.material;
                instanced.getMatrixAt(instanceId, proxy.matrixWorld);
                proxy.matrixWorld.premultiply(instanced.matrixWorld);
                local.length = 0;
                proxy.raycast(raycaster, local);
                for (const hit of local) {
                    hit.instanceId = instanceId;
                    hit.object = instanced;
                    intersects.push(hit);
                }
            }
        });
    }
    const pickObjects = function pickObjects(
        raycaster: Raycaster,
        objects: readonly Object3D[],
        accept: (object: Object3D) => boolean = () => true
    ): Intersection[] {
        const intersects: Intersection[] = [];
        if (objects.length) {
            const light: Object3D[] = [],
                heavy: Object3D[] = [];
            for (const object of objects) (isHeavy(object) ? heavy : light).push(object);
            const lightTree = treeFor(light);
            castTree(lightTree, raycaster, accept, intersects);
            for (const object of heavy) {
                if (!object.visible || !object.layers.test(raycaster.layers) || !accept(object)) continue;
                const list = heavyTreeFor(object);
                // One ray test rejects a batch the ray misses; the shapecast then runs only in the batches it enters.
                aim.copy(raycaster.ray).recast(raycaster.near);
                if (!aim.intersectsBox(list.box)) continue;
                castTree(list, raycaster, accept, intersects);
            }
            for (const object of lightTree.rest) if (object.layers.test(raycaster.layers) && accept(object)) object.raycast(raycaster, intersects);
        }
        return intersects.sort(byDistance);
    };
    /** Builds the trees of the batches in `objects` one at a time, giving the thread back when the budget is spent, so the first ray of a level finds them built. */
    async function prepare(objects: readonly Object3D[], budget: {exhausted(): boolean; yield(): Promise<void>}): Promise<void> {
        for (const object of objects)
            if (isHeavy(object)) {
                heavyTreeFor(object);
                if (budget.exhausted()) await budget.yield();
            }
    }
    return Object.assign(pickObjects, {prepare});
}
