import {Euler, Quaternion} from 'three';

/** 旋转的统一换算，只有两种存法：
 *  - 存四元数的字段（资源变换、模型零件）：界面按 XYZ 顺序的欧拉角（度）显示与输入，两个方向都走这里；
 *  - 存 Unity 欧拉角（度）的字段（空白房间零件、手电光锥、局部欧拉角）：Unity 先 Z、再 X、最后 Y，即 three.js 的 YXZ。
 *  两种存法互不相通，同一组三个数在两处意思不同，所以读写一律经过下面对应的一对函数，不再各自 new Euler。 */
const radians = Math.PI / 180;
const noNegativeZero = (value: number) => (value === 0 ? 0 : value);

export type Quaternion4 = [number, number, number, number];
export type Degrees3 = [number, number, number];

/** XYZ 顺序的欧拉角（度）→ 四元数。 */
export const quaternionFromDegrees = (degrees: readonly number[]): Quaternion4 =>
    new Quaternion().setFromEuler(new Euler(degrees[0]! * radians, degrees[1]! * radians, degrees[2]! * radians, 'XYZ')).toArray() as Quaternion4;
/** 四元数 → XYZ 顺序的欧拉角（度）；1e-8 以内的浮点噪声与负零归零，其余不取整。 */
export function degreesFromQuaternion(rotation: readonly number[]): Degrees3 {
    const euler = new Euler().setFromQuaternion(new Quaternion(rotation[0], rotation[1], rotation[2], rotation[3]), 'XYZ');
    return [euler.x, euler.y, euler.z].map(value => (Math.abs(value) < 1e-8 ? 0 : noNegativeZero(value / radians))) as Degrees3;
}

/** Unity 欧拉角（度，Z→X→Y）→ Unity 局部四元数。 */
export const unityQuaternion = (degrees: readonly number[]): Quaternion4 => unityTurn(degrees).toArray() as Quaternion4;
/** 同上，返回 three 的四元数，给要继续相乘的调用方。 */
export const unityTurn = (degrees: readonly number[]): Quaternion =>
    new Quaternion().setFromEuler(new Euler(degrees[0]! * radians, degrees[1]! * radians, degrees[2]! * radians, 'YXZ'));
/** Unity 局部四元数 → Unity 欧拉角（度），取到万分之一度并去掉负零。 */
export function unityEulerDegrees(rotation: readonly number[]): Degrees3 {
    const euler = new Euler().setFromQuaternion(new Quaternion(rotation[0], rotation[1], rotation[2], rotation[3]).normalize(), 'YXZ');
    return [euler.x, euler.y, euler.z].map(value => noNegativeZero(Math.round((value / radians) * 1e4) / 1e4)) as Degrees3;
}
