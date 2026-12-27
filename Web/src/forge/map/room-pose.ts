import {Euler, Matrix4, Quaternion} from 'three';
import {eulerQuaternion} from '../affine-matrix.ts';
import {unityEulerDegrees, unityQuaternion} from '../rotation.ts';
/** 游戏坐标（预制体根 Unity 局部，米；朝向是 Unity 的度数）与视图帧的换算，只给 three.js 显示用。
 *  工程、导出包与脚本存的都是游戏坐标；视图帧（以房间中心 c 为原点、X 镜像的右手系，glTF 房间模型的那一帧）
 *  只活在视图里：画之前经这里换过去，拖动、选点的结果经这里换回来。位置、朝向与矩阵共用房间中心和 X 镜像规则。 */
export type RoomPoseVector = [number, number, number];
/** 原生房间足迹：`layout.footprint` 原样（尺寸与中心都是米）。 */
interface NativeRoomFootprint {
    size: readonly [number, number];
    center: readonly [number, number];
}
/** 原生房间锚点里换算要读的那几个字段（`layout.anchors` 的结构子集）。 */
interface NativeRoomAnchor {
    active: boolean;
    classes: readonly {class: string}[];
    nativeMatrix: readonly number[];
}
/** 连接口类别：`LG_Plug` 是原生外部接口合同，`AIG_PlugSocket` 是生成器写下的同一种接口。 */
export const nativeRoomConnectorClasses: readonly string[] = ['LG_Plug', 'AIG_PlugSocket'];
/** 取反并归一 `-0`：`-0` 与 `0` 数值相同，却过不了 JSON 往返（`JSON.stringify(-0)` 是 `0`），会让同一份数据在
 *  内存里与存盘后逐字段不相等。换算里出现的 `-0` 都来自取反，所以只在这里归零（房间投影那边同一条规矩）。 */
const mirrored = (value: number): number => (value === 0 ? 0 : -value);

/** 房间在预制体根局部坐标系里的中心（米，y 恒为 0）。1×1 的单接口房间按接口方向偏 ±16，其余用足迹中心。 */
export function nativeRoomCenter(footprint: NativeRoomFootprint, anchors: readonly NativeRoomAnchor[]): RoomPoseVector {
    const [width, depth] = footprint.size,
        [x, z] = footprint.center;
    if (width === 32 && depth === 32) {
        const plugs = anchors.filter(anchor => anchor.active && anchor.classes.some(row => nativeRoomConnectorClasses.includes(row.class)));
        // 接口不止一个或不在 z 轴上时不自作主张：没有证据说明实体朝哪边铺开，就用足迹中心。
        if (plugs.length === 1) {
            const matrix = plugs[0].nativeMatrix;
            if (Math.abs(Math.abs(matrix[11]) - 32) < 0.01 && Math.abs(matrix[3]) < 0.01) return [0, 0, Math.sign(matrix[11]) * 16];
        }
    }
    return [x, 0, z];
}

/** 预制体根 Unity 局部 → 视图帧：p_view = S·(p_u − c)。与 `unityLocalMatrixToPublished` 是同一条规则。 */
export function unityLocalToPublished(position: readonly number[], center: RoomPoseVector): RoomPoseVector {
    return [center[0] - position[0]!, position[1]!, position[2]! - center[2]];
}
/** 视图帧 → 预制体根 Unity 局部：p_u = S·p_view + c。 */
export function publishedToUnityLocal(position: readonly number[], center: RoomPoseVector): RoomPoseVector {
    return [center[0] - position[0]!, position[1]!, center[2] + position[2]!];
}
/** 绕 +Y 的 yaw 换算：两个帧之间只差一个符号，镜像自反，两个方向共用这一条。 */
export function mirrorRoomYaw(yaw: number): number {
    return mirrored(yaw);
}
/** 游戏里的 yaw（Unity 度数）→ 视图帧绕 +Y 的弧度。 */
export function viewYaw(degrees: number): number {
    return mirrored((degrees * Math.PI) / 180);
}
/** 视图帧绕 +Y 的弧度 → 游戏里的 yaw（Unity 度数），-0 归零。 */
export function gameYaw(radians: number): number {
    return (mirrored(radians) * 180) / Math.PI + 0;
}
/** 游戏里的转动（Unity 欧拉角，度，先 Z 再 X 后 Y）→ 视图帧的欧拉角（弧度，XYZ）：同一个转动镜像后换写法。 */
export function viewEuler(degrees: readonly number[]): RoomPoseVector {
    const [x, y, z, w] = mirrorRoomQuaternion(unityQuaternion(degrees)),
        euler = new Euler().setFromQuaternion(new Quaternion(x, y, z, w), 'XYZ');
    return [euler.x + 0, euler.y + 0, euler.z + 0];
}
/** 视图帧的欧拉角（弧度，XYZ）→ 游戏里的 Unity 欧拉角（度，取到万分之一度）。 */
export function gameEuler(radians: readonly number[]): RoomPoseVector {
    return unityEulerDegrees(mirrorRoomQuaternion(eulerQuaternion(radians)));
}
/** 点的同一换算：只翻 X（编辑器画面与 Unity 局部差一个 X 镜像）。 */
export function mirrorPoint(point: readonly [number, number, number]): RoomPoseVector {
    return [mirrored(point[0]), point[1], point[2]];
}
/** 四元数的同一换算：X 镜像下 y、z 分量取反。 */
export function mirrorRoomQuaternion(q: readonly [number, number, number, number]): [number, number, number, number] {
    return [q[0], mirrored(q[1]), mirrored(q[2]), q[3]];
}
/** 欧拉角（弧度，XYZ）的同一换算：绕 X 的镜像不动 X 分量，Y 与 Z 都取反（XYZ 顺序在镜像下不变）。 */
export function mirrorRoomEuler(rotation: RoomPoseVector): RoomPoseVector {
    return [rotation[0], mirrored(rotation[1]), mirrored(rotation[2])];
}

/** 发布帧里的一个变换（原生房间零件按发布帧存）→ 预制体根 Unity 局部的同一个变换：先 X 镜像，再加上房间中心 c。
 *  脚本与检查在游戏坐标里量原生零件时经这里，与 `publishedToUnityLocal` 是同一条规则。 */
export function publishedMatrixToUnityLocal(matrix: Matrix4, center: RoomPoseVector): Matrix4 {
    return new Matrix4()
        .makeTranslation(center[0], 0, center[2])
        .multiply(new Matrix4().makeScale(-1, 1, 1))
        .multiply(matrix);
}

/** 原生 4×4（行主序，`layout.placements[].nativeMatrix` 的写法）→ 发布帧的同一个矩阵。
 *  与点、朝向共用一套数：先 `R·M·R`，再减去 `publishedCenter = S·c`。 */
export function unityLocalMatrixToPublished(matrix: readonly number[], center: RoomPoseVector): number[] {
    if (!Array.isArray(matrix) || matrix.length !== 16 || !matrix.every(Number.isFinite)) throw Error('Native room placement has an invalid matrix');
    const published = matrix.slice();
    // 行主序下 (R·M·R) 只把「恰好一个下标是 x」的元素取反：第 0 行与第 0 列，交叉点 (0,0) 保留。
    for (const index of [1, 2, 3, 4, 8, 12]) published[index] = mirrored(published[index]);
    // 平移那一行减去 publishedCenter：x 减 -c.x，z 减 c.z，y 不动。
    published[3] += center[0];
    published[11] -= center[2];
    return published;
}
