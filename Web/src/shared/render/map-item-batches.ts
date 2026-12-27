import * as THREE from 'three';
import {cloneMaterialWithShader} from './material-clone.ts';

/** 一处摆放：`matrix` 是这件零件在房间坐标里的变换（含模型自带的几何变换）；`oneSided` 是游戏只画正面的零件。 */
export interface BatchPlacement<E> {
    entity: E;
    matrix: THREE.Matrix4;
    oneSided?: boolean;
}

/** How a part the game draws from its front only is shown, in the room workshop and the map view alike: its batch draws front faces solid
 *  and back faces faint from the same instances, and the back faces are never picked, so the author sees which side the game leaves
 *  invisible and can still pick what stands behind it. The front and back copies of each source material belong to this look; `dispose()`
 *  frees them. */
export class OneSidedLook {
    private pairs = new Map<THREE.Material, {front: THREE.Material; back: THREE.Material}>();
    private pair(material: THREE.Material) {
        let pair = this.pairs.get(material);
        if (!pair) {
            const front = cloneMaterialWithShader(material),
                back = cloneMaterialWithShader(material);
            front.side = THREE.FrontSide;
            back.side = THREE.BackSide;
            back.transparent = true;
            back.opacity = 0.22;
            back.depthWrite = false;
            pair = {front, back};
            this.pairs.set(material, pair);
        }
        return pair;
    }
    private pick(material: THREE.Material | THREE.Material[], side: 'front' | 'back') {
        return Array.isArray(material) ? material.map(value => this.pair(value)[side]) : this.pair(material)[side];
    }
    /** The front-only materials a one-sided batch is built with, from its source materials. */
    front(material: THREE.Material | THREE.Material[]): THREE.Material | THREE.Material[] {
        return this.pick(material, 'front');
    }
    /** Adds the faint back faces to a one-sided batch, sharing its instance matrices and colours; a caller that changes `mesh.count` later
     *  sets the returned mesh's count too. */
    attachBack(mesh: THREE.InstancedMesh, source: THREE.Material | THREE.Material[]): THREE.InstancedMesh {
        const back = new THREE.InstancedMesh(mesh.geometry, this.pick(source, 'back'), mesh.instanceMatrix.count);
        back.instanceMatrix = mesh.instanceMatrix;
        back.instanceColor = mesh.instanceColor;
        back.count = mesh.count;
        back.matrixAutoUpdate = false;
        back.frustumCulled = false;
        back.renderOrder = 1;
        back.raycast = () => {};
        mesh.add(back);
        return back;
    }
    dispose(): void {
        for (const pair of this.pairs.values()) {
            pair.front.dispose();
            pair.back.dispose();
        }
        this.pairs.clear();
    }
}

const reflection = new THREE.Matrix4().makeScale(-1, 1, 1);

/** 房间在关卡里的落点：位置是发布帧里的格中心加足迹中心偏移，朝向是网格转向的镜像（按 -rotation 度绕 y 轴）。 */
export function applyRoomPlacement(object: THREE.Object3D, placement: {position: readonly number[]; rotation: number}): void {
    object.position.fromArray(placement.position);
    object.rotation.y = -THREE.MathUtils.degToRad(placement.rotation);
}

/** 只有静态网格能合批：蒙皮、线、点、变形目标和已经实例化的网格保留各自的克隆。 */
export function canBatchTemplate(template: THREE.Object3D): boolean {
    let mesh = false,
        unsupported = false;
    template.traverse(object => {
        if (object instanceof THREE.SkinnedMesh || object instanceof THREE.InstancedMesh || object instanceof THREE.Line || object instanceof THREE.Points)
            unsupported = true;
        else if (object instanceof THREE.Mesh) {
            mesh = true;
            if (object.morphTargetInfluences?.length) unsupported = true;
        }
    });
    return mesh && !unsupported;
}

/** 命中合批网格时，命中的是哪一处摆放；普通网格返回 undefined。 */
export function batchHitEntity<E>(hit: THREE.Intersection): E | undefined {
    const entities = hit.object.userData.mapBatchEntities as E[] | undefined;
    return entities && hit.instanceId !== undefined ? entities[hit.instanceId] : undefined;
}
/** 命中点所在几何的世界矩阵：合批网格要再乘上那一处摆放的实例矩阵，面法线才落在世界里。 */
export function hitWorldMatrix(hit: THREE.Intersection, target = new THREE.Matrix4()): THREE.Matrix4 {
    target.copy(hit.object.matrixWorld);
    if (hit.instanceId !== undefined && hit.object instanceof THREE.InstancedMesh) {
        const instance = new THREE.Matrix4();
        hit.object.getMatrixAt(hit.instanceId, instance);
        target.multiply(instance);
    }
    return target;
}

