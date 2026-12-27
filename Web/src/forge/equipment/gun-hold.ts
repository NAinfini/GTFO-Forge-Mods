import {Quaternion, Vector3} from 'three';
import rules from '../../../../Mods/ForgeCore/Visual/Data/gun-hold.json' with {type: 'json'};

// 网站这一侧的持枪规则：读 ForgeVisual 的同一份 `Data/gun-hold.json`，与 `GunHold.Solve`（Mods/ForgeCore/Visual/Core/GunHold.cs）同一算法，
// 必须复现 `Data/gun-hold.cases.json`。点都在被替换的原版枪坐标系里（+Z 枪管、+Y 上、+X 右，米），四元数 [x,y,z,w]。

export type GunVector = [number, number, number];
export type GunQuaternion = [number, number, number, number];
export interface GunHoldPreset {
    id: string;
    gear: number;
    leftAnim: string;
    right: {at: GunVector; rotation: GunQuaternion};
    left: {at: GunVector; rotation: GunQuaternion};
    muzzle: GunVector;
    sight?: GunVector;
}
/** 一只手的调整：`offset` 是手节点坐标系里贴枪点的移动（米，加在掌心上），`angle` 是过握点绕枪管转手（度，+X 转向 +Y）。 */
export interface GunHandAdjust {
    offset: GunVector;
    angle: number;
}
export interface GunHoldInput {
    nativeRight: GunVector;
    nativeRightRotation: GunQuaternion;
    nativeLeft: GunVector;
    nativeLeftRotation: GunQuaternion;
    nativeMuzzle?: GunVector;
    nativeSight?: GunVector;
    modelRight: {position: GunVector; rotation?: GunQuaternion};
    modelLeft: {position: GunVector; rotation?: GunQuaternion};
    modelMuzzle?: GunVector;
    modelSight?: GunVector;
    modelLength: number;
    rightAdjust?: GunHandAdjust;
    leftAdjust?: GunHandAdjust;
}
export interface GunHoldResult {
    scale: number;
    origin: GunVector;
    right: GunVector;
    rightRotation: GunQuaternion;
    left: GunVector;
    leftRotation: GunQuaternion;
    shownLength: number;
}

export const gunHoldRules = rules;
export const gunHoldPresets: readonly GunHoldPreset[] = Object.entries(rules.presets).flatMap(([id, value]) =>
    typeof value === 'string' ? [] : [{id, ...value} as unknown as GunHoldPreset]
);
/** 左手抓握动画对应的持枪预设（每个左手动画一个，`GunHoldRules.PresetForHand`）；没有返回 undefined。 */
export const gunHoldPresetForHand = (leftAnim: string) => gunHoldPresets.find(preset => preset.leftAnim === leftAnim);

/** 预设顶替原版枪的手节点、枪口与瞄具（没有游戏时：网站与共享用例）。 */
export function gunHoldOnPreset(
    preset: GunHoldPreset,
    model: Omit<GunHoldInput, 'nativeRight' | 'nativeRightRotation' | 'nativeLeft' | 'nativeLeftRotation' | 'nativeMuzzle' | 'nativeSight'>
): GunHoldInput {
    return {
        ...model,
        nativeRight: preset.right.at,
        nativeRightRotation: preset.right.rotation,
        nativeLeft: preset.left.at,
        nativeLeftRotation: preset.left.rotation,
        nativeMuzzle: preset.muzzle,
        ...(preset.sight ? {nativeSight: preset.sight} : {})
    };
}

const vector = (value: readonly number[]) => new Vector3(value[0], value[1], value[2]);
const quaternion = (value: readonly number[]) => {
    const q = new Quaternion(value[0], value[1], value[2], value[3]);
    if (!(q.length() > 1e-6)) throw Error('A grip rotation must be a finite, non-zero quaternion.');
    return q.normalize();
};
const turn = (q: Quaternion, degrees: number) =>
    degrees === 0
        ? q
        : new Quaternion()
              .setFromAxisAngle(new Vector3(0, 0, 1), (degrees * Math.PI) / 180)
              .multiply(q)
              .normalize();
const tuple = (v: Vector3): GunVector => [v.x, v.y, v.z];

/** `GunHold.Solve`：模型按规则比例显示；沿枪管右手握点落在原版右手节点上，横向枪膛对枪膛，高度瞄具对瞄具（再枪膛、再右手腕）；裸握点上手腕由掌心反推。 */
export function solveGunHold(input: GunHoldInput): GunHoldResult {
    for (const point of [
        input.nativeRight,
        input.nativeLeft,
        input.modelRight?.position,
        input.modelLeft?.position,
        input.nativeMuzzle,
        input.nativeSight,
        input.modelMuzzle,
        input.modelSight,
        input.rightAdjust?.offset,
        input.leftAdjust?.offset
    ])
        if (point && !point.every(Number.isFinite)) throw Error('A gun point must be a finite number.');
    if (!(input.modelLength > 0) || !Number.isFinite(input.modelLength)) throw Error("A gun model's length must be positive.");
    const scale = rules.length.shownScale,
        zero: GunHandAdjust = {offset: [0, 0, 0], angle: 0};
    const rightAdjust = input.rightAdjust ?? zero,
        leftAdjust = input.leftAdjust ?? zero;
    const rightRotation = turn(quaternion(input.modelRight.rotation ?? input.nativeRightRotation), rightAdjust.angle);
    const leftRotation = turn(quaternion(input.modelLeft.rotation ?? input.nativeLeftRotation), leftAdjust.angle);
    const rightWrist = (input.modelRight.rotation ? new Vector3() : vector(rules.palm.right))
        .add(vector(rightAdjust.offset))
        .applyQuaternion(rightRotation)
        .negate();
    const leftWrist = (input.modelLeft.rotation ? new Vector3() : vector(rules.palm.left))
        .add(vector(leftAdjust.offset))
        .applyQuaternion(leftRotation)
        .negate();
    const right = vector(input.modelRight.position).multiplyScalar(scale),
        nativeRight = vector(input.nativeRight);
    const z = nativeRight.z - right.z;
    const x = input.nativeMuzzle && input.modelMuzzle ? input.nativeMuzzle[0] - scale * input.modelMuzzle[0] : nativeRight.x - rightWrist.x - right.x;
    const y =
        input.nativeSight && input.modelSight
            ? input.nativeSight[1] - scale * input.modelSight[1]
            : input.nativeMuzzle && input.modelMuzzle
              ? input.nativeMuzzle[1] - scale * input.modelMuzzle[1]
              : nativeRight.y - rightWrist.y - right.y;
    const origin = new Vector3(x, y, z);
    return {
        scale,
        origin: tuple(origin),
        right: tuple(origin.clone().add(right).add(rightWrist)),
        rightRotation: rightRotation.toArray() as GunQuaternion,
        left: tuple(origin.clone().add(vector(input.modelLeft.position).multiplyScalar(scale)).add(leftWrist)),
        leftRotation: leftRotation.toArray() as GunQuaternion,
        shownLength: scale * input.modelLength
    };
}

/** `GunHold.LengthInRange`：显示长度是否在原版枪的范围里。 */
export const gunLengthInRange = (shownLength: number) => shownLength >= rules.length.min && shownLength <= rules.length.max;
