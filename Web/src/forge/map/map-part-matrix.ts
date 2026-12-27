import * as THREE from 'three';

const axis = (value: readonly number[] | undefined, index: number, fallback: number) =>
    Number.isFinite(Number(value?.[index])) ? Number(value![index]) : fallback;
const partEuler = new THREE.Euler(),
    partRotation = new THREE.Quaternion(),
    partPosition = new THREE.Vector3(),
    partScale = new THREE.Vector3(),
    partGeometry = new THREE.Matrix4();
/** 一件零件在房间坐标里的变换：位置、XYZ 欧拉角、缩放，再乘上模型自带的几何变换。地图工坊视口、攻略 3D、V1 关卡检查与房间地面读取共用。 */
export function mapPartMatrix(
    part: {position?: readonly number[]; rotation?: readonly number[]; scale?: readonly number[]; geometryTransform?: readonly number[]},
    target = new THREE.Matrix4()
): THREE.Matrix4 {
    partEuler.set(axis(part.rotation, 0, 0), axis(part.rotation, 1, 0), axis(part.rotation, 2, 0), 'XYZ');
    target.compose(
        partPosition.set(axis(part.position, 0, 0), axis(part.position, 1, 0), axis(part.position, 2, 0)),
        partRotation.setFromEuler(partEuler),
        partScale.set(axis(part.scale, 0, 1), axis(part.scale, 1, 1), axis(part.scale, 2, 1))
    );
    if (part.geometryTransform) target.multiply(partGeometry.fromArray(part.geometryTransform));
    return target;
}