/**
 * 把同一个模型在一间房里的全部摆放合成 GPU 实例：模型里每个网格一批，一次绘制画完这间房里它的所有摆放。
 * 镜像摆放（行列式为负）单独成批，几何沿 x 翻转并反转绕序，否则背面剔除会把它们画反。
 * 翻转出来的几何归这里所有，`clear()` 释放；原模型的几何与材质仍归模型缓存。
 */
export class MapItemBatcher {
    private reflected = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    private sided = new OneSidedLook();

    build<E>(template: THREE.Object3D, placements: readonly BatchPlacement<E>[]): THREE.InstancedMesh[] {
        template.updateMatrixWorld(true);
        const batches: THREE.InstancedMesh[] = [],
            world = new THREE.Matrix4();
        template.traverse(object => {
            if (!(object instanceof THREE.Mesh) || !visible(object)) return;
            for (const oneSided of [false, true]) {
                const normal: [BatchPlacement<E>, THREE.Matrix4][] = [],
                    mirrored: [BatchPlacement<E>, THREE.Matrix4][] = [];
                for (const placement of placements) {
                    if (!!placement.oneSided !== oneSided) continue;
                    world.multiplyMatrices(placement.matrix, object.matrixWorld);
                    if (world.determinant() < 0) mirrored.push([placement, world.clone().multiply(reflection)]);
                    else normal.push([placement, world.clone()]);
                }
                for (const [entries, mirror] of [
                    [normal, false],
                    [mirrored, true]
                ] as const) {
                    if (!entries.length) continue;
                    const geometry = mirror ? this.reflect(object.geometry) : object.geometry,
                        mesh = new THREE.InstancedMesh(geometry, oneSided ? this.sided.front(object.material) : object.material, entries.length);
                    entries.forEach(([, matrix], index) => mesh.setMatrixAt(index, matrix));
                    mesh.instanceMatrix.needsUpdate = true;
                    mesh.computeBoundingBox();
                    mesh.computeBoundingSphere();
                    mesh.name = object.name;
                    mesh.userData.mapBatchEntities = entries.map(([placement]) => placement.entity);
                    if (oneSided) this.sided.attachBack(mesh, object.material);
                    batches.push(mesh);
                }
            }
        });
        return batches;
    }
    clear(): void {
        for (const geometry of this.reflected.values()) geometry.dispose();
        this.reflected.clear();
        this.sided.dispose();
    }
    private reflect(source: THREE.BufferGeometry): THREE.BufferGeometry {
        let geometry = this.reflected.get(source);
        if (geometry) return geometry;
        geometry = reflectGeometry(source);
        this.reflected.set(source, geometry);
        return geometry;
    }
}

/** 沿 x 翻转的几何副本（切线 w 取反、形变的位置与法线跟着翻、绕序反转），配合带镜像的实例矩阵用；副本归调用方释放。 */
export function reflectGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
    const geometry = source.clone().scale(-1, 1, 1);
    const tangent = geometry.getAttribute('tangent');
    if (tangent) for (let index = 0; index < tangent.count; index++) tangent.setW(index, -tangent.getW(index));
    for (const name of ['position', 'normal'] as const)
        for (const attribute of geometry.morphAttributes[name] ?? [])
            for (let index = 0; index < attribute.count; index++) attribute.setX(index, -attribute.getX(index));
    if (geometry.morphAttributes.position?.length) {
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
    }
    if (!geometry.index) geometry.setIndex(Array.from({length: geometry.getAttribute('position').count}, (_, index) => index));
    const index = geometry.getIndex()!;
    for (let offset = 0; offset < index.count; offset += 3) {
        const first = index.getX(offset);
        index.setX(offset, index.getX(offset + 2));
        index.setX(offset + 2, first);
    }
    index.needsUpdate = true;
    return geometry;
}

/** 进房探测用：把合批网格里够得着 `reach` 的那些摆放拆成临时网格（共用几何与材质、世界矩阵已算好），
 *  射线只测它们，而不是把整批的每个实例都测一遍。 */
export function batchProbeMeshes(mesh: THREE.InstancedMesh, reach: THREE.Sphere): THREE.Mesh[] {
    const geometry = mesh.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const probes: THREE.Mesh[] = [],
        instance = new THREE.Matrix4(),
        sphere = new THREE.Sphere();
    for (let index = 0; index < mesh.count; index++) {
        mesh.getMatrixAt(index, instance);
        instance.premultiply(mesh.matrixWorld);
        if (!sphere.copy(geometry.boundingSphere!).applyMatrix4(instance).intersectsSphere(reach)) continue;
        const probe = new THREE.Mesh(geometry, mesh.material);
        probe.matrixAutoUpdate = false;
        probe.matrixWorldAutoUpdate = false;
        probe.matrixWorld.copy(instance);
        probes.push(probe);
    }
    return probes;
}

function visible(node: THREE.Object3D): boolean {
    for (let cursor: THREE.Object3D | null = node; cursor; cursor = cursor.parent) if (!cursor.visible) return false;
    return true;
}
