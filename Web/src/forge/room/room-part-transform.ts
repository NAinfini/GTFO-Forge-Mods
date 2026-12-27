import {composeMatrix, matrixDeterminant, multiplyMatrices, type Matrix16} from '../affine-matrix.ts';
import type {ResourceTransform} from '../resource-contracts.ts';

// 房间零件的矩阵换算：文档坐标是 Unity 左手系米，预览与发布帧是 X 镜像的右手系（`roomTransformToGltf` 只管 TRS，这里是矩阵版的同一条镜像）。
// 镜像和导出到模型工坊共用这里，不各写一份。

/** 文档帧里一个零件节点的矩阵（父链已乘好的世界位姿由调用方传入）。 */
export const roomLocalMatrix = (local: ResourceTransform): Matrix16 =>
    composeMatrix(local.position as [number, number, number], local.rotation as [number, number, number, number], local.scale as [number, number, number]);

/** 预览/发布帧的矩阵 → 文档帧：两边只差 X 轴镜像，S·M·S，只有「行或列恰为 X」的元素取反。 */
export function gltfMatrixToRoom(matrix: readonly number[]): Matrix16 {
    return matrix.map((value, index) => (((index & 3) === 0) !== (index >> 2 === 0) && value !== 0 ? -value : value));
}

/** 把一个仿射矩阵拆回位置、旋转、缩放；有镜像（行列式为负）时负号放在 X 缩放上。含剪切的矩阵拆不回 TRS，返回 null。 */
export function decomposeRoomMatrix(matrix: readonly number[]): ResourceTransform | null {
    const length = (x: number, y: number, z: number) => Math.hypot(x, y, z);
    const sx = length(matrix[0]!, matrix[1]!, matrix[2]!) * (matrixDeterminant(matrix) < 0 ? -1 : 1),
        sy = length(matrix[4]!, matrix[5]!, matrix[6]!),
        sz = length(matrix[8]!, matrix[9]!, matrix[10]!);
    if (!sx || !sy || !sz) return null;
    const m11 = matrix[0]! / sx,
        m21 = matrix[1]! / sx,
        m31 = matrix[2]! / sx,
        m12 = matrix[4]! / sy,
        m22 = matrix[5]! / sy,
        m32 = matrix[6]! / sy,
        m13 = matrix[8]! / sz,
        m23 = matrix[9]! / sz,
        m33 = matrix[10]! / sz;
    const trace = m11 + m22 + m33;
    let rotation: [number, number, number, number];
    if (trace > 0) {
        const s = 0.5 / Math.sqrt(trace + 1);
        rotation = [(m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s];
    } else if (m11 > m22 && m11 > m33) {
        const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
        rotation = [0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s];
    } else if (m22 > m33) {
        const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
        rotation = [(m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s];
    } else {
        const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
        rotation = [(m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s];
    }
    const result: ResourceTransform = {position: [matrix[12]!, matrix[13]!, matrix[14]!], rotation, scale: [sx, sy, sz]};
    const restored = roomLocalMatrix(result);
    return matrix.every((value, index) => Math.abs(value - restored[index]!) <= 1e-5 * Math.max(1, Math.abs(value))) ? result : null;
}

/** 3x3 列主序矩阵的余子式矩阵（同一布局）；除以行列式即逆的转置。 */
function cofactors3(m: readonly number[]): number[] {
    return m.map((_, k) => {
        const c = Math.floor(k / 3),
            r = k % 3,
            rest = (i: number) => [0, 1, 2].filter(x => x !== i),
            [c1, c2] = rest(c),
            [r1, r2] = rest(r);
        return ((c + r) % 2 ? -1 : 1) * (m[c1! * 3 + r1!]! * m[c2! * 3 + r2!]! - m[c2! * 3 + r1!]! * m[c1! * 3 + r2!]!);
    });
}

/**
 * 含剪切的矩阵取最近的「旋转 + 各轴缩放」：线性部分做极分解求最近旋转，再按轴取缩放，平移不变。`corners` 是同一帧里零件的几何角点（用矩阵的逆还原到零件自身帧），
 * 返回近似结果与角点上的最大偏差（米）；矩阵退化时返回 null。
 */
export function nearestRoomTransform(
    matrix: readonly number[],
    corners: readonly (readonly [number, number, number])[]
): {transform: ResourceTransform; deviation: number} | null {
    const flip = matrixDeterminant(matrix) < 0,
        linear = [0, 1, 2, 4, 5, 6, 8, 9, 10].map(index => matrix[index]!).map((value, k) => (flip && k < 3 ? -value : value));
    let rotation = linear;
    for (let step = 0; step < 30; step++) {
        const cof = cofactors3(rotation),
            det = rotation[0]! * cof[0]! + rotation[3]! * cof[3]! + rotation[6]! * cof[6]!;
        if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
        rotation = rotation.map((value, k) => (value + cof[k]! / det) / 2);
    }
    const scale = [0, 1, 2].map(
        axis => rotation[axis * 3]! * linear[axis * 3]! + rotation[axis * 3 + 1]! * linear[axis * 3 + 1]! + rotation[axis * 3 + 2]! * linear[axis * 3 + 2]!
    );
    if (!scale.every(value => value > 1e-9)) return null;
    const approx = [
        ...rotation.slice(0, 3).map(v => v * scale[0]! * (flip ? -1 : 1)),
        ...rotation.slice(3, 6).map(v => v * scale[1]!),
        ...rotation.slice(6, 9).map(v => v * scale[2]!)
    ];
    const transform = decomposeRoomMatrix([
        approx[0]!,
        approx[1]!,
        approx[2]!,
        0,
        approx[3]!,
        approx[4]!,
        approx[5]!,
        0,
        approx[6]!,
        approx[7]!,
        approx[8]!,
        0,
        matrix[12]!,
        matrix[13]!,
        matrix[14]!,
        1
    ]);
    if (!transform) return null;
    const cof = cofactors3([0, 1, 2, 4, 5, 6, 8, 9, 10].map(index => matrix[index]!)),
        det = matrix[0]! * cof[0]! + matrix[4]! * cof[3]! + matrix[8]! * cof[6]!;
    let deviation = 0;
    for (const corner of corners) {
        const d = [corner[0] - matrix[12]!, corner[1] - matrix[13]!, corner[2] - matrix[14]!],
            local = [0, 1, 2].map(i => (cof[i * 3]! * d[0]! + cof[i * 3 + 1]! * d[1]! + cof[i * 3 + 2]! * d[2]!) / det);
        const moved = [0, 1, 2].map(row => approx[row]! * local[0]! + approx[3 + row]! * local[1]! + approx[6 + row]! * local[2]!);
        deviation = Math.max(deviation, Math.hypot(moved[0]! - d[0]!, moved[1]! - d[1]!, moved[2]! - d[2]!));
    }
    return {transform, deviation};
}

/** 关于过 `center` 的垂直平面的镜像矩阵（`x` 左右、`z` 前后），文档帧。 */
export function roomMirrorMatrix(axis: 'x' | 'z', center: number): Matrix16 {
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const at = axis === 'x' ? 0 : 10;
    m[at] = -1;
    m[axis === 'x' ? 12 : 14] = 2 * center;
    return m;
}

/** 一个根零件的本地变换镜像后的结果；拆不回 TRS 时返回 null。零件的几何残差留在它的子节点上，所以只镜像节点本身。 */
export function mirrorRoomLocal(local: ResourceTransform, axis: 'x' | 'z', center: number): ResourceTransform | null {
    return decomposeRoomMatrix(multiplyMatrices(roomMirrorMatrix(axis, center), roomLocalMatrix(local)));
}

/** Structural equality where numbers within 1e-4 are equal (a mirror round trip through a quaternion leaves about 1e-5) and a rotation quaternion equals its negation: a part moved away and back (or mirrored twice) is unchanged again. */
const isQuaternion = (value: unknown): value is number[] => Array.isArray(value) && value.length === 4 && value.every(item => typeof item === 'number');
export function sameRoomValue(left: unknown, right: unknown): boolean {
    if (typeof left === 'number' && typeof right === 'number') return Math.abs(left - right) <= 1e-4;
    if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return left === right;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    const a = left as Record<string, unknown>,
        b = right as Record<string, unknown>,
        keys = Object.keys(a);
    return (
        keys.length === Object.keys(b).length &&
        keys.every(
            key =>
                Object.hasOwn(b, key) &&
                (sameRoomValue(a[key], b[key]) ||
                    (key === 'rotation' &&
                        isQuaternion(a[key]) &&
                        isQuaternion(b[key]) &&
                        sameRoomValue(
                            a[key],
                            b[key].map(value => -value)
                        )))
        )
    );
}
