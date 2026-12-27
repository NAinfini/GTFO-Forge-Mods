import * as THREE from 'three';

/** 房间库里一个模板展开后的固定结构：每个条目一个 4x4（模板内，已含模板中心平移与条目自带的几何变换）。
 *  攻略 3D 与攻略生成器共用这一份展开，覆盖判定和实际绘制不会各算各的。 */
export class ExpandedRoom {
    constructor(
        readonly assets: string[],
        readonly matrices: Float64Array
    ) {}
}

const finiteVector = (value: unknown, length: number) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

/** 条目矩阵 = T(-中心x, 0, 中心z) · T(位置) · R(XYZ 欧拉) · S · 条目自带的几何变换。 */
export function expandRoomItems(items: readonly unknown[], center: readonly number[]): ExpandedRoom {
    const assets: string[] = [],
        matrices = new Float64Array(items.length * 16);
    const position = new THREE.Vector3(),
        quaternion = new THREE.Quaternion(),
        euler = new THREE.Euler(),
        scale = new THREE.Vector3(),
        local = new THREE.Matrix4(),
        geometry = new THREE.Matrix4();
    items.forEach((value, at) => {
        const item = value as {assetId?: unknown; position?: unknown; rotation?: unknown; scale?: unknown; geometryTransform?: unknown};
        if (
            typeof item?.assetId !== 'string' ||
            !finiteVector(item.position, 3) ||
            !finiteVector(item.rotation, 3) ||
            !finiteVector(item.scale, 3) ||
            (item.geometryTransform !== undefined && !finiteVector(item.geometryTransform, 16))
        )
            throw Error('Guide room item is malformed');
        const [x, y, z] = item.position as number[],
            [rx, ry, rz] = item.rotation as number[];
        position.set(x! - center[0]!, y!, z! + center[1]!);
        quaternion.setFromEuler(euler.set(rx!, ry!, rz!, 'XYZ'));
        local.compose(position, quaternion, scale.fromArray(item.scale as number[]));
        if (item.geometryTransform) local.multiply(geometry.fromArray(item.geometryTransform as number[]));
        local.toArray(matrices, at * 16);
        assets.push(item.assetId);
    });
    return new ExpandedRoom(assets, matrices);
}
