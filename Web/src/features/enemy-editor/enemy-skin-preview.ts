import type {Matrix4, Object3D, SkinnedMesh} from 'three';
import type {EnemySkinBonePair} from '../../forge/enemy/enemy-skin-mapping.ts';
import {resolveRigidPreviewPath} from '../../shared/render/model-attachment/model-attachment-preview.ts';
import {nativeHierarchyIdentity} from '../../shared/render/model-attachment/model-hierarchy.ts';

// 预览里的随骨骼变形：额外部件的蒙皮网格改用这只敌人自己的骨骼，和游戏里 ForgeVisual 的改绑是同一件事。
// 骨骼对应只读导出用的那一份映射（enemy-skin-mapping.ts）；部件自己的逆绑定矩阵保留——映射只在两套骨架的绑定姿态
// 逐骨一致时才存在——绑定矩阵换成「部件在目标模型根下的静止位置」，所以静止时和刚性挂点放在同一处，动起来跟着骨骼走。

type Three = typeof import('three');
export interface DeformedPreviewPart {
    part: Object3D;
    target: Object3D;
    meshes: {mesh: SkinnedMesh; bind: Matrix4}[];
}

const isSkinned = (node: Object3D): node is SkinnedMesh => (node as SkinnedMesh).isSkinnedMesh === true;

/**
 * 把 `part` 下的蒙皮网格改绑到 `targets` 里能找到全部目标骨骼的那一个模型上。找不到目标骨骼、部件骨骼不在映射里时
 * 返回原因（不改任何东西），调用方明说预览不能变形，不悄悄按刚性显示成变形。
 */
export function deformPreviewPart(
    three: Three,
    part: Object3D,
    targets: readonly Object3D[],
    pairs: readonly EnemySkinBonePair[]
): DeformedPreviewPart | 'target-bone-missing' | 'source-bone-unmapped' {
    const target = targets.find(root => pairs.every(pair => resolveRigidPreviewPath(root, pair.target.path, pair.target.indices)));
    if (!target) return 'target-bone-missing';
    const bySource = new Map(pairs.map(pair => [pair.source.path.join('/'), resolveRigidPreviewPath(target, pair.target.path, pair.target.indices)!]));
    const meshes: SkinnedMesh[] = [];
    part.traverse(node => {
        if (isSkinned(node)) meshes.push(node);
    });
    const rebound: {mesh: SkinnedMesh; bones: Object3D[]}[] = [];
    for (const mesh of meshes) {
        const bones = mesh.skeleton.bones.map(bone => {
            const identity = nativeHierarchyIdentity(bone);
            return identity ? bySource.get(identity.path) : undefined;
        });
        if (bones.some(bone => !bone)) return 'source-bone-unmapped';
        rebound.push({mesh, bones: bones as Object3D[]});
    }
    const row: DeformedPreviewPart = {part, target, meshes: []};
    for (const {mesh, bones} of rebound) {
        const bind = mesh.bindMatrix.clone();
        mesh.bind(
            new three.Skeleton(
                bones as import('three').Bone[],
                mesh.skeleton.boneInverses.map(inverse => inverse.clone())
            ),
            bind.clone()
        );
        mesh.frustumCulled = false;
        row.meshes.push({mesh, bind});
    }
    placeDeformedPreviewPart(row);
    return row;
}

/** 部件挂点（拖动中也一样）改了以后重算绑定矩阵：部件根在目标模型根下的位置乘上原来的绑定矩阵。 */
export function placeDeformedPreviewPart(row: DeformedPreviewPart) {
    row.part.updateWorldMatrix(true, false);
    row.target.updateWorldMatrix(true, false);
    const place = row.target.matrixWorld.clone().invert().multiply(row.part.matrixWorld);
    for (const {mesh, bind} of row.meshes) mesh.bindMatrix.copy(place).multiply(bind);
}
